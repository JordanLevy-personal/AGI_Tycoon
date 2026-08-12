import { create } from 'zustand';
import {
  gpuLeadTimeDays,
  gpuMarketScarcity,
  gpuRentPerQuarter,
  playerBenchmarkRank,
  playerPricePerfRank,
} from '../engine/_market';
import { DAYS_PER_QUARTER, GPU_MARKET_SUPPLY_BASE } from '../engine/constants';
import { applyActions, previewDay } from '../engine/simulation';
import {
  createInitialState,
  currentDay,
  normalizeComputeMarket,
  normalizeRival,
  type InitialGameOptions,
} from '../engine/state';
import { buildActionReceipt } from '../engine/guidance/actionReceipt';
import type {
  ActionReceipt,
  GuidanceFocus,
} from '../engine/guidance/types';
import {
  buildTelemetryDelta,
  createTelemetryCheckpoint,
  restoreTelemetryCursor,
  type EventMode,
  type GuidanceFocusChange,
  type TelemetryActionOutcome,
  type TelemetryCursor,
  type TelemetryDayRecord,
  type TelemetryRivalDecisionRecord,
  type TelemetrySessionInput,
} from '../telemetry/payload';
import {
  createTelemetryEnvelope,
  decodeTelemetryEnvelope,
} from '../telemetry/envelope';
import { buildTelemetryRequest } from '../telemetry/transport';
import {
  GAME_VERSION,
  TELEMETRY_SCHEMA_VERSION,
} from '../version';
import {
  createSaveEnvelope,
  migrateSave,
} from '../persistence/saveEnvelope';
import type {
  ActorActionOutcome,
  DayResult,
  DayStats,
  EndingEvaluation,
  GameEvent,
  GameState,
  GpuMarketState,
  PlayerAction,
  QuarterReport,
} from '../engine/types';
import {
  appendDailyMarketSeries,
  emptyDailyMarketSeries,
  type DailyMarketSeries,
} from './dailyMarketSeries';
import {
  collectLabEvents,
  type LabEvent,
  type LabEventStep,
} from './labEvents';
import { playerQuarterFinancials } from './quarterFinance';
import { advanceTickBatch } from './tickBatch';
import { todayVitals, type TodayVitals } from './todayVitals';
import { randomRunId } from './uuid';
import { reconcileModelReadyAttention } from './modelReadyAttention';

export interface HistoryPoint {
  quarter: number;
  cash: number;
  revenue: number;
  burn: number;
  trust: number;
  hype: number;
  ecosystem: number;
  valuation: number;
  benchmarkRank: number;
  pricePerfRank: number;
}

export interface FeedItem {
  day: number;
  kind: GameEvent['kind'];
  message: string;
  modelId?: string;
  /** The lab the row is about, straight off the engine event. */
  actorId?: string;
}

export interface SaveSlotMeta {
  id: string;
  name: string;
  savedAt: string;
  quarter: number;
  cash: number;
}

interface TelemetrySession {
  runId: string;
  startedAt: string;
  seed: number;
  rulesetId: GameState['rulesetId'];
  difficultyId: GameState['difficultyId'];
  eventMode: EventMode;
  guidanceFocusHistory: GuidanceFocusChange[];
  days: TelemetryDayRecord[];
  actions: TelemetryActionOutcome[];
  events: FeedItem[];
  reports: QuarterReport[];
  rivalDecisions: TelemetryRivalDecisionRecord[];
}

export interface GameStore {
  state: GameState;
  guidanceFocus?: GuidanceFocus;
  lastReceipt?: ActionReceipt;
  reports: QuarterReport[];
  history: HistoryPoint[];
  lastDay?: DayStats;
  /** The day the sim WOULD run next, projected without running it. Present
   * only while `lastDay` is absent — a fresh run and a save loaded at day one
   * open on a populated dashboard instead of a grid of dashes. */
  preview?: DayStats;
  dailySeries: DayStats[];
  /** Derived daily histories the engine does not keep: the live price/perf
   * board and the shared GPU shelf. Capped like `dailySeries`. */
  marketSeries: DailyMarketSeries;
  /** Market timeline collected as it happens. Releases and exits are also
   * recoverable from state, but a price move exists only in the moment it is
   * made — state keeps the new price and forgets the old one. */
  labEvents: LabEvent[];
  speed: 0 | 1 | 2 | 4;
  checkinOpen: boolean;
  ending?: EndingEvaluation;
  /** Rolling player-facing notices (action warnings), newest last, cap 20. */
  notices: string[];
  feed: FeedItem[];
  attention?: FeedItem;
  slots: SaveSlotMeta[];
  /** The lab whose profile is open, if any. Pure UI state: never persisted,
   * because which lab you were reading is not part of the run. */
  labProfileActorId?: string;
  /** A model to highlight in the open profile's catalogue — set when the door
   * the player came through was a model name rather than a lab name. */
  labProfileModelId?: string;
  openLabProfile: (actorId: string, modelId?: string) => void;
  closeLabProfile: () => void;
  /** Apply an action INSTANTLY via engine applyActions; returns its warnings. */
  act: (action: PlayerAction) => string[];
  dismissNotice: (index: number) => void;
  dismissReceipt: () => void;
  clearAttention: () => void;
  clearFeed: () => void;
  exportTelemetry: () => string;
  pause: () => void;
  resume: () => void;
  setSpeed: (s: 0 | 1 | 2 | 4) => void;
  setCheckinOpen: (open: boolean) => void;
  setGuidanceFocus: (focus: GuidanceFocus) => void;
  newGame: (options?: InitialGameOptions) => void;
  saveSlot: (name: string) => void;
  quickSave: () => void;
  loadSlot: (id: string) => void;
  deleteSlot: (id: string) => void;
}

const SAVE_KEY = 'agi-tycoon-save-v3';
const SLOT_INDEX_KEY = 'agi-tycoon-slots-v1';
const SLOT_KEY_PREFIX = 'agi-tycoon-slot-';
const TELEMETRY_KEY = 'agi-tycoon-telemetry-v1';
const PREV_TELEMETRY_KEY = 'agi-tycoon-telemetry-v1-prev';
const TELEMETRY_CURSOR_KEY = 'agi-tycoon-telemetry-cursor-v1';
const DAILY_SERIES_CAP = 180;
const LAB_EVENT_CAP = 400;
const NOTICE_CAP = 20;
const FEED_CAP = 30;
const SLOT_CAP = 8;
const QUICK_SAVE_ID = 'quicksave';
const AUTO_SAVE_IDS = ['auto-1', 'auto-2', 'auto-3'] as const;
const RESERVED_SLOT_IDS = new Set<string>([QUICK_SAVE_ID, ...AUTO_SAVE_IDS]);
const TICK_INTERVAL_MS = 300;

let tickInterval: ReturnType<typeof setInterval> | undefined;
let rememberedSpeed: Exclude<GameStore['speed'], 0> = 1;
let telemetrySession: TelemetrySession;
let telemetryCursor: TelemetryCursor = {
  days: 0,
  actions: 0,
  events: 0,
  reports: 0,
  rivalDecisions: 0,
};
let telemetrySyncQueue: Promise<void> = Promise.resolve();

/**
 * A game save is intentionally shared across tabs, but an active telemetry run
 * belongs to the tab that is playing it. sessionStorage survives reloads while
 * preventing two open simulations from overwriting one another's run/cursor.
 * The fallback keeps non-browser test environments working.
 */
function _telemetryStorage(): Storage {
  return typeof sessionStorage === 'undefined' ? localStorage : sessionStorage;
}

function _createTelemetrySession(
  state: GameState,
  guidanceFocus?: GuidanceFocus,
): TelemetrySession {
  const currentDay =
    (state.quarter - 1) * DAYS_PER_QUARTER + state.dayOfQuarter;
  return {
    runId: randomRunId(),
    startedAt: new Date().toISOString(),
    seed: state.seed,
    rulesetId: state.rulesetId,
    difficultyId: state.difficultyId,
    eventMode: state.eventsEnabled ? 'experimental' : 'off',
    guidanceFocusHistory: guidanceFocus
      ? [{ day: currentDay, focus: guidanceFocus }]
      : [],
    days: [],
    actions: [],
    events: [],
    reports: [],
    rivalDecisions: [],
  };
}

function _dayTelemetry(dayStats: DayStats): TelemetrySession['days'][number] {
  return {
    day: dayStats.day,
    cash: dayStats.cash,
    revenueToday: dayStats.revenueToday,
    costToday: dayStats.costToday,
    netToday: dayStats.netToday,
    degradation: dayStats.degradation,
    gpusServing: dayStats.gpusServing,
    freeGpus: dayStats.freeGpus,
    reservedGpus: dayStats.reservedGpus,
    rentedGpus: dayStats.rentedGpus,
    hype: dayStats.hype,
    trust: dayStats.trust,
    marketShare: dayStats.marketShare,
    tam: dayStats.tam,
    shares: dayStats.shares.map((entry) => ({ ...entry })),
    actorStats: (dayStats.actorStats ?? []).map((entry) => ({
      ...entry,
      segmentDemand: { ...entry.segmentDemand },
      segmentServed: { ...entry.segmentServed },
    })),
  };
}

function _actionTelemetry(
  day: number,
  outcome: ActorActionOutcome,
): TelemetryActionOutcome {
  return {
    day,
    actorId: outcome.actorId,
    origin: outcome.origin === 'player' ? 'human' : 'ai',
    action: outcome.action,
    status: outcome.outcome,
    reason: outcome.reason,
    warnings: outcome.warnings,
  };
}

function _telemetryInput(reports: QuarterReport[]): TelemetrySessionInput {
  return {
    ...telemetrySession,
    reports: reports as unknown as TelemetrySessionInput['reports'],
  };
}

function _terminalState(
  state: GameState,
  dayStats?: DayStats,
  report?: QuarterReport,
  ending?: EndingEvaluation,
) {
  const completedQuarter = report?.quarter ?? Math.max(0, state.quarter - 1);
  return {
    day: dayStats?.day ?? completedQuarter * 90,
    quarter: completedQuarter,
    cash: state.company.cash,
    valuation: state.company.valuation,
    marketShare: dayStats?.marketShare ?? 0,
    benchmarkRank: report?.benchmarkRank ?? playerBenchmarkRank(state),
    pricePerfRank: report?.pricePerfRank ?? playerPricePerfRank(state),
    trust: state.company.trust,
    ecosystem: state.company.ecosystem,
    ownershipFraction: state.company.ownershipFraction,
    achievedEndings: ending?.achieved ?? [],
    player: {
      cash: state.company.cash,
      valuation: state.company.valuation,
      gpus: state.company.gpus,
      trust: state.company.trust,
      hype: state.company.hype,
      ecosystem: state.company.ecosystem,
      marketShare: dayStats?.marketShare ?? 0,
      ownershipFraction: state.company.ownershipFraction,
    },
    rivals: state.rivals.map((rival) => ({
      actorId: rival.id,
      name: rival.name,
      strategy: rival.strategy,
      cash: rival.company.cash,
      gpus: rival.company.gpus,
      rentedGpus: rival.company.rentedGpus,
      model: rival.modelName,
      capability: rival.capability,
      price: rival.price,
      trust: rival.company.trust,
      ecosystem: rival.company.ecosystem,
      marketShare:
        dayStats?.shares.find((entry) => entry.actorId === rival.id)?.share ?? 0,
      dataSources: [...rival.dataSources],
      researchUnlocked: [...rival.research.unlocked],
    })),
  };
}

function _persistTelemetry(
  reports: QuarterReport[],
  ending?: EndingEvaluation,
  terminalState?: ReturnType<typeof _terminalState>,
): void {
  try {
    _telemetryStorage().setItem(
      TELEMETRY_KEY,
      JSON.stringify(
        createTelemetryEnvelope({
          ...telemetrySession,
          reports,
          ending,
          terminalState,
        }),
      ),
    );
  } catch {
    // Telemetry persistence is best-effort; export still works from memory.
  }
}

function _persistTelemetryCheckpoint(): void {
  try {
    _telemetryStorage().setItem(
      TELEMETRY_CURSOR_KEY,
      JSON.stringify(createTelemetryCheckpoint(telemetrySession.runId, telemetryCursor)),
    );
  } catch {
    // Checkpoint persistence is best-effort; a failed write retries from zero.
  }
}

function _loadTelemetryCheckpoint(session: TelemetrySession): TelemetryCursor {
  try {
    const raw = _telemetryStorage().getItem(TELEMETRY_CURSOR_KEY);
    const checkpoint: unknown = raw ? JSON.parse(raw) : undefined;
    return restoreTelemetryCursor(session, checkpoint);
  } catch {
    return restoreTelemetryCursor(session, undefined);
  }
}

function _syncTelemetry(
  reports: QuarterReport[],
  ending?: EndingEvaluation,
  terminalState?: ReturnType<typeof _terminalState>,
): void {
  const syncSession = _telemetryInput(reports);
  const syncRunId = syncSession.runId;
  telemetrySyncQueue = telemetrySyncQueue
    .then(async () => {
      if (telemetrySession.runId !== syncRunId) {
        return;
      }
      const delta = buildTelemetryDelta(syncSession, telemetryCursor, {
        ending,
        terminalState,
      });
      const hasRecords =
        delta.payload.days.length > 0 ||
        delta.payload.actions.length > 0 ||
        delta.payload.events.length > 0 ||
        delta.payload.reports.length > 0 ||
        delta.payload.rivalDecisions.length > 0;
      if (!hasRecords && !ending) {
        return;
      }
      const response = await fetch(
        '/__telemetry',
        buildTelemetryRequest(
          JSON.stringify(createTelemetryEnvelope(delta.payload)),
        ),
      );
      if (response.ok && telemetrySession.runId === syncRunId) {
        telemetryCursor = delta.cursor;
        _persistTelemetryCheckpoint();
      }
    })
    .catch(() => {
      // The cursor advances only on success, so the next checkpoint retries.
    });
}

function _replaceStoredTelemetry(
  state: GameState,
  archived: unknown,
): TelemetrySession {
  const replacement = _createTelemetrySession(state);
  try {
    const storage = _telemetryStorage();
    storage.setItem(PREV_TELEMETRY_KEY, JSON.stringify(archived));
    storage.setItem(
      TELEMETRY_KEY,
      JSON.stringify(createTelemetryEnvelope(replacement)),
    );
    storage.removeItem(TELEMETRY_CURSOR_KEY);
  } catch {
    // Rotation is best-effort; the in-memory run still has a new identity.
  }
  return replacement;
}

function _loadTelemetry(state: GameState): TelemetrySession {
  let archived: unknown;
  try {
    const raw = _telemetryStorage().getItem(TELEMETRY_KEY);
    if (!raw) return _createTelemetrySession(state);
    archived = JSON.parse(raw) as unknown;
    const decoded = decodeTelemetryEnvelope<TelemetrySession>(archived);
    // Wrap raw legacy sessions before archival, but keep an already-versioned
    // source byte-for-byte equivalent when its game version is rejected.
    if (decoded.schemaVersion === 0) archived = decoded;
    if (
      decoded.schemaVersion !== TELEMETRY_SCHEMA_VERSION ||
      decoded.gameVersion !== GAME_VERSION
    ) {
      return _replaceStoredTelemetry(state, archived);
    }
    const saved = decoded.payload as Partial<TelemetrySession>;
    if (
      saved.seed !== state.seed ||
      saved.rulesetId !== state.rulesetId ||
      saved.difficultyId !== state.difficultyId ||
      !Array.isArray(saved.days) ||
      !Array.isArray(saved.actions)
    ) {
      return _replaceStoredTelemetry(state, decoded);
    }
    const actions = saved.actions.map((savedAction) => {
      const legacy = savedAction as TelemetryActionOutcome & {
        actorId?: string;
        origin?: TelemetryActionOutcome['origin'];
        status?: TelemetryActionOutcome['status'];
      };
      return {
        ...legacy,
        actorId: legacy.actorId ?? 'player',
        origin: legacy.origin ?? 'human',
        status:
          legacy.status ??
          (legacy.warnings.some((warning) => warning.includes('rejected'))
            ? 'rejected'
            : 'accepted'),
      };
    });
    return {
      runId: saved.runId ?? randomRunId(),
      startedAt: saved.startedAt ?? new Date().toISOString(),
      seed: state.seed,
      rulesetId: state.rulesetId,
      difficultyId: state.difficultyId,
      eventMode:
        saved.eventMode === 'experimental' || saved.eventMode === 'off'
          ? saved.eventMode
          : state.eventsEnabled
            ? 'experimental'
            : 'off',
      guidanceFocusHistory: Array.isArray(saved.guidanceFocusHistory)
        ? saved.guidanceFocusHistory
        : [],
      days: (saved.days ?? []).map((day) => ({
        ...day,
        shares: Array.isArray(day.shares)
          ? day.shares.map((entry) => ({ ...entry }))
          : [],
        actorStats: Array.isArray(day.actorStats)
          ? day.actorStats.map((entry) => ({
              ...entry,
              segmentDemand: { ...entry.segmentDemand },
            }))
          : [],
      })),
      actions,
      events: saved.events ?? [],
      reports: saved.reports ?? [],
      rivalDecisions: Array.isArray(saved.rivalDecisions)
        ? saved.rivalDecisions.map((decision) => ({ ...decision }))
        : [],
    };
  } catch {
    return _replaceStoredTelemetry(state, archived);
  }
}

function _historyPoint(state: GameState, report: QuarterReport): HistoryPoint {
  const financials = playerQuarterFinancials(report);

  return {
    quarter: report.quarter,
    cash: state.company.cash,
    revenue: financials.revenue,
    burn: financials.recurringCostsTotal,
    trust: state.company.trust,
    hype: state.company.hype,
    ecosystem: state.company.ecosystem,
    valuation: state.company.valuation,
    benchmarkRank: report.benchmarkRank,
    pricePerfRank: report.pricePerfRank,
  };
}

/**
 * Projecting the opening day is a whole simulated day's arithmetic, so it runs
 * once per game start rather than per render — and never at all once a real day
 * exists. A save too broken to project is a save that still has to load.
 */
function _preview(state: GameState): DayStats | undefined {
  try {
    return previewDay(state);
  } catch {
    return undefined;
  }
}

function _freshGame(
  options: InitialGameOptions = {},
): Pick<
  GameStore,
  | 'state'
  | 'guidanceFocus'
  | 'lastReceipt'
  | 'reports'
  | 'history'
  | 'lastDay'
  | 'preview'
  | 'dailySeries'
  | 'marketSeries'
  | 'labEvents'
  | 'speed'
  | 'checkinOpen'
  | 'ending'
  | 'notices'
  | 'feed'
  | 'attention'
> {
  rememberedSpeed = 1;
  const state = createInitialState(Date.now() % 100_000, options);
  telemetrySession = _createTelemetrySession(state);
  telemetryCursor = {
    days: 0,
    actions: 0,
    events: 0,
    reports: 0,
    rivalDecisions: 0,
  };
  telemetrySyncQueue = Promise.resolve();
  return {
    state,
    guidanceFocus: undefined,
    lastReceipt: undefined,
    reports: [],
    history: [],
    lastDay: undefined,
    preview: _preview(state),
    dailySeries: [],
    marketSeries: emptyDailyMarketSeries(),
    labEvents: [],
    speed: 0,
    checkinOpen: false,
    ending: undefined,
    notices: [],
    feed: [],
    attention: undefined,
  };
}

function _load(): ReturnType<typeof _freshGame> {
  const fresh = _freshGame();
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return fresh;
    const envelope = migrateSave(JSON.parse(raw));
    const saved = envelope.presentation as Partial<ReturnType<typeof _freshGame>> & {
      /** Compatibility with Cycle 3 experimental saves. */
      runIntent?: GuidanceFocus;
    };
    const state = envelope.state;
    _validateSaveState(state);
    _migrateSave(state);
    return {
      ...fresh,
      ...saved,
      state,
      preview: saved.lastDay ? undefined : _preview(state),
      guidanceFocus: saved.guidanceFocus ?? saved.runIntent,
      speed: 0,
      checkinOpen: false,
      ending: saved.ending,
      dailySeries: saved.dailySeries?.slice(-DAILY_SERIES_CAP) ?? [],
      marketSeries: _restoreMarketSeries(saved.marketSeries),
      labEvents: saved.labEvents?.slice(-LAB_EVENT_CAP) ?? [],
      notices: saved.notices?.slice(-NOTICE_CAP) ?? [],
      feed: saved.feed?.slice(-FEED_CAP) ?? [],
      attention: reconcileModelReadyAttention(state, saved.attention),
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      ...fresh,
      notices: [`Save could not be loaded: ${detail}`],
    };
  }
}

function _validateSaveState(state: GameState): void {
  const candidate = state as Partial<GameState>;
  if (!candidate.gpuMarket) {
    throw new Error('save state is missing gpuMarket');
  }
  if (!candidate.company) {
    throw new Error('save state is missing company');
  }
}

type PersistedGame = Pick<
  GameStore,
  | 'state'
  | 'guidanceFocus'
  | 'reports'
  | 'history'
  | 'lastDay'
  | 'dailySeries'
  | 'marketSeries'
  | 'labEvents'
  | 'ending'
  | 'notices'
  | 'feed'
  | 'attention'
>;

type PersistedPresentation = Omit<PersistedGame, 'state'>;

/** A save written before the drill-down pass carries no derived series; start
 * one rather than refusing to load the run. */
function _restoreMarketSeries(saved?: Partial<DailyMarketSeries>): DailyMarketSeries {
  return {
    pricePerf: saved?.pricePerf?.slice(-DAILY_SERIES_CAP) ?? [],
    gpuMarket: saved?.gpuMarket?.slice(-DAILY_SERIES_CAP) ?? [],
  };
}

function _snapshotPresentation(store: PersistedGame): PersistedPresentation {
  return {
    guidanceFocus: store.guidanceFocus,
    reports: store.reports,
    history: store.history,
    lastDay: store.lastDay,
    dailySeries: store.dailySeries.slice(-DAILY_SERIES_CAP),
    marketSeries: store.marketSeries,
    labEvents: store.labEvents.slice(-LAB_EVENT_CAP),
    ending: store.ending,
    notices: store.notices.slice(-NOTICE_CAP),
    feed: store.feed.slice(-FEED_CAP),
    attention: store.attention,
  };
}

function _serializedSave(
  store: PersistedGame,
  createdAtIso = new Date().toISOString(),
): string {
  return JSON.stringify(
    createSaveEnvelope(
      store.state,
      _snapshotPresentation(store),
      createdAtIso,
    ),
  );
}

function _persist(store: PersistedGame) {
  try {
    localStorage.setItem(SAVE_KEY, _serializedSave(store));
  } catch {
    // Saving is best-effort; the game continues in memory.
  }
}

function _slotKey(id: string): string {
  return `${SLOT_KEY_PREFIX}${id}`;
}

function _loadSlots(): SaveSlotMeta[] {
  try {
    const raw = localStorage.getItem(SLOT_INDEX_KEY);
    if (!raw) return [];
    const saved = JSON.parse(raw) as unknown;
    if (!Array.isArray(saved)) return [];
    return saved
      .filter((slot): slot is SaveSlotMeta => {
        const candidate = slot as Partial<SaveSlotMeta>;
        return (
          typeof candidate.id === 'string' &&
          typeof candidate.name === 'string' &&
          typeof candidate.savedAt === 'string' &&
          typeof candidate.quarter === 'number' &&
          typeof candidate.cash === 'number'
        );
      })
      .slice(0, SLOT_CAP + 1 + AUTO_SAVE_IDS.length);
  } catch {
    return [];
  }
}

function _persistSlots(slots: SaveSlotMeta[]): void {
  try {
    const reserved = slots.filter((slot) => RESERVED_SLOT_IDS.has(slot.id));
    const manual = slots.filter((slot) => !RESERVED_SLOT_IDS.has(slot.id)).slice(0, SLOT_CAP);
    localStorage.setItem(SLOT_INDEX_KEY, JSON.stringify([...reserved, ...manual]));
  } catch {
    // Slot index persistence is best-effort.
  }
}

function _saveReservedSlot(id: string, name: string, store: PersistedGame): SaveSlotMeta {
  const meta: SaveSlotMeta = {
    id,
    name,
    savedAt: new Date().toISOString(),
    quarter: store.state.quarter,
    cash: store.state.company.cash,
  };
  try {
    localStorage.setItem(_slotKey(id), _serializedSave(store, meta.savedAt));
  } catch {
    // Slot snapshot persistence is best-effort.
  }
  return meta;
}

function _upsertSlot(slots: SaveSlotMeta[], meta: SaveSlotMeta): SaveSlotMeta[] {
  return [meta, ...slots.filter((slot) => slot.id !== meta.id)];
}

function _manualSlotCount(slots: SaveSlotMeta[]): number {
  return slots.filter((slot) => !RESERVED_SLOT_IDS.has(slot.id)).length;
}

function _writeQuarterAutosave(store: PersistedGame, slots: SaveSlotMeta[]): SaveSlotMeta[] {
  for (let index = AUTO_SAVE_IDS.length - 1; index > 0; index -= 1) {
    const previousId = AUTO_SAVE_IDS[index - 1];
    const nextId = AUTO_SAVE_IDS[index];
    const previousRaw = localStorage.getItem(_slotKey(previousId));
    if (previousRaw) {
      localStorage.setItem(_slotKey(nextId), previousRaw);
    } else {
      localStorage.removeItem(_slotKey(nextId));
    }
  }
  const metaById = new Map(slots.map((slot) => [slot.id, slot]));
  for (let index = AUTO_SAVE_IDS.length - 1; index > 0; index -= 1) {
    const previous = metaById.get(AUTO_SAVE_IDS[index - 1]);
    if (previous) {
      metaById.set(AUTO_SAVE_IDS[index], { ...previous, id: AUTO_SAVE_IDS[index] });
    } else {
      metaById.delete(AUTO_SAVE_IDS[index]);
    }
  }
  metaById.set(AUTO_SAVE_IDS[0], _saveReservedSlot(AUTO_SAVE_IDS[0], `Auto · Q${store.state.quarter}`, store));
  const orderedAutos = AUTO_SAVE_IDS.flatMap((id) => {
    const meta = metaById.get(id);
    return meta ? [meta] : [];
  });
  return [...orderedAutos, ...slots.filter((slot) => !AUTO_SAVE_IDS.includes(slot.id as (typeof AUTO_SAVE_IDS)[number]))];
}

function _slotFallbackName(state: GameState): string {
  const cash = state.company.cash;
  const abs = Math.abs(cash);
  const sign = cash < 0 ? '-' : '';
  const compact =
    abs >= 1e9 ? `$${(abs / 1e9).toFixed(2)}B` : abs >= 1e6 ? `$${(abs / 1e6).toFixed(1)}M` : `$${abs.toFixed(0)}`;
  return `Q${state.quarter} · ${sign}${compact}`;
}

function _notice(store: GameStore, message: string): string[] {
  return [...store.notices, message].slice(-NOTICE_CAP);
}

/** Patch saves from older builds in place (e.g. a Safari profile whose save
 * predates the bench split) instead of crashing the render or wiping runs. */
/** Cycle 3 folded five private compute markets into one shared shelf. A
 * pre-Cycle-3 save carries a per-quarter allowance and no terms; adopt the
 * allowance as the opening shelf, quote today's terms off it, and drop the
 * rivals' private copies. */
function _migrateComputeMarket(state: GameState): void {
  const legacy = state.gpuMarket as GpuMarketState & {
    availableThisQuarter?: number;
  };
  if (legacy.availableSupply === undefined) {
    legacy.availableSupply = legacy.availableThisQuarter ?? GPU_MARKET_SUPPLY_BASE;
  }
  delete legacy.availableThisQuarter;
  const scarcity = gpuMarketScarcity(legacy.availableSupply, state.quarter);
  legacy.leadTimeDays = legacy.leadTimeDays ?? gpuLeadTimeDays(scarcity);
  legacy.rentPerQuarter = legacy.rentPerQuarter ?? gpuRentPerQuarter(scarcity);
  for (const rival of state.rivals ?? []) {
    delete (rival as { gpuMarket?: unknown }).gpuMarket;
  }
}

function _migrateSave(state: GameState): void {
  if (typeof state.eventsEnabled !== 'boolean') {
    state.eventsEnabled = false;
  }
  state.company.rentedGpus = state.company.rentedGpus ?? 0;
  state.company.sentiment = state.company.sentiment ?? 50;
  state.company.momentum = state.company.momentum ?? 0;
  state.dataSources = state.dataSources ?? [];
  state.pendingGpuDeliveries = state.pendingGpuDeliveries ?? [];
  _migrateComputeMarket(state);
  state.research.queue = state.research.queue ?? [];
  if (state.market.tamTokens === undefined) {
    state.market.tamTokens = 1_000_000;
    state.market.tamGrowthPerQuarter = 0.08;
  }
  for (const model of state.models) {
    if (model.stats.knowledge === undefined) {
      model.stats.knowledge = model.stats.capability * 1.2;
      model.stats.alignment = model.stats.capability * 0.8;
    }
    model.demandMix = model.demandMix ?? { developers: 0.3, enterprise: 0.3, massMarket: 0.4 };
  }
  state.rivals = state.rivals.map((rival) =>
    normalizeRival(
      { ...rival, momentum: rival.momentum ?? 0 },
      state.quarter,
      state.dayOfQuarter,
    ),
  );
  // Last, because it re-books every lab's rentals onto real pools and the
  // rivals have only just been brought up to shape. A pre-v2 save carries no
  // producer and no hyperscalers at all, and the first tick of such a save
  // walks straight into an undefined order book — this is the migration the
  // engine already owned and the front door was not running.
  normalizeComputeMarket(state);
}

function _stopTickLoop(): void {
  if (tickInterval !== undefined) {
    clearInterval(tickInterval);
    tickInterval = undefined;
  }
}

function _rescheduleTickLoop(get: () => GameStore): void {
  _stopTickLoop();
  const { speed, ending } = get();
  if (speed === 0 || ending) return;
  tickInterval = setInterval(() => _tick(get), TICK_INTERVAL_MS);
}

/**
 * A tick can advance several days; an event has to know which one it happened
 * on and what the world looked like the moment before. `before` walks forward
 * with the batch so a price move is read against yesterday's price rather than
 * against the price it was just changed to.
 */
function _labEventSteps(
  initial: GameState,
  results: readonly DayResult[],
): LabEventStep[] {
  let before = initial;
  return results.map((result) => {
    const step: LabEventStep = {
      day: result.dayStats.day,
      before,
      after: result.state,
      actorActions: result.actorActions,
      events: result.events,
    };
    before = result.state;
    return step;
  });
}

function _tick(get: () => GameStore): void {
  const store = get();
  if (store.speed === 0 || store.ending) {
    _rescheduleTickLoop(get);
    return;
  }

  const batch = advanceTickBatch(store.state, store.speed);
  const result = batch.final;
  const feedItems = batch.results.flatMap((day) =>
    day.events.map((event) => ({ day: day.dayStats.day, ...event })),
  );
  const attention = feedItems.find((event) => event.kind === 'modelReady');
  telemetrySession.days.push(
    ...batch.results.map((day) => _dayTelemetry(day.dayStats)),
  );
  telemetrySession.actions.push(
    ...batch.results.flatMap((day) =>
      day.actorActions.map((outcome) =>
        _actionTelemetry(day.dayStats.day, outcome),
      ),
    ),
  );
  telemetrySession.rivalDecisions.push(
    ...batch.results.flatMap((day) =>
      (day.rivalDecisions ?? []).map((decision) => ({ ...decision })),
    ),
  );
  telemetrySession.events.push(...feedItems);
  const dailySeries = [
    ...store.dailySeries,
    ...batch.results.map((day) => day.dayStats),
  ].slice(-DAILY_SERIES_CAP);
  const marketSeries = appendDailyMarketSeries(
    store.marketSeries,
    batch.results,
    DAILY_SERIES_CAP,
  );
  const labEvents = [
    ...store.labEvents,
    ...collectLabEvents(_labEventSteps(store.state, batch.results)),
  ].slice(-LAB_EVENT_CAP);
  const feed = [...store.feed, ...feedItems].slice(-FEED_CAP);
  const nextReports = result.quarterReport ? [...store.reports, result.quarterReport] : store.reports;
  const nextHistory = result.quarterReport
    ? [...store.history, _historyPoint(result.state, result.quarterReport)]
    : store.history;
  const ending = batch.ending;
  const terminalState = ending
    ? _terminalState(
        result.state,
        result.dayStats,
        result.quarterReport ?? nextReports.at(-1),
        ending,
      )
    : undefined;
  if (attention) rememberedSpeed = store.speed;
  const nextSpeed: GameStore['speed'] = attention || result.quarterReport || ending ? 0 : store.speed;
  const next = {
    state: result.state,
    guidanceFocus: store.guidanceFocus,
    reports: nextReports,
    history: nextHistory,
    lastDay: result.dayStats,
    preview: undefined,
    dailySeries,
    marketSeries,
    labEvents,
    checkinOpen: ending ? false : result.quarterReport ? true : store.checkinOpen,
    ending,
    speed: nextSpeed,
    notices: store.notices,
    feed,
    attention: reconcileModelReadyAttention(
      result.state,
      attention ?? store.attention,
    ),
  };

  useGame.setState(next);

  if (result.quarterReport || ending) {
    _persist(next);
    _persistTelemetry(nextReports, ending, terminalState);
    _syncTelemetry(nextReports, ending, terminalState);
    if (result.quarterReport) {
      const slots = _writeQuarterAutosave(next, store.slots);
      _persistSlots(slots);
      useGame.setState({ slots });
    }
  }

  if (nextSpeed !== store.speed || ending) {
    _rescheduleTickLoop(get);
  }
}

/**
 * The day the dashboard should read, and whether it happened.
 *
 * One hook so every surface agrees: before the first unpause they all show the
 * projection of the day about to run, and they all say that is what it is.
 */
export function useToday(): TodayVitals {
  const lastDay = useGame((store) => store.lastDay);
  const preview = useGame((store) => store.preview);
  return todayVitals(lastDay, preview);
}

export const useGame = create<GameStore>((set, get) => ({
  ..._load(),
  slots: _loadSlots(),

  act: (action) => {
    const before = get().state;
    const actionDay = currentDay(before);
    const result = applyActions(before, [action]);
    const receipt = result.actorActions[0]
      ? buildActionReceipt({
          before: get().state,
          after: result.state,
          outcome: result.actorActions[0],
        })
      : undefined;
    const notices = [...get().notices, ...result.warnings].slice(-NOTICE_CAP);
    telemetrySession.actions.push(
      ...result.actorActions.map((outcome) => _actionTelemetry(actionDay, outcome)),
    );
    // Player commands land outside the tick loop, so the timeline has to be
    // written here too or the player's own releases never reach it.
    const labEvents = [
      ...get().labEvents,
      ...collectLabEvents([
        {
          day: actionDay,
          before,
          after: result.state,
          actorActions: result.actorActions,
        },
      ]),
    ].slice(-LAB_EVENT_CAP);
    const attention = reconcileModelReadyAttention(
      result.state,
      get().attention,
    );
    set({
      state: result.state,
      notices,
      labEvents,
      lastReceipt: receipt ?? get().lastReceipt,
      attention,
    });
    _persist({
      ...get(),
      state: result.state,
      notices,
      labEvents,
      attention,
    });
    _persistTelemetry(get().reports);
    return result.warnings;
  },

  openLabProfile: (actorId, modelId) =>
    set({ labProfileActorId: actorId, labProfileModelId: modelId }),

  closeLabProfile: () =>
    set({ labProfileActorId: undefined, labProfileModelId: undefined }),

  dismissNotice: (index) => {
    const notices = get().notices.filter((_, itemIndex) => itemIndex !== index);
    set({ notices });
    _persist({ ...get(), notices });
  },

  dismissReceipt: () => set({ lastReceipt: undefined }),

  clearAttention: () => {
    set({ attention: undefined });
    _persist({ ...get(), attention: undefined });
  },

  clearFeed: () => {
    set({ feed: [] });
  },

  exportTelemetry: () => {
    const store = get();
    const full = buildTelemetryDelta(
      _telemetryInput(store.reports),
      {
        days: 0,
        actions: 0,
        events: 0,
        reports: 0,
        rivalDecisions: 0,
      },
      store.ending
        ? {
            ending: store.ending,
            terminalState: _terminalState(
              store.state,
              store.lastDay,
              store.reports.at(-1),
              store.ending,
            ),
          }
        : {},
    );
    const envelope = createTelemetryEnvelope(full.payload);
    // Keep the v0.3.0 top-level fields for one compatibility window so local
    // analysis scripts can read a v0.3.1 export while they adopt `payload`.
    // The versioned envelope remains canonical, and network ingest sends only
    // that envelope.
    return JSON.stringify({ ...full.payload, ...envelope });
  },

  pause: () => {
    const speed = get().speed;
    if (speed !== 0) rememberedSpeed = speed;
    set({ speed: 0 });
    _rescheduleTickLoop(get);
  },

  resume: () => {
    if (get().ending) return;
    const speed = rememberedSpeed || 1;
    set({ speed, checkinOpen: false });
    _rescheduleTickLoop(get);
  },

  setSpeed: (speed) => {
    if (speed !== 0) rememberedSpeed = speed;
    set({ speed });
    _rescheduleTickLoop(get);
  },

  setCheckinOpen: (open) => set({ checkinOpen: open }),

  setGuidanceFocus: (guidanceFocus) => {
    if (get().guidanceFocus === guidanceFocus) return;
    const state = get().state;
    telemetrySession.guidanceFocusHistory.push({
      day:
        (state.quarter - 1) * DAYS_PER_QUARTER +
        state.dayOfQuarter,
      focus: guidanceFocus,
    });
    set({ guidanceFocus });
    _persist({ ...get(), guidanceFocus });
    _persistTelemetry(get().reports);
  },

  newGame: (options = {}) => {
    try {
      _telemetryStorage().setItem(
        PREV_TELEMETRY_KEY,
        JSON.stringify(
          createTelemetryEnvelope({
            ...telemetrySession,
            reports: get().reports,
          }),
        ),
      );
    } catch {
      // Telemetry archival is best-effort.
    }
    const fresh = _freshGame(options);
    _persistTelemetryCheckpoint();
    set(fresh);
    _stopTickLoop();
    _persist(fresh);
    _persistTelemetry(fresh.reports);
  },

  saveSlot: (name) => {
    const store = get();
    if (_manualSlotCount(store.slots) >= SLOT_CAP) {
      const notices = _notice(store, 'Save slots full — delete one first.');
      set({ notices });
      _persist({ ...store, notices });
      return;
    }
    const id = Date.now().toString(36);
    const meta: SaveSlotMeta = {
      id,
      name: name.trim() || _slotFallbackName(store.state),
      savedAt: new Date().toISOString(),
      quarter: store.state.quarter,
      cash: store.state.company.cash,
    };
    const slots = _upsertSlot(store.slots, meta);
    try {
      localStorage.setItem(_slotKey(id), _serializedSave(store, meta.savedAt));
    } catch {
      // Slot snapshot persistence is best-effort.
    }
    _persistSlots(slots);
    set({ slots });
  },

  quickSave: () => {
    const store = get();
    const meta = _saveReservedSlot(QUICK_SAVE_ID, `Quicksave · Q${store.state.quarter}`, store);
    const slots = _upsertSlot(store.slots, meta);
    _persistSlots(slots);
    const notices = _notice(store, 'saved ✓');
    set({ slots, notices });
    _persist({ ...store, notices });
  },

  loadSlot: (id) => {
    set({ speed: 0 });
    _stopTickLoop();
    let saved:
      | {
          state: GameState;
          presentation: Partial<PersistedPresentation> & {
            runIntent?: GuidanceFocus;
          };
      }
      | undefined;
    let loadError: string | undefined;
    try {
      const raw = localStorage.getItem(_slotKey(id));
      if (!raw) {
        throw new Error('slot is empty');
      }
      const envelope = migrateSave(JSON.parse(raw));
      _validateSaveState(envelope.state);
      _migrateSave(envelope.state);
      saved = {
        state: envelope.state,
        presentation: envelope.presentation as Partial<PersistedPresentation> & {
          runIntent?: GuidanceFocus;
        },
      };
    } catch (error) {
      loadError = error instanceof Error ? error.message : String(error);
      saved = undefined;
    }
    if (!saved) {
      const notices = _notice(
        get(),
        `Save slot could not be loaded${loadError ? `: ${loadError}` : '.'}`,
      );
      set({ notices });
      _persist({ ...get(), notices });
      return;
    }
    const presentation = saved.presentation;
    const guidanceFocus = presentation.guidanceFocus ?? presentation.runIntent;
    const loaded: PersistedGame &
      Pick<GameStore, 'speed' | 'checkinOpen' | 'lastReceipt' | 'preview'> = {
      state: saved.state,
      guidanceFocus,
      reports: presentation.reports ?? [],
      history: presentation.history ?? [],
      lastDay: presentation.lastDay,
      preview: presentation.lastDay ? undefined : _preview(saved.state),
      dailySeries: presentation.dailySeries?.slice(-DAILY_SERIES_CAP) ?? [],
      marketSeries: _restoreMarketSeries(presentation.marketSeries),
      labEvents: presentation.labEvents?.slice(-LAB_EVENT_CAP) ?? [],
      ending: presentation.ending,
      notices: presentation.notices?.slice(-NOTICE_CAP) ?? [],
      feed: [],
      attention: reconcileModelReadyAttention(saved.state, presentation.attention),
      speed: 0,
      checkinOpen: false,
      lastReceipt: undefined,
    };
    rememberedSpeed = 1;
    telemetrySession = _createTelemetrySession(
      loaded.state,
      loaded.guidanceFocus,
    );
    telemetryCursor = {
      days: 0,
      actions: 0,
      events: 0,
      reports: 0,
      rivalDecisions: 0,
    };
    telemetrySyncQueue = Promise.resolve();
    _persistTelemetryCheckpoint();
    set(loaded);
    _persist(loaded);
    _persistTelemetry(loaded.reports);
  },

  deleteSlot: (id) => {
    const slots = get().slots.filter((slot) => slot.id !== id);
    try {
      localStorage.removeItem(_slotKey(id));
    } catch {
      // Slot deletion is best-effort.
    }
    _persistSlots(slots);
    set({ slots });
  },
}));

telemetrySession = _loadTelemetry(useGame.getState().state);
telemetryCursor = _loadTelemetryCheckpoint(telemetrySession);

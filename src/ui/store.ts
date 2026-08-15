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
  telemetryCheckpointExceedsSession,
  telemetryCheckpointLatestDay,
  type EventMode,
  type GuidanceFocusChange,
  type TelemetryActionOutcome,
  type TelemetryCursor,
  type TelemetryDayRecord,
  type TelemetryEventRecord,
  type TelemetryModelLabEvent,
  type TelemetryModelPerceptionUpdate,
  type TelemetryRivalDecisionRecord,
  type TelemetrySessionInput,
} from '../telemetry/payload';
import { mapModelLabEventToTelemetry } from '../telemetry/modelLab';
import {
  isNoOpModelPerceptionUpdate,
  mapModelPerceptionUpdateToTelemetry,
} from '../telemetry/modelPerception';
import {
  createResearchTalentFinanceTelemetry,
  mapActorResearchTalentFinanceDayToTelemetry,
  type TelemetryCapitalSnapshot,
  type TelemetryFundingEvent,
  type TelemetryIncumbentFinanceEvent,
  type TelemetryIncumbentFinanceSnapshot,
  type TelemetryResearchEffectApplication,
  type TelemetryResearchProgramDay,
  type TelemetryTalentDomainState,
} from '../telemetry/researchTalentFinance';
import {
  createTelemetryEnvelope,
  decodeTelemetryEnvelopePreservingNormalizedUserData,
} from '../telemetry/envelope';
import { exportCompleteTelemetryEnvelope } from '../telemetry/export';
import { buildTelemetryRequest } from '../telemetry/transport';
import {
  decodeTelemetryStorage,
  encodeTelemetryStorage,
} from '../telemetry/storageCodec';
import {
  GAME_VERSION,
  TELEMETRY_SCHEMA_VERSION,
} from '../version';
import {
  canonicalStateHash,
  createSaveEnvelope,
  migrateSave,
  SaveMigrationError,
} from '../persistence/saveEnvelope';
import {
  decodeSaveStorage,
  encodeSaveStorage,
} from '../persistence/saveStorageCodec';
import type {
  ActorActionOutcome,
  ActorResearchTalentFinanceDay,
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
import type { UserEconomyDay } from '../engine/users/UserEconomySystem';
import type { DataEconomyDay } from '../engine/data/DataEconomySystem';
import {
  mapDataEconomyDayToTelemetry,
  mapUserEconomyDayToTelemetry,
} from '../telemetry/userDataMapper';
import {
  appendNormalizedUserDataTelemetry,
  createNormalizedUserDataTelemetry,
  normalizeUserDataTelemetry,
  type NormalizedTelemetryRow,
  type NormalizedUserDataDictionary,
  type NormalizedUserDataTelemetry,
  type RichUserDataTelemetry,
} from '../telemetry/userDataNormalization';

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

/** UI new-game input. A seed is optional for normal browser play and explicit
 * for deterministic adapters such as release performance certification. */
export interface NewGameOptions extends InitialGameOptions {
  seed?: number;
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
  events: TelemetryEventRecord[];
  reports: QuarterReport[];
  rivalDecisions: TelemetryRivalDecisionRecord[];
  modelLabEvents: TelemetryModelLabEvent[];
  modelPerceptionUpdates: TelemetryModelPerceptionUpdate[];
  userDataEncoding: 'normalized-v1';
  userDataDictionary: NormalizedUserDataDictionary;
  cohortDailyStates: NormalizedTelemetryRow[];
  userFlows: NormalizedTelemetryRow[];
  dataPolicyOutcomes: NormalizedTelemetryRow[];
  corpusSliceStates: NormalizedTelemetryRow[];
  syntheticSettlements: NormalizedTelemetryRow[];
  researchProgramDays: TelemetryResearchProgramDay[];
  researchEffectApplications: TelemetryResearchEffectApplication[];
  talentDomainStates: TelemetryTalentDomainState[];
  fundingEvents: TelemetryFundingEvent[];
  capitalSnapshots: TelemetryCapitalSnapshot[];
  incumbentFinanceEvents: TelemetryIncumbentFinanceEvent[];
  incumbentFinanceSnapshots: TelemetryIncumbentFinanceSnapshot[];
  /** Absolute remote cursor preceding this compact recovery tail. */
  recoveryBaseCursor?: TelemetryCursor;
  /** Exact durable engine state that owns this recovery tail. Presentation
   * changes do not affect the hash. */
  recoveryStateHash?: string;
  /** Durable game/telemetry day represented by the recovery snapshot. */
  recoveryLatestDay?: number;
}

export interface GameStore {
  state: GameState;
  guidanceFocus?: GuidanceFocus;
  lastReceipt?: ActionReceipt;
  reports: QuarterReport[];
  history: HistoryPoint[];
  lastDay?: DayStats;
  /** The latest exact cohort settlement. It is presentation evidence, not
   * simulation state, and is saved so reason terms survive a reload. */
  lastUserEconomy?: UserEconomyDay;
  /** The latest exact data settlement. This transient presentation evidence is
   * saved so synthetic resource constraints remain truthful after reload. */
  lastDataEconomy?: DataEconomyDay;
  /** The latest exact player research and aggregate-talent settlement. Capital-
   * only action evidence cannot replace this presentation record. */
  lastResearchTalentFinance?: ActorResearchTalentFinanceDay;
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
  exportTelemetry: () => Promise<string>;
  pause: () => void;
  resume: () => void;
  setSpeed: (s: 0 | 1 | 2 | 4) => void;
  setCheckinOpen: (open: boolean) => void;
  setGuidanceFocus: (focus: GuidanceFocus) => void;
  newGame: (options?: NewGameOptions) => void;
  saveSlot: (name: string) => void;
  quickSave: () => void;
  loadSlot: (id: string) => void;
  deleteSlot: (id: string) => void;
}

/** Keep the newest settled player research row across multi-day ticks. Instant
 * finance actions can emit a player capital row on the same day, but that row
 * has no research settlement and must not erase the Research screen's facts. */
export function latestPlayerResearchSettlement(
  current: ActorResearchTalentFinanceDay | undefined,
  evidence: readonly ActorResearchTalentFinanceDay[],
): ActorResearchTalentFinanceDay | undefined {
  let latest = current;
  for (const record of evidence) {
    if (
      record.actorId !== 'player' ||
      record.actorKind !== 'player' ||
      !record.research ||
      (latest && record.day < latest.day)
    ) {
      continue;
    }
    latest = record;
  }
  return latest;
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
const SAVE_SLOT_FAILURE_MESSAGE =
  'Save failed — browser storage is full or unavailable.';
const AUTO_SAVE_FAILURE_MESSAGE =
  'Autosave failed — browser storage is full or unavailable.';
const AUTO_SAVE_HISTORY_REDUCED_MESSAGE =
  'Autosave saved; older recovery history was reduced to fit browser storage.';
const TELEMETRY_STORAGE_FAILURE_MESSAGE =
  'Telemetry storage write failed; the in-memory run continues and reload will resume from the last saved telemetry checkpoint.';
const TELEMETRY_COMPRESSION_THRESHOLD = 256 * 1024;
const TELEMETRY_PERSIST_INTERVAL_DAYS = DAYS_PER_QUARTER;
const TELEMETRY_ACTION_PERSIST_DELAY_MS = 200;

let tickInterval: ReturnType<typeof setInterval> | undefined;
let rememberedSpeed: Exclude<GameStore['speed'], 0> = 1;
let telemetrySession: TelemetrySession;
let telemetryPersistedDay = 0;
let telemetryActionPersistTimer: ReturnType<typeof setTimeout> | undefined;
function _emptyTelemetryCursor(): TelemetryCursor {
  return {
    days: 0,
    actions: 0,
    events: 0,
    reports: 0,
    rivalDecisions: 0,
    modelLabEvents: 0,
    modelPerceptionUpdates: 0,
    cohortDailyStates: 0,
    userFlows: 0,
    dataPolicyOutcomes: 0,
    corpusSliceStates: 0,
    syntheticSettlements: 0,
    researchProgramDays: 0,
    researchEffectApplications: 0,
    talentDomainStates: 0,
    fundingEvents: 0,
    capitalSnapshots: 0,
    incumbentFinanceEvents: 0,
    incumbentFinanceSnapshots: 0,
  };
}

let telemetryCursor: TelemetryCursor = _emptyTelemetryCursor();
let telemetrySyncQueue: Promise<void> = Promise.resolve();

/**
 * A game save is intentionally shared across tabs, but an active telemetry run
 * belongs to the tab that is playing it. sessionStorage survives reloads while
 * preventing two open simulations from overwriting one another's run/cursor.
 * localStorage preserves the previous non-tab-aware fallback. A volatile store
 * keeps environments without either browser API usable for the module lifetime.
 */
const _volatileTelemetryValues = new Map<string, string>();
const _volatileTelemetryStorage: Storage = {
  get length() {
    return _volatileTelemetryValues.size;
  },
  clear() {
    _volatileTelemetryValues.clear();
  },
  getItem(key) {
    return _volatileTelemetryValues.get(key) ?? null;
  },
  key(index) {
    return [..._volatileTelemetryValues.keys()][index] ?? null;
  },
  removeItem(key) {
    _volatileTelemetryValues.delete(key);
  },
  setItem(key, value) {
    _volatileTelemetryValues.set(key, value);
  },
};

function _telemetryStorage(): Storage {
  if (typeof sessionStorage !== 'undefined') return sessionStorage;
  if (typeof localStorage !== 'undefined') return localStorage;
  return _volatileTelemetryStorage;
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
    modelLabEvents: [],
    modelPerceptionUpdates: [],
    ...createNormalizedUserDataTelemetry(),
    ...createResearchTalentFinanceTelemetry(),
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

function _appendResearchTalentFinanceTelemetry(
  evidence: readonly ActorResearchTalentFinanceDay[],
): boolean {
  const streams = evidence.map(
    mapActorResearchTalentFinanceDayToTelemetry,
  );
  telemetrySession.researchProgramDays.push(
    ...streams.flatMap((stream) => stream.researchProgramDays),
  );
  telemetrySession.researchEffectApplications.push(
    ...streams.flatMap((stream) => stream.researchEffectApplications),
  );
  telemetrySession.talentDomainStates.push(
    ...streams.flatMap((stream) => stream.talentDomainStates),
  );
  telemetrySession.fundingEvents.push(
    ...streams.flatMap((stream) => stream.fundingEvents),
  );
  telemetrySession.capitalSnapshots.push(
    ...streams.flatMap((stream) => stream.capitalSnapshots),
  );
  telemetrySession.incumbentFinanceEvents.push(
    ...streams.flatMap((stream) => stream.incumbentFinanceEvents),
  );
  telemetrySession.incumbentFinanceSnapshots.push(
    ...streams.flatMap((stream) => stream.incumbentFinanceSnapshots),
  );
  return streams.some(
    (stream) =>
      stream.researchProgramDays.length > 0 ||
      stream.researchEffectApplications.length > 0 ||
      stream.talentDomainStates.length > 0 ||
      stream.fundingEvents.length > 0 ||
      stream.capitalSnapshots.length > 0 ||
      stream.incumbentFinanceEvents.length > 0 ||
      stream.incumbentFinanceSnapshots.length > 0,
  );
}

function _telemetryInput(reports: QuarterReport[]): TelemetrySessionInput {
  const recoveryReportBase = telemetrySession.recoveryBaseCursor?.reports ?? 0;
  return {
    ...telemetrySession,
    reports: reports.slice(recoveryReportBase) as unknown as TelemetrySessionInput['reports'],
  };
}

function _latestTelemetryDay(session: Partial<TelemetrySession>): number {
  let latest = 0;
  const includeDay = (value: unknown): void => {
    if (typeof value === 'number' && Number.isFinite(value)) {
      latest = Math.max(latest, value);
    }
  };
  const includeDatedRecords = (records: unknown): void => {
    if (!Array.isArray(records)) return;
    for (const record of records) {
      if (typeof record === 'object' && record !== null) {
        const candidate = record as {
          day?: unknown;
          values?: unknown;
        };
        includeDay(candidate.day);
        if (Array.isArray(candidate.values)) includeDay(candidate.values[0]);
      }
    }
  };

  includeDatedRecords(session.guidanceFocusHistory);
  includeDatedRecords(session.days);
  includeDatedRecords(session.actions);
  includeDatedRecords(session.events);
  includeDatedRecords(session.rivalDecisions);
  includeDatedRecords(session.modelLabEvents);
  includeDatedRecords(session.modelPerceptionUpdates);
  includeDatedRecords(session.cohortDailyStates);
  includeDatedRecords(session.userFlows);
  includeDatedRecords(session.dataPolicyOutcomes);
  includeDatedRecords(session.corpusSliceStates);
  includeDatedRecords(session.syntheticSettlements);
  includeDatedRecords(session.researchProgramDays);
  includeDatedRecords(session.researchEffectApplications);
  includeDatedRecords(session.talentDomainStates);
  includeDatedRecords(session.fundingEvents);
  includeDatedRecords(session.capitalSnapshots);
  includeDatedRecords(session.incumbentFinanceEvents);
  includeDatedRecords(session.incumbentFinanceSnapshots);
  if (Array.isArray(session.reports)) {
    for (const report of session.reports) {
      if (typeof report === 'object' && report !== null) {
        const quarter = (report as { quarter?: unknown }).quarter;
        if (typeof quarter === 'number' && Number.isFinite(quarter)) {
          includeDay(quarter * DAYS_PER_QUARTER);
        }
      }
    }
  }
  const terminalState = (
    session as Partial<TelemetrySession> & {
      terminalState?: { day?: unknown };
    }
  ).terminalState;
  includeDay(terminalState?.day);
  includeDay(
    (session as Partial<TelemetrySession>).recoveryLatestDay,
  );
  return latest;
}

/** A telemetry action can be dated for the day the game is still about to
 * run. Only a settled day row proves that restoring that same game day would
 * replay simulation output. */
function _latestSettledTelemetryDay(
  session: Pick<Partial<TelemetrySession>, 'days'>,
): number {
  let latest = 0;
  if (!Array.isArray(session.days)) return latest;
  for (const record of session.days) {
    if (
      typeof record === 'object' &&
      record !== null &&
      typeof record.day === 'number' &&
      Number.isFinite(record.day)
    ) {
      latest = Math.max(latest, record.day);
    }
  }
  return latest;
}

function _recordTelemetryStorageFailure(
  session: TelemetrySession,
  fallbackDay = 1,
): void {
  if (session.events.some((event) => event.kind === 'telemetryStorageFailure')) {
    return;
  }
  session.events.push({
    day: Math.max(1, _latestTelemetryDay(session), fallbackDay),
    kind: 'telemetryStorageFailure',
    message: TELEMETRY_STORAGE_FAILURE_MESSAGE,
  });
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

function _storedTelemetry(value: unknown): string {
  const plain = JSON.stringify(value);
  if (plain.length < TELEMETRY_COMPRESSION_THRESHOLD) return plain;
  const compressed = encodeTelemetryStorage(value);
  return compressed.length < plain.length ? compressed : plain;
}

function _canonicalSaveStateHash(state: GameState): string {
  const projected = createSaveEnvelope(
    state,
    {},
    '1970-01-01T00:00:00.000Z',
  ).state;
  return canonicalStateHash(projected);
}

/** Keep only rows not yet accepted by the remote sink. Absolute sequence
 * bases preserve idempotent continuation without retaining the full history
 * in quota-limited sessionStorage. The in-memory export remains complete. */
function _telemetryRecoveryEnvelope(
  state: GameState,
  reports: QuarterReport[],
  ending?: EndingEvaluation,
  terminalState?: ReturnType<typeof _terminalState>,
) {
  const recoveryBaseCursor = structuredClone(telemetryCursor);
  const tail = buildTelemetryDelta(
    _telemetryInput(reports),
    recoveryBaseCursor,
    { ending, terminalState },
  );
  return createTelemetryEnvelope({
    ...tail.payload,
    recoveryBaseCursor,
    recoveryStateHash: _canonicalSaveStateHash(state),
    recoveryLatestDay: Math.max(
      _latestTelemetryDay(telemetrySession),
      terminalState?.day ?? 0,
    ),
  });
}

function _persistTelemetry(
  reports: QuarterReport[],
  ending?: EndingEvaluation,
  terminalState?: ReturnType<typeof _terminalState>,
  allowThrottle = false,
): void {
  const latestDay = Math.max(
    _latestTelemetryDay(telemetrySession),
    terminalState?.day ?? 0,
  );
  if (
    allowThrottle &&
    telemetryPersistedDay > 0 &&
    latestDay - telemetryPersistedDay < TELEMETRY_PERSIST_INTERVAL_DAYS
  ) {
    return;
  }
  if (telemetryActionPersistTimer !== undefined) {
    clearTimeout(telemetryActionPersistTimer);
    telemetryActionPersistTimer = undefined;
  }
  try {
    _telemetryStorage().setItem(
      TELEMETRY_KEY,
      _storedTelemetry(
        _telemetryRecoveryEnvelope(
          useGame.getState().state,
          reports,
          ending,
          terminalState,
        ),
      ),
    );
    telemetryPersistedDay = latestDay;
  } catch {
    _recordTelemetryStorageFailure(telemetrySession);
  }
}

function _scheduleTelemetryPersistence(reports: QuarterReport[]): void {
  if (telemetryActionPersistTimer !== undefined) {
    clearTimeout(telemetryActionPersistTimer);
  }
  const runId = telemetrySession.runId;
  telemetryActionPersistTimer = setTimeout(() => {
    telemetryActionPersistTimer = undefined;
    if (telemetrySession.runId === runId) {
      _persistTelemetry(reports);
    }
  }, TELEMETRY_ACTION_PERSIST_DELAY_MS);
}

function _persistTelemetryCheckpoint(
  latestDay = _latestSettledTelemetryDay(telemetrySession),
): void {
  try {
    _telemetryStorage().setItem(
      TELEMETRY_CURSOR_KEY,
      JSON.stringify(
        createTelemetryCheckpoint(
          telemetrySession.runId,
          telemetryCursor,
          latestDay,
        ),
      ),
    );
  } catch {
    _recordTelemetryStorageFailure(telemetrySession);
  }
}

function _loadTelemetryCheckpointLatestDay(runId: string): number {
  try {
    const raw = _telemetryStorage().getItem(TELEMETRY_CURSOR_KEY);
    return telemetryCheckpointLatestDay(
      runId,
      raw ? JSON.parse(raw) : undefined,
    );
  } catch {
    return 0;
  }
}

function _loadTelemetryCheckpointExceedsSession(
  session: TelemetrySessionInput,
): boolean {
  try {
    const raw = _telemetryStorage().getItem(TELEMETRY_CURSOR_KEY);
    return telemetryCheckpointExceedsSession(
      session,
      raw ? JSON.parse(raw) : undefined,
    );
  } catch {
    return false;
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
      const hasRecords = telemetryDeltaHasRecords(delta.payload);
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
        _persistTelemetry(reports, ending, terminalState);
      }
    })
    .catch(() => {
      // The cursor advances only on success, so the next checkpoint retries.
    });
}

/** One predicate for every incremental collection the transport can carry. */
export function telemetryDeltaHasRecords(payload: {
  readonly days: readonly unknown[];
  readonly actions: readonly unknown[];
  readonly events: readonly unknown[];
  readonly reports: readonly unknown[];
  readonly rivalDecisions: readonly unknown[];
  readonly modelLabEvents?: readonly unknown[];
  readonly modelPerceptionUpdates?: readonly unknown[];
  readonly cohortDailyStates?: readonly unknown[];
  readonly userFlows?: readonly unknown[];
  readonly dataPolicyOutcomes?: readonly unknown[];
  readonly corpusSliceStates?: readonly unknown[];
  readonly syntheticSettlements?: readonly unknown[];
  readonly researchProgramDays?: readonly unknown[];
  readonly researchEffectApplications?: readonly unknown[];
  readonly talentDomainStates?: readonly unknown[];
  readonly fundingEvents?: readonly unknown[];
  readonly capitalSnapshots?: readonly unknown[];
  readonly incumbentFinanceEvents?: readonly unknown[];
  readonly incumbentFinanceSnapshots?: readonly unknown[];
}): boolean {
  return (
    payload.days.length > 0 ||
    payload.actions.length > 0 ||
    payload.events.length > 0 ||
    payload.reports.length > 0 ||
    payload.rivalDecisions.length > 0 ||
    (payload.modelLabEvents?.length ?? 0) > 0 ||
    (payload.modelPerceptionUpdates?.length ?? 0) > 0 ||
    (payload.cohortDailyStates?.length ?? 0) > 0 ||
    (payload.userFlows?.length ?? 0) > 0 ||
    (payload.dataPolicyOutcomes?.length ?? 0) > 0 ||
    (payload.corpusSliceStates?.length ?? 0) > 0 ||
    (payload.syntheticSettlements?.length ?? 0) > 0 ||
    (payload.researchProgramDays?.length ?? 0) > 0 ||
    (payload.researchEffectApplications?.length ?? 0) > 0 ||
    (payload.talentDomainStates?.length ?? 0) > 0 ||
    (payload.fundingEvents?.length ?? 0) > 0 ||
    (payload.capitalSnapshots?.length ?? 0) > 0 ||
    (payload.incumbentFinanceEvents?.length ?? 0) > 0 ||
    (payload.incumbentFinanceSnapshots?.length ?? 0) > 0
  );
}

function _writeVerifiedTelemetryStorage(
  storage: Storage,
  key: string,
  value: string,
): void {
  storage.setItem(key, value);
  if (storage.getItem(key) !== value) {
    throw new Error(`telemetry storage did not retain ${key}`);
  }
}

function _restoreTelemetryStorageValue(
  storage: Storage,
  key: string,
  previous: string | null,
): void {
  try {
    if (previous === null) storage.removeItem(key);
    else storage.setItem(key, previous);
  } catch {
    // Preserve the strongest recovery point the storage provider retained.
  }
}

function _replaceStoredTelemetry(
  state: GameState,
  archived: unknown,
  options: {
    readonly archivedRaw?: string;
    readonly continuation?: {
      readonly parentRunId: string;
      readonly localRecoveryDay: number;
      readonly syncedTelemetryDay: number;
      readonly restoredSaveDay: number;
    };
  } = {},
): TelemetrySession {
  const replacement = _createTelemetrySession(state);
  if (options.continuation) {
    const {
      parentRunId,
      localRecoveryDay,
      syncedTelemetryDay,
      restoredSaveDay,
    } =
      options.continuation;
    replacement.events.push({
      day: restoredSaveDay,
      kind: 'telemetryContinuation',
      message:
        `Continued from telemetry run ${parentRunId}: local recovery day ` +
        `${localRecoveryDay}, synced telemetry day ${syncedTelemetryDay}, ` +
        `restored save day ${restoredSaveDay} cannot safely resume the prior sequence.`,
    });
  }
  const storage = _telemetryStorage();
  const previousArchive = storage.getItem(PREV_TELEMETRY_KEY);
  const previousCurrent = storage.getItem(TELEMETRY_KEY);
  const previousCursor = storage.getItem(TELEMETRY_CURSOR_KEY);
  try {
    _writeVerifiedTelemetryStorage(
      storage,
      PREV_TELEMETRY_KEY,
      options.archivedRaw ?? _storedTelemetry(archived),
    );
    _writeVerifiedTelemetryStorage(
      storage,
      TELEMETRY_KEY,
      _storedTelemetry(createTelemetryEnvelope(replacement)),
    );
    storage.removeItem(TELEMETRY_CURSOR_KEY);
    if (storage.getItem(TELEMETRY_CURSOR_KEY) !== null) {
      throw new Error('telemetry storage did not remove the old cursor');
    }
  } catch {
    _restoreTelemetryStorageValue(storage, PREV_TELEMETRY_KEY, previousArchive);
    _restoreTelemetryStorageValue(storage, TELEMETRY_KEY, previousCurrent);
    _restoreTelemetryStorageValue(storage, TELEMETRY_CURSOR_KEY, previousCursor);
    _recordTelemetryStorageFailure(replacement, currentDay(state));
  }
  return replacement;
}

function _loadTelemetry(state: GameState): TelemetrySession {
  let archived: unknown;
  let raw: string | null = null;
  try {
    raw = _telemetryStorage().getItem(TELEMETRY_KEY);
    if (!raw) return _createTelemetrySession(state);
    archived = decodeTelemetryStorage(raw);
    const decoded =
      decodeTelemetryEnvelopePreservingNormalizedUserData<TelemetrySession>(
        archived,
      );
    // Wrap raw legacy sessions before archival, but keep an already-versioned
    // source byte-for-byte equivalent when its game version is rejected.
    if (decoded.schemaVersion === 0) archived = decoded;
    if (
      decoded.schemaVersion !== TELEMETRY_SCHEMA_VERSION ||
      decoded.gameVersion !== GAME_VERSION
    ) {
      return _replaceStoredTelemetry(state, archived, {
        ...(decoded.schemaVersion === 0 ? {} : { archivedRaw: raw }),
      });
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
    const restoredSaveDay = currentDay(state);
    const recoveryStateHash =
      typeof saved.recoveryStateHash === 'string'
        ? saved.recoveryStateHash
        : undefined;
    const recoveryStateMismatch =
      Object.hasOwn(saved, 'recoveryStateHash') &&
      recoveryStateHash !== _canonicalSaveStateHash(state);
    const localRecoveryDay = _latestTelemetryDay(saved);
    const localSettledTelemetryDay = _latestSettledTelemetryDay(saved);
    const syncedTelemetryDay = _loadTelemetryCheckpointLatestDay(decoded.runId);
    const latestRecordedTelemetryDay = Math.max(
      localRecoveryDay,
      syncedTelemetryDay,
    );
    const latestSettledTelemetryDay = Math.max(
      localSettledTelemetryDay,
      syncedTelemetryDay,
    );
    const remoteSequenceAhead = _loadTelemetryCheckpointExceedsSession(
      saved as TelemetrySessionInput,
    );
    if (
      recoveryStateMismatch ||
      remoteSequenceAhead ||
      syncedTelemetryDay > localRecoveryDay ||
      latestRecordedTelemetryDay > restoredSaveDay ||
      (latestSettledTelemetryDay > 0 &&
        latestSettledTelemetryDay >= restoredSaveDay)
    ) {
      return _replaceStoredTelemetry(state, decoded, {
        archivedRaw: raw,
        continuation: {
          parentRunId: decoded.runId,
          localRecoveryDay,
          syncedTelemetryDay,
          restoredSaveDay,
        },
      });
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
    const recoveryBaseCursor =
      saved.recoveryBaseCursor &&
      typeof saved.recoveryBaseCursor === 'object'
        ? structuredClone(saved.recoveryBaseCursor)
        : undefined;
    const normalizedUserData = normalizeUserDataTelemetry(
      saved as unknown as RichUserDataTelemetry | NormalizedUserDataTelemetry,
      recoveryBaseCursor,
    );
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
      modelLabEvents: Array.isArray(saved.modelLabEvents)
        ? structuredClone(saved.modelLabEvents)
        : [],
      modelPerceptionUpdates: Array.isArray(saved.modelPerceptionUpdates)
        ? structuredClone(saved.modelPerceptionUpdates)
        : [],
      researchProgramDays: Array.isArray(saved.researchProgramDays)
        ? structuredClone(saved.researchProgramDays)
        : [],
      researchEffectApplications: Array.isArray(
        saved.researchEffectApplications,
      )
        ? structuredClone(saved.researchEffectApplications)
        : [],
      talentDomainStates: Array.isArray(saved.talentDomainStates)
        ? structuredClone(saved.talentDomainStates)
        : [],
      fundingEvents: Array.isArray(saved.fundingEvents)
        ? structuredClone(saved.fundingEvents)
        : [],
      capitalSnapshots: Array.isArray(saved.capitalSnapshots)
        ? structuredClone(saved.capitalSnapshots)
        : [],
      incumbentFinanceEvents: Array.isArray(saved.incumbentFinanceEvents)
        ? structuredClone(saved.incumbentFinanceEvents)
        : [],
      incumbentFinanceSnapshots: Array.isArray(
        saved.incumbentFinanceSnapshots,
      )
        ? structuredClone(saved.incumbentFinanceSnapshots)
        : [],
      ...normalizedUserData,
      recoveryBaseCursor,
      ...(recoveryStateHash ? { recoveryStateHash } : {}),
      recoveryLatestDay:
        typeof saved.recoveryLatestDay === 'number' &&
        Number.isFinite(saved.recoveryLatestDay)
          ? saved.recoveryLatestDay
          : undefined,
    };
  } catch {
    return _replaceStoredTelemetry(
      state,
      archived,
      raw === null ? {} : { archivedRaw: raw },
    );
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
  options: NewGameOptions = {},
): Pick<
  GameStore,
  | 'state'
  | 'guidanceFocus'
  | 'lastReceipt'
  | 'reports'
  | 'history'
  | 'lastDay'
  | 'lastUserEconomy'
  | 'lastDataEconomy'
  | 'lastResearchTalentFinance'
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
  const { seed = Date.now() % 100_000, ...initialOptions } = options;
  const state = createInitialState(seed, initialOptions);
  telemetrySession = _createTelemetrySession(state);
  telemetryCursor = _emptyTelemetryCursor();
  telemetryPersistedDay = 0;
  if (telemetryActionPersistTimer !== undefined) {
    clearTimeout(telemetryActionPersistTimer);
    telemetryActionPersistTimer = undefined;
  }
  telemetrySyncQueue = Promise.resolve();
  return {
    state,
    guidanceFocus: undefined,
    lastReceipt: undefined,
    reports: [],
    history: [],
    lastDay: undefined,
    lastUserEconomy: undefined,
    lastDataEconomy: undefined,
    lastResearchTalentFinance: undefined,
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
    const stored = [
      { key: SAVE_KEY, raw: localStorage.getItem(SAVE_KEY) },
      {
        key: _slotKey(AUTO_SAVE_IDS[0]),
        raw: localStorage.getItem(_slotKey(AUTO_SAVE_IDS[0])),
      },
    ];
    const candidates: Array<{
      readonly key: string;
      readonly envelope: ReturnType<typeof migrateSave>;
    }> = [];
    const errors: unknown[] = [];
    for (const candidate of stored) {
      if (!candidate.raw) continue;
      try {
        const envelope = migrateSave(decodeSaveStorage(candidate.raw));
        _validateSaveState(envelope.state);
        _migrateSave(envelope.state);
        candidates.push({ key: candidate.key, envelope });
      } catch (error) {
        if (
          candidate.key === SAVE_KEY &&
          error instanceof SaveMigrationError &&
          error.fromSchemaVersion > error.toSchemaVersion
        ) {
          throw error;
        }
        errors.push(error);
      }
    }
    if (candidates.length === 0) {
      if (errors.length === 0) return fresh;
      throw errors[0];
    }
    const selected = candidates.reduce((newest, candidate) => {
      const parsedNewestTime = Date.parse(newest.envelope.createdAtIso);
      const parsedCandidateTime = Date.parse(candidate.envelope.createdAtIso);
      if (
        !Number.isFinite(parsedNewestTime) ||
        !Number.isFinite(parsedCandidateTime)
      ) {
        return newest.key === SAVE_KEY ? newest : candidate;
      }
      if (parsedCandidateTime > parsedNewestTime) {
        return candidate;
      }
      return newest;
    });
    const envelope = selected.envelope;
    const saved = envelope.presentation as Partial<ReturnType<typeof _freshGame>> & {
      /** Compatibility with Cycle 3 experimental saves. */
      runIntent?: GuidanceFocus;
    };
    const state = envelope.state;
    const primary = candidates.find((candidate) => candidate.key === SAVE_KEY);
    const recoveredNewerAutosave =
      selected.key !== SAVE_KEY &&
      (!primary || currentDay(state) > currentDay(primary.envelope.state));
    const notices = [
      ...(saved.notices ?? []),
      ...(recoveredNewerAutosave
        ? ['Recovered the latest autosave after the current save fell behind.']
        : []),
    ].slice(-NOTICE_CAP);
    return {
      ...fresh,
      ...saved,
      state,
      preview: saved.lastDay ? undefined : _preview(state),
      lastUserEconomy: saved.lastUserEconomy,
      lastDataEconomy: saved.lastDataEconomy,
      lastResearchTalentFinance: saved.lastResearchTalentFinance,
      guidanceFocus: saved.guidanceFocus ?? saved.runIntent,
      speed: 0,
      checkinOpen: false,
      ending: saved.ending,
      dailySeries: saved.dailySeries?.slice(-DAILY_SERIES_CAP) ?? [],
      marketSeries: _restoreMarketSeries(saved.marketSeries),
      labEvents: saved.labEvents?.slice(-LAB_EVENT_CAP) ?? [],
      notices,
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
  | 'lastUserEconomy'
  | 'lastDataEconomy'
  | 'lastResearchTalentFinance'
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
    lastUserEconomy: store.lastUserEconomy,
    lastDataEconomy: store.lastDataEconomy,
    lastResearchTalentFinance: store.lastResearchTalentFinance,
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

function _slotIndexPayload(slots: SaveSlotMeta[]): string {
  const reserved = slots.filter((slot) => RESERVED_SLOT_IDS.has(slot.id));
  const manual = slots
    .filter((slot) => !RESERVED_SLOT_IDS.has(slot.id))
    .slice(0, SLOT_CAP);
  return JSON.stringify([...reserved, ...manual]);
}

function _writeVerifiedStorage(key: string, value: string): void {
  localStorage.setItem(key, value);
  if (localStorage.getItem(key) !== value) {
    throw new Error(`storage did not retain ${key}`);
  }
}

function _persistSlots(slots: SaveSlotMeta[]): void {
  try {
    _writeVerifiedStorage(SLOT_INDEX_KEY, _slotIndexPayload(slots));
  } catch {
    // Slot index persistence is best-effort.
  }
}

function _restoreStorageValue(key: string, previous: string | null): void {
  try {
    if (previous === null) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, previous);
    }
  } catch {
    // The original value is already the best recovery point available.
  }
}

/** Persist the snapshot and its index as one visible slot transaction. */
function _persistVisibleSlot(
  meta: SaveSlotMeta,
  store: PersistedGame,
  slots: SaveSlotMeta[],
): boolean {
  const snapshotKey = _slotKey(meta.id);
  let previousSnapshot: string | null | undefined;
  let previousIndex: string | null | undefined;
  try {
    previousSnapshot = localStorage.getItem(snapshotKey);
    previousIndex = localStorage.getItem(SLOT_INDEX_KEY);
    _writeVerifiedStorage(
      snapshotKey,
      _serializedSave(store, meta.savedAt),
    );
    _writeVerifiedStorage(SLOT_INDEX_KEY, _slotIndexPayload(slots));
    return true;
  } catch {
    if (previousSnapshot !== undefined) {
      _restoreStorageValue(snapshotKey, previousSnapshot);
    }
    if (previousIndex !== undefined) {
      _restoreStorageValue(SLOT_INDEX_KEY, previousIndex);
    }
    return false;
  }
}

function _upsertSlot(slots: SaveSlotMeta[], meta: SaveSlotMeta): SaveSlotMeta[] {
  return [meta, ...slots.filter((slot) => slot.id !== meta.id)];
}

function _manualSlotCount(slots: SaveSlotMeta[]): number {
  return slots.filter((slot) => !RESERVED_SLOT_IDS.has(slot.id)).length;
}

function _removeVerifiedStorage(key: string): void {
  localStorage.removeItem(key);
  if (localStorage.getItem(key) !== null) {
    throw new Error(`storage did not remove ${key}`);
  }
}

function _isStorageQuotaError(error: unknown): boolean {
  if (!(error instanceof DOMException)) return false;
  return (
    error.name === 'QuotaExceededError' ||
    error.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    error.code === 22 ||
    error.code === 1014
  );
}

interface AutosaveStorageAttempt {
  readonly saved: boolean;
  readonly quotaExceeded: boolean;
  readonly baselineRestored: boolean;
}

/**
 * Restore the exact pre-write autosave boundary. Slot keys are cleared first,
 * so the known-good values can fit even when a larger attempted replacement
 * exhausted the quota.
 */
function _restoreAutosaveStorage(
  slotKeys: readonly string[],
  transactionKeys: readonly string[],
  previous: ReadonlyMap<string, string | null>,
): boolean {
  try {
    if (
      transactionKeys.every(
        (key) => localStorage.getItem(key) === (previous.get(key) ?? null),
      )
    ) {
      return true;
    }
  } catch {
    // A readback failure must not escape the tick. Rebuild the captured
    // boundary below, then verify it once more.
  }
  for (const key of slotKeys) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Verify the complete boundary below.
    }
  }
  for (const key of transactionKeys) {
    _restoreStorageValue(key, previous.get(key) ?? null);
  }
  try {
    return transactionKeys.every(
      (key) => localStorage.getItem(key) === (previous.get(key) ?? null),
    );
  } catch {
    return false;
  }
}

/**
 * Write one complete autosave/index boundary. The compact newest point lands
 * first, before older copies are added or removed. Manual slots, quicksave,
 * and the primary current save are never candidates.
 */
function _tryAutosaveStorage(
  slotKeys: readonly string[],
  transactionKeys: readonly string[],
  previous: ReadonlyMap<string, string | null>,
  desired: readonly (string | null)[],
  slots: SaveSlotMeta[],
): AutosaveStorageAttempt {
  try {
    for (let index = 0; index < slotKeys.length; index += 1) {
      const value = desired[index] ?? null;
      if (value === null) {
        _removeVerifiedStorage(slotKeys[index]);
      } else {
        _writeVerifiedStorage(slotKeys[index], value);
      }
    }
    _writeVerifiedStorage(SLOT_INDEX_KEY, _slotIndexPayload(slots));
    return {
      saved: true,
      quotaExceeded: false,
      baselineRestored: true,
    };
  } catch (error) {
    return {
      saved: false,
      quotaExceeded: _isStorageQuotaError(error),
      baselineRestored: _restoreAutosaveStorage(
        slotKeys,
        transactionKeys,
        previous,
      ),
    };
  }
}

function _writeQuarterAutosave(
  store: PersistedGame,
  slots: SaveSlotMeta[],
): {
  readonly slots: SaveSlotMeta[];
  readonly saved: boolean;
  readonly historyReduced: boolean;
} {
  const savedAt = new Date().toISOString();
  const newestMeta: SaveSlotMeta = {
    id: AUTO_SAVE_IDS[0],
    name: `Auto · Q${store.state.quarter}`,
    savedAt,
    quarter: store.state.quarter,
    cash: store.state.company.cash,
  };
  const slotKeys = AUTO_SAVE_IDS.map(_slotKey);
  const transactionKeys = [...slotKeys, SLOT_INDEX_KEY];
  const previous = new Map<string, string | null>();

  try {
    for (const key of transactionKeys) {
      previous.set(key, localStorage.getItem(key));
    }
  } catch {
    return { slots, saved: false, historyReduced: false };
  }

  let newestRaw: string;
  try {
    newestRaw = encodeSaveStorage(_serializedSave(store, savedAt));
  } catch {
    return { slots, saved: false, historyReduced: false };
  }
  const metaById = new Map(slots.map((slot) => [slot.id, slot]));
  const recoveryPoints: Array<{
    readonly meta: SaveSlotMeta;
    readonly raw: string;
  }> = [
    {
      meta: newestMeta,
      raw: newestRaw,
    },
  ];
  for (let index = 1; index < AUTO_SAVE_IDS.length; index += 1) {
    const sourceId = AUTO_SAVE_IDS[index - 1];
    const sourceMeta = metaById.get(sourceId);
    const sourceRaw = previous.get(slotKeys[index - 1]);
    if (sourceMeta && sourceRaw) {
      recoveryPoints.push({
        meta: { ...sourceMeta, id: AUTO_SAVE_IDS[index] },
        raw: sourceRaw,
      });
    }
  }
  const nonAutos = slots.filter(
    (slot) =>
      !AUTO_SAVE_IDS.includes(
        slot.id as (typeof AUTO_SAVE_IDS)[number],
      ),
  );

  for (
    let retainedCount = recoveryPoints.length;
    retainedCount >= 1;
    retainedCount -= 1
  ) {
    const retained = recoveryPoints.slice(0, retainedCount);
    const nextSlots = [...retained.map((point) => point.meta), ...nonAutos];
    const attempt = _tryAutosaveStorage(
      slotKeys,
      transactionKeys,
      previous,
      retained.map((point) => point.raw),
      nextSlots,
    );
    if (attempt.saved) {
      return {
        slots: nextSlots,
        saved: true,
        historyReduced: retainedCount < recoveryPoints.length,
      };
    }
    if (!attempt.quotaExceeded || !attempt.baselineRestored) break;
  }
  return { slots, saved: false, historyReduced: false };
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
  const modelLabEvents = batch.results.flatMap((day) =>
    day.modelLabEvents.map(mapModelLabEventToTelemetry),
  );
  telemetrySession.modelLabEvents.push(...modelLabEvents);
  const modelPerceptionUpdates = batch.results.flatMap((day) =>
    day.modelPerceptionUpdates
      .filter((update) => !isNoOpModelPerceptionUpdate(update))
      .map(mapModelPerceptionUpdateToTelemetry),
  );
  telemetrySession.modelPerceptionUpdates.push(...modelPerceptionUpdates);
  const hasResearchTalentFinanceTelemetry =
    _appendResearchTalentFinanceTelemetry(
      batch.results.flatMap(
        (day) => day.researchTalentFinance ?? [],
      ),
    );
  const userTelemetry = batch.results.flatMap((day) => {
    const mapped = day.userEconomy
      ? [mapUserEconomyDayToTelemetry(day.userEconomy)]
      : [];
    return mapped;
  });
  appendNormalizedUserDataTelemetry(
    telemetrySession,
    {
      cohortDailyStates: userTelemetry.flatMap(
        (streams) => streams.cohortDailyStates,
      ),
      userFlows: userTelemetry.flatMap((streams) => streams.userFlows),
    },
    telemetrySession.recoveryBaseCursor,
  );
  const dataTelemetry = batch.results.flatMap((day) =>
    day.dataEconomy ? [mapDataEconomyDayToTelemetry(day.dataEconomy)] : [],
  );
  appendNormalizedUserDataTelemetry(
    telemetrySession,
    {
      dataPolicyOutcomes: dataTelemetry.flatMap(
        (streams) => streams.dataPolicyOutcomes,
      ),
      corpusSliceStates: dataTelemetry.flatMap(
        (streams) => streams.corpusSliceStates,
      ),
      syntheticSettlements: dataTelemetry.flatMap(
        (streams) => streams.syntheticSettlements,
      ),
    },
    telemetrySession.recoveryBaseCursor,
  );
  const hasUserDataTelemetry =
    userTelemetry.some(
      (streams) =>
        streams.cohortDailyStates.length > 0 || streams.userFlows.length > 0,
    ) ||
    dataTelemetry.some(
      (streams) =>
        streams.dataPolicyOutcomes.length > 0 ||
        streams.corpusSliceStates.length > 0 ||
        streams.syntheticSettlements.length > 0,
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
    lastUserEconomy: result.userEconomy,
    lastDataEconomy: result.dataEconomy,
    lastResearchTalentFinance: latestPlayerResearchSettlement(
      store.lastResearchTalentFinance,
      batch.results.flatMap((day) => day.researchTalentFinance ?? []),
    ),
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
  }
  if (
    result.quarterReport ||
    ending ||
    modelLabEvents.length > 0 ||
    modelPerceptionUpdates.length > 0 ||
    hasUserDataTelemetry ||
    hasResearchTalentFinanceTelemetry
  ) {
    _persistTelemetry(
      nextReports,
      ending,
      terminalState,
      !result.quarterReport && !ending,
    );
    _syncTelemetry(nextReports, ending, terminalState);
  }
  if (result.quarterReport || ending) {
    if (result.quarterReport) {
      const autosave = _writeQuarterAutosave(next, store.slots);
      if (autosave.saved) {
        if (autosave.historyReduced) {
          const notices = [
            ...next.notices,
            AUTO_SAVE_HISTORY_REDUCED_MESSAGE,
          ].slice(-NOTICE_CAP);
          useGame.setState({ slots: autosave.slots, notices });
          _persist({ ...next, notices });
        } else {
          useGame.setState({ slots: autosave.slots });
        }
      } else {
        const notices = [
          ...next.notices,
          AUTO_SAVE_FAILURE_MESSAGE,
        ].slice(-NOTICE_CAP);
        useGame.setState({ notices });
        _persist({ ...next, notices });
      }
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
    telemetrySession.modelLabEvents.push(
      ...result.modelLabEvents.map(mapModelLabEventToTelemetry),
    );
    const hasResearchTalentFinanceTelemetry =
      _appendResearchTalentFinanceTelemetry(
        result.researchTalentFinance ?? [],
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
    const lastResearchTalentFinance = latestPlayerResearchSettlement(
      get().lastResearchTalentFinance,
      result.researchTalentFinance ?? [],
    );
    set({
      state: result.state,
      notices,
      labEvents,
      lastReceipt: receipt ?? get().lastReceipt,
      attention,
      lastResearchTalentFinance,
    });
    _persist({
      ...get(),
      state: result.state,
      notices,
      labEvents,
      attention,
    });
    if (action.type === 'setTrainingAllocation') {
      _scheduleTelemetryPersistence(get().reports);
    } else {
      _persistTelemetry(get().reports);
    }
    if (
      result.modelLabEvents.length > 0 ||
      hasResearchTalentFinanceTelemetry
    ) {
      _syncTelemetry(get().reports);
    }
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

  exportTelemetry: async () => {
    const store = get();
    const full = buildTelemetryDelta(
      _telemetryInput(store.reports),
      _emptyTelemetryCursor(),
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
    const envelope = createTelemetryEnvelope({
      ...full.payload,
      ...(telemetrySession.recoveryBaseCursor
        ? { recoveryBaseCursor: telemetrySession.recoveryBaseCursor }
        : {}),
    });
    return JSON.stringify(await exportCompleteTelemetryEnvelope(envelope));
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
      const storage = _telemetryStorage();
      const recovery = storage.getItem(TELEMETRY_KEY);
      storage.setItem(
        PREV_TELEMETRY_KEY,
        recovery ??
          _storedTelemetry(
            _telemetryRecoveryEnvelope(get().state, get().reports),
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
    if (!_persistVisibleSlot(meta, store, slots)) {
      const notices = _notice(store, SAVE_SLOT_FAILURE_MESSAGE);
      set({ notices });
      _persist({ ...store, notices });
      return;
    }
    set({ slots });
  },

  quickSave: () => {
    const store = get();
    const meta: SaveSlotMeta = {
      id: QUICK_SAVE_ID,
      name: `Quicksave · Q${store.state.quarter}`,
      savedAt: new Date().toISOString(),
      quarter: store.state.quarter,
      cash: store.state.company.cash,
    };
    const slots = _upsertSlot(store.slots, meta);
    if (!_persistVisibleSlot(meta, store, slots)) {
      const notices = _notice(store, SAVE_SLOT_FAILURE_MESSAGE);
      set({ notices });
      _persist({ ...store, notices });
      return;
    }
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
      const envelope = migrateSave(decodeSaveStorage(raw));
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
      lastUserEconomy: presentation.lastUserEconomy,
      lastDataEconomy: presentation.lastDataEconomy,
      lastResearchTalentFinance: presentation.lastResearchTalentFinance,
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
    const previousStore = get();
    const parentRunId = telemetrySession.runId;
    const localRecoveryDay = _latestTelemetryDay(telemetrySession);
    const syncedTelemetryDay = _loadTelemetryCheckpointLatestDay(parentRunId);
    const archivedRaw = _telemetryStorage().getItem(TELEMETRY_KEY);
    const archived = _telemetryRecoveryEnvelope(
      previousStore.state,
      previousStore.reports,
      previousStore.ending,
      previousStore.ending
        ? _terminalState(
            previousStore.state,
            previousStore.lastDay,
            previousStore.reports.at(-1),
            previousStore.ending,
          )
        : undefined,
    );
    telemetrySession = _replaceStoredTelemetry(loaded.state, archived, {
      ...(archivedRaw === null ? {} : { archivedRaw }),
      continuation: {
        parentRunId,
        localRecoveryDay,
        syncedTelemetryDay,
        restoredSaveDay: currentDay(loaded.state),
      },
    });
    telemetryCursor = _emptyTelemetryCursor();
    telemetryPersistedDay = 0;
    telemetrySyncQueue = Promise.resolve();
    // The continuation event is local recovery evidence. It has not been
    // accepted by the sink yet, so the fresh run must not publish its day as a
    // remote checkpoint. This also prevents an old in-flight response from
    // making the replacement run look acknowledged.
    _persistTelemetryCheckpoint(0);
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
telemetryPersistedDay = _latestTelemetryDay(telemetrySession);
telemetryCursor = _loadTelemetryCheckpoint(telemetrySession);

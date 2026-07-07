import { create } from 'zustand';
import { GAME_LENGTH_QUARTERS } from '../engine/constants';
import { evaluateEnding } from '../engine/endings';
import { applyActions, runDay } from '../engine/simulation';
import { createInitialState } from '../engine/state';
import type {
  DayStats,
  EndingEvaluation,
  GameEvent,
  GameState,
  PlayerAction,
  QuarterReport,
} from '../engine/types';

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
  days: Array<{
    day: number;
    cash: number;
    revenueToday: number;
    costToday: number;
    netToday: number;
    degradation: number;
    gpusServing: number;
    freeGpus: number;
    reservedGpus: number;
    rentedGpus: number;
    hype: number;
    trust: number;
    marketShare: number;
    tam: number;
  }>;
  actions: Array<{ day: number; action: PlayerAction; warnings: string[] }>;
  events: FeedItem[];
  reports: QuarterReport[];
}

export interface GameStore {
  state: GameState;
  reports: QuarterReport[];
  history: HistoryPoint[];
  lastDay?: DayStats;
  dailySeries: DayStats[];
  speed: 0 | 1 | 2 | 4;
  checkinOpen: boolean;
  ending?: EndingEvaluation;
  /** Rolling player-facing notices (action warnings), newest last, cap 20. */
  notices: string[];
  feed: FeedItem[];
  attention?: FeedItem;
  slots: SaveSlotMeta[];
  /** Apply an action INSTANTLY via engine applyActions; returns its warnings. */
  act: (action: PlayerAction) => string[];
  dismissNotice: (index: number) => void;
  clearAttention: () => void;
  clearFeed: () => void;
  exportTelemetry: () => string;
  pause: () => void;
  resume: () => void;
  setSpeed: (s: 0 | 1 | 2 | 4) => void;
  setCheckinOpen: (open: boolean) => void;
  newGame: () => void;
  saveSlot: (name: string) => void;
  loadSlot: (id: string) => void;
  deleteSlot: (id: string) => void;
}

const SAVE_KEY = 'agi-tycoon-save-v3';
const SLOT_INDEX_KEY = 'agi-tycoon-slots-v1';
const SLOT_KEY_PREFIX = 'agi-tycoon-slot-';
const TELEMETRY_KEY = 'agi-tycoon-telemetry-v1';
const PREV_TELEMETRY_KEY = 'agi-tycoon-telemetry-v1-prev';
const DAILY_SERIES_CAP = 180;
const NOTICE_CAP = 20;
const FEED_CAP = 30;
const SLOT_CAP = 8;
const SPEED_MS: Record<Exclude<GameStore['speed'], 0>, number> = {
  1: 300,
  2: 150,
  4: 75,
};

let tickInterval: ReturnType<typeof setInterval> | undefined;
let rememberedSpeed: Exclude<GameStore['speed'], 0> = 1;
let telemetrySession: TelemetrySession;

function _createTelemetrySession(state: GameState): TelemetrySession {
  return {
    runId: crypto.randomUUID(),
    startedAt: new Date().toISOString(),
    seed: state.seed,
    days: [],
    actions: [],
    events: [],
    reports: [],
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
  };
}

function _persistTelemetry(reports: QuarterReport[]): void {
  try {
    localStorage.setItem(TELEMETRY_KEY, JSON.stringify({ ...telemetrySession, reports }));
  } catch {
    // Telemetry persistence is best-effort; export still works from memory.
  }
}

function _syncTelemetry(reports: QuarterReport[], ending?: EndingEvaluation): void {
  void fetch('/__telemetry', {
    method: 'POST',
    body: JSON.stringify({ ...telemetrySession, reports, ending }),
    headers: { 'content-type': 'application/json' },
    keepalive: true,
  }).catch(() => {});
}

function _loadTelemetry(state: GameState): TelemetrySession {
  try {
    const raw = localStorage.getItem(TELEMETRY_KEY);
    if (!raw) return _createTelemetrySession(state);
    const saved = JSON.parse(raw) as Partial<TelemetrySession>;
    if (saved.seed !== state.seed || !Array.isArray(saved.days) || !Array.isArray(saved.actions)) {
      return _createTelemetrySession(state);
    }
    return {
      runId: saved.runId ?? crypto.randomUUID(),
      startedAt: saved.startedAt ?? new Date().toISOString(),
      seed: state.seed,
      days: saved.days ?? [],
      actions: saved.actions ?? [],
      events: saved.events ?? [],
      reports: saved.reports ?? [],
    };
  } catch {
    return _createTelemetrySession(state);
  }
}

function _historyPoint(state: GameState, report: QuarterReport): HistoryPoint {
  const cash = report.traces.find((trace) => trace.metric === 'cash');
  const revenue =
    cash?.contributions
      .filter((contribution) => contribution.source.startsWith('serving:') || contribution.source === 'funding')
      .reduce((total, contribution) => total + contribution.amount, 0) ?? 0;
  const burn =
    cash?.contributions
      .filter((contribution) => contribution.amount < 0)
      .reduce((total, contribution) => total - contribution.amount, 0) ?? 0;

  return {
    quarter: report.quarter,
    cash: state.company.cash,
    revenue,
    burn,
    trust: state.company.trust,
    hype: state.company.hype,
    ecosystem: state.company.ecosystem,
    valuation: state.company.valuation,
    benchmarkRank: report.benchmarkRank,
    pricePerfRank: report.pricePerfRank,
  };
}

function _freshGame(): Pick<
  GameStore,
  | 'state'
  | 'reports'
  | 'history'
  | 'lastDay'
  | 'dailySeries'
  | 'speed'
  | 'checkinOpen'
  | 'ending'
  | 'notices'
  | 'feed'
  | 'attention'
> {
  rememberedSpeed = 1;
  const state = createInitialState(Date.now() % 100_000);
  telemetrySession = _createTelemetrySession(state);
  return {
    state,
    reports: [],
    history: [],
    lastDay: undefined,
    dailySeries: [],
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
    const saved = JSON.parse(raw) as Partial<ReturnType<typeof _freshGame>>;
    if (!saved.state?.gpuMarket) return fresh;
    _migrateSave(saved.state);
    return {
      ...fresh,
      ...saved,
      speed: 0,
      checkinOpen: false,
      ending: saved.ending,
      dailySeries: saved.dailySeries?.slice(-DAILY_SERIES_CAP) ?? [],
      notices: saved.notices?.slice(-NOTICE_CAP) ?? [],
      feed: saved.feed?.slice(-FEED_CAP) ?? [],
      attention: saved.attention,
    };
  } catch {
    return fresh;
  }
}

type PersistedGame = Pick<
  GameStore,
  'state' | 'reports' | 'history' | 'lastDay' | 'dailySeries' | 'ending' | 'notices' | 'feed' | 'attention'
>;

function _snapshotPayload(store: PersistedGame): PersistedGame {
  return {
    state: store.state,
    reports: store.reports,
    history: store.history,
    lastDay: store.lastDay,
    dailySeries: store.dailySeries.slice(-DAILY_SERIES_CAP),
    ending: store.ending,
    notices: store.notices.slice(-NOTICE_CAP),
    feed: store.feed.slice(-FEED_CAP),
    attention: store.attention,
  };
}

function _persist(store: Pick<
    GameStore,
    'state' | 'reports' | 'history' | 'lastDay' | 'dailySeries' | 'ending' | 'notices' | 'feed' | 'attention'
  >) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(_snapshotPayload(store)));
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
      .slice(0, SLOT_CAP);
  } catch {
    return [];
  }
}

function _persistSlots(slots: SaveSlotMeta[]): void {
  try {
    localStorage.setItem(SLOT_INDEX_KEY, JSON.stringify(slots.slice(0, SLOT_CAP)));
  } catch {
    // Slot index persistence is best-effort.
  }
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
function _migrateSave(state: GameState): void {
  state.company.rentedGpus = state.company.rentedGpus ?? 0;
  state.company.sentiment = state.company.sentiment ?? 50;
  state.company.momentum = state.company.momentum ?? 0;
  state.dataSources = state.dataSources ?? [];
  state.pendingGpuDeliveries = state.pendingGpuDeliveries ?? [];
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
  for (const rival of state.rivals) {
    rival.momentum = rival.momentum ?? 0;
  }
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
  tickInterval = setInterval(() => _tick(get), SPEED_MS[speed]);
}

function _tick(get: () => GameStore): void {
  const store = get();
  if (store.speed === 0 || store.ending) {
    _rescheduleTickLoop(get);
    return;
  }

  const result = runDay(store.state, []);
  const feedItems = result.events.map((event) => ({ day: result.dayStats.day, ...event }));
  const attention = feedItems.find((event) => event.kind === 'modelReady');
  telemetrySession.days.push(_dayTelemetry(result.dayStats));
  telemetrySession.events.push(...feedItems);
  const dailySeries = [...store.dailySeries, result.dayStats].slice(-DAILY_SERIES_CAP);
  const feed = [...store.feed, ...feedItems].slice(-FEED_CAP);
  const nextReports = result.quarterReport ? [...store.reports, result.quarterReport] : store.reports;
  const nextHistory = result.quarterReport
    ? [...store.history, _historyPoint(result.state, result.quarterReport)]
    : store.history;
  const gameOver = result.state.company.cash < 0 || result.state.quarter > GAME_LENGTH_QUARTERS;
  const ending = gameOver ? evaluateEnding(result.state) : undefined;
  if (attention) rememberedSpeed = store.speed;
  const nextSpeed: GameStore['speed'] = attention || result.quarterReport || ending ? 0 : store.speed;
  const next = {
    state: result.state,
    reports: nextReports,
    history: nextHistory,
    lastDay: result.dayStats,
    dailySeries,
    checkinOpen: result.quarterReport ? true : store.checkinOpen,
    ending,
    speed: nextSpeed,
    notices: store.notices,
    feed,
    attention: attention ?? store.attention,
  };

  useGame.setState(next);

  if (result.quarterReport || ending) {
    _persist(next);
    _persistTelemetry(nextReports);
    _syncTelemetry(nextReports, ending);
  }

  if (nextSpeed !== store.speed || ending) {
    _rescheduleTickLoop(get);
  }
}

export const useGame = create<GameStore>((set, get) => ({
  ..._load(),
  slots: _loadSlots(),

  act: (action) => {
    const actionDay = (get().state.quarter - 1) * 90 + get().state.dayOfQuarter;
    const result = applyActions(get().state, [action]);
    const notices = [...get().notices, ...result.warnings].slice(-NOTICE_CAP);
    telemetrySession.actions.push({ day: actionDay, action, warnings: result.warnings });
    set({ state: result.state, notices });
    _persist({ ...get(), state: result.state, notices });
    _persistTelemetry(get().reports);
    return result.warnings;
  },

  dismissNotice: (index) => {
    const notices = get().notices.filter((_, itemIndex) => itemIndex !== index);
    set({ notices });
    _persist({ ...get(), notices });
  },

  clearAttention: () => {
    set({ attention: undefined });
  },

  clearFeed: () => {
    set({ feed: [] });
  },

  exportTelemetry: () => JSON.stringify({ ...telemetrySession, reports: get().reports }),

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

  newGame: () => {
    try {
      localStorage.setItem(PREV_TELEMETRY_KEY, JSON.stringify({ ...telemetrySession, reports: get().reports }));
    } catch {
      // Telemetry archival is best-effort.
    }
    const fresh = _freshGame();
    set(fresh);
    _stopTickLoop();
    _persist(fresh);
    _persistTelemetry(fresh.reports);
  },

  saveSlot: (name) => {
    const store = get();
    if (store.slots.length >= SLOT_CAP) {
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
    const slots = [meta, ...store.slots].slice(0, SLOT_CAP);
    try {
      localStorage.setItem(_slotKey(id), JSON.stringify(_snapshotPayload(store)));
    } catch {
      // Slot snapshot persistence is best-effort.
    }
    _persistSlots(slots);
    set({ slots });
  },

  loadSlot: (id) => {
    set({ speed: 0 });
    _stopTickLoop();
    let saved: Partial<PersistedGame> | undefined;
    try {
      const raw = localStorage.getItem(_slotKey(id));
      saved = raw ? (JSON.parse(raw) as Partial<PersistedGame>) : undefined;
    } catch {
      saved = undefined;
    }
    if (!saved?.state?.gpuMarket) {
      const notices = _notice(get(), 'Save slot could not be loaded.');
      set({ notices });
      _persist({ ...get(), notices });
      return;
    }
    const loaded: PersistedGame & Pick<GameStore, 'speed' | 'checkinOpen'> = {
      state: saved.state,
      reports: saved.reports ?? [],
      history: saved.history ?? [],
      lastDay: saved.lastDay,
      dailySeries: saved.dailySeries?.slice(-DAILY_SERIES_CAP) ?? [],
      ending: saved.ending,
      notices: saved.notices?.slice(-NOTICE_CAP) ?? [],
      feed: [],
      attention: undefined,
      speed: 0,
      checkinOpen: false,
    };
    rememberedSpeed = 1;
    telemetrySession = _createTelemetrySession(loaded.state);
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

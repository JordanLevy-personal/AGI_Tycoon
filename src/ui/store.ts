import { create } from 'zustand';
import { GAME_LENGTH_QUARTERS } from '../engine/constants';
import { evaluateEnding } from '../engine/endings';
import { runDay } from '../engine/simulation';
import { createInitialState } from '../engine/state';
import type {
  DayStats,
  EndingEvaluation,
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

export interface GameStore {
  state: GameState;
  reports: QuarterReport[];
  history: HistoryPoint[];
  lastDay?: DayStats;
  dailySeries: DayStats[];
  speed: 0 | 1 | 2 | 4;
  pendingActions: PlayerAction[];
  checkinOpen: boolean;
  ending?: EndingEvaluation;
  queueAction: (a: PlayerAction) => void;
  unqueueAction: (index: number) => void;
  pause: () => void;
  resume: () => void;
  setSpeed: (s: 0 | 1 | 2 | 4) => void;
  setCheckinOpen: (open: boolean) => void;
  newGame: () => void;
}

const SAVE_KEY = 'agi-tycoon-save-v2';
const DAILY_SERIES_CAP = 180;
const SPEED_MS: Record<Exclude<GameStore['speed'], 0>, number> = {
  1: 300,
  2: 150,
  4: 75,
};

let tickInterval: ReturnType<typeof setInterval> | undefined;
let rememberedSpeed: Exclude<GameStore['speed'], 0> = 1;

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
  | 'pendingActions'
  | 'checkinOpen'
  | 'ending'
> {
  rememberedSpeed = 1;
  return {
    state: createInitialState(Date.now() % 100_000),
    reports: [],
    history: [],
    lastDay: undefined,
    dailySeries: [],
    speed: 0,
    pendingActions: [],
    checkinOpen: false,
    ending: undefined,
  };
}

function _load(): ReturnType<typeof _freshGame> {
  const fresh = _freshGame();
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return fresh;
    const saved = JSON.parse(raw) as Partial<ReturnType<typeof _freshGame>>;
    return {
      ...fresh,
      ...saved,
      speed: 0,
      pendingActions: [],
      checkinOpen: false,
      ending: saved.ending,
      dailySeries: saved.dailySeries?.slice(-DAILY_SERIES_CAP) ?? [],
    };
  } catch {
    return fresh;
  }
}

function _persist(store: Pick<GameStore, 'state' | 'reports' | 'history' | 'lastDay' | 'dailySeries' | 'ending'>) {
  try {
    localStorage.setItem(
      SAVE_KEY,
      JSON.stringify({
        state: store.state,
        reports: store.reports,
        history: store.history,
        lastDay: store.lastDay,
        dailySeries: store.dailySeries.slice(-DAILY_SERIES_CAP),
        ending: store.ending,
      }),
    );
  } catch {
    // Saving is best-effort; the game continues in memory.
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

  const result = runDay(store.state, store.pendingActions);
  const dailySeries = [...store.dailySeries, result.dayStats].slice(-DAILY_SERIES_CAP);
  const nextReports = result.quarterReport ? [...store.reports, result.quarterReport] : store.reports;
  const nextHistory = result.quarterReport
    ? [...store.history, _historyPoint(result.state, result.quarterReport)]
    : store.history;
  const gameOver = result.state.company.cash < 0 || result.state.quarter > GAME_LENGTH_QUARTERS;
  const ending = gameOver ? evaluateEnding(result.state) : undefined;
  const nextSpeed: GameStore['speed'] = result.quarterReport || ending ? 0 : store.speed;
  const next = {
    state: result.state,
    reports: nextReports,
    history: nextHistory,
    lastDay: result.dayStats,
    dailySeries,
    pendingActions: [],
    checkinOpen: result.quarterReport ? true : store.checkinOpen,
    ending,
    speed: nextSpeed,
  };

  useGame.setState(next);

  if (result.quarterReport || ending) {
    _persist(next);
  }

  if (nextSpeed !== store.speed || ending) {
    _rescheduleTickLoop(get);
  }
}

export const useGame = create<GameStore>((set, get) => ({
  ..._load(),

  queueAction: (action) => set({ pendingActions: [...get().pendingActions, action] }),

  unqueueAction: (index) =>
    set({ pendingActions: get().pendingActions.filter((_, itemIndex) => itemIndex !== index) }),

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
    const fresh = _freshGame();
    set(fresh);
    _stopTickLoop();
    _persist(fresh);
  },
}));

/** Compatibility helper for untouched v1 tabs while they migrate to v2 GPU fields. */
export function committedCompute(
  state: GameState,
  pending: PlayerAction[],
): {
  serving: number;
  training: number;
  research: number;
  queued: number;
  capacity: number;
} {
  const training = state.trainingRuns.reduce((total, run) => total + Math.max(0, run.reservedGpus), 0);
  const research = state.research.budgetPerQuarter > 0 ? 1 : 0;
  let queued = 0;
  let capacity = state.company.gpus;

  for (const action of pending) {
    if (action.type === 'startPretrain' || action.type === 'startPosttrain') {
      queued += Math.max(0, action.reservedGpus);
    } else if (action.type === 'buyGpus') {
      capacity += Math.max(0, action.count);
    }
  }

  return {
    serving: Math.max(0, state.company.gpus - training),
    training,
    research,
    queued,
    capacity,
  };
}

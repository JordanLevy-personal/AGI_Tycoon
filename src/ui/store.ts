import { create } from 'zustand';
import { GAME_LENGTH_QUARTERS } from '../engine/constants';
import { evaluateEnding } from '../engine/endings';
import { applyActions, runDay } from '../engine/simulation';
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
  checkinOpen: boolean;
  ending?: EndingEvaluation;
  /** Rolling player-facing notices (action warnings), newest last, cap 20. */
  notices: string[];
  /** Apply an action INSTANTLY via engine applyActions; returns its warnings. */
  act: (action: PlayerAction) => string[];
  dismissNotice: (index: number) => void;
  pause: () => void;
  resume: () => void;
  setSpeed: (s: 0 | 1 | 2 | 4) => void;
  setCheckinOpen: (open: boolean) => void;
  newGame: () => void;
}

const SAVE_KEY = 'agi-tycoon-save-v3';
const DAILY_SERIES_CAP = 180;
const NOTICE_CAP = 20;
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
  | 'checkinOpen'
  | 'ending'
  | 'notices'
> {
  rememberedSpeed = 1;
  return {
    state: createInitialState(Date.now() % 100_000),
    reports: [],
    history: [],
    lastDay: undefined,
    dailySeries: [],
    speed: 0,
    checkinOpen: false,
    ending: undefined,
    notices: [],
  };
}

function _load(): ReturnType<typeof _freshGame> {
  const fresh = _freshGame();
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return fresh;
    const saved = JSON.parse(raw) as Partial<ReturnType<typeof _freshGame>>;
    if (!saved.state?.gpuMarket) return fresh;
    return {
      ...fresh,
      ...saved,
      speed: 0,
      checkinOpen: false,
      ending: saved.ending,
      dailySeries: saved.dailySeries?.slice(-DAILY_SERIES_CAP) ?? [],
      notices: saved.notices?.slice(-NOTICE_CAP) ?? [],
    };
  } catch {
    return fresh;
  }
}

function _persist(store: Pick<GameStore, 'state' | 'reports' | 'history' | 'lastDay' | 'dailySeries' | 'ending' | 'notices'>) {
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
        notices: store.notices.slice(-NOTICE_CAP),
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

  const result = runDay(store.state, []);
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
    checkinOpen: result.quarterReport ? true : store.checkinOpen,
    ending,
    speed: nextSpeed,
    notices: store.notices,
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

  act: (action) => {
    const result = applyActions(get().state, [action]);
    const notices = [...get().notices, ...result.warnings].slice(-NOTICE_CAP);
    set({ state: result.state, notices });
    _persist({ ...get(), state: result.state, notices });
    return result.warnings;
  },

  dismissNotice: (index) => {
    const notices = get().notices.filter((_, itemIndex) => itemIndex !== index);
    set({ notices });
    _persist({ ...get(), notices });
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

  newGame: () => {
    const fresh = _freshGame();
    set(fresh);
    _stopTickLoop();
    _persist(fresh);
  },
}));

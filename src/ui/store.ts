import { create } from 'zustand';
import { GAME_LENGTH_QUARTERS } from '../engine/constants';
import { evaluateEnding } from '../engine/endings';
import { runQuarter } from '../engine/simulation';
import { createInitialState } from '../engine/state';
import type {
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

interface GameStore {
  state: GameState;
  reports: QuarterReport[];
  history: HistoryPoint[];
  pendingActions: PlayerAction[];
  /** Drawer with the latest quarterly report. */
  reportOpen: boolean;
  ending?: EndingEvaluation;

  queueAction: (action: PlayerAction) => void;
  unqueueAction: (index: number) => void;
  advanceQuarter: () => void;
  setReportOpen: (open: boolean) => void;
  newGame: () => void;
}

const SAVE_KEY = 'agi-tycoon-save-v1';

function _historyPoint(state: GameState, report: QuarterReport): HistoryPoint {
  const cash = report.traces.find((t) => t.metric === 'cash');
  const revenue =
    cash?.contributions
      .filter((c) => c.source.startsWith('serving:') || c.source === 'funding')
      .reduce((a, c) => a + c.amount, 0) ?? 0;
  const burn =
    cash?.contributions
      .filter((c) => c.amount < 0)
      .reduce((a, c) => a - c.amount, 0) ?? 0;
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

function _freshGame(): Pick<GameStore, 'state' | 'reports' | 'history' | 'pendingActions' | 'reportOpen' | 'ending'> {
  return {
    state: createInitialState(Date.now() % 100_000),
    reports: [],
    history: [],
    pendingActions: [],
    reportOpen: false,
    ending: undefined,
  };
}

function _load(): ReturnType<typeof _freshGame> {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return _freshGame();
    const saved = JSON.parse(raw);
    return { ..._freshGame(), ...saved, pendingActions: [], reportOpen: false };
  } catch {
    return _freshGame();
  }
}

function _persist(store: Pick<GameStore, 'state' | 'reports' | 'history' | 'ending'>) {
  try {
    localStorage.setItem(
      SAVE_KEY,
      JSON.stringify({
        state: store.state,
        reports: store.reports,
        history: store.history,
        ending: store.ending,
      }),
    );
  } catch {
    // Saving is best-effort; the game continues in memory.
  }
}

export const useGame = create<GameStore>((set, get) => ({
  ..._load(),

  queueAction: (action) => set({ pendingActions: [...get().pendingActions, action] }),

  unqueueAction: (index) =>
    set({ pendingActions: get().pendingActions.filter((_, i) => i !== index) }),

  advanceQuarter: () => {
    const { state, pendingActions, reports, history } = get();
    if (get().ending) return;
    const result = runQuarter(state, pendingActions);
    const nextReports = [...reports, result.report];
    const nextHistory = [...history, _historyPoint(result.state, result.report)];
    const gameOver =
      result.state.company.cash < 0 || result.state.quarter > GAME_LENGTH_QUARTERS;
    const next = {
      state: result.state,
      reports: nextReports,
      history: nextHistory,
      pendingActions: [],
      reportOpen: true,
      ending: gameOver ? evaluateEnding(result.state) : undefined,
    };
    set(next);
    _persist(next);
  },

  setReportOpen: (open) => set({ reportOpen: open }),

  newGame: () => {
    const fresh = _freshGame();
    set(fresh);
    _persist(fresh);
  },
}));

/** Compute committed vs. total capacity including queued (pending) actions. */
export function committedCompute(state: GameState, pending: PlayerAction[]): {
  serving: number;
  training: number;
  research: number;
  queued: number;
  capacity: number;
} {
  const serving = state.models
    .filter((m) => m.status === 'serving' || m.status === 'openWeights')
    .reduce((s, m) => s + m.allocatedCompute, 0);
  const training = state.trainingRuns.reduce((s, r) => s + r.computePerQuarter, 0);
  const research = state.research.computePerQuarter;
  let queued = 0;
  let capacity = state.company.computeCapacity;
  for (const a of pending) {
    if (a.type === 'startPretrain' || a.type === 'startPosttrain') queued += a.computePerQuarter;
    if (a.type === 'buyCompute') capacity += a.units;
  }
  return { serving, training, research, queued, capacity };
}

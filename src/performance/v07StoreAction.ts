import type { ActionReceipt } from '../engine/guidance/types.js';
import type { GameState } from '../engine/types.js';
import { useGame } from '../ui/store.js';
import type {
  PerformanceClock,
  V07LateActionResult,
  V07LateActionRunner,
  V07LatePresentation,
  V07MeasuredAction,
} from './v07Performance.js';

export interface V07StoreActionResult extends V07LateActionResult {
  readonly storeState: GameState;
  readonly lastReceipt?: ActionReceipt;
  readonly warnings: readonly string[];
}

function researchPrograms(state: Readonly<GameState>) {
  const programs = state.research.portfolio?.programs;
  if (!programs) {
    throw new Error('current v0.7 state is missing the research portfolio');
  }
  return programs;
}

function newProgramId(
  before: Readonly<GameState>,
  after: Readonly<GameState>,
  definitionId: string,
): string | undefined {
  const previousIds = new Set(researchPrograms(before).map(({ id }) => id));
  return researchPrograms(after).find(
    (program) =>
      program.definitionId === definitionId && !previousIds.has(program.id),
  )?.id;
}

/**
 * Measure the synchronous boundary used by the v0.7 Research controls. Store
 * persistence and local telemetry serialization are inside the clock. Promise-
 * based telemetry transport is outside it.
 */
export function measureV07StoreAction(
  state: GameState,
  action: V07MeasuredAction,
  clock: PerformanceClock,
  presentation: V07LatePresentation,
): V07StoreActionResult {
  // The complete daily history is assumed to be acknowledged remotely. Start
  // one exact-identity session, then hydrate the late state so the measured
  // local artifact is a small matched recovery tail rather than invented
  // telemetry attached to the module's Date.now-seeded opening state.
  useGame.getState().newGame({
    seed: state.seed,
    rulesetId: state.rulesetId,
    difficultyId: state.difficultyId,
    experimentalEvents: state.eventsEnabled,
    labName: state.company.name,
  });
  useGame.setState({
    state,
    reports: [...presentation.reports],
    history: [...presentation.history],
    lastDay: presentation.lastDay,
    lastUserEconomy: presentation.lastUserEconomy,
    lastDataEconomy: presentation.lastDataEconomy,
    lastResearchTalentFinance: presentation.lastResearchTalentFinance,
    preview: undefined,
    dailySeries: [...presentation.dailySeries],
    marketSeries: structuredClone(presentation.marketSeries),
    labEvents: [...presentation.labEvents],
    notices: [...presentation.notices],
    feed: [...presentation.feed],
    attention: undefined,
    speed: 0,
    checkinOpen: false,
    ending: undefined,
    lastReceipt: undefined,
  });
  const programCountBefore = researchPrograms(state).length;
  const started = clock.now();
  const warnings = useGame.getState().act(action);
  const durationMs = clock.now() - started;
  if (!Number.isFinite(durationMs) || durationMs < 0) {
    throw new Error('performance clock must return finite monotonic readings');
  }
  const store = useGame.getState();
  const startedProgramId = newProgramId(
    state,
    store.state,
    action.definitionId,
  );
  const programCountAfter = researchPrograms(store.state).length;
  const accepted =
    store.lastReceipt?.actionType === action.type &&
    programCountAfter === programCountBefore + 1 &&
    startedProgramId !== undefined;
  return {
    state: store.state,
    storeState: store.state,
    boundary: 'ui-store',
    outcome: accepted ? 'accepted' : 'rejected',
    durationMs,
    programCountBefore,
    programCountAfter,
    ...(startedProgramId ? { startedProgramId } : {}),
    lastReceipt: store.lastReceipt,
    warnings,
  };
}

export const v07StoreActionRunner: V07LateActionRunner = Object.freeze({
  measure: measureV07StoreAction,
});

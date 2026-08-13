import type { ActionReceipt } from '../engine/guidance/types.js';
import type { GameState } from '../engine/types.js';
import { useGame } from '../ui/store.js';
import type {
  PerformanceClock,
  V06LateActionResult,
  V06LateActionRunner,
  V06LatePresentation,
  V06MeasuredAction,
} from './v06Performance.js';

export interface V06StoreActionResult extends V06LateActionResult {
  readonly storeState: GameState;
  readonly lastReceipt?: ActionReceipt;
  readonly warnings: readonly string[];
}

function playerRetention(state: GameState) {
  const retention = state.dataEconomy.actors.find(
    (actor) => actor.actorId === 'player',
  )?.corpus.policy.retention;
  if (!retention) {
    throw new Error('current v0.6 state is missing the player data policy');
  }
  return retention;
}

/**
 * Measure the same synchronous boundary used by the Users & Data controls.
 * Store persistence and local telemetry serialization are inside the clock;
 * the promise-based telemetry transport is intentionally outside it.
 */
export function measureV06StoreAction(
  state: GameState,
  action: V06MeasuredAction,
  clock: PerformanceClock,
  presentation: V06LatePresentation,
): V06StoreActionResult {
  useGame.setState({
    state,
    reports: [...presentation.reports],
    history: [...presentation.history],
    lastDay: presentation.lastDay,
    lastUserEconomy: presentation.lastUserEconomy,
    lastDataEconomy: presentation.lastDataEconomy,
    dailySeries: [...presentation.dailySeries],
    marketSeries: structuredClone(presentation.marketSeries),
    labEvents: [...presentation.labEvents],
    notices: [...presentation.notices],
    feed: [...presentation.feed],
    speed: 0,
    ending: undefined,
    lastReceipt: undefined,
  });
  const retentionBefore = playerRetention(state);
  const started = clock.now();
  const warnings = useGame.getState().act(action);
  const durationMs = clock.now() - started;
  if (!Number.isFinite(durationMs) || durationMs < 0) {
    throw new Error('performance clock must return finite monotonic readings');
  }
  const store = useGame.getState();
  const retentionAfter = playerRetention(store.state);
  const accepted =
    store.lastReceipt?.actionType === action.type &&
    retentionAfter === action.retention;
  return {
    state: store.state,
    storeState: store.state,
    boundary: 'ui-store',
    outcome: accepted ? 'accepted' : 'rejected',
    durationMs,
    retentionBefore,
    retentionAfter,
    lastReceipt: store.lastReceipt,
    warnings,
  };
}

export const v06StoreActionRunner: V06LateActionRunner = Object.freeze({
  measure: measureV06StoreAction,
});

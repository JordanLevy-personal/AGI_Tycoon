import { quarterlyOpex } from './_economy';
import { playerBenchmarkRank, playerPricePerfRank } from './_market';
import { ECOSYSTEM_WIN_THRESHOLD, TRUST_WIN_THRESHOLD } from './constants';
import type { EndingEvaluation, EndingId, GameState } from './types';

/**
 * A run can earn several crowns; `primary` is bankruptcy if cash went
 * negative, otherwise the first achieved victory (frontier > efficiency >
 * open > enterprise), otherwise also-ran.
 */
export function evaluateEnding(state: GameState): EndingEvaluation {
  if (state.company.cash < 0) {
    return { primary: 'bankrupt', achieved: [] };
  }

  const achieved: EndingId[] = [];
  if (playerBenchmarkRank(state) === 1) {
    achieved.push('frontierLab');
  }
  if (playerPricePerfRank(state) === 1) {
    achieved.push('efficientUtility');
  }
  if (state.company.ecosystem >= ECOSYSTEM_WIN_THRESHOLD) {
    achieved.push('openEcosystem');
  }
  if (
    state.company.trust >= TRUST_WIN_THRESHOLD &&
    _runRateRevenue(state) > quarterlyOpex(state.company.computeCapacity)
  ) {
    achieved.push('trustedEnterprise');
  }

  return { primary: achieved[0] ?? 'alsoRan', achieved };
}

/** Revenue if every serving model's demand base were fully served at list price. */
function _runRateRevenue(state: GameState): number {
  return state.models
    .filter((model) => model.status === 'serving' || model.status === 'openWeights')
    .reduce((sum, model) => sum + model.demandBase * model.price, 0);
}

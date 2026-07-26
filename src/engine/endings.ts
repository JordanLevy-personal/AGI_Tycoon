import { quarterlyOpex } from './_economy';
import { playerBenchmarkRank, playerPricePerfRank } from './_market';
import {
  ECOSYSTEM_WIN_THRESHOLD,
  MARKET_IRRELEVANCE_SHARE_THRESHOLD,
  MEANINGFUL_ADOPTION_SHARE,
  OPERATING_COLLAPSE_MIN_QUARTER,
  OPERATING_COLLAPSE_SHARE_THRESHOLD,
  OPERATING_COLLAPSE_TRUST_THRESHOLD,
  TRUST_WIN_THRESHOLD,
} from './constants';
import type {
  CrownEndingId,
  EndingContext,
  EndingEvaluation,
  GameState,
} from './types';

/**
 * Pure ending policy. The caller supplies observed adoption so this module
 * stays independent of UI history and telemetry storage.
 */
export function evaluateEnding(
  state: GameState,
  context: EndingContext,
): EndingEvaluation {
  if (state.company.cash < 0) {
    return { primary: 'bankrupt', achieved: [] };
  }

  const completedQuarter = Math.max(0, state.quarter - 1);
  if (
    completedQuarter >= 12 &&
    context.marketShare <= MARKET_IRRELEVANCE_SHARE_THRESHOLD
  ) {
    return { primary: 'marketIrrelevance', achieved: [] };
  }

  if (
    completedQuarter >= OPERATING_COLLAPSE_MIN_QUARTER &&
    state.company.trust <= OPERATING_COLLAPSE_TRUST_THRESHOLD &&
    context.marketShare <= OPERATING_COLLAPSE_SHARE_THRESHOLD
  ) {
    return { primary: 'operatingCollapse', achieved: [] };
  }

  const achieved: CrownEndingId[] = [];
  if (context.marketShare >= MEANINGFUL_ADOPTION_SHARE) {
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
      _runRateRevenue(state) > quarterlyOpex(state.company.gpus)
    ) {
      achieved.push('trustedEnterprise');
    }
  }

  return { primary: achieved[0] ?? 'alsoRan', achieved };
}

/** Revenue if every serving model's demand base were fully served at list price. */
function _runRateRevenue(state: GameState): number {
  return state.models
    .filter((model) => model.status === 'serving' || model.status === 'openWeights')
    .reduce((sum, model) => sum + model.demandBase * model.price, 0);
}

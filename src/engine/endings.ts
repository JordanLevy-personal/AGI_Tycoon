import { quarterlyOpex } from './_economy';
import { playerBenchmarkRank, playerPricePerfRank } from './_market';
import { resolveRuleset } from './core/rules';
import {
  ECOSYSTEM_WIN_THRESHOLD,
  GAME_LENGTH_QUARTERS,
  MARKET_IRRELEVANCE_SHARE_THRESHOLD,
  MEANINGFUL_ADOPTION_SHARE,
  OPERATING_COLLAPSE_MIN_QUARTER,
  OPERATING_COLLAPSE_SHARE_THRESHOLD,
  OPERATING_COLLAPSE_TRUST_THRESHOLD,
  TRUST_WIN_THRESHOLD,
} from './constants';
import type {
  CrownEndingId,
  DayResult,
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
  if (
    context.marketShare >= MEANINGFUL_ADOPTION_SHARE &&
    _booksAreSound(state)
  ) {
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

export interface DayEndingContext extends EndingContext {
  /** True when this day closed a quarter (a quarter report was emitted). */
  quarterClosed: boolean;
}

/**
 * The run-over policy for a single simulated day. `evaluateEnding` answers
 * "what would this run be called right now"; this answers "is the run over",
 * which is a different question and belongs to the engine, not to whichever
 * loop happens to be driving it.
 */
export function resolveEndingForDay(
  state: GameState,
  context: DayEndingContext,
): EndingEvaluation | undefined {
  const candidate = evaluateEnding(state, context);
  return _isRunOver(state, candidate, context.quarterClosed)
    ? candidate
    : undefined;
}

/** `resolveEndingForDay` applied to a canonical day result. */
export function resolveEndingForDayResult(
  result: DayResult,
): EndingEvaluation | undefined {
  return resolveEndingForDay(result.state, {
    marketShare: result.dayStats.marketShare,
    quarterClosed: result.quarterReport !== undefined,
  });
}

function _isRunOver(
  state: GameState,
  candidate: EndingEvaluation,
  quarterClosed: boolean,
): boolean {
  // Insolvency and the Q12 horizon are hard stops on the day they happen.
  if (state.company.cash < 0) return true;
  if (state.quarter > GAME_LENGTH_QUARTERS) return true;
  // A collapsing lab keeps trading until its books close, so the player always
  // reads the Quarter Check-in that explains the loss.
  return quarterClosed && candidate.primary === 'operatingCollapse';
}

/**
 * Cycle 2: a crown has to be affordable.
 *
 * The bar is the last closed quarter's realized net — the same number the
 * Quarter Check-in puts in front of the player every ninety days, so nobody
 * reaches Q12 unaware of where they stand. Growth bought with a widening loss
 * is not a won run; it is a run that has not finished losing yet.
 *
 * A missing book means no quarter has closed at all, which is no evidence of
 * bleeding rather than evidence of it.
 */
function _booksAreSound(state: GameState): boolean {
  const closed = state.lastClosedFinance;
  return closed === undefined || closed.realizedNet >= 0;
}

/**
 * Commercial run-rate evidence for the active ruleset.
 *
 * Cohort-era runs bill immutable subscription terms, so the settled quarter
 * book is their only price authority. Legacy rules keep the exact model-demand
 * projection that their endings were calibrated against.
 */
function _runRateRevenue(state: GameState): number {
  if (resolveRuleset(state).users.enabled) {
    return state.lastClosedFinance?.revenue ?? 0;
  }
  return state.models
    .filter((model) => model.status === 'serving' || model.status === 'openWeights')
    .reduce((sum, model) => sum + model.demandBase * model.price, 0);
}

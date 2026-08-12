import type { TrainingPlan } from './contracts';

/**
 * The small market boundary needed to value one GPU-day of training.
 * Adapters can derive these rates from any live compute-market implementation.
 */
export interface TrainingCostMarketSnapshot {
  readonly opportunityCostPerGpuDayUsd: number;
  readonly replacementCostPerGpuDayUsd: number;
}

/** An economic quote. It does not book cash or reserve compute. */
export interface TrainingQuote {
  readonly computeBudgetGpuDays: number;
  readonly opportunityCostUsd: number;
  readonly replacementCostUsd: number;
  readonly totalEconomicCostUsd: number;
}

export interface TrainingCostModel {
  quote(
    plan: TrainingPlan,
    market: TrainingCostMarketSnapshot,
  ): TrainingQuote;
}

function finiteNonnegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function cappedProduct(left: number, right: number): number {
  if (left === 0 || right === 0) {
    return 0;
  }
  if (left > Number.MAX_VALUE / right) {
    return Number.MAX_VALUE;
  }
  return left * right;
}

function cappedSum(left: number, right: number): number {
  if (left > Number.MAX_VALUE - right) {
    return Number.MAX_VALUE;
  }
  return left + right;
}

function quote(
  plan: TrainingPlan,
  market: TrainingCostMarketSnapshot,
): TrainingQuote {
  const computeBudgetGpuDays = finiteNonnegative(
    plan.computeBudgetGpuDays,
  );
  const opportunityCostUsd = cappedProduct(
    computeBudgetGpuDays,
    finiteNonnegative(market.opportunityCostPerGpuDayUsd),
  );
  const replacementCostUsd = cappedProduct(
    computeBudgetGpuDays,
    finiteNonnegative(market.replacementCostPerGpuDayUsd),
  );

  return Object.freeze({
    computeBudgetGpuDays,
    opportunityCostUsd,
    replacementCostUsd,
    totalEconomicCostUsd: cappedSum(
      opportunityCostUsd,
      replacementCostUsd,
    ),
  });
}

export function createTrainingCostModel(): TrainingCostModel {
  return Object.freeze({ quote });
}

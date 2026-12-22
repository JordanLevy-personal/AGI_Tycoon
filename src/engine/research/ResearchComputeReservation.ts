import type { ResearchPortfolioState } from './contracts.js';

const WHOLE_GPU_EPSILON = 1e-6;

/** Whole GPUs that active research programs have budgeted for today. */
export function reservedResearchGpus(
  portfolio: Readonly<ResearchPortfolioState> | undefined,
): number {
  const budgeted = (portfolio?.programs ?? [])
    .filter((program) => program.active && program.completedDay === undefined)
    .reduce((total, program) => total + program.computeBudgetPerDay, 0);
  return Math.max(0, Math.ceil(budgeted - WHOLE_GPU_EPSILON));
}

/**
 * Whole GPUs left for research once serving and training have theirs.
 *
 * Research is granted whole GPUs. The tolerance keeps a reserved GPU from
 * being lost when the fleet arithmetic lands a hair under a whole number.
 */
export function wholeResearchGpus(
  gpusAfterTraining: number,
  servingGpus: number,
): number {
  return Math.floor(
    Math.max(0, gpusAfterTraining - servingGpus) + WHOLE_GPU_EPSILON,
  );
}

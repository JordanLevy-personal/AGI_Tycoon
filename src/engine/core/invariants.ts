import type { GameState, MetricTrace } from '../types';

const DEFAULT_ABSOLUTE_TOLERANCE = 1e-9;
const DEFAULT_RELATIVE_TOLERANCE = Number.EPSILON * 32;

export type StateInvariant = (state: Readonly<GameState>) => void;

export function assertFinite(field: string, value: number): void {
  if (!Number.isFinite(value)) {
    throw new Error(`${field} must be finite; received ${String(value)}`);
  }
}

export function assertOwnershipTotal(
  holdings: readonly number[],
  tolerance = DEFAULT_ABSOLUTE_TOLERANCE,
): void {
  holdings.forEach((holding, index) => assertFinite(`ownership[${index}]`, holding));
  const total = holdings.reduce((sum, holding) => sum + holding, 0);
  if (holdings.some((holding) => holding < 0) || Math.abs(total - 1) > tolerance) {
    throw new Error(`ownership must total 100%; received ${(total * 100).toFixed(6)}%`);
  }
}

export function assertAllocation(
  allocations: readonly number[],
  capacity: number,
  tolerance = DEFAULT_ABSOLUTE_TOLERANCE,
): void {
  assertFinite('allocation capacity', capacity);
  allocations.forEach((allocation, index) => {
    assertFinite(`allocation[${index}]`, allocation);
    if (allocation < 0) {
      throw new Error(`allocation cannot be negative; received ${allocation}`);
    }
  });
  const total = allocations.reduce((sum, allocation) => sum + allocation, 0);
  if (total > capacity + tolerance) {
    throw new Error(`allocation total ${total} exceeds capacity ${capacity}`);
  }
}

export function assertNonNegativeCounts(
  counts: Readonly<Record<string, number>>,
): void {
  for (const [field, count] of Object.entries(counts)) {
    assertFinite(field, count);
    if (count < 0) {
      throw new Error(`${field} count cannot be negative; received ${count}`);
    }
  }
}

export function assertTraceReconciliation(
  trace: MetricTrace,
  absoluteTolerance = DEFAULT_ABSOLUTE_TOLERANCE,
  relativeTolerance = DEFAULT_RELATIVE_TOLERANCE,
): void {
  assertFinite(`${trace.metric}.before`, trace.before);
  assertFinite(`${trace.metric}.after`, trace.after);
  let contributionMagnitude = 0;
  const contributionTotal = trace.contributions.reduce((sum, contribution) => {
    assertFinite(`${trace.metric}.${contribution.source}`, contribution.amount);
    contributionMagnitude += Math.abs(contribution.amount);
    return sum + contribution.amount;
  }, 0);
  const expected = trace.before + contributionTotal;
  const residual = Math.abs(expected - trace.after);
  const scale = Math.max(
    1,
    Math.abs(trace.before),
    Math.abs(contributionTotal),
    contributionMagnitude,
    Math.abs(expected),
    Math.abs(trace.after),
  );
  const allowed = Math.max(absoluteTolerance, relativeTolerance * scale);
  if (residual > allowed) {
    throw new Error(
      `${trace.metric} trace does not reconcile: expected ${expected}, ` +
        `after ${trace.after}, residual ${residual}, allowed ${allowed}`,
    );
  }
}

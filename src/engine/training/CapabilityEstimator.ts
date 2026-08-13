import type {
  BalanceStatus,
  BenchmarkId,
  BenchmarkVector,
  CapabilityEstimator,
  CapabilityEstimatorRules,
  CapabilityRange,
  CompatibilityScalingLaw,
  ComputeOptimalGuidance,
  ComputeOptimalRules,
  LabCapabilities,
  ProjectionReason,
  TrainingPlan,
} from './contracts';

const ALL_BENCHMARKS = [
  'knowledge',
  'reasoning',
  'coding',
  'alignment',
] as const satisfies readonly BenchmarkId[];

function positiveOr(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function round(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function reason(code: string, message: string): ProjectionReason {
  return Object.freeze({ code, message });
}

function statusFor(
  actual: number,
  recommended: number,
  tolerance: number,
): BalanceStatus {
  if (actual < recommended * (1 - tolerance)) {
    return 'low';
  }
  if (actual > recommended * (1 + tolerance)) {
    return 'high';
  }
  return 'balanced';
}

function statusText(status: BalanceStatus): string {
  if (status === 'low') {
    return 'below';
  }
  if (status === 'high') {
    return 'above';
  }
  return 'near';
}

export function computeOptimalGuidance(
  plan: TrainingPlan,
  rules: ComputeOptimalRules,
): ComputeOptimalGuidance {
  const referenceCompute = positiveOr(
    rules.referenceComputeBudgetGpuDays,
    1,
  );
  const computeScale = Math.sqrt(
    positiveOr(plan.computeBudgetGpuDays, referenceCompute) / referenceCompute,
  );
  const recommendedParameterCountB = round(
    positiveOr(rules.referenceParameterCountB, 1) * computeScale,
  );
  const recommendedTokenBudgetB = round(
    positiveOr(rules.referenceTokenBudgetB, 1) * computeScale,
  );
  const tolerance = clamp(
    Number.isFinite(rules.balanceToleranceFraction)
      ? rules.balanceToleranceFraction
      : 0,
    0,
    0.99,
  );
  const parameterStatus = statusFor(
    plan.parameterCountB,
    recommendedParameterCountB,
    tolerance,
  );
  const tokenStatus = statusFor(
    plan.tokenBudgetB,
    recommendedTokenBudgetB,
    tolerance,
  );
  const reasons = Object.freeze([
    reason(
      'parameter-balance',
      `The parameter count is ${statusText(parameterStatus)} the compute-optimal range for this compute budget.`,
    ),
    reason(
      'token-balance',
      `The token budget is ${statusText(tokenStatus)} the compute-optimal range for this compute budget.`,
    ),
  ]);

  return Object.freeze({
    recommendedParameterCountB,
    recommendedTokenBudgetB,
    parameterStatus,
    tokenStatus,
    reasons,
  });
}

function balanceFactor(actual: number, recommended: number): number {
  const safeActual = positiveOr(actual, recommended);
  return clamp(
    Math.min(safeActual / recommended, recommended / safeActual),
    0.1,
    1,
  );
}

function benchmarkVector(
  values: Readonly<Record<BenchmarkId, number>>,
): BenchmarkVector {
  return Object.freeze({
    knowledge: values.knowledge,
    reasoning: values.reasoning,
    coding: values.coding,
    alignment: values.alignment,
  });
}

function estimateRange(
  plan: TrainingPlan,
  lab: LabCapabilities,
  rules: CapabilityEstimatorRules,
  scalingLaw: CompatibilityScalingLaw,
): CapabilityRange {
  const guidance = computeOptimalGuidance(plan, rules.computeOptimal);
  const parameterBalance = balanceFactor(
    plan.parameterCountB,
    guidance.recommendedParameterCountB,
  );
  const tokenBalance = balanceFactor(
    plan.tokenBudgetB * positiveOr(lab.tokenEfficiency ?? 1, 1),
    guidance.recommendedTokenBudgetB,
  );
  const usefulComputeFraction = Math.sqrt(
    parameterBalance * tokenBalance,
  );
  const aggregate = Math.max(
    0,
    scalingLaw.estimate({
      computeBudgetGpuDays:
        positiveOr(plan.computeBudgetGpuDays, 1) * usefulComputeFraction,
      algorithmicEfficiency: positiveOr(lab.algorithmicEfficiency, 1),
      dataQuality: positiveOr(lab.dataQuality, 1),
      parameterCountB: positiveOr(plan.parameterCountB, 1),
    }),
  );
  const enabled = new Set(rules.benchmarkIds);
  const medianValues = Object.fromEntries(
    ALL_BENCHMARKS.map((benchmark) => {
      if (!enabled.has(benchmark)) {
        return [benchmark, 0];
      }
      const weight = Math.max(0, plan.objectiveWeights[benchmark]);
      return [benchmark, round(aggregate * (0.75 + weight))];
    }),
  ) as Record<BenchmarkId, number>;
  const width = clamp(
    Number.isFinite(rules.range.relativeWidth)
      ? rules.range.relativeWidth
      : 0,
    0,
    0.99,
  );
  const lowerValues = Object.fromEntries(
    ALL_BENCHMARKS.map((benchmark) => [
      benchmark,
      round(Math.max(0, medianValues[benchmark] * (1 - width))),
    ]),
  ) as Record<BenchmarkId, number>;
  const upperValues = Object.fromEntries(
    ALL_BENCHMARKS.map((benchmark) => [
      benchmark,
      round(medianValues[benchmark] * (1 + width)),
    ]),
  ) as Record<BenchmarkId, number>;
  const reasons = Object.freeze([
    ...guidance.reasons,
    reason(
      'algorithmic-efficiency',
      'Algorithmic efficiency changes how much useful work the compute budget can do.',
    ),
    reason(
      'data-quality',
      'Data quality changes how much capability the selected training data can support.',
    ),
  ]);

  return Object.freeze({
    p10: benchmarkVector(lowerValues),
    p50: benchmarkVector(medianValues),
    p90: benchmarkVector(upperValues),
    confidence: clamp(rules.range.confidence, 0, 1),
    reasons,
  });
}

function copyRules(
  rules: CapabilityEstimatorRules,
): CapabilityEstimatorRules {
  return Object.freeze({
    benchmarkIds: Object.freeze([...rules.benchmarkIds]),
    computeOptimal: Object.freeze({ ...rules.computeOptimal }),
    range: Object.freeze({ ...rules.range }),
  });
}

/** Create a deterministic estimator from one immutable rule snapshot. */
export function createCapabilityEstimator(
  rules: CapabilityEstimatorRules,
  scalingLaw: CompatibilityScalingLaw = DEFAULT_COMPATIBILITY_SCALING_LAW,
): CapabilityEstimator {
  const snapshot = copyRules(rules);
  return Object.freeze({
    estimate: (plan: TrainingPlan, lab: LabCapabilities) =>
      estimateRange(plan, lab, snapshot, scalingLaw),
  });
}

/** Inspectable fixture default. Current gameplay injects its versioned law. */
const DEFAULT_COMPATIBILITY_SCALING_LAW: CompatibilityScalingLaw =
  Object.freeze({
    estimate(input: import('./contracts.js').CompatibilityScalingLawInput) {
      const effectiveCompute =
        input.computeBudgetGpuDays *
        input.algorithmicEfficiency *
        input.dataQuality;
      return 10 * Math.log10(1 + effectiveCompute);
    },
  });

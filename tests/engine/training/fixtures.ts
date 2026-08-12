import type {
  BenchmarkId,
  CapabilityEstimatorRules,
  DatasetSelection,
  LabCapabilities,
  TrainingPlan,
  TrainingPlanValidationContext,
} from '../../../src/engine/training/contracts';

export const BENCHMARK_IDS = [
  'knowledge',
  'reasoning',
  'coding',
  'alignment',
] as const satisfies readonly BenchmarkId[];

export const ESTIMATOR_RULES = {
  benchmarkIds: BENCHMARK_IDS,
  computeOptimal: {
    referenceComputeBudgetGpuDays: 1_000,
    referenceParameterCountB: 10,
    referenceTokenBudgetB: 200,
    balanceToleranceFraction: 0.1,
  },
  range: {
    relativeWidth: 0.1,
    confidence: 0.8,
  },
} as const satisfies CapabilityEstimatorRules;

export const LAB_CAPABILITIES = {
  algorithmicEfficiency: 1.1,
  dataQuality: 1.05,
} as const satisfies LabCapabilities;

export function validDataset(): DatasetSelection {
  return {
    slices: [
      { corpusId: 'licensed-code', tokensB: 120 },
      { corpusId: 'publisher-text', tokensB: 80 },
    ],
    totalTokensB: 200,
    syntheticShare: 0.1,
  };
}

export function validPlan(
  overrides: Partial<TrainingPlan> = {},
): TrainingPlan {
  return {
    id: 'plan-developer-balanced',
    architectureId: 'dense-transformer-v1',
    parameterCountB: 10,
    tokenBudgetB: 200,
    computeBudgetGpuDays: 1_000,
    dataset: validDataset(),
    objectiveWeights: {
      knowledge: 0.2,
      reasoning: 0.25,
      coding: 0.45,
      alignment: 0.1,
    },
    allocationPolicyId: 'weighted-idle',
    ...overrides,
  };
}

export function validationContext(
  actorId: string,
): TrainingPlanValidationContext {
  return {
    actorId,
    availableArchitectureIds: ['dense-transformer-v1'],
    ownedCorpusIds: ['licensed-code', 'publisher-text'],
    availableAllocationPolicyIds: ['weighted-idle'],
  };
}

export function deepFreeze<T>(value: T): Readonly<T> {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}

export function expectDeepFrozen(value: unknown): void {
  if (value === null || typeof value !== 'object') {
    return;
  }
  if (!Object.isFrozen(value)) {
    throw new Error('Expected every returned training-contract record to be frozen');
  }
  for (const child of Object.values(value as Record<string, unknown>)) {
    expectDeepFrozen(child);
  }
}

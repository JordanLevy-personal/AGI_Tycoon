import type { ResearchEffectReadResult } from '../research/contracts.js';

export type BenchmarkId =
  | 'knowledge'
  | 'reasoning'
  | 'coding'
  | 'alignment';

export type BenchmarkWeights = Readonly<Record<BenchmarkId, number>>;
export type BenchmarkVector = Readonly<Record<BenchmarkId, number>>;

export interface CorpusAllocation {
  readonly corpusId: string;
  readonly tokensB: number;
}

export interface DatasetSelection {
  readonly slices: readonly CorpusAllocation[];
  readonly totalTokensB: number;
  readonly syntheticShare: number;
}

export interface TrainingPlan {
  readonly id: string;
  readonly architectureId: string;
  readonly parameterCountB: number;
  readonly tokenBudgetB: number;
  readonly computeBudgetGpuDays: number;
  readonly dataset: DatasetSelection;
  readonly objectiveWeights: BenchmarkWeights;
  readonly allocationPolicyId: string;
}

export interface ProjectionReason {
  readonly code: string;
  readonly message: string;
}

export interface CapabilityRange {
  readonly p10: BenchmarkVector;
  readonly p50: BenchmarkVector;
  readonly p90: BenchmarkVector;
  readonly confidence: number;
  readonly reasons: readonly ProjectionReason[];
  /** Exact completed-program inputs used by this projection. */
  readonly researchEffectTraces?: readonly ResearchEffectReadResult[];
}

export interface LabCapabilities {
  readonly algorithmicEfficiency: number;
  readonly dataQuality: number;
  /** Effective training tokens per selected token. Neutral when absent. */
  readonly tokenEfficiency?: number;
}

export interface ComputeOptimalRules {
  readonly referenceComputeBudgetGpuDays: number;
  readonly referenceParameterCountB: number;
  readonly referenceTokenBudgetB: number;
  readonly balanceToleranceFraction: number;
}

export interface CapabilityRangeRules {
  readonly relativeWidth: number;
  readonly confidence: number;
}

export interface CapabilityEstimatorRules {
  readonly benchmarkIds: readonly BenchmarkId[];
  readonly computeOptimal: ComputeOptimalRules;
  readonly range: CapabilityRangeRules;
}

export interface CompatibilityScalingLawInput {
  readonly computeBudgetGpuDays: number;
  readonly algorithmicEfficiency: number;
  readonly dataQuality: number;
  readonly parameterCountB: number;
}

/** One substitutable scalar law used to anchor the compatibility benchmarks. */
export interface CompatibilityScalingLaw {
  estimate(input: CompatibilityScalingLawInput): number;
}

export type BalanceStatus = 'low' | 'balanced' | 'high';

export interface ComputeOptimalGuidance {
  readonly recommendedParameterCountB: number;
  readonly recommendedTokenBudgetB: number;
  readonly parameterStatus: BalanceStatus;
  readonly tokenStatus: BalanceStatus;
  readonly reasons: readonly ProjectionReason[];
}

export interface CapabilityEstimator {
  estimate(
    plan: TrainingPlan,
    lab: LabCapabilities,
  ): CapabilityRange;
}

export interface TrainingPlanValidationContext {
  readonly actorId: string;
  readonly availableArchitectureIds: readonly string[];
  readonly ownedCorpusIds: readonly string[];
  readonly availableAllocationPolicyIds: readonly string[];
}

export type TrainingPlanValidationIssueCode =
  | 'invalid-plan-id'
  | 'unknown-architecture'
  | 'invalid-parameter-count'
  | 'invalid-token-budget'
  | 'token-budget-selection-mismatch'
  | 'invalid-compute-budget'
  | 'empty-dataset'
  | 'invalid-corpus-allocation'
  | 'duplicate-corpus'
  | 'unowned-corpus'
  | 'dataset-total-mismatch'
  | 'invalid-synthetic-share'
  | 'objective-weights-not-normalized'
  | 'unknown-allocation-policy';

export interface TrainingPlanValidationIssue {
  readonly code: TrainingPlanValidationIssueCode;
  readonly path: string;
  readonly message: string;
}

export interface TrainingPlanValidationResult {
  readonly valid: boolean;
  readonly issues: readonly TrainingPlanValidationIssue[];
}

export interface TrainingPlanValidator {
  validate(
    plan: TrainingPlan,
    context: TrainingPlanValidationContext,
  ): TrainingPlanValidationResult;
}

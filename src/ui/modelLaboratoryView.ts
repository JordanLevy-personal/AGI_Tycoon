import type {
  ModelDemandExplanation,
  ModelIdentity,
} from '../engine/models/contracts';
import type {
  BenchmarkId,
  CapabilityRange,
  ComputeOptimalGuidance,
  DatasetSelection,
  ProjectionReason,
  TrainingPlan,
  TrainingPlanValidationIssue,
  TrainingPlanValidationResult,
} from '../engine/training/contracts';
import type { TrainingCheckpointRecord } from '../engine/training/TrainingCheckpointRecorder';
import {
  createTrainingCostModel,
  type TrainingCostMarketSnapshot,
  type TrainingQuote,
} from '../engine/training/TrainingCostModel';
import type { ModelEntity, PlayerAction } from '../engine/types';

const BENCHMARK_IDS = [
  'knowledge',
  'reasoning',
  'coding',
  'alignment',
] as const satisfies readonly BenchmarkId[];

const ALLOCATION_EPSILON = 1e-9;
const TRAINING_COST_MODEL = createTrainingCostModel();

export interface ModelLaboratoryDraft {
  readonly modelName: string;
  readonly plan: TrainingPlan;
  readonly initialAllocationSharePercent: number;
}

export interface ModelLaboratoryArchitectureOption {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly available: boolean;
}

export interface ModelLaboratoryCorpusOption {
  readonly id: string;
  readonly label: string;
  readonly availableTokensB: number;
  readonly owned: boolean;
}

export interface SelectableArchitectureOption {
  readonly id: string;
  readonly label: string;
  readonly description: string;
}

export interface SelectableCorpusOption {
  readonly id: string;
  readonly label: string;
  readonly availableTokensB: number;
}

export interface BenchmarkRangeRow {
  readonly id: BenchmarkId;
  readonly p10: number;
  readonly p50: number;
  readonly p90: number;
}

export interface TrainingProjectionView {
  readonly confidence: number;
  readonly benchmarks: readonly BenchmarkRangeRow[];
  readonly reasons: readonly ProjectionReason[];
}

export interface ServingComputeEconomics {
  readonly revenueUsdPerDay: number;
  readonly costUsdPerDay: number;
  readonly gpusUsed: number;
}

export interface TrainingCostQuoteMarketInput {
  readonly rentPerGpuQuarterUsd: number;
  readonly daysPerQuarter: number;
  readonly servingModels: readonly ServingComputeEconomics[];
}

export interface TrainingCostQuoteView {
  readonly marketSnapshot: TrainingCostMarketSnapshot;
  readonly quote: TrainingQuote;
}

export interface TrainingPlanFormView {
  readonly modelName: string;
  readonly selectedArchitectureId: string;
  readonly parameterCountB: number;
  readonly tokenBudgetB: number;
  readonly computeBudgetGpuDays: number;
  readonly dataset: DatasetSelection;
  readonly architectureOptions: readonly SelectableArchitectureOption[];
  readonly ownedCorpusOptions: readonly SelectableCorpusOption[];
  readonly projection: TrainingProjectionView;
  readonly guidance: ComputeOptimalGuidance;
  readonly costQuote: TrainingCostQuoteView;
  readonly validationReasons: readonly TrainingPlanValidationIssue[];
  readonly canStart: boolean;
}

export interface BuildTrainingPlanFormViewInput {
  readonly draft: ModelLaboratoryDraft;
  readonly architectures: readonly ModelLaboratoryArchitectureOption[];
  readonly corpora: readonly ModelLaboratoryCorpusOption[];
  readonly validation: TrainingPlanValidationResult;
  readonly projection: CapabilityRange;
  readonly guidance: ComputeOptimalGuidance;
  readonly costQuote: TrainingCostQuoteView;
}

/** The exact canonical rich-plan action used by the first UI flow. */
export type ModelLaboratoryStartAction = Extract<
  PlayerAction,
  {
    type: 'startPretrain';
    plan: TrainingPlan;
    initialAllocationSharePercent: number;
  }
>;

export type SetTrainingAllocationAction = Extract<
  PlayerAction,
  { type: 'setTrainingAllocation' }
>;

export interface ActiveTrainingRunInput {
  readonly runId: string;
  readonly modelName: string;
  readonly sharePercent: number;
  readonly assignedGpus: number;
  readonly checkpointRecord: TrainingCheckpointRecord;
}

export interface TrainingCheckpointView {
  readonly progressPercent: number;
  readonly investedGpuDays: number;
  readonly loss: number;
}

export interface ActiveTrainingRunView {
  readonly runId: string;
  readonly modelName: string;
  readonly sharePercent: number;
  readonly assignedGpus: number;
  readonly progressPercent: number;
  readonly investedGpuDays: number;
  readonly targetGpuDays: number;
  readonly latestLoss: number;
  readonly checkpoints: readonly TrainingCheckpointView[];
}

export interface AllocationIssueView {
  readonly code: 'allocation-over-capacity';
  readonly message: string;
}

export interface ActiveTrainingView {
  readonly assignableGpus: number;
  readonly totalSharePercent: number;
  readonly remainingSharePercent: number;
  readonly overAllocated: boolean;
  readonly allocationIssue?: AllocationIssueView;
  readonly rows: readonly ActiveTrainingRunView[];
}

export interface CompletedBenchmarkView {
  readonly id: BenchmarkId;
  readonly value: number;
}

export interface CompletedModelProvenanceView {
  readonly actorId: string;
  readonly runSequence: number;
  readonly planId: string;
  readonly architectureId: string;
  readonly rulesetId: string;
  readonly seed: number;
  readonly corpusIds: readonly string[];
}

export interface CompletedModelIdentityView {
  readonly modelId: string;
  readonly modelName: string;
  /** The existing two-benchmark compatibility value. It is never averaged
   * with `ModelIdentity.compatibilityCapability`. */
  readonly compatibilityCapability: number;
  readonly benchmarks: readonly CompletedBenchmarkView[];
  readonly traits: ModelIdentity['architectureTraits'];
  readonly perceptions: ModelIdentity['earnedPerceptions'];
  readonly provenance: CompletedModelProvenanceView;
}

function copyReasons(
  reasons: readonly ProjectionReason[],
): readonly ProjectionReason[] {
  return reasons.map((reason) => ({ ...reason }));
}

function copyDataset(dataset: DatasetSelection): DatasetSelection {
  return {
    slices: dataset.slices.map((slice) => ({ ...slice })),
    totalTokensB: dataset.totalTokensB,
    syntheticShare: dataset.syntheticShare,
  };
}

function copyPlan(plan: TrainingPlan): TrainingPlan {
  return {
    ...plan,
    dataset: copyDataset(plan.dataset),
    objectiveWeights: { ...plan.objectiveWeights },
  };
}

function copyGuidance(
  guidance: ComputeOptimalGuidance,
): ComputeOptimalGuidance {
  return {
    recommendedParameterCountB: guidance.recommendedParameterCountB,
    recommendedTokenBudgetB: guidance.recommendedTokenBudgetB,
    parameterStatus: guidance.parameterStatus,
    tokenStatus: guidance.tokenStatus,
    reasons: copyReasons(guidance.reasons),
  };
}

function validShare(sharePercent: number): boolean {
  return (
    Number.isFinite(sharePercent) &&
    sharePercent >= 0 &&
    sharePercent <= 100
  );
}

function percentLabel(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)));
}

function finiteNonnegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function cappedAdd(left: number, right: number): number {
  return left > Number.MAX_VALUE - right ? Number.MAX_VALUE : left + right;
}

function copyTrainingCostQuoteView(
  view: TrainingCostQuoteView,
): TrainingCostQuoteView {
  return Object.freeze({
    marketSnapshot: Object.freeze({ ...view.marketSnapshot }),
    quote: Object.freeze({ ...view.quote }),
  });
}

/**
 * Convert current player-visible market evidence into the small snapshot used
 * by the shared cost law. Opportunity cost is today's contribution margin per
 * serving GPU-day. Replacement cost is today's rental quote per GPU-day.
 */
export function buildTrainingCostQuoteView(input: {
  readonly plan: TrainingPlan;
  readonly market: TrainingCostQuoteMarketInput;
}): TrainingCostQuoteView {
  let servingRevenueUsdPerDay = 0;
  let servingCostUsdPerDay = 0;
  let servingGpus = 0;

  for (const model of input.market.servingModels) {
    const gpusUsed = finiteNonnegative(model.gpusUsed);
    if (gpusUsed === 0) continue;
    servingGpus = cappedAdd(servingGpus, gpusUsed);
    servingRevenueUsdPerDay = cappedAdd(
      servingRevenueUsdPerDay,
      finiteNonnegative(model.revenueUsdPerDay),
    );
    servingCostUsdPerDay = cappedAdd(
      servingCostUsdPerDay,
      finiteNonnegative(model.costUsdPerDay),
    );
  }

  const contributionMarginUsdPerDay = finiteNonnegative(
    servingRevenueUsdPerDay - servingCostUsdPerDay,
  );
  const daysPerQuarter = finiteNonnegative(input.market.daysPerQuarter);
  const marketSnapshot = Object.freeze({
    opportunityCostPerGpuDayUsd:
      servingGpus > 0
        ? finiteNonnegative(contributionMarginUsdPerDay / servingGpus)
        : 0,
    replacementCostPerGpuDayUsd:
      daysPerQuarter > 0
        ? finiteNonnegative(
            finiteNonnegative(input.market.rentPerGpuQuarterUsd) /
              daysPerQuarter,
          )
        : 0,
  });

  return Object.freeze({
    marketSnapshot,
    quote: TRAINING_COST_MODEL.quote(input.plan, marketSnapshot),
  });
}

/** Copy the stored demand account for display. It does not derive new terms. */
export function buildModelDemandExplanationView(
  explanation: ModelDemandExplanation,
): ModelDemandExplanation {
  return Object.freeze({
    segments: Object.freeze(
      explanation.segments.map((segment) =>
        Object.freeze({
          segment: segment.segment,
          strength: segment.strength,
          terms: Object.freeze(
            segment.terms.map((term) => Object.freeze({ ...term })),
          ),
        }),
      ),
    ),
  });
}

export function buildTrainingPlanFormView(
  input: BuildTrainingPlanFormViewInput,
): TrainingPlanFormView {
  const { draft, projection, guidance, validation } = input;
  return {
    modelName: draft.modelName,
    selectedArchitectureId: draft.plan.architectureId,
    parameterCountB: draft.plan.parameterCountB,
    tokenBudgetB: draft.plan.tokenBudgetB,
    computeBudgetGpuDays: draft.plan.computeBudgetGpuDays,
    dataset: copyDataset(draft.plan.dataset),
    architectureOptions: input.architectures
      .filter((architecture) => architecture.available)
      .map(({ id, label, description }) => ({ id, label, description })),
    ownedCorpusOptions: input.corpora
      .filter((corpus) => corpus.owned)
      .map(({ id, label, availableTokensB }) => ({
        id,
        label,
        availableTokensB,
      })),
    projection: {
      confidence: projection.confidence,
      benchmarks: BENCHMARK_IDS.map((id) => ({
        id,
        p10: projection.p10[id],
        p50: projection.p50[id],
        p90: projection.p90[id],
      })),
      reasons: copyReasons(projection.reasons),
    },
    guidance: copyGuidance(guidance),
    costQuote: copyTrainingCostQuoteView(input.costQuote),
    validationReasons: validation.issues.map((issue) => ({ ...issue })),
    canStart:
      validation.valid &&
      draft.modelName.trim().length > 0 &&
      validShare(draft.initialAllocationSharePercent),
  };
}

export function createStartPretrainAction(input: {
  readonly draft: ModelLaboratoryDraft;
  readonly validation: TrainingPlanValidationResult;
}): ModelLaboratoryStartAction | undefined {
  const name = input.draft.modelName.trim();
  if (
    !input.validation.valid ||
    name.length === 0 ||
    !validShare(input.draft.initialAllocationSharePercent)
  ) {
    return undefined;
  }
  return {
    type: 'startPretrain',
    name,
    plan: copyPlan(input.draft.plan),
    initialAllocationSharePercent:
      input.draft.initialAllocationSharePercent,
  };
}

export function createSetTrainingAllocationAction(input: {
  readonly runId: string;
  readonly sharePercent: number;
}): SetTrainingAllocationAction | undefined {
  const runId = input.runId.trim();
  if (runId.length === 0 || !validShare(input.sharePercent)) {
    return undefined;
  }
  return {
    type: 'setTrainingAllocation',
    runId,
    sharePercent: input.sharePercent,
  };
}

export function buildActiveTrainingView(input: {
  readonly assignableGpus: number;
  readonly runs: readonly ActiveTrainingRunInput[];
}): ActiveTrainingView {
  const totalSharePercent = input.runs.reduce(
    (sum, run) => sum + run.sharePercent,
    0,
  );
  const overAllocated = totalSharePercent > 100 + ALLOCATION_EPSILON;
  const rows = input.runs.map((run): ActiveTrainingRunView => {
    const { checkpointRecord } = run;
    const progressPercent =
      checkpointRecord.targetGpuDays > 0
        ? Math.min(
            100,
            Math.max(
              0,
              (checkpointRecord.investedGpuDays /
                checkpointRecord.targetGpuDays) *
                100,
            ),
          )
        : 0;
    const checkpoints = checkpointRecord.checkpoints.map((checkpoint) => ({
      progressPercent: checkpoint.progress * 100,
      investedGpuDays: checkpoint.investedGpuDays,
      loss: checkpoint.loss,
    }));

    return {
      runId: run.runId,
      modelName: run.modelName,
      sharePercent: run.sharePercent,
      assignedGpus: run.assignedGpus,
      progressPercent,
      investedGpuDays: checkpointRecord.investedGpuDays,
      targetGpuDays: checkpointRecord.targetGpuDays,
      latestLoss:
        checkpoints.at(-1)?.loss ?? checkpointRecord.initialLoss,
      checkpoints,
    };
  });

  return {
    assignableGpus: input.assignableGpus,
    totalSharePercent,
    remainingSharePercent: Math.max(0, 100 - totalSharePercent),
    overAllocated,
    ...(overAllocated
      ? {
          allocationIssue: {
            code: 'allocation-over-capacity' as const,
            message: `Active training allocations use ${percentLabel(totalSharePercent)}%. The total must be 100% or less.`,
          },
        }
      : {}),
    rows,
  };
}

export function buildCompletedModelIdentityView(input: {
  readonly model: Pick<ModelEntity, 'id' | 'name' | 'stats'>;
  readonly identity: ModelIdentity;
}): CompletedModelIdentityView {
  const { model, identity } = input;
  return {
    modelId: model.id,
    modelName: model.name,
    compatibilityCapability: model.stats.capability,
    benchmarks: BENCHMARK_IDS.map((id) => ({
      id,
      value: identity.benchmarks[id],
    })),
    traits: identity.architectureTraits.map((trait) => ({
      ...trait,
      segmentFactors: { ...trait.segmentFactors },
    })),
    perceptions: { ...identity.earnedPerceptions },
    provenance: {
      actorId: identity.provenance.actorId,
      runSequence: identity.provenance.runSequence,
      planId: identity.provenance.planId,
      architectureId: identity.provenance.architectureId,
      rulesetId: identity.provenance.rulesetId,
      seed: identity.provenance.seed,
      corpusIds: identity.provenance.dataset.slices.map(
        (slice) => slice.corpusId,
      ),
    },
  };
}

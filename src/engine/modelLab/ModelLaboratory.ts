import {
  CURRENT_RULESET_ID,
  type AcquiredSourceModelLabCorpusIdRules,
  type ModelLabRules,
} from '../core/rules';
import { createModelDemandExplainer } from '../models/ModelDemandExplanation';
import { createModelIdentityGenerator } from '../models/ModelIdentityGenerator';
import type {
  ArchitectureDefinition,
  DatasetIdentityEvidence,
  ModelDemandExplanation,
  ModelIdentity,
} from '../models/contracts';
import { createCapabilityEstimator } from '../training/CapabilityEstimator';
import { createDatasetSelectionResolver } from '../training/DatasetSelectionResolver';
import { createWeightedIdleTrainingAllocator } from '../training/TrainingAllocator';
import type { TrainingAllocator } from '../training/TrainingAllocator';
import { createTrainingCheckpointRecorder } from '../training/TrainingCheckpointRecorder';
import type {
  TrainingCheckpointRecord,
  TrainingRunKey,
} from '../training/TrainingCheckpointRecorder';
import { createSeededTrainingRealizer } from '../training/TrainingRealizer';
import type { TrainingRealization } from '../training/TrainingRealizer';
import { createTrainingPlanValidator } from '../training/TrainingPlanValidator';
import type {
  BenchmarkId,
  BenchmarkVector,
  CapabilityRange,
  CompatibilityScalingLaw,
  DatasetSelection,
  ProjectionReason,
  TrainingPlan,
} from '../training/contracts';
import type { ActorDataEconomyState } from '../types';
import type {
  ResearchEffectReadResult,
  ResearchEffectReader,
} from '../research/contracts.js';
import { boundResearchEffectTrace } from '../research/ResearchEffectReader.js';
import {
  createModelLabArchitectureCatalog,
  MODEL_LAB_ARCHITECTURE_DEFINITIONS,
  resolveModelLabCorpusAccess,
} from './catalogs';

const BENCHMARKS = [
  'knowledge',
  'reasoning',
  'coding',
  'alignment',
] as const satisfies readonly BenchmarkId[];

const MODEL_LAB_INITIAL_LOSS = 4;

export interface PrepareModelLabRunInput {
  readonly actorId: string;
  readonly runSequence: number;
  readonly plan: TrainingPlan;
  readonly acquiredCorpusIds: readonly string[];
  /** Current-ruleset actor-owned data. Older rulesets ignore this snapshot. */
  readonly actorData?: ActorDataEconomyState;
  /** Versioned identity of each acquired source used by current actor data. */
  readonly acquiredSourceModelLabCorpusIds?: AcquiredSourceModelLabCorpusIdRules;
  /** Capability gate supplied by the resolved rules. The v0.6 default keeps
   * direct frozen-contract callers compatible. */
  readonly actorOwnedCorpusEnabled?: boolean;
  readonly algorithmicEfficiency: number;
  readonly rulesetId: string;
  readonly seed: number;
  readonly rules: ModelLabRules;
  readonly compatibilityScalingLaw: CompatibilityScalingLaw;
  /** Completed funded-program effects for this actor, when available. */
  readonly researchEffects?: ResearchEffectReader;
}

export interface PreparedModelLabRun {
  readonly ok: true;
  readonly plan: TrainingPlan;
  readonly datasetEvidence: DatasetIdentityEvidence;
  readonly projection: CapabilityRange;
  readonly checkpointRecord: TrainingCheckpointRecord;
}

export interface RejectedModelLabRun {
  readonly ok: false;
  readonly messages: readonly string[];
}

export type PrepareModelLabRunResult =
  | PreparedModelLabRun
  | RejectedModelLabRun;

export interface CompleteModelLabRunInput {
  readonly record: TrainingCheckpointRecord;
  readonly seed: number;
  readonly plan: TrainingPlan;
  readonly datasetEvidence: DatasetIdentityEvidence;
  readonly rulesetId: string;
  readonly rules: ModelLabRules;
}

export interface CompletedModelLabRun {
  readonly realization: TrainingRealization;
  readonly identity: ModelIdentity;
}

function freezeSelection(selection: DatasetSelection): DatasetSelection {
  return Object.freeze({
    slices: Object.freeze(
      selection.slices.map((slice) => Object.freeze({ ...slice })),
    ),
    totalTokensB: selection.totalTokensB,
    syntheticShare: selection.syntheticShare,
  });
}

function freezeVector(vector: BenchmarkVector): BenchmarkVector {
  return Object.freeze({
    knowledge: vector.knowledge,
    reasoning: vector.reasoning,
    coding: vector.coding,
    alignment: vector.alignment,
  });
}

function clonePlan(plan: TrainingPlan): TrainingPlan {
  return Object.freeze({
    id: plan.id,
    architectureId: plan.architectureId,
    parameterCountB: plan.parameterCountB,
    tokenBudgetB: plan.tokenBudgetB,
    computeBudgetGpuDays: plan.computeBudgetGpuDays,
    dataset: freezeSelection(plan.dataset),
    objectiveWeights: freezeVector(plan.objectiveWeights),
    allocationPolicyId: plan.allocationPolicyId,
  });
}

function rejected(messages: readonly string[]): RejectedModelLabRun {
  return Object.freeze({
    ok: false,
    messages: Object.freeze([...messages]),
  });
}

function inputMessages(input: PrepareModelLabRunInput): readonly string[] {
  const messages: string[] = [];
  if (!input.rules.enabled) {
    messages.push('The selected ruleset does not enable the model laboratory.');
  }
  if (input.actorId.trim() === '') {
    messages.push('The model-laboratory run needs an actor ID.');
  }
  if (!Number.isSafeInteger(input.runSequence) || input.runSequence < 1) {
    messages.push('The model-laboratory run needs a positive durable sequence.');
  }
  if (
    !Number.isFinite(input.algorithmicEfficiency) ||
    input.algorithmicEfficiency <= 0
  ) {
    messages.push('Algorithmic efficiency must be a positive finite number.');
  }
  if (!Number.isFinite(input.seed)) {
    messages.push('The model-laboratory run needs a finite seed.');
  }
  if (input.rulesetId.trim() === '') {
    messages.push('The model-laboratory run needs a ruleset ID.');
  }
  return Object.freeze(messages);
}

function architectureById(
  architectureId: string,
): ArchitectureDefinition | undefined {
  return MODEL_LAB_ARCHITECTURE_DEFINITIONS.find(
    (definition) => definition.id === architectureId,
  );
}

function datasetEvidence(
  selection: DatasetSelection,
  dataQualityFactor: number,
  benchmarkBias: BenchmarkVector,
  segmentBias: DatasetIdentityEvidence['segmentBias'],
): DatasetIdentityEvidence {
  return Object.freeze({
    selection: freezeSelection(selection),
    dataQualityFactor,
    benchmarkBias: freezeVector(benchmarkBias),
    segmentBias: Object.freeze({
      developers: segmentBias.developers,
      enterprise: segmentBias.enterprise,
      massMarket: segmentBias.massMarket,
    }),
  });
}

function scaleVector(
  vector: BenchmarkVector,
  architecture: ArchitectureDefinition,
  dataset: DatasetIdentityEvidence,
): BenchmarkVector {
  return freezeVector(
    Object.fromEntries(
      BENCHMARKS.map((benchmark) => [
        benchmark,
        vector[benchmark] *
          architecture.benchmarkFactors[benchmark] *
          dataset.benchmarkBias[benchmark],
      ]),
    ) as Record<BenchmarkId, number>,
  );
}

function projectionReason(code: string, message: string): ProjectionReason {
  return Object.freeze({ code, message });
}

function applySelectedProjectionFactors(
  range: CapabilityRange,
  architecture: ArchitectureDefinition,
  dataset: DatasetIdentityEvidence,
  architectureQuality: number,
  evaluationQuality: ResearchEffectReadResult | undefined,
  researchEffectTraces: readonly ResearchEffectReadResult[],
): CapabilityRange {
  const scale = (vector: BenchmarkVector): BenchmarkVector =>
    freezeVector(
      Object.fromEntries(
        BENCHMARKS.map((benchmark) => [
          benchmark,
          vector[benchmark] * architectureQuality,
        ]),
      ) as Record<BenchmarkId, number>,
    );
  const p10 = scale(scaleVector(range.p10, architecture, dataset));
  const p50 = scale(scaleVector(range.p50, architecture, dataset));
  const p90 = scale(scaleVector(range.p90, architecture, dataset));
  return Object.freeze({
    p10,
    p50,
    p90,
    confidence: Math.min(1, evaluationQuality?.after ?? range.confidence),
    reasons: Object.freeze([
      ...range.reasons.map((reason) => Object.freeze({ ...reason })),
      projectionReason(
        'architecture-benchmark-factors',
        `${architecture.label} applies its benchmark factors to this projection.`,
      ),
      projectionReason(
        'selected-dataset-benchmark-bias',
        'Only the selected dataset applies benchmark bias to this projection.',
      ),
      ...(architectureQuality === 1
        ? []
        : [
            projectionReason(
              'research-architecture-quality',
              `Completed architecture research multiplies every projected benchmark by ${architectureQuality}.`,
            ),
          ]),
      ...(evaluationQuality?.contributions.length
        ? [
            projectionReason(
              'research-evaluation-quality',
              `Completed evaluation research changes projection confidence from ${evaluationQuality.before} to ${evaluationQuality.after}.`,
            ),
          ]
        : []),
    ]),
    ...(researchEffectTraces.length > 0
      ? { researchEffectTraces: Object.freeze([...researchEffectTraces]) }
      : {}),
  });
}

/** Validate and prepare one durable run without changing actor state. */
export function prepareModelLabRun(
  input: PrepareModelLabRunInput,
): PrepareModelLabRunResult {
  const invalidInput = inputMessages(input);
  if (invalidInput.length > 0) return rejected(invalidInput);

  const corpusAccess = resolveModelLabCorpusAccess(
    input.acquiredCorpusIds,
    (input.actorOwnedCorpusEnabled ??
      input.rulesetId === CURRENT_RULESET_ID) &&
      input.actorData?.actorId === input.actorId
      ? input.actorData
      : undefined,
    input.actorOwnedCorpusEnabled ?? input.rulesetId === CURRENT_RULESET_ID
      ? input.acquiredSourceModelLabCorpusIds
      : undefined,
  );
  const validation = createTrainingPlanValidator().validate(input.plan, {
    actorId: input.actorId,
    availableArchitectureIds: MODEL_LAB_ARCHITECTURE_DEFINITIONS.map(
      (definition) => definition.id,
    ),
    ownedCorpusIds: corpusAccess.ownedCorpusIds,
    availableAllocationPolicyIds: input.rules.allocationPolicyIds,
  });
  if (!validation.valid) {
    return rejected(validation.issues.map((issue) => issue.message));
  }

  const resolution = createDatasetSelectionResolver().resolve(
    input.plan.dataset,
    {
      ownedCorpusIds: corpusAccess.ownedCorpusIds,
      corpusCatalog: corpusAccess.corpusCatalog,
      maximumTokenBudgetB: input.plan.tokenBudgetB,
    },
  );
  if (!resolution.valid || resolution.resolved === undefined) {
    return rejected(resolution.issues.map((issue) => issue.message));
  }

  const architecture = architectureById(input.plan.architectureId);
  if (architecture === undefined) {
    return rejected(['The selected architecture is not available.']);
  }
  const selectedDataset = datasetEvidence(
    resolution.resolved.selection,
    resolution.resolved.dataQualityFactor,
    resolution.resolved.benchmarkBias,
    resolution.resolved.segmentBias,
  );
  const tokenEfficiency = input.researchEffects?.read(
    'training.token-efficiency',
    1,
  );
  const corpusQuality = input.researchEffects?.read(
    'data.corpus-quality',
    selectedDataset.dataQualityFactor,
  );
  const architectureQuality = input.researchEffects?.read(
    'models.architecture-quality',
    1,
  );
  const estimated = createCapabilityEstimator(
    input.rules.estimator,
    input.compatibilityScalingLaw,
  ).estimate(input.plan, {
    algorithmicEfficiency: input.algorithmicEfficiency,
    dataQuality: corpusQuality?.after ?? selectedDataset.dataQualityFactor,
    tokenEfficiency: tokenEfficiency?.after ?? 1,
  });
  const rawEvaluationQuality = input.researchEffects?.read(
    'evaluation.quality',
    estimated.confidence,
  );
  const evaluationQuality = rawEvaluationQuality
    ? boundResearchEffectTrace(rawEvaluationQuality, 0, 1)
    : undefined;
  const researchEffectTraces = [
    tokenEfficiency,
    corpusQuality,
    architectureQuality,
    evaluationQuality,
  ].filter(
    (trace): trace is ResearchEffectReadResult =>
      trace !== undefined && trace.contributions.length > 0,
  );
  const projection = applySelectedProjectionFactors(
    estimated,
    architecture,
    selectedDataset,
    architectureQuality?.after ?? 1,
    evaluationQuality,
    researchEffectTraces,
  );
  const key: TrainingRunKey = Object.freeze({
    actorId: input.actorId,
    runSequence: input.runSequence,
  });
  const checkpointRecord = createTrainingCheckpointRecorder(
    input.rules.checkpoints,
  ).start({
    key,
    targetGpuDays: input.plan.computeBudgetGpuDays,
    initialLoss: MODEL_LAB_INITIAL_LOSS,
    projectedFinalBenchmarks: projection.p50,
  });

  return Object.freeze({
    ok: true,
    plan: clonePlan(input.plan),
    datasetEvidence: selectedDataset,
    projection,
    checkpointRecord,
  });
}

/** Record progress against the versioned checkpoint rules. */
export function recordModelLabProgress(
  record: TrainingCheckpointRecord,
  investedGpuDays: number,
  rules: ModelLabRules,
): TrainingCheckpointRecord {
  return createTrainingCheckpointRecorder(rules.checkpoints).record(
    record,
    investedGpuDays,
  );
}

/** Realize a complete curve, then snapshot that result into model identity. */
export function completeModelLabRun(
  input: CompleteModelLabRunInput,
): CompletedModelLabRun {
  const curve = createTrainingCheckpointRecorder(
    input.rules.checkpoints,
  ).complete(input.record);
  const realization = createSeededTrainingRealizer(
    input.rules.realization,
  ).realize(curve, input.seed);
  const identity = createModelIdentityGenerator(
    createModelLabArchitectureCatalog(),
    input.rules.identity,
  ).create({
    seed: input.seed,
    key: realization.key,
    planId: input.plan.id,
    rulesetId: input.rulesetId,
    architectureId: input.plan.architectureId,
    realizedBenchmarks: realization.realizedBenchmarks,
    dataset: input.datasetEvidence,
  });
  return Object.freeze({ realization, identity });
}

/** Create the shared weighted-idle allocator for player and rival runs. */
export function createModelLabAllocator(): TrainingAllocator {
  return createWeightedIdleTrainingAllocator();
}

/** Explain all benchmark, trait, dataset, and perception demand terms. */
export function explainRichModelDemand(
  identity: ModelIdentity,
  rules: ModelLabRules,
): ModelDemandExplanation {
  return createModelDemandExplainer(rules.demand).explain(identity);
}

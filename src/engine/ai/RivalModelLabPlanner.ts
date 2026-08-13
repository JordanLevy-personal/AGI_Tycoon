import { capabilityFromCompute } from '../_scaling';
import type {
  AcquiredSourceModelLabCorpusIdRules,
  ModelLabRules,
  TrainingRules,
} from '../core/rules';
import {
  MODEL_LAB_ARCHITECTURE_DEFINITIONS,
  resolveModelLabCorpusAccess,
} from '../modelLab/catalogs';
import type { CorpusDescriptor } from '../training/DatasetSelectionResolver';
import type { BenchmarkWeights, TrainingPlan } from '../training/contracts';
import type {
  ActorDataEconomyState,
  PlayerAction,
  RivalStrategy,
} from '../types';

type RichStartAction = Extract<
  Extract<PlayerAction, { type: 'startPretrain' }>,
  { plan: TrainingPlan; allocationSharePercent: number }
>;

export interface RivalModelLabPlanInput {
  readonly actorId: string;
  readonly strategy: RivalStrategy;
  readonly runSequence: number;
  readonly name: string;
  readonly doctrineParameterCountB: number;
  readonly doctrineComputeBudgetGpuDays: number;
  readonly algorithmicEfficiency: number;
  readonly doctrineDataQuality: number;
  readonly maximumRequestedGpus: number;
  readonly minimumTrainingDays: number;
  readonly fleetGpus: number;
  readonly acquiredDataSourceIds: readonly string[];
  readonly actorData?: ActorDataEconomyState;
  readonly acquiredSourceModelLabCorpusIds?: AcquiredSourceModelLabCorpusIdRules;
  readonly trainingRules: TrainingRules;
  readonly rules: ModelLabRules;
}

const ARCHITECTURE_BY_STRATEGY: Readonly<Record<RivalStrategy, string>> =
  Object.freeze({
    frontier: 'balanced-dense',
    cheap: 'efficient-moe',
    open: 'developer-transformer',
    enterprise: 'audited-dense',
  });

const OBJECTIVES_BY_STRATEGY: Readonly<
  Record<RivalStrategy, BenchmarkWeights>
> = Object.freeze({
  frontier: Object.freeze({
    knowledge: 0.35,
    reasoning: 0.35,
    coding: 0.2,
    alignment: 0.1,
  }),
  cheap: Object.freeze({
    knowledge: 0.2,
    reasoning: 0.2,
    coding: 0.25,
    alignment: 0.35,
  }),
  open: Object.freeze({
    knowledge: 0.2,
    reasoning: 0.3,
    coding: 0.4,
    alignment: 0.1,
  }),
  enterprise: Object.freeze({
    knowledge: 0.15,
    reasoning: 0.2,
    coding: 0.1,
    alignment: 0.55,
  }),
});

const CORPUS_PRIORITY_BY_STRATEGY: Readonly<
  Record<RivalStrategy, readonly string[]>
> = Object.freeze({
  frontier: Object.freeze([
    'scientific-literature',
    'refined-web',
    'public-web',
  ]),
  cheap: Object.freeze([
    'conversation-mix',
    'refined-web',
    'public-web',
  ]),
  open: Object.freeze([
    'licensed-code',
    'scientific-literature',
    'refined-web',
    'public-web',
  ]),
  enterprise: Object.freeze([
    'publisher-text',
    'conversation-mix',
    'public-web',
  ]),
});

function positive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function round(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function computeOptimalValue(
  computeBudgetGpuDays: number,
  referenceValue: number,
  referenceComputeBudgetGpuDays: number,
): number {
  return Math.max(
    0.000001,
    round(
      referenceValue *
        Math.sqrt(
          computeBudgetGpuDays /
            Math.max(1, referenceComputeBudgetGpuDays),
        ),
    ),
  );
}

function parameterCount(
  computeBudgetGpuDays: number,
  rules: ModelLabRules,
): number {
  const guidance = rules.estimator.computeOptimal;
  return computeOptimalValue(
    computeBudgetGpuDays,
    guidance.referenceParameterCountB,
    guidance.referenceComputeBudgetGpuDays,
  );
}

function tokenBudget(
  computeBudgetGpuDays: number,
  rules: ModelLabRules,
): number {
  const guidance = rules.estimator.computeOptimal;
  return computeOptimalValue(
    computeBudgetGpuDays,
    guidance.referenceTokenBudgetB,
    guidance.referenceComputeBudgetGpuDays,
  );
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(
    minimum,
    Math.min(maximum, Number.isFinite(value) ? value : minimum),
  );
}

function selectedCorpus(
  input: RivalModelLabPlanInput,
): CorpusDescriptor | undefined {
  const access = resolveModelLabCorpusAccess(
    input.acquiredDataSourceIds,
    input.actorData?.actorId === input.actorId ? input.actorData : undefined,
    input.acquiredSourceModelLabCorpusIds,
  );
  const owned = new Set(access.ownedCorpusIds);
  const selectedDynamicIds = new Set(
    input.actorData?.actorId === input.actorId
      ? input.actorData.corpusSelection.selectedSourceIds
      : [],
  );
  const selectedDynamic = access.corpusCatalog
    .filter(
      (descriptor) =>
        owned.has(descriptor.id) && selectedDynamicIds.has(descriptor.id),
    )
    .sort(
      (left, right) =>
        right.dataQualityFactor - left.dataQualityFactor ||
        left.id.localeCompare(right.id),
    )[0];
  if (selectedDynamic) return selectedDynamic;

  const staticCorpusId =
    CORPUS_PRIORITY_BY_STRATEGY[input.strategy].find((corpusId) =>
      owned.has(corpusId),
    ) ?? 'public-web';
  return access.corpusCatalog.find(
    (descriptor) => descriptor.id === staticCorpusId,
  );
}

function syntheticShare(
  input: RivalModelLabPlanInput,
  corpusId: string,
): number {
  if (input.actorData?.actorId !== input.actorId) return 0;
  const slices = input.actorData.corpus.slices.filter(
    (slice) => slice.sourceId === corpusId && positive(slice.tokensB),
  );
  const totalTokensB = slices.reduce((sum, slice) => sum + slice.tokensB, 0);
  if (!positive(totalTokensB)) return 0;
  const syntheticTokensB = slices.reduce(
    (sum, slice) =>
      sum + (slice.provenance === 'synthetic' ? slice.tokensB : 0),
    0,
  );
  return round(clamp(syntheticTokensB / totalTokensB, 0, 1));
}

function projectedCompatibility(
  input: RivalModelLabPlanInput,
  computeBudgetGpuDays: number,
  corpus: CorpusDescriptor,
): number {
  const architectureId = ARCHITECTURE_BY_STRATEGY[input.strategy];
  const architecture = MODEL_LAB_ARCHITECTURE_DEFINITIONS.find(
    (definition) => definition.id === architectureId,
  );
  if (!architecture) return 0;

  const aggregate = capabilityFromCompute(
    computeBudgetGpuDays,
    input.algorithmicEfficiency,
    corpus.dataQualityFactor,
    parameterCount(computeBudgetGpuDays, input.rules),
    input.trainingRules,
  );
  const objectives = OBJECTIVES_BY_STRATEGY[input.strategy];
  const knowledge =
    round(aggregate * (0.75 + objectives.knowledge)) *
    architecture.benchmarkFactors.knowledge *
    (corpus.benchmarkBias?.knowledge ?? 1);
  const alignment =
    round(aggregate * (0.75 + objectives.alignment)) *
    architecture.benchmarkFactors.alignment *
    (corpus.benchmarkBias?.alignment ?? 1);
  return (knowledge + alignment) / 2;
}

function requiredComputeBudget(
  input: RivalModelLabPlanInput,
  corpus: CorpusDescriptor,
): number | undefined {
  const doctrineTarget = capabilityFromCompute(
    input.doctrineComputeBudgetGpuDays,
    input.algorithmicEfficiency,
    input.doctrineDataQuality,
    input.doctrineParameterCountB,
    input.trainingRules,
  );
  const realizationFloor =
    1 -
    clamp(
      input.rules.realization.maximumVariationFraction,
      0,
      0.99,
    );
  const conservativeTarget = doctrineTarget / realizationFloor;
  let lower = 0;
  let upper = Math.max(1, input.doctrineComputeBudgetGpuDays);
  const maximumComputeBudget = 1_000_000_000;

  while (
    projectedCompatibility(input, upper, corpus) < conservativeTarget &&
    upper < maximumComputeBudget
  ) {
    lower = upper;
    upper = Math.min(maximumComputeBudget, upper * 2);
  }
  if (
    projectedCompatibility(input, upper, corpus) < conservativeTarget
  ) {
    return undefined;
  }

  for (let iteration = 0; iteration < 64; iteration += 1) {
    const midpoint = (lower + upper) / 2;
    if (
      projectedCompatibility(input, midpoint, corpus) >=
      conservativeTarget
    ) {
      upper = midpoint;
    } else {
      lower = midpoint;
    }
  }
  return Math.ceil(upper);
}

/**
 * Build one immutable canonical rich-start command for an autonomous lab.
 * Validation and mutation stay in the shared engine action executor.
 */
export function createRivalModelLabStartAction(
  input: RivalModelLabPlanInput,
): RichStartAction | undefined {
  const allocationPolicyId = input.rules.allocationPolicyIds[0];
  if (
    !input.rules.enabled ||
    !allocationPolicyId ||
    !Number.isSafeInteger(input.runSequence) ||
    input.runSequence < 1 ||
    !positive(input.doctrineParameterCountB) ||
    !positive(input.doctrineComputeBudgetGpuDays) ||
    !positive(input.algorithmicEfficiency) ||
    !positive(input.doctrineDataQuality) ||
    !positive(input.maximumRequestedGpus) ||
    !positive(input.minimumTrainingDays) ||
    !positive(input.fleetGpus)
  ) {
    return undefined;
  }

  const corpus = selectedCorpus(input);
  if (!corpus) return undefined;
  const computeBudgetGpuDays = requiredComputeBudget(input, corpus);
  if (computeBudgetGpuDays === undefined) return undefined;

  const plannedTokensB = tokenBudget(computeBudgetGpuDays, input.rules);
  const selectedTokensB = Math.min(
    plannedTokensB,
    corpus.availableTokensB,
  );
  if (!positive(selectedTokensB)) return undefined;
  const requestedGpus = Math.min(
    input.maximumRequestedGpus,
    Math.max(
      1,
      Math.ceil(computeBudgetGpuDays / input.minimumTrainingDays),
    ),
  );

  const plan: TrainingPlan = Object.freeze({
    id: `${input.actorId}-plan-${input.runSequence}`,
    architectureId: ARCHITECTURE_BY_STRATEGY[input.strategy],
    parameterCountB: parameterCount(computeBudgetGpuDays, input.rules),
    tokenBudgetB: selectedTokensB,
    computeBudgetGpuDays,
    dataset: Object.freeze({
      slices: Object.freeze([
        Object.freeze({ corpusId: corpus.id, tokensB: selectedTokensB }),
      ]),
      totalTokensB: selectedTokensB,
      syntheticShare: syntheticShare(input, corpus.id),
    }),
    objectiveWeights: OBJECTIVES_BY_STRATEGY[input.strategy],
    allocationPolicyId,
  });

  return Object.freeze({
    type: 'startPretrain',
    name: input.name,
    plan,
    allocationSharePercent: Math.min(
      100,
      Math.max(
        0.000001,
        round((requestedGpus / input.fleetGpus) * 100),
      ),
    ),
  });
}

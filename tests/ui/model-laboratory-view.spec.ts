import { describe, expect, it } from 'vitest';
import type {
  ModelDemandExplanation,
  ModelIdentity,
} from '../../src/engine/models/contracts';
import type {
  CapabilityRange,
  ComputeOptimalGuidance,
  TrainingPlan,
  TrainingPlanValidationResult,
} from '../../src/engine/training/contracts';
import type { TrainingCheckpointRecord } from '../../src/engine/training/TrainingCheckpointRecorder';
import {
  buildActiveTrainingView,
  buildCompletedModelIdentityView,
  buildModelDemandExplanationView,
  buildTrainingCostQuoteView,
  buildTrainingPlanFormView,
  createSetTrainingAllocationAction,
  createStartPretrainAction,
} from '../../src/ui/modelLaboratoryView';
import { makeModel } from '../engine/fixtures';

const PLAN = {
  id: 'plan-code-pilot',
  architectureId: 'developer-transformer',
  parameterCountB: 10,
  tokenBudgetB: 200,
  computeBudgetGpuDays: 1_000,
  dataset: {
    slices: [
      { corpusId: 'licensed-code', tokensB: 120 },
      { corpusId: 'publisher-text', tokensB: 80 },
    ],
    totalTokensB: 200,
    syntheticShare: 0,
  },
  objectiveWeights: {
    knowledge: 0.2,
    reasoning: 0.25,
    coding: 0.45,
    alignment: 0.1,
  },
  allocationPolicyId: 'weighted-idle',
} as const satisfies TrainingPlan;

const PROJECTION = {
  p10: { knowledge: 54, reasoning: 58.5, coding: 67.5, alignment: 49.5 },
  p50: { knowledge: 60, reasoning: 65, coding: 75, alignment: 55 },
  p90: { knowledge: 66, reasoning: 71.5, coding: 82.5, alignment: 60.5 },
  confidence: 0.8,
  reasons: [
    {
      code: 'data-quality',
      message: 'Owned code and publisher corpora support this range.',
    },
  ],
} as const satisfies CapabilityRange;

const GUIDANCE = {
  recommendedParameterCountB: 10,
  recommendedTokenBudgetB: 200,
  parameterStatus: 'balanced',
  tokenStatus: 'balanced',
  reasons: [
    {
      code: 'parameter-balance',
      message: 'The parameter count is near the compute-optimal range.',
    },
    {
      code: 'token-balance',
      message: 'The token budget is near the compute-optimal range.',
    },
  ],
} as const satisfies ComputeOptimalGuidance;

const VALID = {
  valid: true,
  issues: [],
} as const satisfies TrainingPlanValidationResult;

const INVALID = {
  valid: false,
  issues: [
    {
      code: 'unowned-corpus',
      path: 'dataset.slices',
      message: 'The dataset contains a corpus that this lab does not own.',
    },
    {
      code: 'dataset-total-mismatch',
      path: 'dataset.totalTokensB',
      message: 'The dataset token total must equal its corpus allocations.',
    },
  ],
} as const satisfies TrainingPlanValidationResult;

const DRAFT = {
  modelName: 'Code Pilot',
  plan: PLAN,
  initialAllocationSharePercent: 60,
} as const;

function planView(validation: TrainingPlanValidationResult = VALID) {
  const costQuote = buildTrainingCostQuoteView({
    plan: DRAFT.plan,
    market: {
      rentPerGpuQuarterUsd: 9_000,
      daysPerQuarter: 90,
      servingModels: [
        { revenueUsdPerDay: 1_200, costUsdPerDay: 300, gpusUsed: 3 },
        { revenueUsdPerDay: 500, costUsdPerDay: 800, gpusUsed: 2 },
      ],
    },
  });
  return buildTrainingPlanFormView({
    draft: DRAFT,
    architectures: [
      {
        id: 'developer-transformer',
        label: 'Developer Transformer',
        description: 'Strong coding and tool-use identity.',
        available: true,
      },
      {
        id: 'frontier-moe',
        label: 'Frontier MoE',
        description: 'Requires research that this lab does not have.',
        available: false,
      },
    ],
    corpora: [
      {
        id: 'licensed-code',
        label: 'Licensed Code',
        availableTokensB: 120,
        owned: true,
      },
      {
        id: 'publisher-text',
        label: 'Publisher Text',
        availableTokensB: 80,
        owned: true,
      },
      {
        id: 'private-conversations',
        label: 'Private Conversations',
        availableTokensB: 500,
        owned: false,
      },
    ],
    validation,
    projection: PROJECTION,
    guidance: GUIDANCE,
    costQuote,
  });
}

function checkpointRecord(
  runSequence: number,
  investedGpuDays: number,
  losses: readonly number[],
): TrainingCheckpointRecord {
  const progressThresholds = [0.25, 0.5, 0.75, 1];
  return {
    key: { actorId: 'player', runSequence },
    targetGpuDays: 100,
    initialLoss: 4,
    projectedFinalBenchmarks: {
      knowledge: 60,
      reasoning: 65,
      coding: 75,
      alignment: 55,
    },
    investedGpuDays,
    complete: investedGpuDays >= 100,
    checkpoints: losses.map((loss, index) => ({
      progress: progressThresholds[index]!,
      investedGpuDays: progressThresholds[index]! * 100,
      loss,
      projectedBenchmarks: {
        knowledge: 30 + index * 10,
        reasoning: 32.5 + index * 10,
        coding: 37.5 + index * 10,
        alignment: 27.5 + index * 10,
      },
    })),
  };
}

describe('v0.5 model-laboratory UI view contract', () => {
  it('shows selectable architecture, parameter, token, and owned-corpus inputs', () => {
    const view = planView();

    expect(view.modelName).toBe('Code Pilot');
    expect(view.selectedArchitectureId).toBe('developer-transformer');
    expect(view.parameterCountB).toBe(10);
    expect(view.tokenBudgetB).toBe(200);
    expect(view.computeBudgetGpuDays).toBe(1_000);
    expect(view.dataset).toEqual(PLAN.dataset);
    expect(view.architectureOptions.map((option) => option.id)).toEqual([
      'developer-transformer',
    ]);
    expect(view.ownedCorpusOptions.map((option) => option.id)).toEqual([
      'licensed-code',
      'publisher-text',
    ]);
    expect(view.ownedCorpusOptions).not.toContainEqual(
      expect.objectContaining({ id: 'private-conversations' }),
    );
    expect(view.canStart).toBe(true);
  });

  it('derives an inspectable live-market snapshot and delegates the economic quote', () => {
    const input = {
      plan: PLAN,
      market: {
        rentPerGpuQuarterUsd: 9_000,
        daysPerQuarter: 90,
        servingModels: [
          { revenueUsdPerDay: 1_200, costUsdPerDay: 300, gpusUsed: 3 },
          { revenueUsdPerDay: 500, costUsdPerDay: 800, gpusUsed: 2 },
        ],
      },
    } as const;
    const before = structuredClone(input);

    const view = buildTrainingCostQuoteView(input);

    expect(view.marketSnapshot).toEqual({
      opportunityCostPerGpuDayUsd: 120,
      replacementCostPerGpuDayUsd: 100,
    });
    expect(view.quote).toEqual({
      computeBudgetGpuDays: 1_000,
      opportunityCostUsd: 120_000,
      replacementCostUsd: 100_000,
      totalEconomicCostUsd: 220_000,
    });
    expect(input).toEqual(before);
    expect(Object.isFrozen(view)).toBe(true);
    expect(Object.isFrozen(view.marketSnapshot)).toBe(true);
    expect(Object.isFrozen(view.quote)).toBe(true);

    const largerPlan = buildTrainingCostQuoteView({
      ...input,
      plan: { ...PLAN, computeBudgetGpuDays: 2_000 },
    });
    const tighterMarket = buildTrainingCostQuoteView({
      ...input,
      market: { ...input.market, rentPerGpuQuarterUsd: 18_000 },
    });
    expect(largerPlan.quote.totalEconomicCostUsd).toBe(440_000);
    expect(tighterMarket.quote.totalEconomicCostUsd).toBe(320_000);
    expect(planView().costQuote).toEqual(view);

    const extreme = buildTrainingCostQuoteView({
      plan: { ...PLAN, computeBudgetGpuDays: Number.MAX_VALUE },
      market: {
        rentPerGpuQuarterUsd: Number.MAX_VALUE,
        daysPerQuarter: Number.MIN_VALUE,
        servingModels: [
          {
            revenueUsdPerDay: Number.MAX_VALUE,
            costUsdPerDay: 0,
            gpusUsed: Number.MIN_VALUE,
          },
        ],
      },
    });
    for (const value of [
      ...Object.values(extreme.marketSnapshot),
      ...Object.values(extreme.quote),
    ]) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
    }
  });

  it('keeps the four-benchmark p10/p50/p90 range and plain guidance separate', () => {
    const view = planView();

    expect(view.projection.confidence).toBe(0.8);
    expect(view.projection.benchmarks).toEqual([
      { id: 'knowledge', p10: 54, p50: 60, p90: 66 },
      { id: 'reasoning', p10: 58.5, p50: 65, p90: 71.5 },
      { id: 'coding', p10: 67.5, p50: 75, p90: 82.5 },
      { id: 'alignment', p10: 49.5, p50: 55, p90: 60.5 },
    ]);
    expect(view.projection.reasons).toEqual(PROJECTION.reasons);
    expect(view.guidance).toEqual(GUIDANCE);
    expect(view.guidance.reasons.map((reason) => reason.code)).toEqual([
      'parameter-balance',
      'token-balance',
    ]);
  });

  it('surfaces stable validator reasons and does not make an invalid plan startable', () => {
    const view = planView(INVALID);

    expect(view.canStart).toBe(false);
    expect(view.validationReasons).toEqual(INVALID.issues);
    expect(view.validationReasons.map((reason) => reason.code)).toEqual([
      'unowned-corpus',
      'dataset-total-mismatch',
    ]);
    expect(view.projection.reasons).toEqual(PROJECTION.reasons);
    expect(view.guidance.reasons).toEqual(GUIDANCE.reasons);
  });

  it('creates the canonical rich start action only from a valid draft', () => {
    expect(createStartPretrainAction({ draft: DRAFT, validation: VALID })).toEqual({
      type: 'startPretrain',
      name: 'Code Pilot',
      plan: PLAN,
      initialAllocationSharePercent: 60,
    });
    expect(
      createStartPretrainAction({ draft: DRAFT, validation: INVALID }),
    ).toBeUndefined();
  });

  it('shows active shares, authoritative assignments, and checkpoint loss progress', () => {
    const view = buildActiveTrainingView({
      assignableGpus: 100,
      runs: [
        {
          runId: 'run-code',
          modelName: 'Code Pilot',
          sharePercent: 70,
          assignedGpus: 70,
          checkpointRecord: checkpointRecord(17, 50, [2.4, 1.5]),
        },
        {
          runId: 'run-trust',
          modelName: 'Trust Core',
          sharePercent: 30,
          assignedGpus: 30,
          checkpointRecord: checkpointRecord(18, 25, [2.1]),
        },
      ],
    });

    expect(view.totalSharePercent).toBe(100);
    expect(view.remainingSharePercent).toBe(0);
    expect(view.overAllocated).toBe(false);
    expect(view.allocationIssue).toBeUndefined();
    expect(view.rows[0]).toMatchObject({
      runId: 'run-code',
      sharePercent: 70,
      assignedGpus: 70,
      progressPercent: 50,
      latestLoss: 1.5,
    });
    expect(view.rows[0]?.checkpoints).toEqual([
      { progressPercent: 25, investedGpuDays: 25, loss: 2.4 },
      { progressPercent: 50, investedGpuDays: 50, loss: 1.5 },
    ]);
  });

  it('makes an over-100-percent state explicit instead of hiding it', () => {
    const view = buildActiveTrainingView({
      assignableGpus: 100,
      runs: [
        {
          runId: 'run-code',
          modelName: 'Code Pilot',
          sharePercent: 70,
          assignedGpus: 65,
          checkpointRecord: checkpointRecord(17, 50, [2.4, 1.5]),
        },
        {
          runId: 'run-trust',
          modelName: 'Trust Core',
          sharePercent: 40,
          assignedGpus: 35,
          checkpointRecord: checkpointRecord(18, 25, [2.1]),
        },
      ],
    });

    expect(view.totalSharePercent).toBe(110);
    expect(view.overAllocated).toBe(true);
    expect(view.allocationIssue).toEqual({
      code: 'allocation-over-capacity',
      message: 'Active training allocations use 110%. The total must be 100% or less.',
    });
  });

  it('creates one bounded canonical allocation action for a native range control', () => {
    expect(
      createSetTrainingAllocationAction({
        runId: 'run-code',
        sharePercent: 70,
      }),
    ).toEqual({
      type: 'setTrainingAllocation',
      runId: 'run-code',
      sharePercent: 70,
    });
    expect(
      createSetTrainingAllocationAction({ runId: 'run-code', sharePercent: -1 }),
    ).toBeUndefined();
    expect(
      createSetTrainingAllocationAction({ runId: 'run-code', sharePercent: 101 }),
    ).toBeUndefined();
  });

  it('shows realized benchmark identity and provenance beside, not inside, legacy capability', () => {
    const model = makeModel({
      id: 'model-code-pilot',
      name: 'Code Pilot',
      status: 'ready',
      stats: {
        capability: 60,
        knowledge: 70,
        alignment: 50,
        efficiency: 64,
        safety: 58,
      },
    });
    const identity = {
      benchmarks: {
        knowledge: 72,
        reasoning: 76,
        coding: 92,
        alignment: 60,
      },
      compatibilityCapability: 75,
      architectureTraits: [
        {
          id: 'tool-use',
          label: 'Tool Use',
          description: 'Strong structured tool interaction.',
          strength: 0.82,
          segmentFactors: {
            developers: 1.35,
            enterprise: 1,
            massMarket: 1,
          },
        },
      ],
      earnedPerceptions: {
        reliability: 0.5,
        steerability: 0.5,
        priceFairness: 0.5,
      },
      datasetEffects: {
        selection: PLAN.dataset,
        dataQualityFactor: 1.1,
        benchmarkBias: {
          knowledge: 1,
          reasoning: 1,
          coding: 1.1,
          alignment: 1,
        },
        segmentBias: {
          developers: 1.3,
          enterprise: 1,
          massMarket: 1,
        },
      },
      provenance: {
        actorId: 'player',
        runSequence: 17,
        planId: PLAN.id,
        architectureId: PLAN.architectureId,
        rulesetId: 'v0.5.0',
        seed: 42,
        dataset: PLAN.dataset,
      },
    } as const satisfies ModelIdentity;

    const view = buildCompletedModelIdentityView({ model, identity });

    expect(view.compatibilityCapability).toBe(60);
    expect(view.compatibilityCapability).not.toBe(
      identity.compatibilityCapability,
    );
    expect(view).not.toHaveProperty('identityCompatibilityCapability');
    expect(view.benchmarks).toEqual([
      { id: 'knowledge', value: 72 },
      { id: 'reasoning', value: 76 },
      { id: 'coding', value: 92 },
      { id: 'alignment', value: 60 },
    ]);
    expect(view.provenance).toEqual({
      actorId: 'player',
      runSequence: 17,
      planId: 'plan-code-pilot',
      architectureId: 'developer-transformer',
      rulesetId: 'v0.5.0',
      seed: 42,
      corpusIds: ['licensed-code', 'publisher-text'],
    });
  });

  it('copies stored demand strengths and named terms without recomputing them', () => {
    const explanation = {
      segments: [
        {
          segment: 'developers',
          strength: 1.73,
          terms: [
            {
              sourceKind: 'benchmark',
              sourceId: 'coding',
              multiplier: 1.4,
              message: 'Coding benchmark lifts developer demand.',
            },
            {
              sourceKind: 'trait',
              sourceId: 'tool-use',
              multiplier: 1.2,
              message: 'Tool use fits developer workflows.',
            },
          ],
        },
        {
          segment: 'enterprise',
          strength: 0.91,
          terms: [
            {
              sourceKind: 'perception',
              sourceId: 'reliability',
              multiplier: 0.91,
              message: 'Reliability limits enterprise demand.',
            },
          ],
        },
      ],
    } as const satisfies ModelDemandExplanation;
    const before = structuredClone(explanation);

    const view = buildModelDemandExplanationView(explanation);

    expect(view.segments).toEqual(explanation.segments);
    expect(view.segments[0]?.strength).toBe(1.73);
    expect(
      view.segments[0]?.terms.reduce(
        (product, term) => product * term.multiplier,
        1,
      ),
    ).toBeCloseTo(1.68);
    expect(explanation).toEqual(before);
    expect(view.segments).not.toBe(explanation.segments);
    expect(view.segments[0]?.terms).not.toBe(explanation.segments[0]?.terms);
    expect(Object.isFrozen(view)).toBe(true);
  });
});

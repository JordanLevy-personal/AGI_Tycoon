import { describe, expect, it } from 'vitest';
import { capabilityFromCompute } from '../../src/engine/_scaling';
import { modelSegmentDemandUtility } from '../../src/engine/_demand';
import {
  CURRENT_RULESET_ID,
  LEGACY_V05_RULESET_ID,
  resolveRuleset,
} from '../../src/engine/core/rules';
import {
  applyActions,
  applyRivalActions,
  runDay,
} from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type {
  GameState,
  ModelEntity,
  PlayerAction,
} from '../../src/engine/types';
import type { TrainingPlan } from '../../src/engine/training/contracts';
import { deepFreeze } from './training/fixtures';
import { makeModel } from './fixtures';

function balancedPlan(
  overrides: Partial<TrainingPlan> = {},
): TrainingPlan {
  return {
    id: 'balanced-public-web',
    architectureId: 'balanced-dense',
    parameterCountB: 10,
    tokenBudgetB: 200,
    computeBudgetGpuDays: 1_000,
    dataset: {
      slices: [{ corpusId: 'public-web', tokensB: 200 }],
      totalTokensB: 200,
      syntheticShare: 0,
    },
    objectiveWeights: {
      knowledge: 0.25,
      reasoning: 0.25,
      coding: 0.25,
      alignment: 0.25,
    },
    allocationPolicyId: 'weighted-idle',
    ...overrides,
  };
}

function richStart(
  name: string,
  plan: TrainingPlan,
  allocationSharePercent = 100,
): PlayerAction {
  return {
    type: 'startPretrain',
    name,
    plan,
    allocationSharePercent,
  } as unknown as PlayerAction;
}

function quietState(seed = 50_001): GameState {
  const state = createInitialState(seed, {
    rulesetId: LEGACY_V05_RULESET_ID,
  });
  state.rivals = [];
  state.models[0].demandBase = 0;
  state.company.gpus = 100;
  state.company.rentedGpus = 0;
  return state;
}

describe('v0.5 model laboratory engine integration', () => {
  it('starts an immutable rich plan through the canonical action and records durable evidence', () => {
    const state = quietState();
    const plan = deepFreeze(balancedPlan());
    const action = deepFreeze(richStart('Atlas', plan, 70));
    const source = structuredClone({ state, action });

    const result = applyActions(state, [action]);
    const run = result.state.trainingRuns[0];

    expect({ state, action }).toEqual(source);
    expect(result.actorActions).toMatchObject([
      { actorId: 'player', origin: 'player', outcome: 'accepted' },
    ]);
    expect(result.state.rulesetId).toBe('v0.5.0');
    expect(result.state.nextTrainingRunSequence).toBe(2);
    expect(run).toMatchObject({
      kind: 'pretrain',
      runSequence: 1,
      plan,
      allocation: { sharePercent: 70 },
      checkpointRecord: {
        key: { actorId: 'player', runSequence: 1 },
        investedGpuDays: 0,
        checkpoints: [],
      },
      datasetEvidence: {
        selection: plan.dataset,
        dataQualityFactor: 1,
      },
      projection: { confidence: 0.8 },
    });
    expect(run.plan).not.toBe(plan);
    expect(run.targetGpuDays).toBe(plan.computeBudgetGpuDays);
    expect(run.projection!.p10.knowledge).toBeLessThan(
      run.projection!.p50.knowledge,
    );
    expect(run.projection!.p50.knowledge).toBeLessThan(
      run.projection!.p90.knowledge,
    );
    const expectedCompatibility = capabilityFromCompute(
      plan.computeBudgetGpuDays,
      state.research.multipliers.algoEfficiency,
      1,
      plan.parameterCountB,
      resolveRuleset(result.state).training,
    );
    expect(
      (run.projection!.p50.knowledge + run.projection!.p50.alignment) / 2,
    ).toBeCloseTo(expectedCompatibility, 6);
    expect(result.state.models.at(-1)).toMatchObject({
      name: 'Atlas',
      paramsB: plan.parameterCountB,
      status: 'training',
      segmentBias: undefined,
    });
  });

  it('uses the same rich plan law for a player and rival without sharing actor provenance', () => {
    const source = createInitialState(50_002, {
      rulesetId: LEGACY_V05_RULESET_ID,
    });
    const rival = source.rivals[0];
    source.company = structuredClone(rival.company);
    source.models = structuredClone(rival.models);
    source.trainingRuns = [];
    source.research = structuredClone(rival.research);
    source.dataSources = [...rival.dataSources];
    source.nextTrainingRunSequence = 1;
    rival.trainingRuns = [];
    rival.nextTrainingRunSequence = 1;
    const action = richStart('Parity', balancedPlan(), 100);

    const player = applyActions(source, [action]).state.trainingRuns[0];
    const rivalResult = applyRivalActions(source, rival.id, [action]);
    const rivalRun = rivalResult.state.rivals[0].trainingRuns[0];

    expect(player.plan).toEqual(rivalRun.plan);
    expect(player.projection).toEqual(rivalRun.projection);
    expect(player.datasetEvidence).toEqual(rivalRun.datasetEvidence);
    expect(player.allocation).toEqual(rivalRun.allocation);
    expect(player.checkpointRecord!.key).toEqual({
      actorId: 'player',
      runSequence: 1,
    });
    expect(rivalRun.checkpointRecord!.key).toEqual({
      actorId: rival.id,
      runSequence: 1,
    });
    expect(rivalResult.actorActions[0]).toMatchObject({
      actorId: rival.id,
      origin: 'rival',
      outcome: 'accepted',
    });
  });

  it('changes a rich run allocation through the same player and rival action path', () => {
    const source = createInitialState(50_006, {
      rulesetId: LEGACY_V05_RULESET_ID,
    });
    const rival = source.rivals[0];
    source.company = structuredClone(rival.company);
    source.models = structuredClone(rival.models);
    source.trainingRuns = [];
    source.research = structuredClone(rival.research);
    source.dataSources = [...rival.dataSources];
    source.nextTrainingRunSequence = 1;
    rival.trainingRuns = [];
    rival.nextTrainingRunSequence = 1;
    const plan = balancedPlan({ id: 'allocation-parity' });
    const playerStarted = applyActions(source, [
      richStart('Player Allocation', plan, 70),
    ]);
    const bothStarted = applyRivalActions(playerStarted.state, rival.id, [
      richStart('Rival Allocation', plan, 70),
    ]);
    const playerRun = bothStarted.state.trainingRuns[0];
    const rivalRun = bothStarted.state.rivals[0].trainingRuns[0];
    const snapshot = structuredClone(bothStarted.state);
    const playerAction: PlayerAction = {
      type: 'setTrainingAllocation',
      runId: playerRun.id,
      sharePercent: 35,
    };
    const rivalAction: PlayerAction = {
      type: 'setTrainingAllocation',
      runId: rivalRun.id,
      sharePercent: 35,
    };

    const playerResult = applyActions(bothStarted.state, [playerAction]);
    const rivalResult = applyRivalActions(
      bothStarted.state,
      rival.id,
      [rivalAction],
    );

    expect(bothStarted.state).toEqual(snapshot);
    expect(playerResult.warnings).toEqual([]);
    expect(rivalResult.warnings).toEqual([]);
    expect(playerResult.actorActions[0]).toMatchObject({
      actorId: 'player',
      origin: 'player',
      action: playerAction,
      outcome: 'accepted',
    });
    expect(rivalResult.actorActions[0]).toMatchObject({
      actorId: rival.id,
      origin: 'rival',
      action: rivalAction,
      outcome: 'accepted',
    });
    expect(playerResult.state.trainingRuns[0].allocation).toEqual({
      runId: playerRun.id,
      sharePercent: 35,
    });
    expect(rivalResult.state.rivals[0].trainingRuns[0].allocation).toEqual({
      runId: rivalRun.id,
      sharePercent: 35,
    });
  });

  it('weights concurrent idle GPU work, releases completed capacity, and records checkpoints', () => {
    const state = quietState(50_003);
    const long = balancedPlan({
      id: 'long',
      computeBudgetGpuDays: 1_000,
    });
    const short = balancedPlan({
      id: 'short',
      computeBudgetGpuDays: 20,
    });
    const started = applyActions(state, [
      richStart('Long', long, 100),
      richStart('Short', short, 30),
    ]).state;

    const first = runDay(started, []);
    const longAfterFirst = first.state.trainingRuns.find(
      (run) => run.plan?.id === 'long',
    );
    const shortModel = first.state.models.find((model) => model.name === 'Short');

    expect(first.dayStats.reservedGpus).toBeLessThanOrEqual(100);
    expect(longAfterFirst).toMatchObject({
      investedGpuDays: 80,
      lastInvestedGpus: 80,
      allocation: { sharePercent: 100 },
    });
    expect(shortModel?.status).toBe('ready');

    const second = runDay(first.state, []);
    const longAfterSecond = second.state.trainingRuns.find(
      (run) => run.plan?.id === 'long',
    );
    expect(longAfterSecond).toMatchObject({
      investedGpuDays: 180,
      lastInvestedGpus: 100,
    });
    expect(longAfterSecond?.checkpointRecord?.checkpoints).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ progress: 0.1, investedGpuDays: 100 }),
      ]),
    );
  });

  it('completes one seeded identity with a fixed curve and the compatibility invariant', () => {
    const state = quietState(50_004);
    const plan = balancedPlan({ computeBudgetGpuDays: 100 });
    const started = applyActions(state, [richStart('Realized', plan)]).state;
    const completed = runDay(started, []).state;
    const model = completed.models.find((candidate) => candidate.name === 'Realized');

    expect(model).toMatchObject({
      status: 'ready',
      identity: {
        provenance: {
          actorId: 'player',
          runSequence: 1,
          planId: plan.id,
          architectureId: plan.architectureId,
          rulesetId: 'v0.5.0',
          seed: state.seed,
        },
        earnedPerceptions: {
          reliability: 0,
          steerability: 0,
          priceFairness: 0,
        },
      },
      trainingRealization: {
        key: { actorId: 'player', runSequence: 1 },
        seed: state.seed,
        curve: { complete: true },
      },
    });
    expect(model?.trainingRealization?.curve.checkpoints).toHaveLength(5);
    expect(model?.stats.knowledge).toBe(model?.identity?.benchmarks.knowledge);
    expect(model?.stats.alignment).toBe(model?.identity?.benchmarks.alignment);
    expect(model?.stats.capability).toBeCloseTo(
      ((model?.stats.knowledge ?? 0) + (model?.stats.alignment ?? 0)) / 2,
      12,
    );
    expect(model?.stats.capability).toBe(
      model?.identity?.compatibilityCapability,
    );
  });

  it('applies rich dataset demand evidence once and keeps v0.4 rich actions disabled', () => {
    const neutralIdentity = {
      benchmarks: {
        knowledge: 50,
        reasoning: 50,
        coding: 50,
        alignment: 50,
      },
      compatibilityCapability: 50,
      architectureTraits: [],
      earnedPerceptions: {
        reliability: 0,
        steerability: 0,
        priceFairness: 0,
      },
      datasetEffects: {
        selection: {
          slices: [{ corpusId: 'licensed-code', tokensB: 200 }],
          totalTokensB: 200,
          syntheticShare: 0,
        },
        dataQualityFactor: 1,
        benchmarkBias: {
          knowledge: 1,
          reasoning: 1,
          coding: 1,
          alignment: 1,
        },
        segmentBias: {
          developers: 1.25,
          enterprise: 1,
          massMarket: 1,
        },
      },
      provenance: {
        actorId: 'player',
        runSequence: 1,
        planId: 'dataset-once',
        architectureId: 'balanced-dense',
        rulesetId: 'v0.5.0',
        seed: 1,
        dataset: {
          slices: [{ corpusId: 'licensed-code', tokensB: 200 }],
          totalTokensB: 200,
          syntheticShare: 0,
        },
      },
    } as const;
    const rich = makeModel({
      identity: neutralIdentity,
      segmentBias: { developers: 99 },
    } as Partial<ModelEntity>);
    const neutral = makeModel({
      identity: {
        ...neutralIdentity,
        datasetEffects: {
          ...neutralIdentity.datasetEffects,
          segmentBias: {
            developers: 1,
            enterprise: 1,
            massMarket: 1,
          },
        },
      },
      segmentBias: { developers: 99 },
    } as Partial<ModelEntity>);

    expect(
      modelSegmentDemandUtility(rich, 'developers') /
        modelSegmentDemandUtility(neutral, 'developers'),
    ).toBeCloseTo(1.25, 10);

    const legacy = createInitialState(50_005, {
      rulesetId: 'v0.4.0' as typeof CURRENT_RULESET_ID,
    });
    const rejected = applyActions(legacy, [
      richStart('Too New', balancedPlan()),
    ]);
    expect(rejected.actorActions[0]).toMatchObject({ outcome: 'rejected' });
    expect(rejected.state.trainingRuns).toHaveLength(0);
  });
});

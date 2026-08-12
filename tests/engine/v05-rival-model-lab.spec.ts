import { describe, expect, it } from 'vitest';
import { planRivalDecision } from '../../src/engine/ai/RivalPolicy';
import { resolveRuleset } from '../../src/engine/core/rules';
import {
  MODEL_LAB_ARCHITECTURE_DEFINITIONS,
  resolveOwnedModelLabCorpusIds,
} from '../../src/engine/modelLab/catalogs';
import {
  applyRivalActions,
  runDay,
} from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import { createTrainingPlanValidator } from '../../src/engine/training/TrainingPlanValidator';
import type { TrainingPlan } from '../../src/engine/training/contracts';
import type {
  ActorDayStats,
  PlayerAction,
} from '../../src/engine/types';
import { makeModel, makeRival, makeState } from './fixtures';

type RichStartAction = Extract<
  Extract<PlayerAction, { type: 'startPretrain' }>,
  { plan: TrainingPlan }
>;

function isRichStartAction(action: PlayerAction): action is RichStartAction {
  return action.type === 'startPretrain' && 'plan' in action;
}

function allocationSharePercent(action: RichStartAction): number {
  return 'allocationSharePercent' in action
    ? action.allocationSharePercent
    : action.initialAllocationSharePercent;
}

function settledServiceEvidence(
  actorId: string,
  modelIds: readonly string[],
): ActorDayStats {
  return {
    day: 9,
    actorId,
    actorKind: 'rival',
    labName: 'FrontierMax',
    strategyId: 'frontier',
    cash: 40_000_000,
    demandTokens: 9_000,
    servedTokens: 9_000,
    segmentDemand: {
      developers: 3_000,
      enterprise: 3_000,
      massMarket: 3_000,
    },
    segmentServed: {
      developers: 3_000,
      enterprise: 3_000,
      massMarket: 3_000,
    },
    revenueToday: 400_000,
    costToday: 200_000,
    netToday: 200_000,
    models: modelIds.map((modelId) => ({
      modelId,
      revenue: 200_000,
      cost: 100_000,
    })),
    degradation: 0,
    ownedGpus: 220,
    rentedGpus: 0,
    reservedGpus: 0,
    freeGpus: 100,
    gpusServing: 120,
    gpusRequested: 120,
    trust: 55,
    trustDelta: 0,
    sentiment: 50,
    momentum: 0,
  };
}

describe('v0.5 live rival model laboratory contracts', () => {
  it('emits one accepted rich plan and realizes canonical identity evidence', () => {
    const initial = createInitialState(505_101, { rulesetId: 'v0.5.0' });
    const firstDay = runDay(initial, []);
    const startOutcome = firstDay.actorActions.find(
      (outcome) =>
        outcome.origin === 'rival' &&
        outcome.outcome === 'accepted' &&
        outcome.action.type === 'startPretrain',
    );

    expect(startOutcome).toBeDefined();
    if (!startOutcome) return;
    expect(startOutcome.actorId).not.toBe('player');
    expect(isRichStartAction(startOutcome.action)).toBe(true);
    if (!isRichStartAction(startOutcome.action)) return;

    const action = startOutcome.action;
    const startedRival = firstDay.state.rivals.find(
      (rival) => rival.id === startOutcome.actorId,
    );
    const openingCapability = initial.rivals.find(
      (rival) => rival.id === startOutcome.actorId,
    )?.capability;
    expect(startedRival).toBeDefined();
    expect(openingCapability).toBeDefined();
    if (!startedRival || openingCapability === undefined) return;

    expect(action).not.toHaveProperty('targetGpuDays');
    expect(action).not.toHaveProperty('reservedGpus');
    expect(action).not.toHaveProperty('paramsB');
    expect(allocationSharePercent(action)).toBeGreaterThan(0);
    expect(allocationSharePercent(action)).toBeLessThanOrEqual(100);

    const rules = resolveRuleset(firstDay.state);
    const validation = createTrainingPlanValidator().validate(action.plan, {
      actorId: startOutcome.actorId,
      availableArchitectureIds: MODEL_LAB_ARCHITECTURE_DEFINITIONS.map(
        (architecture) => architecture.id,
      ),
      ownedCorpusIds: resolveOwnedModelLabCorpusIds(startedRival.dataSources),
      availableAllocationPolicyIds: rules.modelLab.allocationPolicyIds,
    });
    expect(validation).toEqual({ valid: true, issues: [] });
    expect(action.plan.dataset.totalTokensB).toBe(
      action.plan.dataset.slices.reduce(
        (total, slice) => total + slice.tokensB,
        0,
      ),
    );
    expect(
      Object.values(action.plan.objectiveWeights).reduce(
        (total, weight) => total + weight,
        0,
      ),
    ).toBeCloseTo(1, 12);

    const storedRun = startedRival.trainingRuns.find(
      (run) => run.plan?.id === action.plan.id,
    );
    expect(storedRun).toBeDefined();
    if (!storedRun) return;
    expect(storedRun).toMatchObject({
      plan: action.plan,
      allocation: { sharePercent: allocationSharePercent(action) },
      checkpointRecord: {
        key: {
          actorId: startOutcome.actorId,
          runSequence: storedRun.runSequence,
        },
      },
    });
    expect(storedRun.runSequence).toBeGreaterThan(0);
    expect(storedRun.datasetEvidence?.selection).toEqual(action.plan.dataset);
    expect(storedRun.projection).toBeDefined();
    for (const benchmark of rules.modelLab.estimator.benchmarkIds) {
      expect(storedRun.projection!.p10[benchmark]).toBeLessThanOrEqual(
        storedRun.projection!.p50[benchmark],
      );
      expect(storedRun.projection!.p50[benchmark]).toBeLessThanOrEqual(
        storedRun.projection!.p90[benchmark],
      );
    }

    let replay = firstDay.state;
    let completed = replay.rivals
      .find((rival) => rival.id === startOutcome.actorId)
      ?.models.find((model) => model.name === action.name && model.identity);
    for (let elapsedDays = 1; elapsedDays < 180 && !completed; elapsedDays += 1) {
      replay = runDay(replay, []).state;
      completed = replay.rivals
        .find((rival) => rival.id === startOutcome.actorId)
        ?.models.find((model) => model.name === action.name && model.identity);
    }

    expect(completed).toBeDefined();
    if (!completed?.identity || !completed.trainingRealization) return;
    expect(completed.identity.provenance).toMatchObject({
      actorId: startOutcome.actorId,
      runSequence: storedRun.runSequence,
      planId: action.plan.id,
      architectureId: action.plan.architectureId,
      rulesetId: 'v0.5.0',
    });
    expect(completed.trainingRealization).toMatchObject({
      key: {
        actorId: startOutcome.actorId,
        runSequence: storedRun.runSequence,
      },
      curve: { complete: true },
    });
    expect(completed.stats.knowledge).toBe(
      completed.identity.benchmarks.knowledge,
    );
    expect(completed.stats.alignment).toBe(
      completed.identity.benchmarks.alignment,
    );
    expect(completed.stats.capability).toBeCloseTo(
      (completed.identity.benchmarks.knowledge +
        completed.identity.benchmarks.alignment) /
        2,
      12,
    );
    expect(completed.stats.capability).toBe(
      completed.identity.compatibilityCapability,
    );
    expect(completed.stats.capability).toBeGreaterThan(openingCapability);
  });

  it('plans and accepts a distinct canonical price for each model in a two-model ladder', () => {
    const workhorse = makeModel({
      id: 'fm-workhorse',
      name: 'FM-2',
      status: 'serving',
      stats: {
        capability: 55,
        knowledge: 60,
        alignment: 50,
        efficiency: 70,
        safety: 55,
      },
      paramsB: 8,
      baseCapability: 55,
      price: 99,
      launchPrice: 99,
      demandBase: 0,
      releasedQuarter: 1,
    });
    const flagship = makeModel({
      id: 'fm-flagship',
      name: 'FM-3',
      status: 'serving',
      stats: {
        capability: 75,
        knowledge: 82,
        alignment: 68,
        efficiency: 50,
        safety: 60,
      },
      paramsB: 40,
      baseCapability: 75,
      price: 99,
      launchPrice: 99,
      demandBase: 0,
      releasedQuarter: 2,
    });
    const rival = makeRival({
      id: 'frontiermax',
      strategy: 'frontier',
      modelName: flagship.name,
      modelVersion: 3,
      capability: flagship.stats.capability,
      price: flagship.price,
      lastReleaseQuarter: 2,
      models: [workhorse, flagship],
      lastDayStats: settledServiceEvidence('frontiermax', [
        workhorse.id,
        flagship.id,
      ]),
    });
    const state = makeState({
      rulesetId: 'v0.5.0',
      rivals: [rival],
    });
    const rules = resolveRuleset(state);

    const plan = planRivalDecision({
      day: 10,
      quarter: 2,
      playerBestCapability: 80,
      benchmarkCeiling: 100,
      rival,
      servingForecastGpus: 120,
      marketOffers: [
        {
          actorId: 'player',
          capability: 80,
          price: 10,
        },
      ],
      trainingRules: rules.training,
      modelLabRules: rules.modelLab,
      rivalRules: rules.rivals,
    });
    const priceActions = plan.actions.filter(
      (action): action is Extract<PlayerAction, { type: 'setPrice' }> =>
        action.type === 'setPrice',
    );

    expect(priceActions.map((action) => action.modelId).sort()).toEqual(
      [workhorse.id, flagship.id].sort(),
    );
    expect(new Set(priceActions.map((action) => action.price)).size).toBe(2);
    const applied = applyRivalActions(state, rival.id, priceActions);
    expect(applied.actorActions).toHaveLength(2);
    expect(applied.actorActions.every((outcome) => outcome.outcome === 'accepted'))
      .toBe(true);

    const repriced = applied.state.rivals[0]!.models;
    const workhorsePrice = repriced.find(
      (model) => model.id === workhorse.id,
    )!.price;
    const flagshipPrice = repriced.find(
      (model) => model.id === flagship.id,
    )!.price;
    expect(new Set([workhorsePrice, flagshipPrice]).size).toBe(2);
    expect(flagshipPrice).toBeGreaterThan(workhorsePrice);
  });

  it('replays v0.4 rival training with legacy actions and no rich identity', () => {
    let replay = createInitialState(505_102, { rulesetId: 'v0.4.0' });
    const acceptedStarts: Array<
      Extract<PlayerAction, { type: 'startPretrain' }>
    > = [];

    for (let elapsedDays = 0; elapsedDays < 90; elapsedDays += 1) {
      const result = runDay(replay, []);
      for (const outcome of result.actorActions) {
        if (
          outcome.origin === 'rival' &&
          outcome.outcome === 'accepted' &&
          outcome.action.type === 'startPretrain'
        ) {
          acceptedStarts.push(outcome.action);
        }
      }
      for (const rival of result.state.rivals) {
        for (const run of rival.trainingRuns) {
          expect(run.plan).toBeUndefined();
          expect(run.projection).toBeUndefined();
          expect(run.datasetEvidence).toBeUndefined();
          expect(run.allocation).toBeUndefined();
          expect(run.checkpointRecord).toBeUndefined();
        }
      }
      replay = result.state;
    }

    expect(acceptedStarts.length).toBeGreaterThan(0);
    for (const action of acceptedStarts) {
      expect(isRichStartAction(action)).toBe(false);
      if (!isRichStartAction(action)) {
        expect(action.targetGpuDays).toBeGreaterThan(0);
        expect(action.reservedGpus).toBeGreaterThan(0);
      }
    }
    expect(resolveRuleset(replay).modelLab.enabled).toBe(false);
    for (const rival of replay.rivals) {
      for (const model of rival.models) {
        expect(model.identity).toBeUndefined();
        expect(model.trainingRealization).toBeUndefined();
        expect(model.demandExplanation).toBeUndefined();
      }
    }
  });

  it('finishes rich runs within allocator precision instead of leaving models training', () => {
    let replay = createInitialState(7, { rulesetId: 'v0.5.0' });
    for (let elapsedDays = 0; elapsedDays < 320; elapsedDays += 1) {
      replay = runDay(replay, []).state;
    }

    const stalled = replay.rivals.flatMap((rival) =>
      rival.trainingRuns.flatMap((run) => {
        const remainingGpuDays = run.targetGpuDays - run.investedGpuDays;
        if (
          !run.plan ||
          remainingGpuDays <= 0 ||
          remainingGpuDays > 1e-9
        ) {
          return [];
        }
        return [
          {
            actorId: rival.id,
            runId: run.id,
            modelStatus: rival.models.find(
              (model) => model.id === run.modelId,
            )?.status,
            remainingGpuDays,
          },
        ];
      }),
    );

    expect(
      stalled,
      'A run inside allocator precision must complete and release its model.',
    ).toEqual([]);
  });
});

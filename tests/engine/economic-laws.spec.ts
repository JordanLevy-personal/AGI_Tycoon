import { describe, expect, it } from 'vitest';
import {
  benchmarkLeaderHalo,
  competitiveHaloMultiplier,
  resolveContestedMarket,
  trustedLabHalo,
  type MarketOffer,
} from '../../src/engine/_contest';
import { capabilityFromCompute } from '../../src/engine/_scaling';
import { planRivalDecision, type RivalObservation } from '../../src/engine/ai/RivalPolicy';
import {
  selectRivalServiceResponse,
  type RivalServiceResponseInput,
} from '../../src/engine/ai/RivalServiceResponse';
import { BASE_RULESET, type MarketRules, type TrainingRules } from '../../src/engine/core/rules';
import { RIVAL_PRICE_REANCHOR_HEALTHY_DAYS } from '../../src/engine/constants';
import { applyRivalActions, runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { ActorDayStats, PlayerAction, Segment } from '../../src/engine/types';
import { makeCompany, makeModel, makeRival, makeState } from './fixtures';

const CURRENT_TRAINING: TrainingRules = Object.freeze({
  ...BASE_RULESET.training,
  paramsCapabilityExponent: 0.9,
});

const LEGACY_TRAINING: TrainingRules = Object.freeze({
  ...BASE_RULESET.training,
  paramsCapabilityExponent: 0.5,
});

const CHALLENGER_MARKET: MarketRules = Object.freeze({
  ...BASE_RULESET.market,
  contestSharpness: 1.15,
});

function setPriceOf(actions: readonly PlayerAction[]): Extract<PlayerAction, { type: 'setPrice' }> {
  const action = actions.find(
    (candidate): candidate is Extract<PlayerAction, { type: 'setPrice' }> =>
      candidate.type === 'setPrice',
  );
  if (!action) throw new Error('expected a canonical setPrice action');
  return action;
}

describe('v0.4 scaling-law contracts', () => {
  it('makes 2.5B and 40B mirrored capability roles under the current exponent', () => {
    const reference = capabilityFromCompute(10_000, 1, 1, 10, CURRENT_TRAINING);
    const small = capabilityFromCompute(10_000, 1, 1, 2.5, CURRENT_TRAINING);
    const large = capabilityFromCompute(10_000, 1, 1, 40, CURRENT_TRAINING);

    expect(reference - small).toBeCloseTo(large - reference, 10);
    expect(reference - small).toBeCloseTo(10.8370798439, 8);
    expect(small).toBeLessThan(reference);
    expect(large).toBeGreaterThan(reference);
  });

  it('reproduces the legacy 0.5 exponent from an injected rule', () => {
    const reference = capabilityFromCompute(10_000, 1, 1, 10, LEGACY_TRAINING);
    const small = capabilityFromCompute(10_000, 1, 1, 2.5, LEGACY_TRAINING);
    const large = capabilityFromCompute(10_000, 1, 1, 40, LEGACY_TRAINING);

    expect(reference - small).toBeCloseTo(6.0205999133, 8);
    expect(large - reference).toBeCloseTo(6.0205999133, 8);
  });

  it('uses the same injected rule for rival target inversion and player completion', () => {
    const desiredCapability = 62;
    const paramsB = 2.5;
    const referenceSizeGpuDays = 10 ** (desiredCapability / 20);
    const paramsFactor =
      (paramsB / CURRENT_TRAINING.referenceParamsB) **
      CURRENT_TRAINING.paramsCapabilityExponent;
    const expectedGpuDays = Math.ceil(referenceSizeGpuDays / paramsFactor);
    const rival = makeRival({
      strategy: 'cheap',
      capability: 60,
      company: makeCompany({ cash: 80_000_000, gpus: 100, hype: 40 }),
      models: [],
      decision: {
        policyId: 'cheap-policy-v2',
        cadenceDays: 5,
        nextDecisionDay: 1,
        modelCounter: 2,
        activeProgram: 'cheap',
        marketMemory: [],
      },
    });
    const observation: RivalObservation = {
      day: 1,
      quarter: 2,
      playerBestCapability: 40,
      benchmarkCeiling: 100,
      rival,
      servingForecastGpus: 0,
      trainingRules: CURRENT_TRAINING,
    };

    const start = planRivalDecision(observation).actions.find(
      (action): action is Extract<PlayerAction, { type: 'startPretrain' }> =>
        action.type === 'startPretrain',
    );
    expect(start).toBeDefined();
    expect(start?.paramsB).toBe(paramsB);
    expect(start?.targetGpuDays).toBe(expectedGpuDays);

    const player = makeState();
    let result = runDay(player, [
      {
        type: 'startPretrain',
        name: 'Small',
        paramsB,
        targetGpuDays: expectedGpuDays,
        reservedGpus: 100,
      },
    ]);
    while (result.state.trainingRuns.length > 0) {
      result = runDay(result.state, []);
    }
    const completed = result.state.models.find((model) => model.name === 'Small');
    expect(completed?.stats.capability).toBeCloseTo(
      capabilityFromCompute(expectedGpuDays, 1, 1, paramsB, CURRENT_TRAINING),
      8,
    );
  });
});

describe('v0.4 smooth competitive halos', () => {
  it('is monotone and continuous across a one-point benchmark gap', () => {
    const distant = benchmarkLeaderHalo(-20);
    const close = benchmarkLeaderHalo(-1);
    const tied = benchmarkLeaderHalo(0);
    const leader = benchmarkLeaderHalo(10);

    expect(distant).toBeGreaterThanOrEqual(1);
    expect(distant).toBeLessThan(close);
    expect(close).toBeLessThan(tied);
    expect(tied).toBeLessThanOrEqual(leader);
    expect(tied - close).toBeLessThan(0.1);
  });

  it('is monotone and continuous across one trust point at the center', () => {
    const below = trustedLabHalo(69);
    const center = trustedLabHalo(70);
    const above = trustedLabHalo(71);

    expect(below).toBeLessThan(center);
    expect(center).toBeLessThan(above);
    expect(center - below).toBeLessThan(0.05);
    expect(above - center).toBeLessThan(0.05);
  });

  it('gives player and rival offers the same halo for the same public inputs', () => {
    const publicInputs = { capabilityGap: -1, trust: 71 };
    const player = competitiveHaloMultiplier(publicInputs);
    const rival = competitiveHaloMultiplier({ ...publicInputs });

    expect(player).toBeCloseTo(rival, 12);
    expect(player).toBeCloseTo(
      benchmarkLeaderHalo(publicInputs.capabilityGap) *
        trustedLabHalo(publicInputs.trust),
      12,
    );
  });

  it('injects contest sharpness so sharper rules concentrate a fixed pool', () => {
    const segments: Segment[] = ['developers', 'enterprise', 'massMarket'];
    const record = (value: number): Record<Segment, number> =>
      Object.fromEntries(segments.map((segment) => [segment, value])) as Record<Segment, number>;
    const offers: MarketOffer[] = [
      {
        actorId: 'strong',
        modelId: 'strong-model',
        appealBySegment: record(2_000),
        qualityBySegment: record(2),
      },
      {
        actorId: 'weak',
        modelId: 'weak-model',
        appealBySegment: record(1_000),
        qualityBySegment: record(1),
      },
    ];
    const soft = resolveContestedMarket(
      { offers, tamTokens: 1_000_000 },
      { ...CHALLENGER_MARKET, contestSharpness: 1 },
    );
    const sharp = resolveContestedMarket(
      { offers, tamTokens: 1_000_000 },
      { ...CHALLENGER_MARKET, contestSharpness: 2 },
    );
    const share = (outcome: typeof soft): number => {
      const strong = outcome.allocations.find((entry) => entry.actorId === 'strong')!;
      const total = outcome.allocations.reduce((sum, entry) => sum + entry.tokens, 0);
      return strong.tokens / total;
    };

    expect(share(soft)).toBeCloseTo(2 / 3, 8);
    expect(share(sharp)).toBeCloseTo(4 / 5, 8);
    expect(soft.poolBySegment).toEqual(sharp.poolBySegment);
  });
});

describe('v0.4 CheapMind margin action', () => {
  function profitableEvidence(modelId: string): ActorDayStats {
    return {
      day: 29,
      actorId: 'cheapmind',
      actorKind: 'rival',
      labName: 'CheapMind',
      strategyId: 'cheap',
      cash: 50_000_000,
      demandTokens: 10_000,
      servedTokens: 10_000,
      segmentDemand: { developers: 2_000, enterprise: 2_000, massMarket: 6_000 },
      segmentServed: { developers: 2_000, enterprise: 2_000, massMarket: 6_000 },
      revenueToday: 40_000,
      costToday: 10_000,
      netToday: 30_000,
      models: [
        {
          modelId,
          revenue: 40_000,
          cost: 10_000,
        },
      ],
      degradation: 0,
      ownedGpus: 110,
      rentedGpus: 0,
      reservedGpus: 0,
      freeGpus: 110,
      gpusServing: 20,
      gpusRequested: 20,
      trust: 60,
      trustDelta: 0,
      sentiment: 50,
      momentum: 0,
    };
  }

  function marginResponse(
    evidence: ActorDayStats,
    price: number,
    doctrinePrice = 1.95,
    healthyServiceDays = 0,
  ) {
    const input: RivalServiceResponseInput = {
      day: evidence.day + 1,
      strategy: 'cheap',
      currentRentedGpus: 0,
      evidence,
      servingModel: { id: 'cheapmind-serving', price },
      doctrinePrice,
      healthyServiceDays,
      trainingRuns: [],
      eligibleResearchNodeIds: [],
    };
    return selectRivalServiceResponse(input);
  }

  it('never cuts from unprofitable evidence for the serving model', () => {
    const evidence = profitableEvidence('cheapmind-serving');
    evidence.models = [
      {
        modelId: 'cheapmind-serving',
        revenue: 10_000,
        cost: 12_000,
      },
    ];

    const response = marginResponse(
      evidence,
      4,
      1.95,
      RIVAL_PRICE_REANCHOR_HEALTHY_DAYS,
    );

    expect(response.ruleId).toBe('healthy-service');
    expect(response.actions).not.toContainEqual(
      expect.objectContaining({ type: 'setPrice' }),
    );
  });

  it('converges through profitable reviews without crossing the commercial floor', () => {
    const commercialFloor = 1.2;
    const doctrinePrice = 1.95;
    const servedTokens = 10_000;
    const servingCost = 1;
    let price = 4;
    let cuts = 0;

    for (let review = 0; review < 30; review += 1) {
      const revenue = price * servedTokens;
      const evidence: ActorDayStats = {
        ...profitableEvidence('cheapmind-serving'),
        // The whole actor remains loss-making because fixed lab costs are not
        // the serving model's marginal price evidence.
        revenueToday: revenue,
        costToday: revenue + 50_000,
        netToday: -50_000,
        models: [
          {
            modelId: 'cheapmind-serving',
            revenue,
            cost: servingCost,
          },
        ],
      };
      const response = marginResponse(
        evidence,
        price,
        doctrinePrice,
        RIVAL_PRICE_REANCHOR_HEALTHY_DAYS + review,
      );
      const action = response.actions.find(
        (candidate) => candidate.type === 'setPrice',
      );
      if (price === commercialFloor) {
        expect(response.ruleId).toBe('healthy-service');
        expect(action).toBeUndefined();
        continue;
      }
      expect(response.ruleId).toBe('profitable-margin-cut');
      if (action?.type !== 'setPrice') {
        throw new Error('expected a profitable-margin setPrice action');
      }
      expect(revenue - servingCost).toBeGreaterThan(0);
      expect(Math.round(action.price * 100)).toBeGreaterThanOrEqual(
        Math.ceil(Math.round(price * 100) * 0.85),
      );
      price = action.price;
      cuts += 1;
    }

    expect(cuts).toBeGreaterThan(1);
    expect(price).toBe(commercialFloor);
  });

  it('accepts a profitable-margin cut from a real settled engine book', () => {
    let state = createInitialState(42);
    let acceptedCut = false;

    for (let tick = 0; tick < 20 && !acceptedCut; tick += 1) {
      const before = state.rivals.find((rival) => rival.id === 'cheapmind')!;
      const servingBefore = before.models.find(
        (model) => model.status === 'serving',
      )!;
      const priorBook = before.lastDayStats;
      const result = runDay(state, []);
      const decision = result.rivalDecisions.find(
        (entry) =>
          entry.actorId === before.id &&
          entry.operatingRuleId === 'profitable-margin-cut',
      );
      const outcome = result.actorActions.find(
        (entry) =>
          entry.actorId === before.id &&
          entry.outcome === 'accepted' &&
          entry.action.type === 'setPrice' &&
          entry.action.modelId === servingBefore.id,
      );

      if (decision && outcome?.action.type === 'setPrice') {
        const modelBook = priorBook?.models?.find(
          (entry) => entry.modelId === servingBefore.id,
        );
        expect(priorBook?.netToday).toBeLessThan(0);
        expect(modelBook).toBeDefined();
        expect(modelBook!.revenue - modelBook!.cost).toBeGreaterThan(0);
        expect(outcome.action.price).toBeLessThan(servingBefore.price);

        const after = result.state.rivals.find(
          (rival) => rival.id === before.id,
        )!;
        expect(
          after.models.find((model) => model.id === servingBefore.id)?.price,
        ).toBe(outcome.action.price);
        expect(after.price).toBe(outcome.action.price);
        acceptedCut = true;
      }

      state = result.state;
    }

    expect(acceptedCut).toBe(true);
  });

  it('selects and applies one bounded canonical price cut to the live deployed model', () => {
    const serving = makeModel({
      id: 'cheapmind-serving',
      name: 'CM-3',
      status: 'serving',
      paramsB: 2.5,
      stats: {
        capability: 60,
        knowledge: 63,
        alignment: 57,
        efficiency: 50,
        safety: 55,
      },
      price: 4,
      releasedQuarter: 1,
      releasedDay: 1,
    });
    const rival = makeRival({
      id: 'cheapmind',
      name: 'CheapMind',
      strategy: 'cheap',
      modelName: serving.name,
      capability: serving.stats.capability,
      price: serving.price,
      models: [serving],
      company: makeCompany({ cash: 50_000_000, gpus: 110, hype: 30 }),
      lastDayStats: profitableEvidence(serving.id),
      decision: {
        policyId: 'cheap-policy-v2',
        cadenceDays: 5,
        nextDecisionDay: 30,
        modelCounter: 3,
        activeProgram: 'cheap',
        marketMemory: [],
        healthyServiceDays: 5,
      },
    });
    const state = makeState({ rivals: [rival] });
    const before = structuredClone(state);
    const plan = planRivalDecision({
      day: 30,
      quarter: 2,
      playerBestCapability: 55,
      benchmarkCeiling: 100,
      rival,
      servingForecastGpus: 20,
      marketOffers: [
        { actorId: rival.id, capability: serving.stats.capability, price: serving.price },
      ],
    });
    const action = setPriceOf(plan.actions);

    expect(state).toEqual(before);
    expect(action.modelId).toBe(serving.id);
    expect(action.price).toBeGreaterThan(0);
    expect(action.price).toBeLessThan(serving.price);

    const applied = applyRivalActions(state, rival.id, [action]);
    expect(applied.actorActions).toEqual([
      expect.objectContaining({ actorId: rival.id, outcome: 'accepted', action }),
    ]);
    expect(applied.state.rivals[0].models[0].price).toBe(action.price);
    expect(applied.state.rivals[0].price).toBe(action.price);
    expect(state).toEqual(before);
  });
});

describe('v0.4 rival capability provenance', () => {
  it('keeps capability fixed across idle days and changes it only with an accepted deploy', () => {
    const idleRival = makeRival({
      id: 'idle-rival',
      capability: 55,
      decision: {
        policyId: 'frontier-policy-v2',
        cadenceDays: 7,
        nextDecisionDay: 999,
        modelCounter: 1,
        activeProgram: 'frontier',
        marketMemory: [],
      },
    });
    let state = makeState({ rivals: [idleRival] });
    const published = state.rivals[0].capability;

    for (let day = 0; day < 14; day += 1) {
      const result = runDay(state, []);
      const acceptedDeploy = result.actorActions.some(
        (entry) =>
          entry.actorId === idleRival.id &&
          entry.outcome === 'accepted' &&
          entry.action.type === 'deploy',
      );
      expect(acceptedDeploy).toBe(false);
      expect(result.state.rivals[0].capability).toBe(published);
      state = result.state;
    }

    const ready = makeModel({
      id: 'idle-ready',
      name: 'FM-2',
      status: 'ready',
      stats: {
        capability: 66,
        knowledge: 69,
        alignment: 63,
        efficiency: 50,
        safety: 55,
      },
      price: 0,
      releasedQuarter: undefined,
      releasedDay: undefined,
    });
    state.rivals[0].models.push(ready);
    const deployed = applyRivalActions(state, idleRival.id, [
      { type: 'deploy', modelId: ready.id, price: 25 },
    ]);
    expect(deployed.actorActions).toEqual([
      expect.objectContaining({ outcome: 'accepted', action: expect.objectContaining({ type: 'deploy' }) }),
    ]);
    expect(deployed.state.rivals[0].capability).toBe(66);
  });
});

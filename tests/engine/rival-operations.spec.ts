import { describe, expect, it } from 'vitest';
import {
  allocateServingCapacity,
} from '../../src/engine/_demand';
import {
  estimateRivalDemand,
} from '../../src/engine/ai/RivalMarket';
import {
  computeRivalServing,
} from '../../src/engine/ai/RivalOperations';
import {
  makeCompany,
  makeModel,
  makeRival,
  makeState,
} from './fixtures';

describe('shared serving-capacity allocation', () => {
  it('waterfills finite capacity across requests and reconciles every total', () => {
    const requests = [
      {
        modelId: 'small',
        demandTokens: 100,
        perGpuDaily: 10,
        price: 2,
      },
      {
        modelId: 'large',
        demandTokens: 200,
        perGpuDaily: 20,
        price: 3,
      },
    ] as const;
    const before = structuredClone(requests);

    const outcome = allocateServingCapacity(requests, 10);

    expect(requests).toEqual(before);
    expect(outcome.demandTokens).toBe(300);
    expect(outcome.servedTokens).toBe(150);
    expect(outcome.degradation).toBeCloseTo(0.5, 12);
    expect(outcome.models).toEqual([
      expect.objectContaining({
        modelId: 'small',
        demandTokens: 100,
        servedTokens: 50,
        unservedTokens: 50,
        unservedRatio: 0.5,
        revenue: 100,
        gpusUsed: 5,
      }),
      expect.objectContaining({
        modelId: 'large',
        demandTokens: 200,
        servedTokens: 100,
        unservedTokens: 100,
        unservedRatio: 0.5,
        revenue: 300,
        gpusUsed: 5,
      }),
    ]);
    expect(
      outcome.models.reduce((sum, model) => sum + model.gpusUsed, 0),
    ).toBeCloseTo(10, 12);
    expect(
      outcome.models.reduce((sum, model) => sum + model.revenue, 0),
    ).toBe(400);
  });

  it('reports fully unserved demand when no usable inference capacity exists', () => {
    const outcome = allocateServingCapacity(
      [
        {
          modelId: 'offline',
          demandTokens: 80,
          perGpuDaily: 0,
          price: 12,
        },
      ],
      100,
    );

    expect(outcome).toMatchObject({
      demandTokens: 80,
      servedTokens: 0,
      degradation: 1,
      models: [
        {
          modelId: 'offline',
          demandTokens: 80,
          servedTokens: 0,
          unservedTokens: 80,
          unservedRatio: 1,
          revenue: 0,
          gpusUsed: 0,
          cost: 0,
        },
      ],
    });
  });
});

function segmentedRival() {
  return makeRival({
    id: 'segmented',
    name: 'SegmentedAI',
    strategy: 'enterprise',
    company: makeCompany({
      cash: 50_000_000,
      gpus: 100,
      hype: 0,
      trust: 50,
    }),
    models: [
      makeModel({
        id: 'knowledge',
        name: 'Knowledge',
        status: 'serving',
        stats: {
          capability: 50,
          knowledge: 80,
          alignment: 20,
          efficiency: 50,
          safety: 50,
        },
        price: 10,
      }),
      makeModel({
        id: 'alignment',
        name: 'Alignment',
        status: 'serving',
        stats: {
          capability: 50,
          knowledge: 20,
          alignment: 80,
          efficiency: 50,
          safety: 50,
        },
        price: 10,
      }),
    ],
  });
}

describe('rival operating demand', () => {
  it('assigns each segment to one stable strongest model without a model-spam bonus', () => {
    const rival = segmentedRival();
    const estimate = estimateRivalDemand(rival, makeState().market);
    const byModel = new Map(
      estimate.modelDemand.map((allocation) => [
        allocation.modelId,
        allocation,
      ]),
    );

    expect(byModel.get('knowledge')?.demandBySegment.developers).toBeGreaterThan(0);
    expect(byModel.get('knowledge')?.demandBySegment.enterprise).toBe(0);
    expect(byModel.get('knowledge')?.demandBySegment.massMarket).toBe(0);
    expect(byModel.get('alignment')?.demandBySegment.developers).toBe(0);
    expect(byModel.get('alignment')?.demandBySegment.enterprise).toBeGreaterThan(0);
    expect(byModel.get('alignment')?.demandBySegment.massMarket).toBeGreaterThan(0);
    expect(
      estimate.modelDemand.reduce(
        (sum, allocation) => sum + allocation.demandTokens,
        0,
      ),
    ).toBeCloseTo(estimate.tokens, 12);
  });

  it('breaks equal-utility model ties by stable model id', () => {
    const shared = {
      stats: {
        capability: 50,
        knowledge: 50,
        alignment: 50,
        efficiency: 50,
        safety: 50,
      },
      price: 10,
    };
    const rival = makeRival({
      models: [
        makeModel({ id: 'z-model', name: 'Z', ...shared }),
        makeModel({ id: 'a-model', name: 'A', ...shared }),
      ],
    });

    const estimate = estimateRivalDemand(rival, makeState().market);

    expect(estimate.modelDemand).toHaveLength(1);
    expect(estimate.modelDemand[0].modelId).toBe('a-model');
    expect(estimate.modelDemand[0].demandTokens).toBeCloseTo(
      estimate.tokens,
      12,
    );
  });

  it('uses the shared allocator to turn calibrated demand into pure rival service', () => {
    const rival = segmentedRival();
    const estimate = estimateRivalDemand(rival, makeState().market);
    const rivalBefore = structuredClone(rival);
    const estimateBefore = structuredClone(estimate);

    const healthy = computeRivalServing(rival, estimate, 10_000);
    const constrained = computeRivalServing(rival, estimate, 1);

    expect(rival).toEqual(rivalBefore);
    expect(estimate).toEqual(estimateBefore);
    expect(healthy.actorId).toBe(rival.id);
    expect(healthy.demandTokens).toBeCloseTo(estimate.tokens, 12);
    expect(healthy.servedTokens).toBeCloseTo(estimate.tokens, 12);
    expect(healthy.degradation).toBe(0);
    expect(
      healthy.models.reduce((sum, model) => sum + model.revenue, 0),
    ).toBeGreaterThan(0);
    expect(constrained.demandTokens).toBeCloseTo(estimate.tokens, 12);
    expect(constrained.servedTokens).toBeLessThan(constrained.demandTokens);
    expect(constrained.degradation).toBeGreaterThan(0);
    expect(
      constrained.models.reduce((sum, model) => sum + model.gpusUsed, 0),
    ).toBeCloseTo(1, 10);
    expect(constrained.segmentDemand).toEqual(estimate.tokensBySegment);
  });
});

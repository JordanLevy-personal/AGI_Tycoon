import { describe, expect, it } from 'vitest';
import {
  REFERENCE_PARAMS_B,
  RIVAL_PRICE_REANCHOR_FRACTION,
  RIVAL_PRICE_REANCHOR_HEALTHY_DAYS,
  RIVAL_PRICE_REPAIR_CEILING,
} from '../../src/engine/constants';
import {
  rivalDoctrinePrice,
  reanchoredPrice,
  repairedPrice,
} from '../../src/engine/ai/RivalPricing';
import {
  selectRivalServiceResponse,
  type RivalServiceEvidence,
  type RivalServiceResponseInput,
} from '../../src/engine/ai/RivalServiceResponse';
import { planRivalDecision } from '../../src/engine/ai/RivalPolicy';
import type { PlayerAction } from '../../src/engine/types';
import { makeCompany, makeModel, makeRival } from './fixtures';

// Cycle 2: rival prices used to be a one-way ratchet. Repair still fires under
// distress, but it is bounded, and a lab that has been serving cleanly walks
// its price back toward its strategy's doctrine — which is also what a pivot
// changes, so the price tag finally reports the program.

function evidence(
  overrides: Partial<RivalServiceEvidence> = {},
): RivalServiceEvidence {
  return {
    day: 20,
    demandTokens: 12_500,
    degradation: 0.01,
    revenueToday: 20_000,
    freeGpus: 100,
    gpusServing: 60,
    ...overrides,
  };
}

function input(
  overrides: Partial<RivalServiceResponseInput> = {},
): RivalServiceResponseInput {
  return {
    day: 21,
    strategy: 'cheap',
    currentRentedGpus: 16,
    servingModel: { id: 'cheap-serving', price: 3 },
    trainingRuns: [],
    eligibleResearchNodeIds: [],
    evidence: evidence(),
    ...overrides,
  };
}

function priceOf(actions: readonly PlayerAction[]): number | undefined {
  const action = actions.find((candidate) => candidate.type === 'setPrice');
  return action?.type === 'setPrice' ? action.price : undefined;
}

describe('doctrine prices', () => {
  const model = makeModel({
    stats: {
      capability: 60,
      knowledge: 66,
      alignment: 54,
      efficiency: 50,
      safety: 55,
    },
    paramsB: REFERENCE_PARAMS_B,
  });

  it('gives each strategy one price identity, cheap cheapest and frontier dearest', () => {
    const cheap = rivalDoctrinePrice('cheap', model);
    const open = rivalDoctrinePrice('open', model);
    const enterprise = rivalDoctrinePrice('enterprise', model);
    const frontier = rivalDoctrinePrice('frontier', model);

    expect(cheap).toBeLessThan(open);
    expect(open).toBeLessThan(enterprise);
    expect(enterprise).toBeLessThan(frontier);
    expect(cheap).toBeGreaterThan(0);
  });

  it('is the same number a policy deploys at, so the anchor is not a second opinion', () => {
    const rival = makeRival({
      id: 'anchor',
      strategy: 'enterprise',
      models: [
        makeModel({
          ...model,
          id: 'ready-1',
          name: 'EA-2',
          status: 'ready',
          // Already post-trained, so the policy's next move is the deploy.
          investedPosttrainCompute: 160,
        }),
      ],
      company: makeCompany({ cash: 40_000_000, gpus: 120, hype: 0 }),
    });
    const plan = planRivalDecision({
      day: 30,
      quarter: 1,
      playerBestCapability: 40,
      benchmarkCeiling: 100,
      rival,
    });
    const deploy = plan.actions.find((action) => action.type === 'deploy');
    if (deploy?.type !== 'deploy') throw new Error('expected a deploy');
    expect(deploy.price).toBeCloseTo(
      rivalDoctrinePrice('enterprise', rival.models[0]!),
      6,
    );
  });
});

describe('bounded price repair', () => {
  it('never drifts past the doctrine ceiling however often it fires', () => {
    const anchor = 3;
    let price = anchor;
    for (let i = 0; i < 50; i += 1) {
      price = repairedPrice(price, anchor, 0.15);
    }
    expect(price).toBeCloseTo(anchor * RIVAL_PRICE_REPAIR_CEILING, 6);
  });

  it('caps the repair a distressed lab actually emits', () => {
    const response = selectRivalServiceResponse(
      input({
        // Saturated, degraded, and losing money on every marginal GPU.
        evidence: evidence({
          degradation: 0.4,
          revenueToday: 1,
          freeGpus: 100,
          gpusServing: 100,
        }),
        servingModel: { id: 'cheap-serving', price: 4.79 },
        doctrinePrice: 3,
      }),
    );

    expect(response.ruleId).toBe('unprofitable-service-repair');
    expect(priceOf(response.actions)).toBeLessThanOrEqual(
      3 * RIVAL_PRICE_REPAIR_CEILING,
    );
  });
});

describe('mean reversion', () => {
  it('holds price while the healthy window is still filling', () => {
    const response = selectRivalServiceResponse(
      input({
        servingModel: { id: 'cheap-serving', price: 4.5 },
        doctrinePrice: 3,
        healthyServiceDays: RIVAL_PRICE_REANCHOR_HEALTHY_DAYS - 1,
      }),
    );
    expect(response).toMatchObject({ actions: [], ruleId: 'healthy-service' });
  });

  it('walks a repaired price back toward doctrine after a sustained healthy window', () => {
    const response = selectRivalServiceResponse(
      input({
        servingModel: { id: 'cheap-serving', price: 4.5 },
        doctrinePrice: 3,
        healthyServiceDays: RIVAL_PRICE_REANCHOR_HEALTHY_DAYS,
      }),
    );

    expect(response.ruleId).toBe('healthy-price-reanchor');
    const price = priceOf(response.actions)!;
    expect(price).toBeLessThan(4.5);
    expect(price).toBeGreaterThan(3);
    expect(price).toBeCloseTo(
      reanchoredPrice(4.5, 3, RIVAL_PRICE_REANCHOR_FRACTION),
      2,
    );
  });

  it('reverts upward too — doctrine is an anchor, not a ceiling', () => {
    const response = selectRivalServiceResponse(
      input({
        servingModel: { id: 'premium', price: 12 },
        doctrinePrice: 30,
        healthyServiceDays: RIVAL_PRICE_REANCHOR_HEALTHY_DAYS,
      }),
    );
    expect(priceOf(response.actions)!).toBeGreaterThan(12);
    expect(priceOf(response.actions)!).toBeLessThan(30);
  });

  it('says nothing when price already sits on its anchor', () => {
    const response = selectRivalServiceResponse(
      input({
        servingModel: { id: 'cheap-serving', price: 3 },
        doctrinePrice: 3,
        healthyServiceDays: RIVAL_PRICE_REANCHOR_HEALTHY_DAYS * 3,
      }),
    );
    expect(response).toMatchObject({ actions: [], ruleId: 'healthy-service' });
  });
});

describe('a pivot moves the anchor', () => {
  it('repositions price the moment the program changes, without waiting out a healthy window', () => {
    const response = selectRivalServiceResponse(
      input({
        strategy: 'frontier',
        servingModel: { id: 'fm-1', price: 30 },
        // The lab pivoted into a cheap recovery program: its anchor moved.
        doctrinePrice: 3,
        healthyServiceDays: 0,
        programChanged: true,
      }),
    );

    expect(response.ruleId).toBe('pivot-price-reanchor');
    expect(priceOf(response.actions)!).toBeLessThan(30);
    expect(priceOf(response.actions)!).toBeGreaterThan(3);
  });

  it('still repositions when the day is quiet but not saturated', () => {
    const response = selectRivalServiceResponse(
      input({
        evidence: evidence({ degradation: 0.3, freeGpus: 100, gpusServing: 40 }),
        servingModel: { id: 'fm-1', price: 30 },
        doctrinePrice: 3,
        programChanged: true,
      }),
    );
    expect(response.ruleId).toBe('pivot-price-reanchor');
  });
});

import { describe, expect, it } from 'vitest';
import {
  RIVAL_PRICE_PIVOT_FLOOR,
  RIVAL_PRICE_UNDERCUT_FRACTION,
} from '../../src/engine/constants';
import {
  competitiveAnchorPrice,
  dominatingOffer,
  rivalDoctrinePrice,
  type MarketPriceOffer,
} from '../../src/engine/ai/RivalPricing';
import {
  selectRivalServiceResponse,
  type RivalServiceEvidence,
  type RivalServiceResponseInput,
} from '../../src/engine/ai/RivalServiceResponse';
import { planRivalDecision } from '../../src/engine/ai/RivalPolicy';
import type { ActorDayStats, PlayerAction } from '../../src/engine/types';
import { makeCompany, makeModel, makeRival } from './fixtures';

// Balance pass 2, front C — competitive pricing pressure.
//
// Jordan's playtest: FrontierMax "doesn't really try to reduce prices to be
// competitive with me". A lab whose flagship is strictly beaten on both axes —
// somebody sells more capability for less money — is selling a product nobody
// rational buys, and it should notice. We all fight for spots on the Pareto
// frontier.

const FLAGSHIP = { actorId: 'r1', capability: 80, price: 40 };
const model = makeModel({ paramsB: 40, stats: { capability: 80, knowledge: 84, alignment: 76, efficiency: 50, safety: 55 } });

function offers(...entries: MarketPriceOffer[]): MarketPriceOffer[] {
  return entries;
}

describe('dominance on the capability/price plane', () => {
  it('names the cheapest offer that beats a flagship on both axes', () => {
    const dominator = dominatingOffer(
      FLAGSHIP,
      offers(
        { actorId: 'player', capability: 82, price: 30 },
        { actorId: 'player', capability: 85, price: 22 },
        { actorId: 'r2', capability: 40, price: 2 },
      ),
    );
    expect(dominator?.price).toBe(22);
  });

  it('is strict, and ignores the lab’s own catalogue', () => {
    expect(
      dominatingOffer(FLAGSHIP, offers({ actorId: 'r1', capability: 90, price: 10 })),
    ).toBeUndefined();
    expect(
      dominatingOffer(FLAGSHIP, offers({ actorId: 'player', capability: 80, price: 40 })),
    ).toBeUndefined();
    expect(
      dominatingOffer(FLAGSHIP, offers({ actorId: 'player', capability: 60, price: 8 })),
    ).toBeUndefined();
  });
});

describe('the competitive anchor', () => {
  const doctrine = rivalDoctrinePrice('frontier', model);

  it('leaves an undominated lab on its doctrine price', () => {
    expect(competitiveAnchorPrice('frontier', 'frontier', model, undefined)).toBeCloseTo(
      doctrine,
      6,
    );
  });

  it('cuts under a dominator it can still afford to answer', () => {
    const anchor = competitiveAnchorPrice('frontier', 'frontier', model, {
      actorId: 'player',
      capability: 82,
      price: 30,
    });
    expect(anchor).toBeLessThan(30);
    expect(anchor).toBeLessThan(doctrine);
  });

  it('stops at the doctrine floor — a frontier lab does not become a discounter', () => {
    const anchor = competitiveAnchorPrice('frontier', 'frontier', model, {
      actorId: 'player',
      capability: 90,
      price: 3,
    });
    expect(anchor).toBeCloseTo(doctrine * RIVAL_PRICE_PIVOT_FLOOR, 1);
  });
});

describe('a dominated lab cuts price on its next decision', () => {
  function evidence(overrides: Partial<RivalServiceEvidence> = {}): RivalServiceEvidence {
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

  function input(overrides: Partial<RivalServiceResponseInput> = {}): RivalServiceResponseInput {
    return {
      day: 21,
      strategy: 'frontier',
      currentRentedGpus: 0,
      servingModel: { id: 'fm-1', price: 40 },
      trainingRuns: [],
      eligibleResearchNodeIds: [],
      evidence: evidence(),
      doctrinePrice: 22,
      dominated: true,
      healthyServiceDays: 0,
      ...overrides,
    };
  }

  it('emits a cut on the very first tick, without waiting out a healthy window', () => {
    const response = selectRivalServiceResponse(input());
    expect(response.ruleId).toBe('dominated-price-cut');
    const action = response.actions.find((entry) => entry.type === 'setPrice');
    if (action?.type !== 'setPrice') throw new Error('expected a setPrice');
    expect(action.price).toBeCloseTo(40 + (22 - 40) * RIVAL_PRICE_UNDERCUT_FRACTION, 2);
  });

  it('reaches the competitive anchor within five decision ticks', () => {
    let price = 40;
    for (let tick = 0; tick < 5; tick += 1) {
      const response = selectRivalServiceResponse(
        input({ servingModel: { id: 'fm-1', price } }),
      );
      const action = response.actions.find((entry) => entry.type === 'setPrice');
      if (action?.type === 'setPrice') price = action.price;
    }
    expect(price).toBeLessThan(22 * 1.05);
  });

  it('never uses the rule to raise a price', () => {
    const response = selectRivalServiceResponse(
      input({ servingModel: { id: 'fm-1', price: 12 }, doctrinePrice: 22 }),
    );
    expect(response.ruleId).not.toBe('dominated-price-cut');
  });
});

describe('FrontierMax answers a player who undercuts its capability per dollar', () => {
  function lastDayStats(): ActorDayStats {
    return {
      day: 29,
      actorId: 'r1',
      actorKind: 'rival',
      labName: 'FrontierMax',
      strategyId: 'frontier',
      cash: 40_000_000,
      demandTokens: 9_000,
      servedTokens: 8_950,
      segmentDemand: { developers: 3_000, enterprise: 3_000, massMarket: 3_000 },
      segmentServed: { developers: 2_983, enterprise: 2_983, massMarket: 2_984 },
      revenueToday: 400_000,
      costToday: 200_000,
      netToday: 200_000,
      degradation: 0.005,
      ownedGpus: 220,
      rentedGpus: 0,
      reservedGpus: 0,
      freeGpus: 220,
      gpusServing: 120,
      trust: 55,
      trustDelta: 0,
      sentiment: 50,
      momentum: 0,
    };
  }

  it('cuts its flagship price when a better, cheaper model is on sale', () => {
    const rival = makeRival({
      id: 'r1',
      strategy: 'frontier',
      capability: 80,
      price: 40,
      models: [
        makeModel({
          id: 'fm-1',
          name: 'FM-1',
          status: 'serving',
          paramsB: 40,
          stats: { capability: 80, knowledge: 84, alignment: 76, efficiency: 50, safety: 55 },
          baseCapability: 80,
          price: 40,
          demandBase: 0,
          releasedQuarter: 0,
        }),
      ],
      company: makeCompany({ cash: 40_000_000, gpus: 220, hype: 30 }),
    });
    rival.lastDayStats = lastDayStats();

    const plan = planRivalDecision({
      day: 30,
      quarter: 4,
      playerBestCapability: 84,
      benchmarkCeiling: 100,
      rival,
      marketOffers: offers(
        { actorId: 'r1', capability: 80, price: 40 },
        { actorId: 'player', capability: 84, price: 15 },
      ),
    });
    const priced = plan.actions.filter(
      (action): action is Extract<PlayerAction, { type: 'setPrice' }> =>
        action.type === 'setPrice',
    );
    expect(priced).toHaveLength(1);
    expect(priced[0]!.price).toBeLessThan(40);
    expect(plan.operating.ruleId).toBe('dominated-price-cut');
  });
});

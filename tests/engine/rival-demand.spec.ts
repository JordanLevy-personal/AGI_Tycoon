import { describe, expect, it } from 'vitest';
import { estimateRivalDemand } from '../../src/engine/ai/RivalMarket';
import type { Rival } from '../../src/engine/types';
import {
  makeCompany,
  makeModel,
  makeRival,
  makeState,
} from './fixtures';

/**
 * Cycle 7 production seam:
 *
 * `src/engine/ai/RivalMarket.ts` owns the pure market-demand estimate. Keeping
 * the estimator outside `RivalPolicy.ts` prevents a decision strategy from
 * also owning economic resolution, and gives simulation, tests, and future
 * market views one substitutable source of truth.
 */
function baseEnterpriseRival(): Rival {
  return makeRival({
    id: 'enterpriseai',
    name: 'EnterpriseAI',
    strategy: 'enterprise',
    capability: 55,
    price: 18,
    hype: 35,
    company: makeCompany({
      cash: 70_000_000,
      gpus: 160,
      hype: 35,
      trust: 50,
      ecosystem: 0,
    }),
    models: [
      makeModel({
        id: 'enterpriseai-model-1',
        name: 'EA-1',
        status: 'serving',
        stats: {
          capability: 55,
          knowledge: 57,
          alignment: 53,
          efficiency: 50,
          safety: 65,
        },
        baseCapability: 55,
        price: 18,
        segmentBias: undefined,
      }),
    ],
    dataSources: [],
  });
}

function copyRival(rival: Rival): Rival {
  return structuredClone(rival);
}

describe('Cycle 7 rival-demand economics', () => {
  it('makes trust, publisher enterprise bias, and open ecosystem economically meaningful', () => {
    const market = makeState().market;
    const baseline = baseEnterpriseRival();
    const trusted = copyRival(baseline);
    trusted.company.trust = 75;
    const publisherBiased = copyRival(baseline);
    publisherBiased.dataSources = ['publisherDeal'];
    publisherBiased.models[0].segmentBias = { enterprise: 1.2 };
    const openEcosystem = copyRival(baseline);
    openEcosystem.company.ecosystem = 40;

    const baselineDemand = estimateRivalDemand(baseline, market);
    const trustedDemand = estimateRivalDemand(trusted, market);
    const publisherDemand = estimateRivalDemand(publisherBiased, market);
    const openDemand = estimateRivalDemand(openEcosystem, market);

    expect(Number.isFinite(baselineDemand.tokens)).toBe(true);
    expect(baselineDemand.tokens).toBeGreaterThan(0);
    expect(trustedDemand.tokens).toBeGreaterThan(baselineDemand.tokens);
    expect(publisherDemand.tokens).toBeGreaterThan(baselineDemand.tokens);
    expect(openDemand.tokens).toBeGreaterThan(baselineDemand.tokens);
    expect(publisherDemand.tokensBySegment.enterprise).toBeGreaterThan(
      baselineDemand.tokensBySegment.enterprise,
    );
  });

  it('is a pure calculation that never mutates the rival or market inputs', () => {
    const market = makeState().market;
    const rival = baseEnterpriseRival();
    rival.company.trust = 72;
    rival.company.ecosystem = 25;
    rival.dataSources = ['publisherDeal'];
    rival.models[0].segmentBias = { enterprise: 1.2 };
    const rivalBefore = structuredClone(rival);
    const marketBefore = structuredClone(market);

    estimateRivalDemand(rival, market);

    expect(rival).toEqual(rivalBefore);
    expect(market).toEqual(marketBefore);
  });
});

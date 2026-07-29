import { describe, expect, it } from 'vitest';
import { SEGMENTS } from '../../src/engine/constants';
import { demandSwitchingDeltas, modelSegmentDemandUtility } from '../../src/engine/_demand';
import type { ModelEntity, Segment } from '../../src/engine/types';
import { makeModel } from './fixtures';

// Balance pass 2, front A — capability matters (ranked problem #10).
//
// Jordan's playtest: "consumers are too price sensitive overall —
// enterprise/developers should pay up for the absolute frontier; cheap models
// vastly outpace better ones in tokens." These are the acceptance fixtures for
// that sentence. Three offers a customer could actually be choosing between:
//
//   FRONTIER  capability 70 at $15   — expensive, clearly the best thing on sale
//   MID       capability 50 at $8    — the reference product at a fair price
//   BUDGET    capability 28 at $4    — cheap and visibly worse
//
// A professional buyer picks FRONTIER; a mid-market buyer picks MID; a
// consumer picks BUDGET. massMarket keeping the budget model is deliberate
// (Jordan endorses it) — the bug was enterprise and developers doing it too.

function offer(capability: number, price: number, id: string): ModelEntity {
  return makeModel({
    id,
    name: id,
    // Balanced benches, so every segment's score is exactly the capability and
    // the fixture isolates the price/capability trade rather than the K/A mix.
    stats: { capability, knowledge: capability, alignment: capability, efficiency: 50, safety: 50 },
    baseCapability: capability,
    price,
  });
}

const FRONTIER = offer(70, 15, 'frontier-offer');
const MID = offer(50, 8, 'mid-offer');
const BUDGET = offer(28, 4, 'budget-offer');

/** Comfortably, not marginally: the professional segments must prefer the
 * frontier model by a margin no seed-to-seed wobble can close. */
const COMFORTABLE = 2;

function utility(model: ModelEntity, segment: Segment): number {
  return modelSegmentDemandUtility(model, segment);
}

describe('segment elasticity — the professional segments pay for capability', () => {
  for (const segment of ['enterprise', 'developers'] as const) {
    it(`${segment} prefers capability 70 at $15 over capability 28 at $4, comfortably`, () => {
      expect(utility(FRONTIER, segment)).toBeGreaterThan(
        utility(BUDGET, segment) * COMFORTABLE,
      );
    });

    it(`${segment} ranks the mid model between the frontier and the budget one`, () => {
      expect(utility(FRONTIER, segment)).toBeGreaterThan(utility(MID, segment));
      expect(utility(MID, segment)).toBeGreaterThan(utility(BUDGET, segment));
    });
  }

  it('massMarket still buys on price — the budget model wins there', () => {
    expect(utility(BUDGET, 'massMarket')).toBeGreaterThan(utility(MID, 'massMarket'));
    expect(utility(BUDGET, 'massMarket')).toBeGreaterThan(utility(FRONTIER, 'massMarket'));
  });
});

describe('segment configuration', () => {
  it('weights capability per segment, hardest for enterprise and lightest for massMarket', () => {
    expect(SEGMENTS.enterprise.capabilityExponent).toBeGreaterThan(
      SEGMENTS.massMarket.capabilityExponent,
    );
    expect(SEGMENTS.developers.capabilityExponent).toBeGreaterThan(
      SEGMENTS.massMarket.capabilityExponent,
    );
  });

  it('orders price sensitivity enterprise < developers < massMarket', () => {
    expect(SEGMENTS.enterprise.elasticity).toBeLessThan(SEGMENTS.developers.elasticity);
    expect(SEGMENTS.developers.elasticity).toBeLessThan(SEGMENTS.massMarket.elasticity);
  });
});

describe('demand substitution follows the same preference', () => {
  it('moves enterprise demand toward the frontier model and massMarket toward the budget one', () => {
    const models = [FRONTIER, MID, BUDGET].map((model) => ({
      ...model,
      demandBase: 30_000,
    }));
    const deltas = demandSwitchingDeltas(models);
    expect(deltas.get('frontier-offer')!.enterprise).toBeGreaterThan(0);
    expect(deltas.get('budget-offer')!.enterprise).toBeLessThan(0);
    expect(deltas.get('budget-offer')!.massMarket).toBeGreaterThan(0);
  });
});

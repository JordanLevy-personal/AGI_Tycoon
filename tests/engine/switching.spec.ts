import { describe, expect, it } from 'vitest';
import { runDay, runQuarter } from '../../src/engine/simulation';
import { makeModel, makeRival, makeState } from './fixtures';
import type { GameState } from '../../src/engine/types';

// V2.7 stage 3: demand is a market, not a savings account. Every day a
// slice of each segment pool re-evaluates and switches toward the serving
// model with the best utility for that segment. Totals are conserved —
// shipping more models splits demand, it does not mint it.

function twoTier(priceOld = 10, priceNew = 10): GameState {
  return makeState({
    models: [
      makeModel({ id: 'old', name: 'Old', demandBase: 40_000,
        stats: { capability: 32, knowledge: 36, alignment: 27, efficiency: 50, safety: 50 }, price: priceOld }),
      makeModel({ id: 'new', name: 'New', demandBase: 10_000,
        stats: { capability: 85, knowledge: 90, alignment: 79, efficiency: 50, safety: 50 }, price: priceNew }),
    ],
  });
}

describe('demand switching', () => {
  it('shifts demand from a worse model to a better one at the same price', () => {
    const { state: next } = runQuarter(twoTier(), []);
    const oldModel = next.models.find((m) => m.id === 'old')!;
    const newModel = next.models.find((m) => m.id === 'new')!;
    expect(oldModel.demandBase).toBeLessThan(40_000 * 0.9); // visibly decaying
    expect(newModel.demandBase).toBeGreaterThan(10_000 * 1.3); // visibly gaining
  });

  it('books switching as zero-sum contributions (no demand minted)', () => {
    const { state: next } = runDay(twoTier(), []);
    const switching = next.models.flatMap((m) =>
      (next.accrual.contributions[`model:${m.id}:demandBase`] ?? []).filter(
        (c) => c.source === 'switching',
      ),
    );
    expect(switching.length).toBeGreaterThan(0);
    const net = switching.reduce((sum, c) => sum + c.amount, 0);
    expect(net).toBeCloseTo(0, 6);
  });

  it('lets a cheap old model defend the price-sensitive segments', () => {
    // Old at $3 vs new at $10: massMarket (elasticity 1.8) forgives a weak
    // model that is cheap; developers (pay for knowledge) still defect.
    const { state: next } = runQuarter(twoTier(3, 10), []);
    const oldModel = next.models.find((m) => m.id === 'old')!;
    expect(oldModel.demandMix.massMarket).toBeGreaterThan(0.4); // holds the cheap crowd
    const richCase = runQuarter(twoTier(10, 10), []).state.models.find((m) => m.id === 'old')!;
    expect(oldModel.demandBase).toBeGreaterThan(richCase.demandBase); // price cut retained users
  });

  it('leaves a lone model untouched (quiet fixture stays exact)', () => {
    const { state: next, dayStats } = runDay(makeState(), []);
    expect(dayStats.demandTokens).toBeCloseTo(50_000 / 90, 6);
    const switching = next.accrual.contributions['model:m1:demandBase']?.filter(
      (c) => c.source === 'switching',
    );
    expect(switching ?? []).toHaveLength(0);
  });

  it('never flickers phantom degradation from float dust', () => {
    // Auto-reserve leaves capacity ~exactly equal to demand; the service
    // ratio lands at 0.9999... and must read as fully served.
    const result = runDay(makeState(), [
      { type: 'startPretrain', name: 'Auto', targetGpuDays: 1_000_000, reservedGpus: 0, autoReserve: true },
    ]);
    expect(result.dayStats.degradation).toBe(0);
  });
});

describe('rival rubber-banding', () => {
  it('never turns a player capability gap into free rival capability growth', () => {
    const idleDecision = {
      policyId: 'frontier-policy-v1',
      cadenceDays: 7,
      nextDecisionDay: 999,
      modelCounter: 1,
    };
    const behind = makeState({
      models: [makeModel({ stats: { capability: 85, knowledge: 90, alignment: 80, efficiency: 50, safety: 50 } })],
      rivals: [makeRival({ capability: 45, decision: idleDecision })],
    });
    const even = makeState({
      models: [makeModel({ stats: { capability: 45, knowledge: 45, alignment: 45, efficiency: 50, safety: 50 } })],
      rivals: [makeRival({ capability: 45, decision: idleDecision })],
    });
    expect(runQuarter(behind, []).state.rivals[0].capability).toBe(45);
    expect(runQuarter(even, []).state.rivals[0].capability).toBe(45);
  });
});

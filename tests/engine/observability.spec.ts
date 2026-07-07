import { describe, expect, it } from 'vitest';
import {
  CHURN_PER_UNSERVED,
  DAYS_PER_QUARTER,
  DEMAND_GROWTH_PER_CAPABILITY,
  DEMAND_GROWTH_PER_TRUST,
} from '../../src/engine/constants';
import { runDay } from '../../src/engine/simulation';
import { makeModel, makeState } from './fixtures';

// V2.2 observability: the player can see how many GPUs demand is actually
// occupying, and each model exposes the daily forces moving its demand —
// the raw material for qualitative "market pulse" feedback in the UI.

describe('DayStats.gpusServing', () => {
  it('reports the GPUs busy serving demand (sum of per-model gpusUsed)', () => {
    const { dayStats } = runDay(makeState(), []);
    // 555.56 M tokens/day at 27.78 M tokens/GPU-day => 20 of 100 free GPUs busy
    expect(dayStats.gpusServing).toBeCloseTo(20, 3);
    const sum = dayStats.models.reduce((acc, m) => acc + m.gpusUsed, 0);
    expect(dayStats.gpusServing).toBeCloseTo(sum, 6);
  });
});

describe('DayModelStats.demandFactors', () => {
  it('is neutral (all 1) in the quiet fixture', () => {
    const { dayStats } = runDay(makeState(), []);
    const factors = dayStats.models[0].demandFactors;
    expect(factors.churn).toBeCloseTo(1, 6);
    expect(factors.capability).toBeCloseTo(1, 6);
    expect(factors.trust).toBeCloseTo(1, 6);
  });

  it('shows churn when demand goes unserved', () => {
    const state = makeState({
      trainingRuns: [
        {
          id: 'run-1',
          kind: 'pretrain',
          modelId: 'mt',
          reservedGpus: 85,
          targetGpuDays: 1_000_000,
          investedGpuDays: 0,
        },
      ],
      models: [
        makeModel(),
        makeModel({ id: 'mt', name: 'Big', status: 'training', demandBase: 0 }),
      ],
    });
    const { dayStats } = runDay(state, []);
    const expectedChurn = 1 - (CHURN_PER_UNSERVED * 0.25) / DAYS_PER_QUARTER;
    expect(dayStats.models[0].demandFactors.churn).toBeCloseTo(expectedChurn, 6);
  });

  it('shows capability pull for an above-average model', () => {
    const state = makeState({
      models: [makeModel({ stats: { capability: 60, knowledge: 72, alignment: 48, efficiency: 50, safety: 50 } })],
    });
    const { dayStats } = runDay(state, []);
    // v2.7: growth is per segment (weighted by segment demand); pin direction
    // and a sane band rather than the old single-score closed form.
    const factor = dayStats.models[0].demandFactors.capability;
    const upperBound = (1 + DEMAND_GROWTH_PER_CAPABILITY * 14.8) ** (1 / DAYS_PER_QUARTER);
    expect(factor).toBeGreaterThan(1);
    expect(factor).toBeLessThanOrEqual(upperBound + 1e-9);
  });

  it('shows trust pull when trust is above 50', () => {
    const state = makeState();
    state.company.trust = 60;
    const { dayStats } = runDay(state, []);
    const expected = (1 + DEMAND_GROWTH_PER_TRUST * 10) ** (1 / DAYS_PER_QUARTER);
    expect(dayStats.models[0].demandFactors.trust).toBeCloseTo(expected, 8);
  });
});

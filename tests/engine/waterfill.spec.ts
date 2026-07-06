import { describe, expect, it } from 'vitest';
import { runDay } from '../../src/engine/simulation';
import { makeModel, makeState } from './fixtures';

// V2.5 fix, straight from Jordan's playtest telemetry: 108 days of 16.5%
// degradation while ~30 GPUs sat idle. Capacity was split by demand share
// and a model's surplus never flowed to a starving sibling. Serving must
// waterfill: no model goes unserved while any free GPU is idle.

function heavyLightState(gpus: number) {
  const state = makeState({
    models: [
      // Heavy: 40B params = 1/4 throughput per GPU; needs ~48 GPUs for 333 tok/day.
      makeModel({ id: 'heavy', name: 'Pro', paramsB: 40, demandBase: 30_000 }),
      // Light: reference size; needs ~20 GPUs for 555 tok/day.
      makeModel({ id: 'light', name: 'Lite', demandBase: 50_000 }),
    ],
  });
  state.company.gpus = gpus;
  return state;
}

describe('serving waterfill', () => {
  it('never degrades while GPUs are idle (surplus flows to starving models)', () => {
    const { dayStats } = runDay(heavyLightState(100), []);
    expect(dayStats.degradation).toBe(0);
    expect(dayStats.servedTokens).toBeCloseTo(dayStats.demandTokens, 4);
    for (const model of dayStats.models) {
      expect(model.servedTokens).toBeCloseTo(model.demandTokens, 4);
    }
  });

  it('uses every free GPU before letting anything go unserved', () => {
    const { dayStats } = runDay(heavyLightState(40), []); // ~68 needed, 40 owned
    expect(dayStats.degradation).toBeGreaterThan(0);
    expect(dayStats.gpusServing).toBeCloseTo(dayStats.freeGpus, 2);
  });

  it('splits scarcity fairly: equal unserved ratios across models', () => {
    const { dayStats } = runDay(heavyLightState(40), []);
    const ratios = dayStats.models.map(
      (m) => (m.demandTokens - m.servedTokens) / m.demandTokens,
    );
    expect(ratios[0]).toBeCloseTo(ratios[1], 4);
  });

  it('keeps the single-model neutral numbers exact', () => {
    const { dayStats } = runDay(makeState(), []);
    expect(dayStats.servedTokens).toBeCloseTo(50_000 / 90, 4);
    expect(dayStats.gpusServing).toBeCloseTo(20, 3);
    expect(dayStats.degradation).toBe(0);
  });
});

describe('duplicate post-train guard', () => {
  it('rejects a second post-train on a model that already has one running', () => {
    const day1 = runDay(makeState(), [
      { type: 'startPosttrain', modelId: 'm1', reservedGpus: 10, targetGpuDays: 900 },
    ]);
    expect(day1.state.trainingRuns).toHaveLength(1);
    const day2 = runDay(day1.state, [
      { type: 'startPosttrain', modelId: 'm1', reservedGpus: 10, targetGpuDays: 900 },
    ]);
    expect(day2.state.trainingRuns).toHaveLength(1);
    expect(
      day2.state.accrual.warnings.some((w) => w.includes('m1') && /post/i.test(w)),
    ).toBe(true);
  });
});

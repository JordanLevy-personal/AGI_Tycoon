import { describe, expect, it } from 'vitest';
import {
  DAYS_PER_QUARTER,
  GPU_PRICE,
  HYPE_DECAY,
  REFERENCE_PRICE,
  RESEARCH_DOLLARS_PER_POINT,
  TOKENS_PER_GPU_QUARTER,
  TRUST_RECOVERY_NO_OUTAGE,
} from '../../src/engine/constants';
import { runDay, runQuarter } from '../../src/engine/simulation';
import { makeModel, makeState } from './fixtures';

// V2 core contract: the engine ticks daily; quarters are aggregation
// boundaries. Daily rates are the 90th-part/90th-root of quarterly constants,
// so a steady-state quarter reproduces the v1 quarterly numbers exactly at
// the boundary.

describe('runDay: time and boundaries', () => {
  it('advances dayOfQuarter and rolls the quarter on the last day', () => {
    let state = makeState();
    const first = runDay(state, []);
    expect(first.state.dayOfQuarter).toBe(2);
    expect(first.state.quarter).toBe(1);
    expect(first.quarterReport).toBeUndefined();

    state = makeState({ dayOfQuarter: DAYS_PER_QUARTER });
    const last = runDay(state, []);
    expect(last.state.dayOfQuarter).toBe(1);
    expect(last.state.quarter).toBe(2);
    expect(last.quarterReport).toBeDefined();
    expect(last.quarterReport!.quarter).toBe(1);
  });

  it('returns live DayStats every day', () => {
    const { dayStats } = runDay(makeState(), []);
    expect(dayStats.demandTokens).toBeGreaterThan(0);
    expect(dayStats.servedTokens).toBeCloseTo(dayStats.demandTokens, 6); // oversupplied
    expect(dayStats.degradation).toBe(0);
    expect(dayStats.freeGpus).toBe(100);
    expect(dayStats.reservedGpus).toBe(0);
  });

  it('is pure and deterministic', () => {
    const state = makeState();
    const snapshot = JSON.parse(JSON.stringify(state));
    const a = runDay(state, [{ type: 'buyGpus', count: 3 }]);
    expect(state).toEqual(snapshot);
    const b = runDay(makeState(), [{ type: 'buyGpus', count: 3 }]);
    expect(a).toEqual(b);
  });
});

describe('runQuarter wrapper: steady-state equivalence with v1', () => {
  it('books quarterly revenue ~= demandBase x price in the neutral fixture', () => {
    const { report } = runQuarter(makeState(), []);
    const cash = report.traces.find((t) => t.metric === 'cash');
    const revenue = cash?.contributions
      .filter((c) => c.source.startsWith('serving:'))
      .reduce((a, c) => a + c.amount, 0);
    // Live trust (v2.4): flawless serving rebuilds trust daily and demand
    // responds the same day, so a "quiet" quarter drifts up by <0.5%.
    expect(revenue).toBeGreaterThanOrEqual(50_000 * REFERENCE_PRICE);
    expect(revenue).toBeLessThan(50_000 * REFERENCE_PRICE * 1.005);
  });

  it('decays hype to exactly the quarterly rate at the boundary', () => {
    const state = makeState();
    state.company.hype = 20;
    const { state: next } = runQuarter(state, []);
    expect(next.company.hype).toBeCloseTo(20 * HYPE_DECAY, 3);
  });

  it('recovers the quarterly trust amount over a flawless quarter', () => {
    const state = makeState();
    state.company.trust = 40;
    const { state: next } = runQuarter(state, []);
    expect(next.company.trust).toBeCloseTo(40 + TRUST_RECOVERY_NO_OUTAGE, 3);
  });

  it('keeps the trace invariant over the aggregated quarter', () => {
    const state = makeState();
    state.company.hype = 30;
    const { report } = runQuarter(state, [
      { type: 'buyGpus', count: 5 },
      { type: 'startPretrain', name: 'Nova-2', targetGpuDays: 600, reservedGpus: 20 },
    ]);
    for (const trace of report.traces) {
      const sum = trace.contributions.reduce((acc, c) => acc + c.amount, 0);
      expect(trace.before + sum, `trace ${trace.metric}`).toBeCloseTo(trace.after, 4);
    }
  });
});

describe('auto-served inference and soft degradation', () => {
  it('serves all demand when free GPUs cover it, none degraded', () => {
    const { state: next } = runQuarter(makeState(), []);
    expect(next.company.trust).toBeGreaterThan(50); // flawless => recovery
    // Recovered trust now lifts demand live — slight upward drift, no churn.
    expect(next.models[0].demandBase).toBeGreaterThanOrEqual(50_000);
    expect(next.models[0].demandBase).toBeLessThan(50_000 * 1.01);
  });

  it('degrades service when training reservations starve inference', () => {
    // Reserve 85 GPUs: free capacity = 15 * 2500/90 tokens/day vs demand 50000/90.
    const state = makeState({
      trainingRuns: [
        {
          id: 'run-1',
          kind: 'pretrain',
          modelId: 'mt',
          reservedGpus: 85,
          targetGpuDays: 1_000_000, // never completes this quarter
          investedGpuDays: 0,
        },
      ],
      models: [
        makeModel(),
        makeModel({ id: 'mt', name: 'Big', status: 'training', demandBase: 0 }),
      ],
    });
    const first = runDay(state, []);
    const expectedCapacity = (15 * TOKENS_PER_GPU_QUARTER) / DAYS_PER_QUARTER;
    expect(first.dayStats.servedTokens).toBeCloseTo(expectedCapacity, 3);
    expect(first.dayStats.degradation).toBeCloseTo(0.25, 2); // unserved/demand, honest

    const { state: next } = runQuarter(state, []);
    expect(next.company.trust).toBeLessThan(47.5); // bleeding, no recovery
    expect(next.company.trust).toBeGreaterThan(45.5);
    expect(next.models[0].demandBase).toBeLessThan(50_000); // churn
    expect(next.models[0].demandBase).toBeGreaterThan(40_000); // but soft
  });
});

describe('training reservations', () => {
  it('invests reservedGpus in GPU-days per day and completes mid-quarter', () => {
    const state = makeState();
    const started = runDay(state, [
      { type: 'startPretrain', name: 'Nova-2', targetGpuDays: 60, reservedGpus: 30 },
    ]);
    expect(started.state.trainingRuns[0]?.investedGpuDays).toBe(30);
    const second = runDay(started.state, []);
    // 60 GPU-days reached: run completes, model ready
    expect(second.state.trainingRuns).toHaveLength(0);
    expect(second.state.models.find((m) => m.name === 'Nova-2')?.status).toBe('ready');
  });

  it('setTrainingReservation changes the pace mid-run', () => {
    const state = makeState();
    let result = runDay(state, [
      { type: 'startPretrain', name: 'Nova-2', targetGpuDays: 900, reservedGpus: 10 },
    ]);
    const runId = result.state.trainingRuns[0].id;
    result = runDay(result.state, [
      { type: 'setTrainingReservation', runId, reservedGpus: 60 },
    ]);
    expect(result.state.trainingRuns[0].investedGpuDays).toBe(10 + 60);
    expect(result.dayStats.reservedGpus).toBe(60);
    expect(result.dayStats.freeGpus).toBe(40);
  });

  it('clamps reservations to owned GPUs instead of failing silently', () => {
    const state = makeState(); // 100 GPUs
    const result = runDay(state, [
      { type: 'startPretrain', name: 'Nova-2', targetGpuDays: 900, reservedGpus: 150 },
    ]);
    expect(result.state.trainingRuns[0].reservedGpus).toBe(100);
    expect(result.state.accrual.warnings.length).toBeGreaterThan(0);
  });
});

describe('GPUs and research budget', () => {
  it('buyGpus pays now, delivers later, and books capex into the quarter report', () => {
    const state = makeState();
    const day = runDay(state, [{ type: 'buyGpus', count: 10 }]);
    // Compute market v2 retune: the order is committed and paid for, but it is
    // in the producer's queue rather than in transit — it goes into transit
    // only when the fabs finish it, whole.
    expect(day.state.company.gpus).toBe(100);
    expect(day.state.gpuMarket.producer.queue).toHaveLength(1);
    const { report } = runQuarter(makeState(), [{ type: 'buyGpus', count: 10 }]);
    const cash = report.traces.find((t) => t.metric === 'cash');
    expect(cash?.contributions.find((c) => c.source === 'capex')?.amount).toBeCloseTo(
      -10 * GPU_PRICE,
      3,
    );
    const gpus = report.traces.find((t) => t.metric === 'gpus');
    expect(gpus?.after).toBe(110);
  });

  it('research budget buys points and costs cash, no GPUs involved', () => {
    const state = makeState();
    const { state: next, report } = runQuarter(state, [
      { type: 'setResearchBudget', dollarsPerQuarter: 300_000 },
      { type: 'setResearchFocus', nodeId: 'quantization' },
    ]);
    expect(next.research.progress.quantization).toBeCloseTo(
      300_000 / RESEARCH_DOLLARS_PER_POINT,
      1,
    );
    const cash = report.traces.find((t) => t.metric === 'cash');
    const research = cash?.contributions.find((c) => c.source === 'research');
    expect(research?.amount).toBeCloseTo(-300_000, 0);
  });
});

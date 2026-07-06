import { describe, expect, it } from 'vitest';
import { runDay } from '../../src/engine/simulation';
import { makeModel, makeState } from './fixtures';

// V2.3: auto-reserve mode. An auto run soaks up idle GPUs — everything
// serving demand does not need — recomputed daily and split evenly among
// all auto runs. Serving is always protected: auto training never causes
// degradation.
//
// Neutral fixture geometry: demand 555.56 M tokens/day needs exactly
// 20 GPUs, so a 100-GPU fleet has 80 idle.

describe('auto-reserve: soaking up idle GPUs', () => {
  it('gives an auto run everything demand does not need', () => {
    const result = runDay(makeState(), [
      {
        type: 'startPretrain',
        name: 'Auto',
        targetGpuDays: 1_000_000,
        reservedGpus: 10, // fallback only; auto overrides
        autoReserve: true,
      },
    ]);
    expect(result.state.trainingRuns[0].autoReserve).toBe(true);
    expect(result.state.trainingRuns[0].investedGpuDays).toBeCloseTo(80, 3);
    expect(result.dayStats.reservedGpus).toBeCloseTo(80, 3);
    expect(result.dayStats.degradation).toBe(0); // serving protected
    expect(result.dayStats.servedTokens).toBeCloseTo(result.dayStats.demandTokens, 6);
  });

  it('splits idle GPUs evenly between multiple auto runs', () => {
    const result = runDay(makeState(), [
      { type: 'startPretrain', name: 'A', targetGpuDays: 1_000_000, reservedGpus: 0, autoReserve: true },
      { type: 'startPretrain', name: 'B', targetGpuDays: 1_000_000, reservedGpus: 0, autoReserve: true },
    ]);
    expect(result.state.trainingRuns[0].investedGpuDays).toBeCloseTo(40, 3);
    expect(result.state.trainingRuns[1].investedGpuDays).toBeCloseTo(40, 3);
    expect(result.dayStats.degradation).toBe(0);
  });

  it('yields entirely when demand needs the whole fleet', () => {
    const state = makeState({ models: [makeModel({ demandBase: 10_000_000 })] });
    const baseline = runDay(state, []);
    const withAuto = runDay(state, [
      { type: 'startPretrain', name: 'Auto', targetGpuDays: 1_000_000, reservedGpus: 0, autoReserve: true },
    ]);
    expect(withAuto.state.trainingRuns[0].investedGpuDays).toBeCloseTo(0, 6);
    expect(withAuto.dayStats.servedTokens).toBeCloseTo(baseline.dayStats.servedTokens, 3);
  });

  it('respects manual reservations before computing idle', () => {
    const result = runDay(makeState(), [
      { type: 'startPretrain', name: 'Manual', targetGpuDays: 1_000_000, reservedGpus: 30 },
      { type: 'startPretrain', name: 'Auto', targetGpuDays: 1_000_000, reservedGpus: 0, autoReserve: true },
    ]);
    const manual = result.state.trainingRuns.find((r) => !r.autoReserve);
    const auto = result.state.trainingRuns.find((r) => r.autoReserve);
    expect(manual?.investedGpuDays).toBeCloseTo(30, 3);
    expect(auto?.investedGpuDays).toBeCloseTo(50, 3); // 100 - 30 manual - 20 demand
    expect(result.dayStats.degradation).toBe(0);
  });
});

describe('auto-reserve: switching modes', () => {
  it('setTrainingAutoReserve off falls back to the stored manual reservation', () => {
    const day1 = runDay(makeState(), [
      { type: 'startPretrain', name: 'Auto', targetGpuDays: 1_000_000, reservedGpus: 10, autoReserve: true },
    ]);
    const runId = day1.state.trainingRuns[0].id;
    const day2 = runDay(day1.state, [{ type: 'setTrainingAutoReserve', runId, autoReserve: false }]);
    expect(day2.state.trainingRuns[0].autoReserve).toBe(false);
    expect(day2.state.trainingRuns[0].investedGpuDays).toBeCloseTo(80 + 10, 3);
  });

  it('a manual setTrainingReservation turns auto mode off', () => {
    const day1 = runDay(makeState(), [
      { type: 'startPretrain', name: 'Auto', targetGpuDays: 1_000_000, reservedGpus: 10, autoReserve: true },
    ]);
    const runId = day1.state.trainingRuns[0].id;
    const day2 = runDay(day1.state, [{ type: 'setTrainingReservation', runId, reservedGpus: 25 }]);
    expect(day2.state.trainingRuns[0].autoReserve).toBe(false);
    expect(day2.state.trainingRuns[0].investedGpuDays).toBeCloseTo(80 + 25, 3);
  });

  it('warns on setTrainingAutoReserve for an unknown run', () => {
    const { state } = runDay(makeState(), [
      { type: 'setTrainingAutoReserve', runId: 'nope', autoReserve: true },
    ]);
    expect(state.accrual.warnings.some((w) => w.includes('nope'))).toBe(true);
  });
});

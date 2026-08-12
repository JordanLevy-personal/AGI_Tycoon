import { afterEach, describe, expect, it } from 'vitest';
import {
  __resetFeatureFlags,
  __setDistillationEnabled,
} from '../../src/engine/featureFlags';
import {
  DAYS_PER_QUARTER,
  DISTILL_PARAMS_FACTOR,
  REFERENCE_PARAMS_B,
  SCALING_K,
  TOKENS_PER_GPU_QUARTER,
} from '../../src/engine/constants';
import { capabilityFromCompute } from '../../src/engine/_scaling';
import { CURRENT_BASE_RULESET } from '../../src/engine/core/rules';
import { runDay } from '../../src/engine/simulation';
import { makeModel, makeState } from './fixtures';

// V2.1: parameter count is the core serving tradeoff. Bigger models wring
// more capability from the same training compute, but each GPU serves fewer
// of their tokens — capability vs margin, chosen at pretrain time.

describe('scaling law: params factor', () => {
  it('boosts capability by (paramsB/reference)^exponent inside the log', () => {
    const expected =
      SCALING_K *
      Math.log10(
        1000 *
          (40 / REFERENCE_PARAMS_B) **
            CURRENT_BASE_RULESET.training.paramsCapabilityExponent,
      );
    expect(capabilityFromCompute(1000, 1, 1, 40)).toBeCloseTo(expected, 6);
  });

  it('defaults to the reference size (v2 numbers unchanged)', () => {
    expect(capabilityFromCompute(316, 1, 1)).toBeCloseTo(
      capabilityFromCompute(316, 1, 1, REFERENCE_PARAMS_B),
      10,
    );
  });
});

describe('serving throughput: params tax', () => {
  it('halves tokens per GPU when the model is twice the reference size', () => {
    // Oversubscribed on purpose: served = full free-GPU capacity.
    const state = makeState({
      models: [makeModel({ paramsB: 2 * REFERENCE_PARAMS_B, demandBase: 10_000_000 })],
    });
    const { dayStats } = runDay(state, []);
    const fullCapacity = (100 * TOKENS_PER_GPU_QUARTER) / DAYS_PER_QUARTER;
    expect(dayStats.servedTokens).toBeCloseTo(fullCapacity / 2, 2);
    expect(dayStats.models[0].gpusUsed).toBeCloseTo(100, 3);
  });
});

describe('pretrain and distill park params on the model', () => {
  // Distillation is parked in this build (constants.ts DISTILLATION_ENABLED).
  // The two distill cases below opt the flag back on: the params law they pin
  // is what the espionage rework will inherit, so it stays under test.
  afterEach(() => __resetFeatureFlags());

  it('startPretrain records paramsB and applies it to final capability', () => {
    let result = runDay(makeState(), [
      { type: 'startPretrain', name: 'Big', targetGpuDays: 90, reservedGpus: 30, paramsB: 40 },
    ]);
    result = runDay(result.state, []);
    result = runDay(result.state, []);
    const big = result.state.models.find((m) => m.name === 'Big');
    expect(big?.status).toBe('ready');
    expect(big?.paramsB).toBe(40);
    expect(big?.stats.capability).toBeCloseTo(capabilityFromCompute(90, 1, 1, 40), 6);
  });

  it('defaults startPretrain to the reference size when omitted', () => {
    const { state } = runDay(makeState(), [
      { type: 'startPretrain', name: 'Plain', targetGpuDays: 900, reservedGpus: 10 },
    ]);
    expect(state.models.find((m) => m.name === 'Plain')?.paramsB).toBe(REFERENCE_PARAMS_B);
  });

  it('distills default to AUTO instead of swallowing the fleet', () => {
    __setDistillationEnabled(true);
    // Frontier teacher: 30k GPU-days invested => 3k GPU-day distill used to
    // reserve one GPU per GPU-day (the whole fleet). Now: auto-reserve —
    // soak idle GPUs, serving protected.
    const state = makeState({
      models: [makeModel({ paramsB: 40, investedPretrainCompute: 30_000 })],
    });
    state.research.unlocked = ['rlhfStack', 'distillation'];
    const { state: next, dayStats } = runDay(state, [
      { type: 'distill', sourceModelId: 'm1', name: 'Mini' },
    ]);
    const run = next.trainingRuns[0];
    expect(run.targetGpuDays).toBeCloseTo(3_000, 3);
    expect(run.autoReserve).toBe(true);
    expect(dayStats.degradation).toBe(0); // serving stays protected
  });

  it('distilled students shrink to the params factor of their teacher', () => {
    __setDistillationEnabled(true);
    const state = makeState({
      models: [makeModel({ paramsB: 40, investedPretrainCompute: 300 })],
    });
    state.research.unlocked = ['rlhfStack', 'distillation'];
    const { state: next } = runDay(state, [
      { type: 'distill', sourceModelId: 'm1', name: 'Mini' },
    ]);
    expect(next.models.find((m) => m.name === 'Mini')?.paramsB).toBeCloseTo(
      40 * DISTILL_PARAMS_FACTOR,
      6,
    );
  });
});

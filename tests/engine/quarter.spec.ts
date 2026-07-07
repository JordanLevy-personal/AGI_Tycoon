import { describe, expect, it } from 'vitest';
import { capabilityFromCompute } from '../../src/engine/_scaling';
import {
  BASE_OPEX,
  CHURN_PER_UNSERVED,
  GPU_OPEX_PER_QUARTER,
  GPU_PRICE,
  HYPE_DECAY,
  HYPE_ON_MODEL_COMPLETE,
  LAUNCH_DEMAND_BASE,
  REFERENCE_PRICE,
  TOKENS_PER_GPU_QUARTER,
  TRUST_PENALTY_UNSERVED,
  TRUST_RECOVERY_NO_OUTAGE,
} from '../../src/engine/constants';
import { runDay, runQuarter } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import { makeModel, makeState } from './fixtures';

describe('createInitialState', () => {
  it('matches the calibrated starting position', () => {
    const state = createInitialState(7);
    expect(state.quarter).toBe(1);
    expect(state.company.cash).toBe(25_000_000);
    expect(state.company.gpus).toBe(100);
    expect(state.company.trust).toBe(50);
    expect(state.company.hype).toBe(20);
    expect(state.company.ownershipFraction).toBe(1);
    expect(state.models.filter((m) => m.status === 'serving')).toHaveLength(1);
    expect(state.models[0]).not.toHaveProperty('allocatedCompute');
  });
});

describe('runQuarter: purity and determinism', () => {
  it('does not mutate the input state', () => {
    const state = makeState();
    const snapshot = JSON.parse(JSON.stringify(state));
    runQuarter(state, [{ type: 'buyGpus', count: 5 }]);
    expect(state).toEqual(snapshot);
  });

  it('produces identical results for identical inputs', () => {
    const a = runQuarter(makeState(), []);
    const b = runQuarter(makeState(), []);
    expect(a.state).toEqual(b.state);
    expect(a.report).toEqual(b.report);
  });
});

describe('runQuarter: serving economics', () => {
  it('serves min(demand, capacity) and books revenue = served tokens x price', () => {
    // Oversupplied fixture: demand 50,000 M tokens, capacity 40 * 2500 = 100,000.
    const { report } = runQuarter(makeState(), []);
    const cash = report.traces.find((t) => t.metric === 'cash');
    const revenue = cash?.contributions.find((c) => c.source === 'serving:m1');
    // Live trust (v2.4): flawless-quarter recovery lifts demand by <0.5%.
    expect(revenue?.amount).toBeGreaterThanOrEqual(50_000 * REFERENCE_PRICE);
    expect(revenue?.amount).toBeLessThan(50_000 * REFERENCE_PRICE * 1.005);
  });

  it('caps served tokens when undersupplied by training reservations', () => {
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
    const { report } = runQuarter(state, []);
    const cash = report.traces.find((t) => t.metric === 'cash');
    const revenue = cash?.contributions.find((c) => c.source === 'serving:m1');
    expect(revenue?.amount).toBeCloseTo(15 * TOKENS_PER_GPU_QUARTER * REFERENCE_PRICE, 0);
  });

  it('unserved demand burns trust and churns demand base', () => {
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
    const { state: next } = runQuarter(state, []);
    expect(next.company.trust).toBeLessThan(50 - 3); // ~0.25 unserved ratio bleeds ~3.5/qtr
    expect(next.company.trust).toBeGreaterThan(50 - TRUST_PENALTY_UNSERVED);
    expect(next.models[0].demandBase).toBeLessThan(50_000);
    expect(next.models[0].demandBase).toBeGreaterThan(50_000 * (1 - CHURN_PER_UNSERVED));
  });

  it('fully served demand earns trust recovery and no churn', () => {
    const { state: next } = runQuarter(makeState(), []);
    // Design evolution (Phase 5): flawless serving rebuilds trust.
    expect(next.company.trust).toBeCloseTo(50 + TRUST_RECOVERY_NO_OUTAGE, 6);
    // v2.4: the recovered trust feeds demand live — drift up, never churn.
    expect(next.models[0].demandBase).toBeGreaterThanOrEqual(50_000);
    expect(next.models[0].demandBase).toBeLessThan(50_000 * 1.01);
  });

  it('does not rebuild trust while the best serving model is below the credibility bar', () => {
    const state = makeState({
      models: [makeModel({ stats: { capability: 30, knowledge: 36, alignment: 24, efficiency: 50, safety: 50 } })],
    });
    const { state: next } = runQuarter(state, []);
    expect(next.company.trust).toBeCloseTo(50, 6); // flawless but not credible
  });

  it('books opex: base plus per-unit compute cost', () => {
    const { state: next, report } = runQuarter(makeState(), []);
    const expectedCash =
      25_000_000 + 50_000 * REFERENCE_PRICE - BASE_OPEX - 100 * GPU_OPEX_PER_QUARTER;
    // Live-trust demand drift adds <0.5% of revenue on top of the baseline.
    expect(next.company.cash).toBeGreaterThanOrEqual(expectedCash);
    expect(next.company.cash).toBeLessThan(expectedCash + 0.005 * 50_000 * REFERENCE_PRICE);
    const cash = report.traces.find((t) => t.metric === 'cash');
    expect(cash?.contributions.find((c) => c.source === 'opex')).toBeDefined();
  });
});

describe('runQuarter: compute and capital actions', () => {
  it('buyGpus expands capacity and books capex', () => {
    const { state: next, report } = runQuarter(makeState(), [{ type: 'buyGpus', count: 10 }]);
    expect(next.company.gpus).toBe(110);
    const cash = report.traces.find((t) => t.metric === 'cash');
    const capex = cash?.contributions.find((c) => c.source === 'capex');
    expect(capex?.amount).toBeCloseTo(-10 * GPU_PRICE, 3);
    const gpus = report.traces.find((t) => t.metric === 'gpus');
    expect(gpus?.after).toBe(110);
  });

  it('clamps reservations that exceed owned GPUs, with a warning', () => {
    const { state: next, report } = runQuarter(makeState(), [
      { type: 'startPretrain', name: 'Nova-2', targetGpuDays: 1_000_000, reservedGpus: 150 },
    ]);
    expect(next.trainingRuns[0].reservedGpus).toBe(100);
    expect(report.warnings.length).toBeGreaterThan(0);
  });
});

describe('runQuarter: training runs', () => {
  it('accumulates invested GPU-days each day and completes at target', () => {
    const state = makeState();
    const started = runDay(state, [
      { type: 'startPretrain', name: 'Nova-2', targetGpuDays: 90, reservedGpus: 30 },
    ]);
    expect(started.state.trainingRuns[0].investedGpuDays).toBe(30);

    const result = runQuarter(state, [
      { type: 'startPretrain', name: 'Nova-2', targetGpuDays: 90, reservedGpus: 30 },
    ]);
    const done = result.state.models.find((m) => m.name === 'Nova-2');
    expect(done?.status).toBe('ready');
    expect(result.state.trainingRuns).toHaveLength(0);
    expect(done?.baseCapability).toBeCloseTo(capabilityFromCompute(90, 1, 1), 6);
  });

  it('spikes hype when a pretrain completes', () => {
    const state = makeState();
    const result = runQuarter(state, [
      { type: 'startPretrain', name: 'Nova-2', targetGpuDays: 30, reservedGpus: 30 },
    ]);
    expect(result.state.company.hype).toBeGreaterThan(HYPE_ON_MODEL_COMPLETE * 0.8);
    expect(result.state.company.hype).toBeLessThan(HYPE_ON_MODEL_COMPLETE);
  });
});

describe('runQuarter: hype', () => {
  it('decays multiplicatively in a quiet quarter', () => {
    const state = makeState();
    state.company.hype = 20;
    const { state: next } = runQuarter(state, []);
    expect(next.company.hype).toBeCloseTo(20 * HYPE_DECAY, 6);
  });
});

describe('runQuarter: deployment', () => {
  it('deploys a ready model at the given price', () => {
    const ready = makeModel({
      id: 'm2',
      name: 'Nova-2',
      status: 'ready',
      price: 0,
      demandBase: 0,
      releasedQuarter: undefined,
    });
    const state = makeState({ models: [makeModel(), ready] });
    const { state: next } = runQuarter(state, [{ type: 'deploy', modelId: 'm2', price: 8 }]);
    const deployed = next.models.find((m) => m.id === 'm2');
    expect(deployed?.status).toBe('serving');
    expect(deployed?.price).toBe(8);
    expect(deployed?.releasedQuarter).toBe(1);
  });

  it('seeds launch demand scaled by hype and capability', () => {
    const ready = makeModel({
      id: 'm2',
      name: 'Nova-2',
      status: 'ready',
      stats: { capability: 60, knowledge: 72, alignment: 48, efficiency: 50, safety: 50 },
      price: 0,
      demandBase: 0,
      releasedQuarter: undefined,
    });
    const state = makeState({ models: [makeModel(), ready] });
    state.company.hype = 40;
    const { state: next } = runQuarter(state, [{ type: 'deploy', modelId: 'm2', price: 10 }]);
    const deployed = next.models.find((m) => m.id === 'm2');
    // v2.7 segments: seed_s = LAUNCH x hype x (segment score / 50) x tamShare.
    // K 72 / A 48 => scores 64.8 / 56.4 / 54 => Sum tamShare x score/50 = 1.1592.
    const seeded = LAUNCH_DEMAND_BASE * 1.4 * 1.1592;
    expect(deployed?.demandBase).toBeGreaterThanOrEqual(seeded * 0.99);
  });
});

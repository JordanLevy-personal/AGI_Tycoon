import { describe, expect, it } from 'vitest';
import { capabilityFromCompute } from '../../src/engine/_scaling';
import {
  BASE_OPEX,
  BASE_TOKENS_PER_UNIT,
  CHURN_PER_UNSERVED,
  COMPUTE_OPEX_PER_UNIT,
  COMPUTE_UNIT_PRICE,
  HYPE_DECAY,
  HYPE_ON_MODEL_COMPLETE,
  LAUNCH_DEMAND_BASE,
  REFERENCE_PRICE,
  TRUST_PENALTY_UNSERVED,
  TRUST_RECOVERY_NO_OUTAGE,
} from '../../src/engine/constants';
import { runQuarter } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import { makeModel, makeState } from './fixtures';

describe('createInitialState', () => {
  it('matches the calibrated starting position', () => {
    const state = createInitialState(7);
    expect(state.quarter).toBe(1);
    expect(state.company.cash).toBe(25_000_000);
    expect(state.company.computeCapacity).toBe(100);
    expect(state.company.trust).toBe(50);
    expect(state.company.hype).toBe(20);
    expect(state.company.ownershipFraction).toBe(1);
    expect(state.models.filter((m) => m.status === 'serving')).toHaveLength(1);
  });
});

describe('runQuarter: purity and determinism', () => {
  it('does not mutate the input state', () => {
    const state = makeState();
    const snapshot = JSON.parse(JSON.stringify(state));
    runQuarter(state, [{ type: 'buyCompute', units: 5 }]);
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
    expect(revenue?.amount).toBeCloseTo(50_000 * REFERENCE_PRICE, 3);
  });

  it('caps served tokens at allocated compute x throughput when undersupplied', () => {
    const state = makeState({ models: [makeModel({ allocatedCompute: 10 })] });
    // Capacity: 10 units * 2500 M tokens = 25,000 of 50,000 demanded.
    const { report } = runQuarter(state, []);
    const cash = report.traces.find((t) => t.metric === 'cash');
    const revenue = cash?.contributions.find((c) => c.source === 'serving:m1');
    expect(revenue?.amount).toBeCloseTo(10 * BASE_TOKENS_PER_UNIT * REFERENCE_PRICE, 3);
  });

  it('unserved demand burns trust and churns demand base', () => {
    const state = makeState({ models: [makeModel({ allocatedCompute: 10 })] });
    const { state: next } = runQuarter(state, []);
    const unservedRatio = 0.5; // 25,000 of 50,000 unserved
    expect(next.company.trust).toBeCloseTo(50 - TRUST_PENALTY_UNSERVED * unservedRatio, 6);
    expect(next.models[0].demandBase).toBeCloseTo(
      50_000 * (1 - CHURN_PER_UNSERVED * unservedRatio),
      3,
    );
  });

  it('fully served demand earns trust recovery and no churn', () => {
    const { state: next } = runQuarter(makeState(), []);
    // Design evolution (Phase 5): flawless serving rebuilds trust.
    expect(next.company.trust).toBeCloseTo(50 + TRUST_RECOVERY_NO_OUTAGE, 6);
    expect(next.models[0].demandBase).toBeCloseTo(50_000, 3);
  });

  it('books opex: base plus per-unit compute cost', () => {
    const { state: next, report } = runQuarter(makeState(), []);
    const expectedCash =
      25_000_000 + 50_000 * REFERENCE_PRICE - BASE_OPEX - 100 * COMPUTE_OPEX_PER_UNIT;
    expect(next.company.cash).toBeCloseTo(expectedCash, 3);
    const cash = report.traces.find((t) => t.metric === 'cash');
    expect(cash?.contributions.find((c) => c.source === 'opex')).toBeDefined();
  });
});

describe('runQuarter: compute and capital actions', () => {
  it('buyCompute expands capacity and books capex', () => {
    const { state: next, report } = runQuarter(makeState(), [{ type: 'buyCompute', units: 10 }]);
    expect(next.company.computeCapacity).toBe(110);
    const cash = report.traces.find((t) => t.metric === 'cash');
    const capex = cash?.contributions.find((c) => c.source === 'capex');
    expect(capex?.amount).toBeCloseTo(-10 * COMPUTE_UNIT_PRICE, 3);
  });

  it('rejects allocations that exceed total compute capacity, with a warning', () => {
    // Serving model uses 40 units; a 70-unit training run would need 110 > 100.
    const { state: next, report } = runQuarter(makeState(), [
      { type: 'startPretrain', name: 'Nova-2', targetCompute: 900, computePerQuarter: 70 },
    ]);
    expect(next.trainingRuns).toHaveLength(0);
    expect(report.warnings.length).toBeGreaterThan(0);
  });
});

describe('runQuarter: training runs', () => {
  it('accumulates invested compute each quarter and completes at target', () => {
    let state = makeState();
    let result = runQuarter(state, [
      { type: 'startPretrain', name: 'Nova-2', targetCompute: 90, computePerQuarter: 30 },
    ]);
    expect(result.state.trainingRuns).toHaveLength(1);
    expect(result.state.trainingRuns[0].investedCompute).toBe(30);
    const inTraining = result.state.models.find((m) => m.name === 'Nova-2');
    expect(inTraining?.status).toBe('training');

    result = runQuarter(result.state, []);
    result = runQuarter(result.state, []);

    const done = result.state.models.find((m) => m.name === 'Nova-2');
    expect(done?.status).toBe('ready');
    expect(result.state.trainingRuns).toHaveLength(0);
    expect(done?.baseCapability).toBeCloseTo(capabilityFromCompute(90, 1, 1), 6);
  });

  it('spikes hype when a pretrain completes', () => {
    let state = makeState();
    let result = runQuarter(state, [
      { type: 'startPretrain', name: 'Nova-2', targetCompute: 30, computePerQuarter: 30 },
    ]);
    // Completed in the same quarter it was started: hype 0 * decay + spike.
    expect(result.state.company.hype).toBeCloseTo(HYPE_ON_MODEL_COMPLETE, 6);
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
  it('deploys a ready model at the given price and allocation', () => {
    const ready = makeModel({
      id: 'm2',
      name: 'Nova-2',
      status: 'ready',
      price: 0,
      allocatedCompute: 0,
      demandBase: 0,
      releasedQuarter: undefined,
    });
    const state = makeState({ models: [makeModel(), ready] });
    const { state: next } = runQuarter(state, [
      { type: 'deploy', modelId: 'm2', price: 8, allocatedCompute: 20 },
    ]);
    const deployed = next.models.find((m) => m.id === 'm2');
    expect(deployed?.status).toBe('serving');
    expect(deployed?.price).toBe(8);
    expect(deployed?.allocatedCompute).toBe(20);
    expect(deployed?.releasedQuarter).toBe(1);
  });

  it('seeds launch demand scaled by hype and capability', () => {
    const ready = makeModel({
      id: 'm2',
      name: 'Nova-2',
      status: 'ready',
      stats: { capability: 60, efficiency: 50, safety: 50 },
      price: 0,
      allocatedCompute: 0,
      demandBase: 0,
      releasedQuarter: undefined,
    });
    const state = makeState({ models: [makeModel(), ready] });
    state.company.hype = 40;
    const { state: next } = runQuarter(state, [
      { type: 'deploy', modelId: 'm2', price: 10, allocatedCompute: 30 },
    ]);
    const deployed = next.models.find((m) => m.id === 'm2');
    // LAUNCH_DEMAND_BASE * (1 + 40/100) * (60/50), before this quarter's
    // serving growth factors (neutral here: cap-60 growth applies after).
    const seeded = LAUNCH_DEMAND_BASE * 1.4 * 1.2;
    expect(deployed?.demandBase).toBeGreaterThanOrEqual(seeded * 0.99);
  });
});

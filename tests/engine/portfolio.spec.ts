import { describe, expect, it } from 'vitest';
import {
  COMPUTE_UNIT_PRICE,
  DEPRECATION_MIGRATION_RATE,
  ECOSYSTEM_DEMAND_WEIGHT,
  ECOSYSTEM_ON_OPEN_RELEASE,
  HYPE_DECAY,
  HYPE_ON_OPEN_RELEASE,
  OPEN_WEIGHTS_DEMAND_RETENTION,
  REFERENCE_PRICE,
  TRUST_PENALTY_DEPRECATION,
} from '../../src/engine/constants';
import { runQuarter } from '../../src/engine/simulation';
import { makeModel, makeState } from './fixtures';

// Phase 2: the model portfolio is the board state. Old models are living
// infrastructure — deprecating one frees compute but migrates only part of
// its demand and burns trust; open-weighting one trades API revenue for
// ecosystem adoption that lifts the whole portfolio.

function twoModelState() {
  return makeState({
    models: [
      makeModel({ id: 'm1', name: 'Nova-1', demandBase: 50_000, allocatedCompute: 30 }),
      makeModel({ id: 'm2', name: 'Nova-2', demandBase: 30_000, allocatedCompute: 20 }),
    ],
  });
}

describe('multi-model serving', () => {
  it('books independent revenue contributions per serving model', () => {
    const { report } = runQuarter(twoModelState(), []);
    const cash = report.traces.find((t) => t.metric === 'cash');
    const m1 = cash?.contributions.find((c) => c.source === 'serving:m1');
    const m2 = cash?.contributions.find((c) => c.source === 'serving:m2');
    expect(m1?.amount).toBeCloseTo(50_000 * REFERENCE_PRICE, 3);
    expect(m2?.amount).toBeCloseTo(30_000 * REFERENCE_PRICE, 3);
  });
});

describe('deprecation', () => {
  it('frees the model compute allocation and stops serving it', () => {
    const { state: next, report } = runQuarter(twoModelState(), [
      { type: 'deprecate', modelId: 'm2' },
    ]);
    const m2 = next.models.find((m) => m.id === 'm2');
    expect(m2?.status).toBe('deprecated');
    expect(m2?.allocatedCompute).toBe(0);
    const cash = report.traces.find((t) => t.metric === 'cash');
    expect(cash?.contributions.find((c) => c.source === 'serving:m2')).toBeUndefined();
  });

  it('migrates part of the deprecated demand to survivors and churns the rest', () => {
    const { state: next } = runQuarter(twoModelState(), [{ type: 'deprecate', modelId: 'm2' }]);
    // m1 (capability 50, hype 0, ref price, ample compute): no churn/growth,
    // so its demandBase is exactly base + migrated share.
    const m1 = next.models.find((m) => m.id === 'm1');
    expect(m1?.demandBase).toBeCloseTo(50_000 + DEPRECATION_MIGRATION_RATE * 30_000, 3);
    const m2 = next.models.find((m) => m.id === 'm2');
    expect(m2?.demandBase).toBe(0);
  });

  it('burns trust proportional to the deprecated model share of demand', () => {
    const { state: next } = runQuarter(twoModelState(), [{ type: 'deprecate', modelId: 'm2' }]);
    const share = 30_000 / 80_000;
    expect(next.company.trust).toBeCloseTo(50 - TRUST_PENALTY_DEPRECATION * share, 6);
  });

  it('warns when deprecating an unknown or non-serving model', () => {
    const { report } = runQuarter(twoModelState(), [{ type: 'deprecate', modelId: 'nope' }]);
    expect(report.warnings.some((w) => w.includes('nope'))).toBe(true);
  });
});

describe('open-weights release', () => {
  it('spikes hype, grows the ecosystem by capability, and keeps a demand remnant on the API', () => {
    const state = twoModelState();
    const { state: next, report } = runQuarter(state, [
      { type: 'releaseOpenWeights', modelId: 'm2' },
    ]);
    const m2 = next.models.find((m) => m.id === 'm2');
    expect(m2?.status).toBe('openWeights');
    // capability 50 => exactly ECOSYSTEM_ON_OPEN_RELEASE points
    expect(next.company.ecosystem).toBeCloseTo(ECOSYSTEM_ON_OPEN_RELEASE, 6);
    // hype 0 fixture: decay contributes nothing, spike lands whole
    expect(next.company.hype).toBeCloseTo(HYPE_ON_OPEN_RELEASE, 6);
    // remnant demand still serves via API this quarter
    const cash = report.traces.find((t) => t.metric === 'cash');
    const m2rev = cash?.contributions.find((c) => c.source === 'serving:m2');
    expect(m2rev?.amount).toBeCloseTo(
      30_000 * OPEN_WEIGHTS_DEMAND_RETENTION * REFERENCE_PRICE,
      3,
    );
    // ecosystem change must be traced
    const eco = report.traces.find((t) => t.metric === 'ecosystem');
    expect(eco).toBeDefined();
    expect(eco!.before + eco!.contributions.reduce((a, c) => a + c.amount, 0)).toBeCloseTo(
      eco!.after,
      6,
    );
  });

  it('ecosystem adoption lifts demand for every serving model', () => {
    const state = makeState();
    state.company.ecosystem = 50;
    const { report } = runQuarter(state, []);
    const cash = report.traces.find((t) => t.metric === 'cash');
    const rev = cash?.contributions.find((c) => c.source === 'serving:m1');
    const expectedFactor = 1 + (50 / 100) * ECOSYSTEM_DEMAND_WEIGHT;
    expect(rev?.amount).toBeCloseTo(50_000 * expectedFactor * REFERENCE_PRICE, 3);
  });

  it('hype decays before the open-release spike lands', () => {
    const state = twoModelState();
    state.company.hype = 40;
    const { state: next } = runQuarter(state, [{ type: 'releaseOpenWeights', modelId: 'm2' }]);
    expect(next.company.hype).toBeCloseTo(40 * HYPE_DECAY + HYPE_ON_OPEN_RELEASE, 6);
  });
});

describe('validation gaps found in Phase 1 review', () => {
  it('rejects buyCompute with non-positive units', () => {
    const { state: next, report } = runQuarter(makeState(), [{ type: 'buyCompute', units: -10 }]);
    expect(next.company.computeCapacity).toBe(100);
    expect(report.warnings.length).toBeGreaterThan(0);
    const cash = report.traces.find((t) => t.metric === 'cash');
    expect(cash?.contributions.find((c) => c.source === 'capex')).toBeUndefined();
  });

  it('rejects startPosttrain on a model that is still training', () => {
    const training = makeModel({ id: 'mt', name: 'Baby', status: 'training' });
    const state = makeState({ models: [makeModel(), training] });
    const { state: next, report } = runQuarter(state, [
      { type: 'startPosttrain', modelId: 'mt', computePerQuarter: 10, targetCompute: 10 },
    ]);
    expect(next.trainingRuns).toHaveLength(0);
    expect(report.warnings.some((w) => w.includes('mt'))).toBe(true);
  });

  it('traces computeCapacity when capacity changes', () => {
    const { report } = runQuarter(makeState(), [{ type: 'buyCompute', units: 10 }]);
    const cap = report.traces.find((t) => t.metric === 'computeCapacity');
    expect(cap?.before).toBe(100);
    expect(cap?.after).toBe(110);
    const sum = cap!.contributions.reduce((a, c) => a + c.amount, 0);
    expect(cap!.before + sum).toBeCloseTo(cap!.after, 6);
  });

  it('still books correct capex for a valid purchase', () => {
    const { report } = runQuarter(makeState(), [{ type: 'buyCompute', units: 4 }]);
    const cash = report.traces.find((t) => t.metric === 'cash');
    const capex = cash?.contributions.find((c) => c.source === 'capex');
    expect(capex?.amount).toBeCloseTo(-4 * COMPUTE_UNIT_PRICE, 3);
  });
});

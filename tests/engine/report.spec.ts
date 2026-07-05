import { describe, expect, it } from 'vitest';
import { runQuarter } from '../../src/engine/simulation';
import { makeModel, makeState } from './fixtures';

// The legibility contract: the QuarterReport is not decoration. Every traced
// metric must be fully explained by its contributions — the UI's "why?"
// breakdowns render these traces directly.

function busyQuarter() {
  const ready = makeModel({
    id: 'm2',
    name: 'Nova-2',
    status: 'ready',
    price: 0,
    allocatedCompute: 0,
    demandBase: 0,
    releasedQuarter: undefined,
  });
  const state = makeState({ models: [makeModel({ allocatedCompute: 15 }), ready] });
  state.company.hype = 30;
  return runQuarter(state, [
    { type: 'buyCompute', units: 5 },
    { type: 'deploy', modelId: 'm2', price: 6, allocatedCompute: 10 },
    { type: 'setPrice', modelId: 'm1', price: 12 },
    { type: 'startPretrain', name: 'Nova-3', targetCompute: 600, computePerQuarter: 25 },
  ]);
}

describe('QuarterReport attribution traces', () => {
  it('every trace satisfies before + sum(contributions) = after', () => {
    const { report } = busyQuarter();
    expect(report.traces.length).toBeGreaterThan(0);
    for (const trace of report.traces) {
      const sum = trace.contributions.reduce((acc, c) => acc + c.amount, 0);
      expect(trace.before + sum, `trace ${trace.metric}`).toBeCloseTo(trace.after, 6);
    }
  });

  it('traces at minimum cash, hype, and trust every quarter', () => {
    const { report } = runQuarter(makeState(), []);
    const metrics = report.traces.map((t) => t.metric);
    expect(metrics).toContain('cash');
    expect(metrics).toContain('hype');
    expect(metrics).toContain('trust');
  });

  it('itemizes cash: serving revenue per model, opex, and capex are separate contributions', () => {
    const { report } = busyQuarter();
    const cash = report.traces.find((t) => t.metric === 'cash');
    const sources = cash?.contributions.map((c) => c.source) ?? [];
    expect(sources).toContain('serving:m1');
    expect(sources).toContain('opex');
    expect(sources).toContain('capex');
  });

  it('reported traces reconcile with the state transition for cash', () => {
    const before = makeState();
    const { state: after, report } = runQuarter(before, [{ type: 'buyCompute', units: 3 }]);
    const cash = report.traces.find((t) => t.metric === 'cash');
    expect(cash?.before).toBeCloseTo(before.company.cash, 6);
    expect(cash?.after).toBeCloseTo(after.company.cash, 6);
  });

  it('labels every contribution for humans', () => {
    const { report } = busyQuarter();
    for (const trace of report.traces) {
      for (const c of trace.contributions) {
        expect(c.label.length, `label for ${c.source} in ${trace.metric}`).toBeGreaterThan(3);
      }
    }
  });

  it('surfaces invalid actions as warnings, never silently drops them', () => {
    const { report } = runQuarter(makeState(), [
      { type: 'deploy', modelId: 'does-not-exist', price: 5, allocatedCompute: 5 },
    ]);
    expect(report.warnings.length).toBeGreaterThan(0);
    expect(report.warnings[0]).toMatch(/does-not-exist/);
  });
});

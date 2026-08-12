import { describe, expect, it } from 'vitest';
import {
  assertAllocation,
  assertFinite,
  assertNonNegativeCounts,
  assertOwnershipTotal,
  assertTraceReconciliation,
} from '../../../src/engine/core/invariants';
import { runQuarter } from '../../../src/engine/simulation';
import { createInitialState } from '../../../src/engine/state';
import type { MetricTrace } from '../../../src/engine/types';

describe('focused invariant helpers', () => {
  it('accepts legal values and a reconciled trace', () => {
    const trace: MetricTrace = {
      metric: 'cash',
      before: 10,
      after: 13,
      contributions: [{ source: 'revenue', label: 'Revenue', amount: 3 }],
    };
    expect(() => assertFinite('company.cash', 10)).not.toThrow();
    expect(() => assertOwnershipTotal([0.7, 0.2, 0.1])).not.toThrow();
    expect(() => assertAllocation([20, 30], 50)).not.toThrow();
    expect(() => assertNonNegativeCounts({ enterprise: 0, developers: 5 })).not.toThrow();
    expect(() => assertTraceReconciliation(trace)).not.toThrow();
  });

  it('reports the exact illegal field or accounting relationship', () => {
    expect(() => assertFinite('company.cash', Number.NaN)).toThrow(/company\.cash.*finite/i);
    expect(() => assertOwnershipTotal([0.8, 0.3])).toThrow(/ownership.*100/i);
    expect(() => assertAllocation([40, 20], 50)).toThrow(/allocation.*50/i);
    expect(() => assertAllocation([40, -1], 50)).toThrow(/allocation.*negative/i);
    expect(() => assertNonNegativeCounts({ cohort: -1 })).toThrow(/cohort.*negative/i);
    expect(() =>
      assertTraceReconciliation({
        metric: 'cash',
        before: 10,
        after: 12,
        contributions: [{ source: 'bad', label: 'Bad book', amount: 1 }],
      }),
    ).toThrow(/cash.*expected 11.*after 12.*residual 1.*allowed/i);
  });

  it('accepts every trace emitted by a live quarter at production magnitudes', () => {
    const { report } = runQuarter(createInitialState(7), []);

    for (const trace of report.traces) {
      expect(
        () => assertTraceReconciliation(trace),
        `${trace.metric} should reconcile at its live value scale`,
      ).not.toThrow();
    }
  });
});

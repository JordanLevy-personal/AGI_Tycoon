import { describe, expect, it } from 'vitest';
import { applyActions, runDay, runQuarter } from '../../src/engine/simulation';
import { makeModel, makeState } from './fixtures';
import type { PlayerAction } from '../../src/engine/types';

// V2.1: actions apply the moment the player clicks — no invisible one-day
// queue. `applyActions` is the pure instant-apply primitive; `runDay` remains
// exactly `applyActions` followed by the daily pipeline, so nothing is
// double-booked and the trace invariant survives.

describe('applyActions: instant, pure action application', () => {
  it('does not mutate the input state', () => {
    const state = makeState();
    const snapshot = JSON.parse(JSON.stringify(state));
    applyActions(state, [{ type: 'buyGpus', count: 5 }]);
    expect(state).toEqual(snapshot);
  });

  it('shows a deploy immediately: model serving with seeded launch demand', () => {
    const ready = makeModel({
      id: 'm2',
      name: 'Nova-2',
      status: 'ready',
      price: 0,
      demandBase: 0,
      releasedQuarter: undefined,
    });
    const state = makeState({ models: [makeModel(), ready] });
    const { state: next, warnings } = applyActions(state, [
      { type: 'deploy', modelId: 'm2', price: 8 },
    ]);
    const deployed = next.models.find((m) => m.id === 'm2');
    expect(deployed?.status).toBe('serving');
    expect(deployed?.price).toBe(8);
    expect(deployed?.demandRamp?.remaining ?? 0).toBeGreaterThan(0); // launch demand ramps in
    expect(warnings).toEqual([]);
  });

  it('returns validation warnings from the call (and records them in the accrual)', () => {
    const { state: next, warnings } = applyActions(makeState(), [
      { type: 'buyGpus', count: -5 },
    ]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('buyGpus');
    expect(next.accrual.warnings).toContain(warnings[0]);
  });

  it('runDay(state, actions) === runDay(applyActions(state, actions).state, [])', () => {
    const actions: PlayerAction[] = [
      { type: 'buyGpus', count: 10 },
      { type: 'setResearchBudget', dollarsPerQuarter: 90_000 },
      { type: 'startPretrain', name: 'Nova-2', targetGpuDays: 900, reservedGpus: 20 },
    ];
    const combined = runDay(makeState(), actions);
    const instant = applyActions(makeState(), actions);
    const thenTicked = runDay(instant.state, []);
    expect(thenTicked.state).toEqual(combined.state);
    expect(thenTicked.dayStats).toEqual(combined.dayStats);
  });

  it('keeps the quarter trace invariant when actions were applied instantly', () => {
    const ready = makeModel({
      id: 'm2',
      name: 'Nova-2',
      status: 'ready',
      price: 0,
      demandBase: 0,
      releasedQuarter: undefined,
    });
    const state = makeState({ models: [makeModel(), ready] });
    const applied = applyActions(state, [
      { type: 'buyGpus', count: 10 },
      { type: 'deploy', modelId: 'm2', price: 8 },
    ]);
    const { report } = runQuarter(applied.state, []);
    for (const trace of report.traces) {
      const sum = trace.contributions.reduce((acc, c) => acc + c.amount, 0);
      expect(trace.before + sum, `trace ${trace.metric}`).toBeCloseTo(trace.after, 4);
    }
  });
});

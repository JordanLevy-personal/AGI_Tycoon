import { describe, expect, it } from 'vitest';
import { DAYS_PER_QUARTER, RESEARCH_DOLLARS_PER_POINT } from '../../src/engine/constants';
import { runDay } from '../../src/engine/simulation';
import { makeState } from './fixtures';
import type { GameState } from '../../src/engine/types';

// V2.1: research money never burns with nowhere to go. With no focus the
// budget spends nothing (and says so once); a queue keeps the lab moving
// from node to node without babysitting.

function withResearch(overrides: Partial<GameState['research']>): GameState {
  const state = makeState();
  state.research = { ...state.research, ...overrides };
  return state;
}

describe('idle budgets spend nothing', () => {
  it('books no research cash and warns once when budget is set but nothing is focused', () => {
    let state = withResearch({ budgetPerQuarter: 90_000 });
    let result = runDay(state, []);
    const researchSpend = result.state.accrual.contributions.cash?.find(
      (c) => c.source === 'research',
    );
    expect(researchSpend).toBeUndefined();

    result = runDay(result.state, []);
    result = runDay(result.state, []);
    const idleWarnings = result.state.accrual.warnings.filter((w) =>
      w.includes('Research budget idle'),
    );
    expect(idleWarnings).toHaveLength(1);
  });

  it('spends normally once a focus exists (no idle warning)', () => {
    const state = withResearch({ budgetPerQuarter: 90_000, focusNodeId: 'quantization' });
    const { state: next } = runDay(state, []);
    const researchSpend = next.accrual.contributions.cash?.find((c) => c.source === 'research');
    expect(researchSpend?.amount).toBeCloseTo(-90_000 / DAYS_PER_QUARTER, 3);
    expect(next.accrual.warnings).toHaveLength(0);
  });
});

describe('setResearchQueue', () => {
  it('stores valid node ids in order', () => {
    const { state: next } = runDay(makeState(), [
      { type: 'setResearchQueue', nodeIds: ['quantization', 'syntheticData'] },
    ]);
    expect(next.research.queue).toEqual(['quantization', 'syntheticData']);
  });

  it('drops unknown and already-unlocked nodes with a warning', () => {
    const state = withResearch({ unlocked: ['quantization'] });
    const { state: next } = runDay(state, [
      { type: 'setResearchQueue', nodeIds: ['quantization', 'nonsense', 'syntheticData'] },
    ]);
    expect(next.research.queue).toEqual(['syntheticData']);
    expect(next.accrual.warnings.length).toBeGreaterThan(0);
  });
});

describe('queue auto-advance', () => {
  it('promotes the first eligible queued node when nothing is focused', () => {
    const state = withResearch({ budgetPerQuarter: 90_000, queue: ['quantization'] });
    const { state: next } = runDay(state, []);
    expect(next.research.focusNodeId).toBe('quantization');
    expect(next.research.queue).toEqual([]);
    const researchSpend = next.accrual.contributions.cash?.find((c) => c.source === 'research');
    expect(researchSpend?.amount).toBeCloseTo(-90_000 / DAYS_PER_QUARTER, 3);
  });

  it('rolls to the next queued node after the focus completes', () => {
    // 50-point quantization node is 0.01 points from done; huge budget
    // finishes it on day 1, and day 2 picks up the queued follow-on.
    const state = withResearch({
      budgetPerQuarter: 90 * RESEARCH_DOLLARS_PER_POINT, // 1 point/day
      focusNodeId: 'quantization',
      progress: { quantization: 49.99 },
      queue: ['speculativeDecoding'],
    });
    const day1 = runDay(state, []);
    expect(day1.state.research.unlocked).toContain('quantization');
    expect(day1.state.research.focusNodeId).toBeUndefined();

    const day2 = runDay(day1.state, []);
    expect(day2.state.research.focusNodeId).toBe('speculativeDecoding');
    expect(day2.state.research.queue).toEqual([]);
  });

  it('leaves prereq-gated nodes waiting in the queue instead of focusing them', () => {
    // speculativeDecoding requires quantization, which is not unlocked.
    const state = withResearch({ budgetPerQuarter: 90_000, queue: ['speculativeDecoding'] });
    const { state: next } = runDay(state, []);
    expect(next.research.focusNodeId).toBeUndefined();
    expect(next.research.queue).toEqual(['speculativeDecoding']);
    const researchSpend = next.accrual.contributions.cash?.find((c) => c.source === 'research');
    expect(researchSpend).toBeUndefined();
  });
});

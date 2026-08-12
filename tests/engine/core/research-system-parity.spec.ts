import { describe, expect, it, vi } from 'vitest';
import { RESEARCH_DOLLARS_PER_POINT } from '../../../src/engine/constants';
import type { EngineContext } from '../../../src/engine/core/contracts';
import { BASE_RULESET } from '../../../src/engine/core/rules';
import { createRng } from '../../../src/engine/rng';
import { dailyResearchSystem } from '../../../src/engine/research/DailyResearchSystem';
import { runDay } from '../../../src/engine/simulation';
import { makeState } from '../fixtures';

function context(dollarsPerPoint = RESEARCH_DOLLARS_PER_POINT): EngineContext {
  return {
    rules: {
      ...BASE_RULESET,
      research: { ...BASE_RULESET.research, dollarsPerPoint },
    },
    rng: createRng(1),
    trace: { book: vi.fn() },
  };
}

describe('daily research system parity', () => {
  it('matches the integrated queue, spend, progress, trace, and event behavior', () => {
    const state = makeState();
    state.research.budgetPerQuarter = 90_000;
    state.research.queue = ['quantization'];
    const direct = dailyResearchSystem.advance(state, context());
    const integrated = runDay(state, []);

    expect(direct.state.research).toEqual(integrated.state.research);
    expect(direct.state.accrual.contributions.cash?.find((entry) => entry.source === 'research'))
      .toEqual(integrated.state.accrual.contributions.cash?.find((entry) => entry.source === 'research'));
    expect(direct.contributions).toEqual([
      expect.objectContaining({ source: 'research', amount: -1_000 }),
    ]);
  });

  it('does not spend an idle budget and warns only once', () => {
    const state = makeState();
    state.research.budgetPerQuarter = 90_000;
    const first = dailyResearchSystem.advance(state, context());
    const second = dailyResearchSystem.advance(first.state, context());

    expect(second.state.company.cash).toBe(state.company.cash);
    expect(second.state.accrual.warnings.filter((warning) => warning.includes('Research budget idle')))
      .toHaveLength(1);
  });

  it('uses injected research rules and emits completion evidence', () => {
    const state = makeState();
    state.research.focusNodeId = 'quantization';
    state.research.progress.quantization = 49.5;
    state.research.budgetPerQuarter = 90 * RESEARCH_DOLLARS_PER_POINT;
    const result = dailyResearchSystem.advance(state, context(RESEARCH_DOLLARS_PER_POINT * 2));

    expect(result.state.research.unlocked).toContain('quantization');
    expect(result.events).toEqual([
      expect.objectContaining({ kind: 'researchComplete', message: expect.stringContaining('Quantization') }),
    ]);
    expect(result.state.accrual.headlines.at(-1)).toContain('research complete');
  });
});

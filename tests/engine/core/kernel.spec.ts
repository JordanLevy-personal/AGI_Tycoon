import { describe, expect, it, vi } from 'vitest';
import { EngineKernel } from '../../../src/engine/core/EngineKernel';
import { BASE_RULESET } from '../../../src/engine/core/rules';
import { createRng } from '../../../src/engine/rng';
import type {
  EngineContext,
  SimulationSystem,
} from '../../../src/engine/core/contracts';
import { makeState } from '../fixtures';

const context: EngineContext = {
  rules: BASE_RULESET,
  rng: createRng(1),
  trace: { book: vi.fn() },
};

function system(id: string, phase: SimulationSystem['phase'], marker: string): SimulationSystem {
  return {
    id,
    phase,
    advance(state) {
      return {
        state: { ...state, company: { ...state.company, name: `${state.company.name}${marker}` } },
        events: [{ kind: 'researchComplete', message: marker }],
        contributions: [{ source: id, label: marker, amount: 1 }],
      };
    },
  };
}

describe('EngineKernel', () => {
  it('runs stable phase order and aggregates results without mutating its input', () => {
    const input = makeState();
    const snapshot = structuredClone(input);
    const kernel = new EngineKernel([
      system('resolution', 'resolution', 'C'),
      system('research-b', 'research', 'B'),
      system('planning', 'planning', 'A'),
      system('research-a', 'research', 'D'),
    ]);

    const result = kernel.advance(input, context);

    expect(result.state.company.name).toBe(`${input.company.name}ABDC`);
    expect(result.events.map((event) => event.message)).toEqual(['A', 'B', 'D', 'C']);
    expect(result.contributions.map((entry) => entry.source)).toEqual([
      'planning',
      'research-b',
      'research-a',
      'resolution',
    ]);
    expect(input).toEqual(snapshot);
  });

  it('rejects duplicate system identifiers', () => {
    expect(
      () => new EngineKernel([system('same', 'planning', 'A'), system('same', 'research', 'B')]),
    ).toThrow(/duplicate simulation system.*same/i);
  });

  it('runs focused invariant checks after every system', () => {
    const invariant = vi.fn();
    const kernel = new EngineKernel(
      [system('planning', 'planning', 'A'), system('research', 'research', 'B')],
      [invariant],
    );
    kernel.advance(makeState(), context);
    expect(invariant).toHaveBeenCalledTimes(2);
  });
});

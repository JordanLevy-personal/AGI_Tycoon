import { describe, expect, it } from 'vitest';
import { createInitialState, playerLabName } from '../../src/engine/state';
import { runDay } from '../../src/engine/simulation';

describe('naming your lab', () => {
  it('threads a custom name from InitialGameOptions into company state', () => {
    const state = createInitialState(1, { labName: 'Tycoon Labs' });
    expect(state.company.name).toBe('Tycoon Labs');
  });

  it('defaults to "You" when no name is given', () => {
    expect(createInitialState(1).company.name).toBe('You');
  });

  it('trims whitespace and falls back on effectively-empty names', () => {
    expect(createInitialState(1, { labName: '  ' }).company.name).toBe('You');
    expect(createInitialState(1, { labName: ' Frontier Co ' }).company.name).toBe(
      'Frontier Co',
    );
  });

  it('playerLabName tolerates legacy saves that predate the field', () => {
    const state = createInitialState(1, { labName: 'Tycoon Labs' });
    expect(playerLabName(state)).toBe('Tycoon Labs');
    // legacy shape: company saved before the name field existed
    delete (state.company as { name?: string }).name;
    expect(playerLabName(state)).toBe('You');
  });

  it('uses the custom name in the day stats actor rows and share entries', () => {
    const state = createInitialState(1, { labName: 'Tycoon Labs' });
    const result = runDay(state, []);
    const playerRow = result.dayStats.actorStats.find(
      (actor) => actor.actorId === 'player',
    );
    expect(playerRow?.labName).toBe('Tycoon Labs');
    const playerShare = result.dayStats.shares.find(
      (entry) => entry.lab === 'Tycoon Labs',
    );
    expect(playerShare).toBeDefined();
  });
});

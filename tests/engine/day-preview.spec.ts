import { describe, expect, it } from 'vitest';
import { previewDay, runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';

/**
 * The dashboard opens on a paused day 1. Until the player presses play there is
 * no `lastDay`, so every vital reads `--` and the opening decision — the one the
 * whole run branches from — is made against a blank screen.
 *
 * `previewDay` answers "what would tomorrow look like if nothing changed" using
 * the real pipeline, and its entire contract is that asking the question must
 * not change the answer.
 */
describe('previewDay', () => {
  it('leaves the state it was asked about byte-identical', () => {
    const state = createInitialState(11);
    const before = structuredClone(state);

    previewDay(state);

    expect(state).toEqual(before);
  });

  it('is exactly the day the simulation would run next', () => {
    const state = createInitialState(11);

    expect(previewDay(state)).toEqual(runDay(state, []).dayStats);
  });

  it('projects a populated opening day rather than an empty one', () => {
    const preview = previewDay(createInitialState(11));

    expect(preview.day).toBe(1);
    expect(preview.demandTokens).toBeGreaterThan(0);
    expect(preview.servedTokens).toBeGreaterThan(0);
    // Five labs contest the opening pool; the board is populated on day zero.
    expect(preview.shares.length).toBe(5);
    expect(preview.marketShare).toBeGreaterThan(0);
    expect(preview.models.length).toBeGreaterThan(0);
  });

  it('stays a projection: previewing twice gives the same day twice', () => {
    const state = createInitialState(11);

    expect(previewDay(state)).toEqual(previewDay(state));
  });
});

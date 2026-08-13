import { describe, expect, it } from 'vitest';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import {
  canonicalStateHash,
  createSaveEnvelope,
  migrateSave,
} from '../../src/persistence/saveEnvelope';

function advance(state: ReturnType<typeof createInitialState>, days: number) {
  let next = state;
  for (let day = 0; day < days; day += 1) next = runDay(next, []).state;
  return next;
}

describe('save/reload deterministic replay', () => {
  it('reaches the same state hash as uninterrupted play', () => {
    const initial = migrateSave(
      JSON.parse(
        JSON.stringify(
          createSaveEnvelope(
            createInitialState(31_031),
            { reports: [] },
            '2026-08-11T19:59:00.000Z',
          ),
        ),
      ),
    ).state;
    const uninterrupted = advance(initial, 45);
    const checkpoint = advance(initial, 15);
    const serialized = JSON.stringify(
      createSaveEnvelope(checkpoint, { reports: [] }, '2026-08-11T20:00:00.000Z'),
    );
    const loaded = migrateSave(JSON.parse(serialized));
    const resumed = advance(loaded.state, 30);

    expect(canonicalStateHash(resumed)).toBe(canonicalStateHash(uninterrupted));
  });
});

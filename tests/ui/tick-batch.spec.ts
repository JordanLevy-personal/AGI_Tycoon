import { describe, expect, it } from 'vitest';
import { DAYS_PER_QUARTER, GAME_LENGTH_QUARTERS } from '../../src/engine/constants';
import { runDay } from '../../src/engine/simulation';
import type { DayResult, GameState } from '../../src/engine/types';
import { advanceTickBatch } from '../../src/ui/tickBatch';
import { makeModel, makeRival, makeState } from '../engine/fixtures';

function runSequentially(state: GameState, days: number): DayResult[] {
  const results: DayResult[] = [];
  let next = state;

  for (let index = 0; index < days; index += 1) {
    const result = runDay(next, []);
    results.push(result);
    next = result.state;
  }

  return results;
}

describe('advanceTickBatch', () => {
  it.each([1, 2, 4])(
    'matches %i sequential runDay calls on a quiet stretch',
    (maxDays) => {
      const state = makeState();
      const sequential = runSequentially(state, maxDays);
      const batch = advanceTickBatch(state, maxDays);

      expect(batch.results).toEqual(sequential);
      expect(batch.final).toEqual(sequential.at(-1));
      expect(batch.final.state).toEqual(sequential.at(-1)?.state);
      expect(batch.ending).toBeUndefined();
    },
  );

  it('returns every daily result so intermediate telemetry is not discarded', () => {
    const state = makeState({
      pendingGpuDeliveries: [{ count: 8, arrivesOnDay: 2 }],
    });
    const batch = advanceTickBatch(state, 4);

    expect(batch.results).toHaveLength(4);
    expect(batch.results.map((result) => result.dayStats.day)).toEqual([
      1, 2, 3, 4,
    ]);
    expect(
      batch.results[1]?.events.some((event) => event.kind === 'gpusOnline'),
    ).toBe(true);
    expect(batch.results[1]?.state.company.gpus).toBe(108);
    expect(batch.final).toEqual(batch.results[3]);
  });

  it('stops as soon as a model-ready attention event is emitted', () => {
    const training = runDay(makeState(), [
      {
        type: 'startPretrain',
        name: 'Nova-2',
        targetGpuDays: 60,
        reservedGpus: 30,
      },
    ]).state;
    const batch = advanceTickBatch(training, 4);

    expect(batch.results).toHaveLength(1);
    expect(
      batch.final.events.some((event) => event.kind === 'modelReady'),
    ).toBe(true);
    expect(batch.ending).toBeUndefined();
  });

  it('stops on a quarter boundary without consuming the next quarter', () => {
    const state = makeState({
      dayOfQuarter: DAYS_PER_QUARTER - 1,
    });
    const batch = advanceTickBatch(state, 4);

    expect(batch.results).toHaveLength(2);
    expect(batch.final.quarterReport?.quarter).toBe(1);
    expect(batch.final.state.quarter).toBe(2);
    expect(batch.final.state.dayOfQuarter).toBe(1);
    expect(batch.ending).toBeUndefined();
  });

  it('stops immediately when daily operating costs cause bankruptcy', () => {
    const state = makeState();
    state.company.cash = 1;
    const batch = advanceTickBatch(state, 4);

    expect(batch.results).toHaveLength(1);
    expect(batch.final.state.company.cash).toBeLessThan(0);
    expect(batch.ending?.primary).toBe('bankrupt');
  });

  it('stops at the Q12 horizon and returns the terminal evaluation', () => {
    const state = makeState({
      quarter: GAME_LENGTH_QUARTERS,
      dayOfQuarter: DAYS_PER_QUARTER,
    });
    const batch = advanceTickBatch(state, 4);

    expect(batch.results).toHaveLength(1);
    expect(batch.final.quarterReport?.quarter).toBe(GAME_LENGTH_QUARTERS);
    expect(batch.final.state.quarter).toBe(GAME_LENGTH_QUARTERS + 1);
    expect(batch.ending).toBeDefined();
  });

  it('stops at a quarter-boundary operating collapse', () => {
    const state = makeState({
      quarter: 6,
      dayOfQuarter: DAYS_PER_QUARTER - 1,
      models: [makeModel({ demandBase: 0 })],
      rivals: [makeRival({ capability: 99, price: 5 })],
    });
    state.company.trust = 20;
    const batch = advanceTickBatch(state, 4);

    expect(batch.results).toHaveLength(2);
    expect(batch.final.quarterReport?.quarter).toBe(6);
    expect(batch.final.dayStats.marketShare).toBeLessThanOrEqual(0.005);
    expect(batch.ending?.primary).toBe('operatingCollapse');
  });

  it('does not mutate the input state or any nested collection', () => {
    const state = makeState({
      pendingGpuDeliveries: [{ count: 8, arrivesOnDay: 2 }],
    });
    const snapshot = structuredClone(state);

    advanceTickBatch(state, 4);

    expect(state).toEqual(snapshot);
  });
});

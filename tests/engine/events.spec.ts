import { describe, expect, it } from 'vitest';
import { RESEARCH_DOLLARS_PER_POINT } from '../../src/engine/constants';
import { runDay } from '../../src/engine/simulation';
import { makeState } from './fixtures';

// V2.2: runDay returns typed events for the real-time notification feed.
// Events are moments the player should react to — a model finishing, GPUs
// landing, research completing, an investor knocking.

describe('DayResult.events', () => {
  it('is empty on a quiet day', () => {
    const { events } = runDay(makeState(), []);
    expect(events).toEqual([]);
  });

  it('emits modelReady when a pretrain completes', () => {
    const day1 = runDay(makeState(), [
      { type: 'startPretrain', name: 'Nova-2', targetGpuDays: 60, reservedGpus: 30 },
    ]);
    expect(day1.events.filter((e) => e.kind === 'modelReady')).toEqual([]);

    const day2 = runDay(day1.state, []);
    const ready = day2.events.find((e) => e.kind === 'modelReady');
    expect(ready).toBeDefined();
    expect(ready?.message).toContain('Nova-2');
    expect(ready?.modelId).toBe(day2.state.models.find((m) => m.name === 'Nova-2')?.id);
  });

  it('emits gpusOnline when a delivery lands', () => {
    const ordered = runDay(makeState(), [{ type: 'buyGpus', count: 10 }]);
    expect(ordered.events.filter((e) => e.kind === 'gpusOnline')).toEqual([]);

    // Compute market v2 retune: the wait is no longer a fixed lead-time
    // constant, it is queue position plus a shipping floor, so the day the
    // racks land is whatever the producer's book says. Run until it lands and
    // assert the event fired on the day the fleet actually grew.
    let state = ordered.state;
    let online;
    for (let day = 0; day < 60 && !online; day += 1) {
      const result = runDay(state, []);
      state = result.state;
      online = result.events.find((e) => e.kind === 'gpusOnline');
    }
    expect(online).toBeDefined();
    expect(online?.message).toContain('10');
    expect(state.company.gpus).toBe(110);
  });

  it('emits researchComplete when the focused node finishes', () => {
    const state = makeState();
    state.research = {
      ...state.research,
      budgetPerQuarter: 90 * RESEARCH_DOLLARS_PER_POINT, // 1 point/day
      focusNodeId: 'quantization',
      progress: { quantization: 49.99 },
    };
    const { events } = runDay(state, []);
    const done = events.find((e) => e.kind === 'researchComplete');
    expect(done).toBeDefined();
    expect(done?.message).toContain('Quantization');
  });

  it('emits offerReceived when a funding offer appears at quarter close', () => {
    const state = makeState({ dayOfQuarter: 90 });
    state.company.hype = 80; // decays to ~68, above the offer threshold
    const result = runDay(state, []);
    expect(result.state.pendingOffer).toBeDefined();
    expect(result.events.some((e) => e.kind === 'offerReceived')).toBe(true);
  });
});

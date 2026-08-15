import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LEGACY_V031_RULESET_ID } from '../../src/engine/core/rules';
import { createInitialState } from '../../src/engine/state';
import type { GameState } from '../../src/engine/types';

/**
 * The compute market has to survive the front door.
 *
 * Jordan, playtesting 2026-07-28: "i don't see the hyperscalers in my new
 * save?" Part of that is a missing surface, but the state side has to be
 * beyond doubt first: a fresh game must open with three pools and a producer,
 * a save written today must come back with them, and a save written *before*
 * compute market v2 must be brought up to the v2 shape on load — the engine
 * has a migration for exactly this, and the store has to run it.
 */

class MemoryStorage implements Storage {
  readonly #values = new Map<string, string>();

  get length(): number {
    return this.#values.size;
  }

  clear(): void {
    this.#values.clear();
  }

  getItem(key: string): string | null {
    return this.#values.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.#values.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.#values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.#values.set(key, value);
  }
}

const SAVE_KEY = 'agi-tycoon-save-v3';

/** A save exactly as Cycle 3 wrote it: a shelf and a lead-time quote, rentals
 * with no idea which pool they came from, no producer, no pools. */
function legacySave(): string {
  const state = createInitialState(11, {
    rulesetId: LEGACY_V031_RULESET_ID,
  }) as GameState & { hyperscalers?: unknown };
  state.company.gpus = 240;
  state.company.rentedGpus = 90;
  state.company.rentals = undefined;
  state.company.cash = 4_250_000;
  state.pendingGpuDeliveries = [{ count: 40, arrivesOnDay: 33 }];
  delete (state.gpuMarket as { producer?: unknown }).producer;
  state.hyperscalers = undefined;
  for (const rival of state.rivals) {
    rival.company.rentals = undefined;
  }
  return JSON.stringify({ state, reports: [], history: [] });
}

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('localStorage', new MemoryStorage());
  vi.stubGlobal('sessionStorage', new MemoryStorage());
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(undefined, { status: 204 })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the pools and the producer are there when the game opens', () => {
  it('gives a fresh run three pools and the book they were already building', async () => {
    const { useGame } = await import('../../src/ui/store');
    const { state } = useGame.getState();

    expect(state.hyperscalers).toHaveLength(3);
    expect(state.hyperscalers.map((host) => host.name)).toEqual([
      'Stratus Cloud',
      'Meridian Compute',
      'Nimbus Spot',
    ]);
    for (const host of state.hyperscalers) {
      expect(host.fleet).toBeGreaterThan(0);
      expect(host.quotePerQuarter).toBeGreaterThan(0);
    }
    expect(state.gpuMarket.producer.queue).toHaveLength(3);
    expect(state.gpuMarket.producer.productionPerQuarter).toBeGreaterThan(0);
  });

  it('round-trips them through a save slot and a reload', async () => {
    const { useGame } = await import('../../src/ui/store');
    useGame.getState().act({ type: 'setRentedGpus', count: 120 });
    const rentedOut = useGame
      .getState()
      .state.hyperscalers.map((host) => [host.id, host.rentedOut] as const);
    expect(rentedOut.reduce((sum, [, units]) => sum + units, 0)).toBe(120);

    vi.resetModules();
    const reloaded = await import('../../src/ui/store');
    const state = reloaded.useGame.getState().state;

    expect(state.hyperscalers).toHaveLength(3);
    expect(state.hyperscalers.map((host) => [host.id, host.rentedOut] as const)).toEqual(
      rentedOut,
    );
    expect(state.company.rentedGpus).toBe(120);
  });

  it('round-trips them through a named save slot too', async () => {
    const { useGame } = await import('../../src/ui/store');
    useGame.getState().act({ type: 'setRentedGpus', count: 60 });
    useGame.getState().saveSlot('pools');
    const slotId = useGame.getState().slots[0]!.id;

    useGame.getState().newGame();
    useGame.getState().loadSlot(slotId);

    const { state } = useGame.getState();
    expect(state.hyperscalers).toHaveLength(3);
    expect(state.company.rentedGpus).toBe(60);
    expect(
      state.hyperscalers.reduce((sum, host) => sum + host.rentedOut, 0),
    ).toBeGreaterThanOrEqual(60);
  });

  it('builds them for a save written before they existed, granting nothing', async () => {
    localStorage.setItem(SAVE_KEY, legacySave());

    const { useGame } = await import('../../src/ui/store');
    const { state } = useGame.getState();

    expect(state.hyperscalers).toHaveLength(3);
    expect(state.gpuMarket.producer.queue).toEqual([]);
    // Nothing granted, nothing destroyed: the fleet, the cash and the racks
    // already paid for are exactly as the save left them.
    expect(state.company.gpus).toBe(240);
    expect(state.company.cash).toBe(4_250_000);
    expect(state.pendingGpuDeliveries).toEqual([{ count: 40, arrivesOnDay: 33 }]);
    // ...and both sides of every loan agree, which is the thing a pool-less
    // save cannot say for itself.
    expect(state.company.rentedGpus).toBe(90);
    expect(
      Object.values(state.company.rentals ?? {}).reduce((sum, units) => sum + units, 0),
    ).toBe(90);
    const rentedOut = state.hyperscalers.reduce((sum, host) => sum + host.rentedOut, 0);
    const labRentals = [state.company, ...state.rivals.map((rival) => rival.company)]
      .reduce((sum, company) => sum + (company?.rentedGpus ?? 0), 0);
    expect(rentedOut).toBe(labRentals);
  });

  it('ticks that migrated save without falling over', async () => {
    vi.useFakeTimers();
    localStorage.setItem(SAVE_KEY, legacySave());

    const { useGame } = await import('../../src/ui/store');
    useGame.getState().setSpeed(1);
    await vi.advanceTimersByTimeAsync(600);
    useGame.getState().pause();

    const { state, lastDay } = useGame.getState();
    expect(lastDay?.day).toBeGreaterThan(0);
    expect(state.hyperscalers).toHaveLength(3);
    vi.useRealTimers();
  });
});

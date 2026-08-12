import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DAYS_PER_QUARTER } from '../../src/engine/constants';
import { createInitialState } from '../../src/engine/state';

type UseGameStore = typeof import('../../src/ui/store').useGame;

class FaultStorage implements Storage {
  readonly #values = new Map<string, string>();
  failSlotWrites = false;
  failSlotIndexWrites = false;
  discardSlotWrites = false;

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
    if (this.failSlotWrites && key.startsWith('agi-tycoon-slot-')) {
      throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
    }
    if (this.failSlotIndexWrites && key === 'agi-tycoon-slots-v1') {
      throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
    }
    if (this.discardSlotWrites && key.startsWith('agi-tycoon-slot-')) {
      return;
    }
    this.#values.set(key, value);
  }
}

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

let saveStorage: FaultStorage;

beforeEach(() => {
  vi.resetModules();
  saveStorage = new FaultStorage();
  vi.stubGlobal('localStorage', saveStorage);
  vi.stubGlobal('sessionStorage', new MemoryStorage());
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(undefined, { status: 204 })),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function closeQuarter(
  useGame: UseGameStore,
): Promise<void> {
  const state = createInitialState(53_005);
  state.dayOfQuarter = DAYS_PER_QUARTER - 1;
  useGame.setState({ state, speed: 0 });
  useGame.getState().setSpeed(1);
  await vi.advanceTimersByTimeAsync(650);
}

describe('save-slot storage failures', () => {
  it('does not publish a manual slot when its snapshot cannot be stored', async () => {
    const { useGame } = await import('../../src/ui/store');
    const before = structuredClone(useGame.getState().slots);
    saveStorage.failSlotWrites = true;

    useGame.getState().saveSlot('Quota test');

    expect(useGame.getState().slots).toEqual(before);
    expect(localStorage.getItem('agi-tycoon-slots-v1')).toBeNull();
    expect(useGame.getState().notices.at(-1)).toBe(
      'Save failed — browser storage is full or unavailable.',
    );
  });

  it('does not claim quicksave success when its snapshot cannot be stored', async () => {
    const { useGame } = await import('../../src/ui/store');
    saveStorage.failSlotWrites = true;

    useGame.getState().quickSave();

    expect(
      useGame.getState().slots.some((slot) => slot.id === 'quicksave'),
    ).toBe(false);
    expect(useGame.getState().notices).not.toContain('saved ✓');
    expect(useGame.getState().notices.at(-1)).toBe(
      'Save failed — browser storage is full or unavailable.',
    );
  });

  it('requires a slot snapshot readback before it publishes metadata', async () => {
    const { useGame } = await import('../../src/ui/store');
    saveStorage.discardSlotWrites = true;

    useGame.getState().saveSlot('Discarded write');

    expect(useGame.getState().slots).toEqual([]);
    expect(useGame.getState().notices.at(-1)).toBe(
      'Save failed — browser storage is full or unavailable.',
    );
  });

  it('rolls back a new snapshot when the slot index cannot be stored', async () => {
    const { useGame } = await import('../../src/ui/store');
    saveStorage.failSlotIndexWrites = true;

    useGame.getState().saveSlot('Index failure');

    expect(useGame.getState().slots).toEqual([]);
    expect(
      Array.from({ length: localStorage.length }, (_, index) =>
        localStorage.key(index),
      ).filter((key) => key?.startsWith('agi-tycoon-slot-')),
    ).toEqual([]);
    expect(useGame.getState().notices.at(-1)).toBe(
      'Save failed — browser storage is full or unavailable.',
    );
  });

  it('keeps the quarter close but does not publish a discarded autosave', async () => {
    vi.useFakeTimers();
    const { useGame } = await import('../../src/ui/store');
    saveStorage.discardSlotWrites = true;

    await closeQuarter(useGame);

    expect(useGame.getState().state.quarter).toBe(2);
    expect(useGame.getState().slots).toEqual([]);
    expect(localStorage.getItem('agi-tycoon-slot-auto-1')).toBeNull();
    expect(useGame.getState().notices.at(-1)).toBe(
      'Autosave failed — browser storage is full or unavailable.',
    );
  });

  it('rolls back every rotated autosave when the slot index write fails', async () => {
    vi.useFakeTimers();
    const { useGame } = await import('../../src/ui/store');
    await closeQuarter(useGame);
    const slotsBefore = structuredClone(useGame.getState().slots);
    const firstBefore = localStorage.getItem('agi-tycoon-slot-auto-1');
    const secondBefore = localStorage.getItem('agi-tycoon-slot-auto-2');
    const indexBefore = localStorage.getItem('agi-tycoon-slots-v1');
    saveStorage.failSlotIndexWrites = true;

    const state = structuredClone(useGame.getState().state);
    state.dayOfQuarter = DAYS_PER_QUARTER - 1;
    useGame.setState({ state, speed: 0 });
    useGame.getState().setSpeed(1);
    await vi.advanceTimersByTimeAsync(650);

    expect(useGame.getState().state.quarter).toBe(3);
    expect(useGame.getState().slots).toEqual(slotsBefore);
    expect(localStorage.getItem('agi-tycoon-slot-auto-1')).toBe(firstBefore);
    expect(localStorage.getItem('agi-tycoon-slot-auto-2')).toBe(secondBefore);
    expect(localStorage.getItem('agi-tycoon-slots-v1')).toBe(indexBefore);
    expect(useGame.getState().notices.at(-1)).toBe(
      'Autosave failed — browser storage is full or unavailable.',
    );
  });
});

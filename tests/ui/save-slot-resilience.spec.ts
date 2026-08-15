import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DAYS_PER_QUARTER } from '../../src/engine/constants';
import { createInitialState } from '../../src/engine/state';

type UseGameStore = typeof import('../../src/ui/store').useGame;

class FaultStorage implements Storage {
  readonly #values = new Map<string, string>();
  failSlotWrites = false;
  failSlotIndexWrites = false;
  failCurrentWrites = false;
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
    if (this.failCurrentWrites && key === 'agi-tycoon-save-v3') {
      throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
    }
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

class RollbackReadFaultStorage extends FaultStorage {
  throwOneRollbackRead = false;
  #rollbackReadArmed = false;

  override getItem(key: string): string | null {
    if (this.#rollbackReadArmed) {
      this.#rollbackReadArmed = false;
      throw new DOMException('Storage read unavailable', 'SecurityError');
    }
    return super.getItem(key);
  }

  override setItem(key: string, value: string): void {
    try {
      super.setItem(key, value);
    } catch (error) {
      if (
        this.throwOneRollbackRead &&
        key === 'agi-tycoon-slots-v1'
      ) {
        this.#rollbackReadArmed = true;
      }
      throw error;
    }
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

class ByteQuotaStorage implements Storage {
  readonly #values = new Map<string, string>();
  byteLimit = Number.POSITIVE_INFINITY;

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
    const candidate = new Map(this.#values);
    candidate.set(key, value);
    if (this.totalBytes(candidate) > this.byteLimit) {
      throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
    }
    this.#values.set(key, value);
  }

  usageByKey(): ReadonlyMap<string, number> {
    return new Map(
      [...this.#values].map(([key, value]) => [
        key,
        new TextEncoder().encode(key).byteLength +
          new TextEncoder().encode(value).byteLength,
      ]),
    );
  }

  totalBytes(values = this.#values): number {
    return [...values].reduce(
      (total, [key, value]) =>
        total +
        new TextEncoder().encode(key).byteLength +
        new TextEncoder().encode(value).byteLength,
      0,
    );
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

async function advanceToQuarter(
  useGame: UseGameStore,
  targetQuarter: number,
): Promise<void> {
  useGame.getState().setSpeed(4);
  for (let attempt = 0; attempt < 200; attempt += 1) {
    await vi.advanceTimersByTimeAsync(310);
    const store = useGame.getState();
    if (store.state.quarter >= targetQuarter && store.checkinOpen) return;
    if (store.speed === 0 && !store.ending) {
      if (store.attention) store.clearAttention();
      store.resume();
    }
  }
  throw new Error(`Did not reach quarter ${targetQuarter}`);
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

  it('never evicts autosave history after a non-quota write failure', async () => {
    vi.useFakeTimers();
    const { useGame } = await import('../../src/ui/store');
    await closeQuarter(useGame);
    const slotsBefore = structuredClone(useGame.getState().slots);
    const firstBefore = localStorage.getItem('agi-tycoon-slot-auto-1');
    const indexBefore = localStorage.getItem('agi-tycoon-slots-v1');
    saveStorage.discardSlotWrites = true;

    const state = structuredClone(useGame.getState().state);
    state.dayOfQuarter = DAYS_PER_QUARTER - 1;
    useGame.setState({ state, speed: 0 });
    useGame.getState().setSpeed(1);
    await vi.advanceTimersByTimeAsync(650);

    expect(useGame.getState().slots).toEqual(slotsBefore);
    expect(localStorage.getItem('agi-tycoon-slot-auto-1')).toBe(firstBefore);
    expect(localStorage.getItem('agi-tycoon-slot-auto-2')).toBeNull();
    expect(localStorage.getItem('agi-tycoon-slots-v1')).toBe(indexBefore);
    expect(useGame.getState().notices.at(-1)).toBe(
      'Autosave failed — browser storage is full or unavailable.',
    );
  });

  it('contains a throwing rollback readback and restores the prior boundary', async () => {
    vi.useFakeTimers();
    const readFaultStorage = new RollbackReadFaultStorage();
    vi.stubGlobal('localStorage', readFaultStorage);
    vi.resetModules();
    const { useGame } = await import('../../src/ui/store');
    await closeQuarter(useGame);
    const slotsBefore = structuredClone(useGame.getState().slots);
    const firstBefore = localStorage.getItem('agi-tycoon-slot-auto-1');
    const indexBefore = localStorage.getItem('agi-tycoon-slots-v1');
    readFaultStorage.failSlotIndexWrites = true;
    readFaultStorage.throwOneRollbackRead = true;

    const state = structuredClone(useGame.getState().state);
    state.dayOfQuarter = DAYS_PER_QUARTER - 1;
    useGame.setState({ state, speed: 0 });
    useGame.getState().setSpeed(1);
    await vi.advanceTimersByTimeAsync(650);

    expect(useGame.getState().slots).toEqual(slotsBefore);
    expect(localStorage.getItem('agi-tycoon-slot-auto-1')).toBe(firstBefore);
    expect(localStorage.getItem('agi-tycoon-slot-auto-2')).toBeNull();
    expect(localStorage.getItem('agi-tycoon-slots-v1')).toBe(indexBefore);
    expect(useGame.getState().notices.at(-1)).toBe(
      'Autosave failed — browser storage is full or unavailable.',
    );
  });

  it('reloads the newest valid autosave when the primary save write fell behind', async () => {
    vi.useFakeTimers();
    saveStorage.failCurrentWrites = true;
    const { useGame } = await import('../../src/ui/store');

    await closeQuarter(useGame);

    expect(localStorage.getItem('agi-tycoon-save-v3')).toBeNull();
    expect(
      useGame.getState().slots.find((slot) => slot.id === 'auto-1'),
    ).toMatchObject({ quarter: 2 });
    expect(localStorage.getItem('agi-tycoon-slot-auto-1')).not.toBeNull();

    saveStorage.failCurrentWrites = false;
    vi.resetModules();
    const reloaded = await import('../../src/ui/store');

    expect(reloaded.useGame.getState().state.quarter).toBe(2);
    expect(reloaded.useGame.getState().notices.at(-1)).toBe(
      'Recovered the latest autosave after the current save fell behind.',
    );
  });

  it('ignores a corrupt autosave when the primary save is valid', async () => {
    const { useGame } = await import('../../src/ui/store');
    useGame.getState().setGuidanceFocus('frontier');
    const primaryBefore = localStorage.getItem('agi-tycoon-save-v3');
    localStorage.setItem(
      'agi-tycoon-slot-auto-1',
      'agi-save-gzip-v1:not-base64',
    );

    vi.resetModules();
    const reloaded = await import('../../src/ui/store');

    expect(reloaded.useGame.getState().guidanceFocus).toBe('frontier');
    expect(localStorage.getItem('agi-tycoon-save-v3')).toBe(primaryBefore);
    expect(reloaded.useGame.getState().notices).toEqual([]);
  });

  it('keeps an explicit quicksave rewind across restart when an autosave is farther ahead', async () => {
    vi.useFakeTimers();
    const { useGame } = await import('../../src/ui/store');
    useGame.getState().quickSave();
    await advanceToQuarter(useGame, 2);
    expect(
      useGame.getState().slots.find((slot) => slot.id === 'auto-1'),
    ).toMatchObject({ quarter: 2 });

    useGame.getState().loadSlot('quicksave');
    expect(useGame.getState().state.quarter).toBe(1);
    vi.resetModules();
    const reloaded = await import('../../src/ui/store');

    expect(reloaded.useGame.getState().state.quarter).toBe(1);
  });

  it('evicts only the oldest autosave and retries inside an aggregate byte quota', async () => {
    vi.useFakeTimers();
    const quotaStorage = new ByteQuotaStorage();
    vi.stubGlobal('localStorage', quotaStorage);
    vi.resetModules();
    const { useGame } = await import('../../src/ui/store');

    useGame.getState().quickSave();
    await advanceToQuarter(useGame, 2);
    const quicksaveBefore = localStorage.getItem(
      'agi-tycoon-slot-quicksave',
    );
    const currentBefore = localStorage.getItem('agi-tycoon-save-v3');
    const firstAutosaveBytes =
      quotaStorage.usageByKey().get('agi-tycoon-slot-auto-1') ?? 0;
    const primaryBytes =
      quotaStorage.usageByKey().get('agi-tycoon-save-v3') ?? 0;
    expect(firstAutosaveBytes).toBeGreaterThan(0);
    expect(firstAutosaveBytes).toBeLessThan(primaryBytes / 4);

    // Allow one current-size recovery point of growth, but not both the new
    // point and another retained copy. The prior boundary still fits and can
    // therefore always be restored. This reproduces the aggregate failure
    // that a one-write fault stub cannot represent.
    quotaStorage.byteLimit =
      quotaStorage.totalBytes() + firstAutosaveBytes;

    useGame.getState().resume();
    await advanceToQuarter(useGame, 3);

    expect(quotaStorage.totalBytes()).toBeLessThanOrEqual(
      quotaStorage.byteLimit,
    );
    expect(localStorage.getItem('agi-tycoon-slot-quicksave')).toBe(
      quicksaveBefore,
    );
    expect(localStorage.getItem('agi-tycoon-save-v3')).toBe(currentBefore);
    expect(
      useGame.getState().slots.find((slot) => slot.id === 'auto-1'),
    ).toMatchObject({ quarter: 3 });
    expect(
      useGame.getState().slots.some((slot) => slot.id === 'auto-2'),
    ).toBe(false);
    expect(useGame.getState().notices.at(-1)).toBe(
      'Autosave saved; older recovery history was reduced to fit browser storage.',
    );

    vi.resetModules();
    const reloaded = await import('../../src/ui/store');
    expect(reloaded.useGame.getState().state.quarter).toBe(3);
    expect(reloaded.useGame.getState().notices.at(-1)).toBe(
      'Recovered the latest autosave after the current save fell behind.',
    );
  });

  it('restores every prior byte when even the newest compact autosave cannot fit', async () => {
    vi.useFakeTimers();
    const quotaStorage = new ByteQuotaStorage();
    vi.stubGlobal('localStorage', quotaStorage);
    vi.resetModules();
    const { useGame } = await import('../../src/ui/store');

    useGame.getState().quickSave();
    await advanceToQuarter(useGame, 2);
    const slotsBefore = structuredClone(useGame.getState().slots);
    const boundaryBefore = Array.from(
      { length: localStorage.length },
      (_, index) => {
        const key = localStorage.key(index);
        return key ? ([key, localStorage.getItem(key)] as const) : undefined;
      },
    ).filter((entry): entry is readonly [string, string | null] => !!entry);
    quotaStorage.byteLimit = quotaStorage.totalBytes();

    useGame.getState().resume();
    await advanceToQuarter(useGame, 3);

    const boundaryAfter = Array.from(
      { length: localStorage.length },
      (_, index) => {
        const key = localStorage.key(index);
        return key ? ([key, localStorage.getItem(key)] as const) : undefined;
      },
    ).filter((entry): entry is readonly [string, string | null] => !!entry);
    expect(boundaryAfter).toEqual(boundaryBefore);
    expect(quotaStorage.totalBytes()).toBe(quotaStorage.byteLimit);
    expect(useGame.getState().slots).toEqual(slotsBefore);
    expect(useGame.getState().notices.at(-1)).toBe(
      'Autosave failed — browser storage is full or unavailable.',
    );
  });
});

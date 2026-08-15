import { afterEach, describe, expect, it, vi } from 'vitest';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import legacyV030Fixture from '../fixtures/saves/v0.3.0.json';
import {
  SaveMigrationError,
  SaveMigrationRegistry,
  createSaveEnvelope,
  migrateSave,
  type SaveMigration,
} from '../../src/persistence/saveEnvelope';
import { GAME_VERSION, SAVE_SCHEMA_VERSION } from '../../src/version';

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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('current save envelope', () => {
  it('records the schema, build, clock supplied by persistence, state, and presentation', () => {
    const state = createInitialState(3_031);
    const source = structuredClone(state);
    const presentation = { reports: [], activeTab: 'models' };
    const envelope = createSaveEnvelope(
      state,
      presentation,
      '2026-08-11T20:00:00.000Z',
    );

    expect(envelope).toMatchObject({
      schemaVersion: SAVE_SCHEMA_VERSION,
      gameVersion: GAME_VERSION,
      createdAtIso: '2026-08-11T20:00:00.000Z',
      state,
      presentation,
    });
    expect(envelope.state).not.toBe(state);
    expect(state).toEqual(source);
    expect(state.research.portfolio).toEqual({
      programs: [],
      effectFacts: [],
      nextProgramSequence: 1,
    });
    expect(envelope.state.research.portfolio).not.toBe(
      state.research.portfolio,
    );
    expect(envelope.state.research.portfolio).toEqual({
      programs: [],
      effectFacts: [],
      nextProgramSequence: 1,
    });
  });

  it('migrates an unversioned v0.3.0 store snapshot without mutating it and advances 30 days', () => {
    const legacy = structuredClone(legacyV030Fixture);
    const source = structuredClone(legacy);
    const envelope = migrateSave(legacy);

    expect(legacy).toEqual(source);
    expect(envelope.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(envelope.gameVersion).toBe('0.3.0');
    expect(envelope.presentation).toMatchObject({ guidanceFocus: 'frontier' });

    let state = envelope.state;
    for (let day = 0; day < 30; day += 1) state = runDay(state, []).state;
    expect(state.dayOfQuarter).toBe(31);
  });

  it('reports a failed migration and leaves the source value unchanged', () => {
    const broken: SaveMigration = {
      from: 0,
      to: 1,
      migrate(input) {
        (input as { touched?: boolean }).touched = true;
        throw new Error('fixture exploded');
      },
    };
    const registry = new SaveMigrationRegistry(1, [broken]);
    const source = { state: createInitialState(9), marker: 'keep me' };
    const snapshot = structuredClone(source);

    expect(() => registry.migrate(source)).toThrow(SaveMigrationError);
    expect(() => registry.migrate(source)).toThrow(/schema 0.*schema 1.*fixture exploded/i);
    expect(source).toEqual(snapshot);
  });

  it('refuses a future schema without rewriting it as a current save', () => {
    const future = {
      schemaVersion: 99,
      gameVersion: '9.9.9',
      createdAtIso: '2035-01-01T00:00:00.000Z',
      state: createInitialState(99),
    };
    const snapshot = structuredClone(future);

    expect(() => migrateSave(future)).toThrow(/newer save schema 99/i);
    expect(future).toEqual(snapshot);
  });

  it('keeps a rejected live save and gives the player a useful load notice', async () => {
    vi.resetModules();
    const local = new MemoryStorage();
    const future = JSON.stringify({
      schemaVersion: 99,
      gameVersion: '9.9.9',
      createdAtIso: '2035-01-01T00:00:00.000Z',
      state: createInitialState(99),
      presentation: {},
    });
    local.setItem('agi-tycoon-save-v3', future);
    vi.stubGlobal('localStorage', local);
    vi.stubGlobal('sessionStorage', new MemoryStorage());
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(undefined, { status: 204 })),
    );

    const { useGame } = await import('../../src/ui/store');

    expect(useGame.getState().notices).toEqual([
      expect.stringMatching(/save could not be loaded.*newer save schema 99/i),
    ]);
    expect(local.getItem('agi-tycoon-save-v3')).toBe(future);
  });

  it('does not downgrade a protected future primary through an older valid autosave', async () => {
    vi.resetModules();
    const local = new MemoryStorage();
    const future = JSON.stringify({
      schemaVersion: 99,
      gameVersion: '9.9.9',
      createdAtIso: '2035-01-01T00:00:00.000Z',
      state: createInitialState(99),
      presentation: {},
    });
    const olderAuto = JSON.stringify(
      createSaveEnvelope(
        createInitialState(98),
        {},
        '2034-01-01T00:00:00.000Z',
      ),
    );
    local.setItem('agi-tycoon-save-v3', future);
    local.setItem('agi-tycoon-slot-auto-1', olderAuto);
    vi.stubGlobal('localStorage', local);
    vi.stubGlobal('sessionStorage', new MemoryStorage());
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(undefined, { status: 204 })),
    );

    const { useGame } = await import('../../src/ui/store');

    expect(useGame.getState().notices).toEqual([
      expect.stringMatching(/save could not be loaded.*newer save schema 99/i),
    ]);
    expect(local.getItem('agi-tycoon-save-v3')).toBe(future);
    expect(local.getItem('agi-tycoon-slot-auto-1')).toBe(olderAuto);
  });

  it('rejects a malformed current live state with a useful notice and preserves its bytes', async () => {
    vi.resetModules();
    const local = new MemoryStorage();
    const envelope = structuredClone(
      createSaveEnvelope(
        createInitialState(3_031),
        {},
        '2026-08-11T20:00:00.000Z',
      ),
    );
    delete (envelope.state as unknown as Record<string, unknown>).gpuMarket;
    const malformed = JSON.stringify(envelope);
    local.setItem('agi-tycoon-save-v3', malformed);
    vi.stubGlobal('localStorage', local);
    vi.stubGlobal('sessionStorage', new MemoryStorage());
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(undefined, { status: 204 })),
    );

    const { useGame } = await import('../../src/ui/store');

    expect(useGame.getState().notices).toEqual([
      expect.stringMatching(/save could not be loaded.*missing gpuMarket/i),
    ]);
    expect(local.getItem('agi-tycoon-save-v3')).toBe(malformed);
  });

  it('reports a future named-slot schema without changing the slot bytes', async () => {
    vi.resetModules();
    const local = new MemoryStorage();
    const future = JSON.stringify({
      schemaVersion: 99,
      gameVersion: '9.9.9',
      createdAtIso: '2035-01-01T00:00:00.000Z',
      state: createInitialState(99),
      presentation: {},
    });
    local.setItem('agi-tycoon-slot-future', future);
    vi.stubGlobal('localStorage', local);
    vi.stubGlobal('sessionStorage', new MemoryStorage());
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(undefined, { status: 204 })),
    );

    const { useGame } = await import('../../src/ui/store');
    useGame.getState().loadSlot('future');

    expect(useGame.getState().notices.at(-1)).toMatch(
      /save slot could not be loaded.*newer save schema 99/i,
    );
    expect(local.getItem('agi-tycoon-slot-future')).toBe(future);
  });

  it('guards named-slot normalization failures and reports their detail', async () => {
    vi.resetModules();
    const local = new MemoryStorage();
    const envelope = structuredClone(
      createSaveEnvelope(
        createInitialState(3_031),
        {},
        '2026-08-11T20:00:00.000Z',
      ),
    );
    delete (envelope.state as unknown as Record<string, unknown>).company;
    const malformed = JSON.stringify(envelope);
    local.setItem('agi-tycoon-slot-malformed', malformed);
    vi.stubGlobal('localStorage', local);
    vi.stubGlobal('sessionStorage', new MemoryStorage());
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(undefined, { status: 204 })),
    );

    const { useGame } = await import('../../src/ui/store');

    expect(() => useGame.getState().loadSlot('malformed')).not.toThrow();
    expect(useGame.getState().notices.at(-1)).toMatch(
      /save slot could not be loaded.*company.*(?:missing|record)/i,
    );
    expect(local.getItem('agi-tycoon-slot-malformed')).toBe(malformed);
  });
});

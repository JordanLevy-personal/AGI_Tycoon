import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createTelemetryStore,
  type TelemetryDatabase,
  type TelemetrySession,
} from '../../telemetry/plugin';
import {
  LEGACY_V031_RULESET_ID,
  type DifficultyId,
} from '../../src/engine/core/rules';
import {
  buildTelemetryDelta,
  type TelemetrySessionInput,
} from '../../src/telemetry/payload';
import {
  createTelemetryEnvelope,
  decodeTelemetryEnvelope,
} from '../../src/telemetry/envelope';
import { TELEMETRY_SCHEMA_VERSION } from '../../src/version';
import legacyV05TelemetryFixture from '../fixtures/telemetry/v0.5.0-alpha.1.json';

type Row = Record<string, unknown>;

interface TestStatement {
  run(...params: unknown[]): void;
  get(...params: unknown[]): Row | undefined;
}

interface TestDatabase extends TelemetryDatabase {
  prepare(sql: string): TestStatement;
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

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3') as new (
  filename: string,
) => TestDatabase;

function makeSession(
  runId: string,
  rulesetId = 'ruleset-v0.4-test',
  difficultyId: DifficultyId = 'challenger',
  overrides: Partial<TelemetrySession> = {},
): TelemetrySession & TelemetrySessionInput {
  return {
    runId,
    startedAt: '2026-08-12T08:00:00.000Z',
    seed: 4040,
    rulesetId,
    difficultyId,
    eventMode: 'off',
    guidanceFocusHistory: [],
    days: [],
    actions: [],
    events: [],
    reports: [],
    rivalDecisions: [],
    ...overrides,
  };
}

function openStore(): { db: TestDatabase; store: ReturnType<typeof createTelemetryStore> } {
  const db = new Database(':memory:');
  return { db, store: createTelemetryStore(db) };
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

describe('telemetry ruleset identity across schemas', () => {
  it('keeps ruleset and difficulty identity in every delta', () => {
    expect(TELEMETRY_SCHEMA_VERSION).toBe(5);
    const session = makeSession('delta-identity', 'ruleset-v0.4-frontier', 'frontier');
    const snapshot = structuredClone(session);

    const delta = buildTelemetryDelta(session, {
      days: 0,
      actions: 0,
      events: 0,
      reports: 0,
      rivalDecisions: 0,
    });

    expect(session).toEqual(snapshot);
    expect(delta.payload).toMatchObject({
      runId: session.runId,
      rulesetId: 'ruleset-v0.4-frontier',
      difficultyId: 'frontier',
    });
  });

  it('exports and persists the selected identity from a browser run', async () => {
    const { useGame } = await import('../../src/ui/store');
    useGame.getState().newGame({ difficultyId: 'frontier' });

    const exported = JSON.parse(await useGame.getState().exportTelemetry());
    const stored = JSON.parse(
      sessionStorage.getItem('agi-tycoon-telemetry-v1') ?? 'null',
    );

    expect(exported.schemaVersion).toBe(TELEMETRY_SCHEMA_VERSION);
    expect(exported.payload.rulesetId).toEqual(expect.any(String));
    expect(exported.payload.difficultyId).toBe('frontier');
    expect(exported.rulesetId).toBe(exported.payload.rulesetId);
    expect(exported.difficultyId).toBe('frontier');
    expect(stored.payload).toMatchObject({
      rulesetId: exported.payload.rulesetId,
      difficultyId: 'frontier',
    });
  });

  it('stores both identities on the SQLite run row', () => {
    const { db, store } = openStore();
    store.writeSession(
      createTelemetryEnvelope(
        makeSession('sqlite-identity', 'ruleset-v0.4-frontier', 'frontier'),
      ),
    );

    expect(
      db.prepare('SELECT * FROM runs WHERE id = ?').get('sqlite-identity'),
    ).toMatchObject({
      telemetry_schema_version: TELEMETRY_SCHEMA_VERSION,
      ruleset_id: 'ruleset-v0.4-frontier',
      difficulty_id: 'frontier',
    });
  });

  it('refuses to create the current schema without explicit identity', () => {
    const current = makeSession('missing-created-identity');
    const { rulesetId: _rulesetId, difficultyId: _difficultyId, ...missing } = current;

    expect(() =>
      createTelemetryEnvelope(missing as ReturnType<typeof makeSession>),
    ).toThrow(/ruleset|difficulty|identity/i);
  });

  it('requires identity in both the schema 2 envelope and its payload', () => {
    const current = makeSession('missing-decoded-identity');
    const { rulesetId, difficultyId, ...missing } = current;

    expect(() =>
      decodeTelemetryEnvelope({
        schemaVersion: 2,
        gameVersion: '0.4.0-alpha.1',
        runId: current.runId,
        payload: current,
      }),
    ).toThrow(/ruleset|difficulty|identity/i);
    expect(() =>
      decodeTelemetryEnvelope({
        schemaVersion: 2,
        gameVersion: '0.4.0-alpha.1',
        runId: current.runId,
        rulesetId,
        difficultyId,
        payload: missing,
      }),
    ).toThrow(/ruleset|difficulty|identity/i);
  });

  it('rejects mismatched explicit current-schema identity', () => {
    const current = makeSession('mismatched-decoded-identity');

    expect(() =>
      decodeTelemetryEnvelope({
        ...createTelemetryEnvelope(current),
        difficultyId: 'frontier',
      }),
    ).toThrow(/ruleset|difficulty|identity/i);
  });

  it('ingests schema 1 explicitly as the legacy v0.3.1 Challenger ruleset', () => {
    const { db, store } = openStore();
    const current = makeSession('legacy-schema-one');
    const { rulesetId: _rulesetId, difficultyId: _difficultyId, ...legacy } = current;

    store.writeSession({
      schemaVersion: 1,
      gameVersion: '0.3.1-alpha.1',
      runId: legacy.runId,
      payload: legacy,
    });

    expect(
      db.prepare('SELECT * FROM runs WHERE id = ?').get(legacy.runId),
    ).toMatchObject({
      telemetry_schema_version: 1,
      game_version: '0.3.1-alpha.1',
      ruleset_id: LEGACY_V031_RULESET_ID,
      difficulty_id: 'challenger',
    });
  });

  it('keeps the frozen schema-three v0.5 ruleset identity on the SQLite run', () => {
    const { db, store } = openStore();
    const source = structuredClone(legacyV05TelemetryFixture);
    const snapshot = structuredClone(source);

    store.writeSession(source as never);

    expect(
      db.prepare('SELECT * FROM runs WHERE id = ?').get(source.runId),
    ).toMatchObject({
      telemetry_schema_version: 3,
      game_version: '0.5.0-alpha.1',
      ruleset_id: 'v0.5.0',
      difficulty_id: 'challenger',
    });
    expect(source).toEqual(snapshot);
  });

  it.each([
    {
      label: 'ruleset',
      replacementRuleset: 'ruleset-v0.4-other',
      replacementDifficulty: 'challenger' as const,
    },
    {
      label: 'difficulty',
      replacementRuleset: 'ruleset-v0.4-challenger',
      replacementDifficulty: 'frontier' as const,
    },
  ])('rejects a $label change for the same run id', ({
    replacementRuleset,
    replacementDifficulty,
  }) => {
    const { db, store } = openStore();
    const runId = 'immutable-run-identity';
    store.writeSession(
      createTelemetryEnvelope(
        makeSession(runId, 'ruleset-v0.4-challenger', 'challenger'),
      ),
    );

    expect(() =>
      store.writeSession(
        createTelemetryEnvelope(
          makeSession(runId, replacementRuleset, replacementDifficulty),
        ),
      ),
    ).toThrow(/run identity mismatch|ruleset|difficulty/i);
    expect(db.prepare('SELECT * FROM runs WHERE id = ?').get(runId)).toMatchObject({
      ruleset_id: 'ruleset-v0.4-challenger',
      difficulty_id: 'challenger',
    });
  });

  it.each([
    {
      label: 'seed',
      replacement: { seed: 4041 },
    },
    {
      label: 'start time',
      replacement: { startedAt: '2026-08-12T08:01:00.000Z' },
    },
  ])('rejects a $label change for the same run id atomically', ({ replacement }) => {
    const { db, store } = openStore();
    const runId = `immutable-run-${replacement.seed ? 'seed' : 'start'}`;
    const originalAction = {
      day: 1,
      seq: 0,
      actorId: 'player',
      origin: 'human' as const,
      action: { type: 'setResearchBudget', dollarsPerQuarter: 0 },
      status: 'accepted' as const,
      warnings: [],
    };
    const original = makeSession(
      runId,
      'ruleset-v0.4-challenger',
      'challenger',
      { actions: [originalAction] },
    );
    store.writeSession(createTelemetryEnvelope(original));

    expect(() =>
      store.writeSession(
        createTelemetryEnvelope({
          ...original,
          ...replacement,
          actions: [
            ...original.actions,
            { ...originalAction, seq: 1 },
          ],
        }),
      ),
    ).toThrow(/run identity mismatch|seed|start/i);
    expect(db.prepare('SELECT * FROM runs WHERE id = ?').get(runId)).toMatchObject({
      started_at: original.startedAt,
      seed: original.seed,
    });
    expect(
      db.prepare('SELECT COUNT(*) AS count FROM actions WHERE run_id = ?').get(runId),
    ).toEqual({ count: 1 });
  });

  it('keeps two acknowledged schema-five event tails from the same day', () => {
    const { store } = openStore();
    const runId = 'same-day-event-tails';
    const first = makeSession(runId, 'v0.7.0', 'challenger', {
      events: [
        {
          day: 4,
          kind: 'telemetryContinuation',
          message: 'The run continued.',
          seq: 0,
        } as never,
      ],
    });
    const second = makeSession(runId, 'v0.7.0', 'challenger', {
      events: [
        {
          day: 4,
          kind: 'researchComplete',
          message: 'The program completed.',
          seq: 1,
        } as never,
      ],
    });

    store.writeSession(createTelemetryEnvelope(first));
    store.writeSession(createTelemetryEnvelope(second));

    expect(store.readSession(runId)?.payload.events).toEqual([
      {
        day: 4,
        kind: 'telemetryContinuation',
        message: 'The run continued.',
      },
      {
        day: 4,
        kind: 'researchComplete',
        message: 'The program completed.',
      },
    ]);
  });
});

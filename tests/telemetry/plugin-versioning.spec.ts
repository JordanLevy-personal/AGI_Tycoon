import { createRequire } from 'node:module';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createTelemetryStore,
  type TelemetryDatabase,
  type TelemetrySession,
} from '../../telemetry/plugin';
import { createTelemetryEnvelope } from '../../src/telemetry/envelope';
import {
  GAME_VERSION,
  TELEMETRY_SCHEMA_VERSION,
} from '../../src/version';
import {
  CURRENT_RULESET_ID,
  DEFAULT_DIFFICULTY_ID,
} from '../../src/engine/core/rules';

type Row = Record<string, unknown>;

interface TestStatement {
  run(...params: unknown[]): void;
  all(...params: unknown[]): Row[];
  get(...params: unknown[]): Row | undefined;
}

interface TestDatabase extends TelemetryDatabase {
  prepare(sql: string): TestStatement;
}

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3') as new (
  filename: string,
) => TestDatabase;

type CurrentTelemetrySession = TelemetrySession & {
  rulesetId: string;
  difficultyId: typeof DEFAULT_DIFFICULTY_ID;
};

function makeSession(runId: string): CurrentTelemetrySession {
  return {
    runId,
    startedAt: '2026-08-11T20:00:00.000Z',
    seed: 3031,
    rulesetId: CURRENT_RULESET_ID,
    difficultyId: DEFAULT_DIFFICULTY_ID,
    eventMode: 'off',
    guidanceFocusHistory: [],
    days: [],
    actions: [],
    events: [],
    reports: [],
    rivalDecisions: [],
  };
}

function makeLegacySession(runId: string): TelemetrySession {
  const { rulesetId: _rulesetId, difficultyId: _difficultyId, ...legacy } =
    makeSession(runId);
  return legacy;
}

describe('versioned telemetry SQLite ingest', () => {
  let db: TestDatabase;
  let store: ReturnType<typeof createTelemetryStore>;

  beforeEach(() => {
    db = new Database(':memory:');
    store = createTelemetryStore(db);
  });

  it('stores current telemetry and game versions on the run row', () => {
    store.writeSession(createTelemetryEnvelope(makeSession('current-run')));

    const row = db.prepare('SELECT * FROM runs WHERE id = ?').get('current-run')!;
    expect(row.telemetry_schema_version).toBe(TELEMETRY_SCHEMA_VERSION);
    expect(row.game_version).toBe(GAME_VERSION);
  });

  it('keeps ingesting legacy unversioned payloads through schema zero', () => {
    store.writeSession(makeLegacySession('legacy-run'));

    const row = db.prepare('SELECT * FROM runs WHERE id = ?').get('legacy-run')!;
    expect(row.telemetry_schema_version).toBe(0);
    expect(row.game_version).toBe('legacy-unversioned');
  });

  it('rejects a schema mismatch for an existing run without relabeling it', () => {
    store.writeSession(createTelemetryEnvelope(makeSession('stable-run')));

    expect(() => store.writeSession(makeLegacySession('stable-run'))).toThrow(
      /telemetry run version mismatch/i,
    );

    const row = db.prepare('SELECT * FROM runs WHERE id = ?').get('stable-run')!;
    expect(row.telemetry_schema_version).toBe(TELEMETRY_SCHEMA_VERSION);
    expect(row.game_version).toBe(GAME_VERSION);
  });

  it('rejects a game-version mismatch for an existing run without relabeling it', () => {
    store.writeSession(createTelemetryEnvelope(makeSession('stable-run')));
    const mismatched = {
      schemaVersion: TELEMETRY_SCHEMA_VERSION,
      gameVersion: '0.3.0',
      runId: 'stable-run',
      rulesetId: CURRENT_RULESET_ID,
      difficultyId: DEFAULT_DIFFICULTY_ID,
      payload: makeSession('stable-run'),
    };

    expect(() => store.writeSession(mismatched)).toThrow(
      /telemetry run version mismatch/i,
    );

    const row = db.prepare('SELECT * FROM runs WHERE id = ?').get('stable-run')!;
    expect(row.telemetry_schema_version).toBe(TELEMETRY_SCHEMA_VERSION);
    expect(row.game_version).toBe(GAME_VERSION);
  });
});

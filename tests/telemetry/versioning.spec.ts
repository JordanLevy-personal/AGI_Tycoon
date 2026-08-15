import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createTelemetryEnvelope,
  decodeTelemetryEnvelope,
} from '../../src/telemetry/envelope';
import {
  GAME_VERSION,
  TELEMETRY_SCHEMA_VERSION,
} from '../../src/version';
import { createInitialState } from '../../src/engine/state';
import {
  CURRENT_RULESET_ID,
  DEFAULT_DIFFICULTY_ID,
  LEGACY_V06_RULESET_ID,
} from '../../src/engine/core/rules';
import legacyV05TelemetryFixture from '../fixtures/telemetry/v0.5.0-alpha.1.json';
import { V06_STREAM_NAMES } from './user-data-fixtures';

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

const payload = {
  runId: 'run-version-contract',
  startedAt: '2026-08-11T20:00:00.000Z',
  seed: 3031,
  rulesetId: CURRENT_RULESET_ID,
  difficultyId: DEFAULT_DIFFICULTY_ID,
  eventMode: 'off' as const,
  guidanceFocusHistory: [],
  days: [],
  actions: [],
  events: [],
  reports: [],
  rivalDecisions: [],
};
const {
  rulesetId: _legacyRulesetId,
  difficultyId: _legacyDifficultyId,
  ...legacyPayload
} = payload;

const SAVE_KEY = 'agi-tycoon-save-v3';
const TELEMETRY_KEY = 'agi-tycoon-telemetry-v1';
const PREVIOUS_TELEMETRY_KEY = 'agi-tycoon-telemetry-v1-prev';

function installGameAndTelemetry(storedTelemetry: unknown): void {
  localStorage.setItem(
    SAVE_KEY,
    JSON.stringify({
      state: createInitialState(payload.seed),
      reports: [],
      history: [],
    }),
  );
  sessionStorage.setItem(TELEMETRY_KEY, JSON.stringify(storedTelemetry));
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

describe('telemetry schema boundary', () => {
  it('wraps current payloads with the public schema, game version, and run id', () => {
    expect(createTelemetryEnvelope(payload)).toEqual({
      schemaVersion: TELEMETRY_SCHEMA_VERSION,
      gameVersion: GAME_VERSION,
      runId: payload.runId,
      rulesetId: payload.rulesetId,
      difficultyId: payload.difficultyId,
      payload,
    });
  });

  it('decodes an unversioned payload explicitly as legacy schema zero', () => {
    const source = structuredClone(legacyPayload);
    const decoded = decodeTelemetryEnvelope(source);

    expect(decoded).toEqual({
      schemaVersion: 0,
      gameVersion: 'legacy-unversioned',
      runId: payload.runId,
      payload: legacyPayload,
    });
    expect(source).toEqual(legacyPayload);
  });

  it('decodes the frozen v0.5 schema-three envelope without mutation or schema-four streams', () => {
    const source = structuredClone(legacyV05TelemetryFixture);
    const snapshot = structuredClone(source);

    const decoded = decodeTelemetryEnvelope(source);

    expect(decoded).toMatchObject({
      schemaVersion: 3,
      gameVersion: '0.5.0-alpha.1',
      runId: 'v0.5-schema-three',
      rulesetId: 'v0.5.0',
      difficultyId: 'challenger',
    });
    expect(decoded.payload.modelLabEvents).toHaveLength(1);
    for (const stream of V06_STREAM_NAMES) {
      expect(Object.hasOwn(decoded.payload, stream), stream).toBe(false);
    }
    expect(source).toEqual(snapshot);
  });

  it('exports a versioned envelope from the game UI boundary', async () => {
    const { useGame } = await import('../../src/ui/store');
    const exported = JSON.parse(await useGame.getState().exportTelemetry()) as {
      schemaVersion: number;
      gameVersion: string;
      runId: string;
      payload: { runId: string };
    };

    expect(exported.schemaVersion).toBe(TELEMETRY_SCHEMA_VERSION);
    expect(exported.gameVersion).toBe(GAME_VERSION);
    expect(exported.runId).toBe(exported.payload.runId);
    expect(Object.keys(exported).sort()).toEqual(
      [
        'difficultyId',
        'gameVersion',
        'payload',
        'rulesetId',
        'runId',
        'schemaVersion',
      ].sort(),
    );
    expect(exported).not.toHaveProperty('days');
    expect(exported).not.toHaveProperty('guidanceFocusHistory');
  });

  it('persists the resumable internal session in a current version envelope', async () => {
    const { useGame } = await import('../../src/ui/store');

    useGame.getState().setGuidanceFocus('frontier');

    const stored = JSON.parse(sessionStorage.getItem(TELEMETRY_KEY)!) as {
      schemaVersion: number;
      gameVersion: string;
      runId: string;
      payload: { runId: string; guidanceFocusHistory: unknown[] };
    };
    expect(stored).toMatchObject({
      schemaVersion: TELEMETRY_SCHEMA_VERSION,
      gameVersion: GAME_VERSION,
    });
    expect(stored.runId).toBe(stored.payload.runId);
    expect(stored.payload.guidanceFocusHistory).toEqual([
      { day: 1, focus: 'frontier' },
    ]);
  });

  it('archives a legacy internal session and starts a current run', async () => {
    installGameAndTelemetry(legacyPayload);

    const { useGame } = await import('../../src/ui/store');
    const exported = JSON.parse(await useGame.getState().exportTelemetry()) as {
      schemaVersion: number;
      gameVersion: string;
      runId: string;
    };
    const archived = JSON.parse(
      sessionStorage.getItem(PREVIOUS_TELEMETRY_KEY)!,
    ) as {
      schemaVersion: number;
      gameVersion: string;
      runId: string;
      payload: { runId: string };
    };
    const stored = JSON.parse(sessionStorage.getItem(TELEMETRY_KEY)!) as {
      schemaVersion: number;
      gameVersion: string;
      runId: string;
      payload: { runId: string };
    };

    expect(archived).toMatchObject({
      schemaVersion: 0,
      gameVersion: 'legacy-unversioned',
      runId: payload.runId,
    });
    expect(archived.payload.runId).toBe(payload.runId);
    expect(exported.runId).not.toBe(payload.runId);
    expect(stored).toMatchObject({
      schemaVersion: TELEMETRY_SCHEMA_VERSION,
      gameVersion: GAME_VERSION,
      runId: exported.runId,
    });
    expect(stored.payload.runId).toBe(exported.runId);
  });

  it('archives a different-game session and starts a current run', async () => {
    const legacyV06Payload = {
      ...payload,
      rulesetId: LEGACY_V06_RULESET_ID,
    };
    const mismatched = {
      schemaVersion: TELEMETRY_SCHEMA_VERSION,
      gameVersion: '0.6.0-alpha.1',
      runId: payload.runId,
      rulesetId: LEGACY_V06_RULESET_ID,
      difficultyId: payload.difficultyId,
      payload: legacyV06Payload,
    };
    installGameAndTelemetry(mismatched);

    const { useGame } = await import('../../src/ui/store');
    const exported = JSON.parse(await useGame.getState().exportTelemetry()) as {
      schemaVersion: number;
      gameVersion: string;
      runId: string;
    };
    const archived = JSON.parse(
      sessionStorage.getItem(PREVIOUS_TELEMETRY_KEY)!,
    );
    const stored = JSON.parse(sessionStorage.getItem(TELEMETRY_KEY)!);

    expect(archived).toEqual(mismatched);
    expect(exported.runId).not.toBe(payload.runId);
    expect(stored).toMatchObject({
      schemaVersion: TELEMETRY_SCHEMA_VERSION,
      gameVersion: GAME_VERSION,
      runId: exported.runId,
    });
  });

  it('rejects a future schema rather than guessing at its shape', () => {
    expect(() =>
      decodeTelemetryEnvelope({
        schemaVersion: TELEMETRY_SCHEMA_VERSION + 1,
        gameVersion: '9.9.9',
        runId: payload.runId,
        payload,
      }),
    ).toThrow(/unsupported telemetry schema/i);
  });
});

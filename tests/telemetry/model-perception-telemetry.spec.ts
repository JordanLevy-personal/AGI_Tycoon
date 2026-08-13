import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createTelemetryStore,
  type TelemetryDatabase,
} from '../../telemetry/plugin';
import { CURRENT_RULESET_ID } from '../../src/engine/core/rules';
import type { EarnedPerceptionUpdate } from '../../src/engine/models/EarnedPerceptionUpdater';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import {
  createTelemetryEnvelope,
  decodeTelemetryEnvelope,
} from '../../src/telemetry/envelope';
import {
  buildTelemetryDelta,
  type TelemetryCursor,
  type TelemetryModelPerceptionUpdate,
  type TelemetrySessionInput,
} from '../../src/telemetry/payload';
import { mapModelPerceptionUpdateToTelemetry } from '../../src/telemetry/modelPerception';
import legacyV04TelemetryFixture from '../fixtures/telemetry/v0.4.0-alpha.1.json';
import { TELEMETRY_SCHEMA_VERSION } from '../../src/version';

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

const TELEMETRY_KEY = 'agi-tycoon-telemetry-v1';
const TELEMETRY_CURSOR_KEY = 'agi-tycoon-telemetry-cursor-v1';

function perceptionUpdate(
  actorId: string,
  modelId: string,
  day: number,
  scale = 1,
): EarnedPerceptionUpdate {
  return {
    subject: { actorId, modelId },
    day,
    before: {
      reliability: 0.1,
      steerability: -0.05,
      priceFairness: 0.2,
    },
    after: {
      reliability: 0.1 - 0.03 * scale,
      steerability: -0.05 - 0.01 * scale,
      priceFairness: 0.2 + 0.02 * scale,
    },
    contributions: [
      {
        sourceKind: 'reliability',
        sourceId: 'service-rate',
        message: 'Settled service delivery changes earned model reliability.',
        signal: -0.2 * scale,
        requestedDelta: {
          reliability: -0.04 * scale,
          steerability: -0.01 * scale,
          priceFairness: 0,
        },
        appliedDelta: {
          reliability: -0.03 * scale,
          steerability: -0.01 * scale,
          priceFairness: 0,
        },
      },
      {
        sourceKind: 'value',
        sourceId: 'realized-value-per-price',
        message: 'Settled value relative to price changes earned value perceptions.',
        signal: 0.5 * scale,
        requestedDelta: {
          reliability: 0,
          steerability: 0,
          priceFairness: 0.02 * scale,
        },
        appliedDelta: {
          reliability: 0,
          steerability: 0,
          priceFairness: 0.02 * scale,
        },
      },
    ],
  };
}

const updates = [
  perceptionUpdate('player', 'player-model-2', 17),
  perceptionUpdate('rival-enterprise', 'enterprise-model-4', 17, 0.5),
];

type CurrentSession = TelemetrySessionInput & {
  rulesetId: string;
  difficultyId: 'challenger';
  modelPerceptionUpdates: TelemetryModelPerceptionUpdate[];
};

function makeSession(runId = 'perception-wire'): CurrentSession {
  return {
    runId,
    startedAt: '2026-08-12T20:00:00.000Z',
    seed: 50_520,
    rulesetId: CURRENT_RULESET_ID,
    difficultyId: 'challenger',
    eventMode: 'off',
    guidanceFocusHistory: [],
    days: [],
    actions: [],
    events: [],
    reports: [],
    rivalDecisions: [],
    modelLabEvents: [],
    modelPerceptionUpdates: updates.map(mapModelPerceptionUpdateToTelemetry),
  };
}

function emptyCursor(): TelemetryCursor {
  return {
    days: 0,
    actions: 0,
    events: 0,
    reports: 0,
    rivalDecisions: 0,
    modelLabEvents: 0,
    modelPerceptionUpdates: 0,
  };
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
  vi.useRealTimers();
  vi.doUnmock('../../src/ui/tickBatch');
  vi.unstubAllGlobals();
});

describe('v0.5 earned-perception telemetry contract', () => {
  it('maps actor, model, day, reconciliation values, and canonical contribution evidence', () => {
    const source = perceptionUpdate('rival-enterprise', 'enterprise-model-4', 17);
    const snapshot = structuredClone(source);

    const mapped = mapModelPerceptionUpdateToTelemetry(source);

    expect(mapped).toEqual({
      day: 17,
      actorId: 'rival-enterprise',
      actorKind: 'rival',
      modelId: 'enterprise-model-4',
      before: source.before,
      after: source.after,
      contributions: source.contributions,
    });
    expect(mapped.before).not.toBe(source.before);
    expect(mapped.after).not.toBe(source.after);
    expect(mapped.contributions).not.toBe(source.contributions);
    expect(mapped.contributions[0]).not.toBe(source.contributions[0]);
    expect(mapped.contributions[0].requestedDelta).not.toBe(
      source.contributions[0].requestedDelta,
    );
    expect(mapped.contributions[0].appliedDelta).not.toBe(
      source.contributions[0].appliedDelta,
    );
    expect(source).toEqual(snapshot);
  });

  it('sequences and cursors every update exactly once in schema 4', () => {
    const session = makeSession();
    const source = structuredClone(session);
    const first = buildTelemetryDelta(session, emptyCursor());

    expect(first.payload.modelPerceptionUpdates).toEqual(
      session.modelPerceptionUpdates.map((update, seq) => ({ ...update, seq })),
    );
    expect(first.cursor.modelPerceptionUpdates).toBe(updates.length);
    expect(
      buildTelemetryDelta(session, first.cursor).payload.modelPerceptionUpdates,
    ).toEqual([]);

    session.modelPerceptionUpdates.push(
      mapModelPerceptionUpdateToTelemetry(
        perceptionUpdate('player', 'player-model-2', 18, 0.25),
      ),
    );
    const next = buildTelemetryDelta(session, first.cursor);
    expect(next.payload.modelPerceptionUpdates).toEqual([
      { ...session.modelPerceptionUpdates.at(-1), seq: updates.length },
    ]);
    expect(source).toEqual(makeSession());
  });

  it('keeps schema 2 sparse and does not fabricate perception updates', () => {
    const source = structuredClone(legacyV04TelemetryFixture);

    const decoded = decodeTelemetryEnvelope(source);

    expect(Object.hasOwn(decoded.payload, 'modelPerceptionUpdates')).toBe(false);
  });

  it('ingests every update into idempotent actor/model/day SQLite rows', () => {
    const db = new Database(':memory:');
    const store = createTelemetryStore(db);
    const delta = buildTelemetryDelta(makeSession(), emptyCursor());
    const envelope = createTelemetryEnvelope(delta.payload);

    store.writeSession(envelope);
    store.writeSession(envelope);

    const rows = db
      .prepare('SELECT * FROM model_perception_updates ORDER BY seq')
      .all();
    expect(rows).toHaveLength(updates.length);
    expect(rows.map((row) => ({
      seq: row.seq,
      day: row.day,
      actorId: row.actor_id,
      actorKind: row.actor_kind,
      modelId: row.model_id,
      before: JSON.parse(String(row.before_values)),
      after: JSON.parse(String(row.after_values)),
      contributions: JSON.parse(String(row.contributions)),
    }))).toEqual(
      delta.payload.modelPerceptionUpdates?.map((update) => ({
        seq: update.seq,
        day: update.day,
        actorId: update.actorId,
        actorKind: update.actorKind,
        modelId: update.modelId,
        before: update.before,
        after: update.after,
        contributions: update.contributions,
      })),
    );
  });

  it('collects every DayResult update, persists, exports, syncs, and reloads it', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(50_521);
    const fetchMock = vi.mocked(fetch);
    const source = createInitialState(50_521);
    const settled = runDay(source, []);
    const bridgedUpdates = updates.map((update) => ({
      ...structuredClone(update),
      day: settled.dayStats.day,
    }));
    const bridgedDay = {
      ...settled,
      modelPerceptionUpdates: bridgedUpdates,
    };
    vi.doMock('../../src/ui/tickBatch', () => ({
      advanceTickBatch: vi.fn(() => ({
        results: [bridgedDay],
        final: bridgedDay,
        ending: undefined,
      })),
    }));
    const { useGame } = await import('../../src/ui/store');
    useGame.setState({
      state: source,
      speed: 0,
      checkinOpen: false,
      ending: undefined,
    });

    useGame.getState().setSpeed(1);
    await vi.advanceTimersByTimeAsync(300);
    await Promise.resolve();
    useGame.getState().pause();

    // Persist the exact post-tick game cursor. The saved game is now about to
    // run day 2, so reloading day-1 telemetry cannot replay simulation output.
    useGame.getState().dismissNotice(0);

    const exported = JSON.parse(await useGame.getState().exportTelemetry()) as {
      schemaVersion: number;
      payload: {
        modelPerceptionUpdates: Array<TelemetryModelPerceptionUpdate & {
          seq: number;
        }>;
      };
    };
    const records = exported.payload.modelPerceptionUpdates;
    expect(exported.schemaVersion).toBe(TELEMETRY_SCHEMA_VERSION);
    expect(records).toEqual(
      bridgedUpdates
        .map(mapModelPerceptionUpdateToTelemetry)
        .map((update, seq) => ({
          ...update,
          seq,
        })),
    );
    expect(Object.hasOwn(useGame.getState().state, 'modelPerceptionUpdates'))
      .toBe(false);

    expect(fetchMock).toHaveBeenCalled();
    const sentRecords = fetchMock.mock.calls.flatMap(([, request]) => {
      const sent = JSON.parse(String(request?.body)) as {
        payload: { modelPerceptionUpdates?: unknown[] };
      };
      return sent.payload.modelPerceptionUpdates ?? [];
    });
    expect(sentRecords).toEqual(records);

    const checkpoint = JSON.parse(
      sessionStorage.getItem(TELEMETRY_CURSOR_KEY) ?? 'null',
    ) as { cursor: { modelPerceptionUpdates: number } };
    expect(checkpoint.cursor.modelPerceptionUpdates).toBe(records.length);

    const stored = JSON.parse(
      sessionStorage.getItem(TELEMETRY_KEY) ?? 'null',
    ) as {
      payload: {
        modelPerceptionUpdates: unknown[];
        recoveryBaseCursor: { modelPerceptionUpdates: number };
      };
    };
    expect(stored.payload.modelPerceptionUpdates).toEqual([]);
    expect(stored.payload.recoveryBaseCursor.modelPerceptionUpdates).toBe(
      records.length,
    );

    fetchMock.mockImplementation(async (_input, request) =>
      request?.method === 'GET'
        ? new Response(JSON.stringify(exported), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        : new Response(undefined, { status: 204 }),
    );

    // Reload the same saved game identity. Keep the fallback opening seed
    // deterministic too, in case save recovery itself regresses.
    vi.setSystemTime(50_521);
    vi.resetModules();
    const reloaded = await import('../../src/ui/store');
    expect(
      JSON.parse(await reloaded.useGame.getState().exportTelemetry()).payload
        .modelPerceptionUpdates,
    ).toEqual(records);
    const restoredCheckpoint = JSON.parse(
      sessionStorage.getItem(TELEMETRY_CURSOR_KEY) ?? 'null',
    ) as { cursor: { modelPerceptionUpdates: number } };
    expect(restoredCheckpoint.cursor.modelPerceptionUpdates).toBe(
      records.length,
    );
  });

  it('omits a settled no-op perception while other-domain telemetry continues', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.mocked(fetch);
    const source = createInitialState(50_522);
    const settled = runDay(source, []);
    const candidate = perceptionUpdate('player', 'player-model-2', 1);
    const noOp: EarnedPerceptionUpdate = {
      ...candidate,
      after: { ...candidate.before },
      contributions: candidate.contributions.map((contribution) => ({
        ...contribution,
        appliedDelta: {
          reliability: 0,
          steerability: 0,
          priceFairness: 0,
        },
      })),
    };
    const bridgedDay = {
      ...settled,
      modelLabEvents: [],
      modelPerceptionUpdates: [noOp],
    };
    vi.doMock('../../src/ui/tickBatch', () => ({
      advanceTickBatch: vi.fn(() => ({
        results: [bridgedDay],
        final: bridgedDay,
        ending: undefined,
      })),
    }));
    const { useGame } = await import('../../src/ui/store');
    useGame.setState({
      state: source,
      speed: 0,
      checkinOpen: false,
      ending: undefined,
    });

    useGame.getState().setSpeed(1);
    await vi.advanceTimersByTimeAsync(300);
    await Promise.resolve();
    useGame.getState().pause();

    const exported = JSON.parse(await useGame.getState().exportTelemetry()) as {
      payload: {
        modelPerceptionUpdates: unknown[];
        cohortDailyStates?: unknown[];
        userFlows?: unknown[];
        dataPolicyOutcomes?: unknown[];
        corpusSliceStates?: unknown[];
        syntheticSettlements?: unknown[];
      };
    };
    expect(exported.payload.modelPerceptionUpdates).toEqual([]);
    expect(
      [
        exported.payload.cohortDailyStates,
        exported.payload.userFlows,
        exported.payload.dataPolicyOutcomes,
        exported.payload.corpusSliceStates,
        exported.payload.syntheticSettlements,
      ].some((records) => (records?.length ?? 0) > 0),
    ).toBe(true);
    expect(sessionStorage.getItem(TELEMETRY_KEY)).not.toBeNull();
    expect(fetchMock).toHaveBeenCalled();
    const sent = fetchMock.mock.calls.map(([, request]) =>
      JSON.parse(String(request?.body)),
    ) as Array<{
      payload: {
        modelPerceptionUpdates?: unknown[];
        cohortDailyStates?: unknown[];
        userFlows?: unknown[];
        dataPolicyOutcomes?: unknown[];
        corpusSliceStates?: unknown[];
        syntheticSettlements?: unknown[];
      };
    }>;
    expect(sent.flatMap((entry) => entry.payload.modelPerceptionUpdates ?? []))
      .toEqual([]);
    expect(
      sent.some((entry) =>
        [
          entry.payload.cohortDailyStates,
          entry.payload.userFlows,
          entry.payload.dataPolicyOutcomes,
          entry.payload.corpusSliceStates,
          entry.payload.syntheticSettlements,
        ].some((records) => (records?.length ?? 0) > 0),
      ),
    ).toBe(true);
  });
});

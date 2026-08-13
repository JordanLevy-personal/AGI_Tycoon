import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import {
  appendNormalizedUserDataTelemetry,
  createNormalizedUserDataTelemetry,
  decodeNormalizedUserDataTelemetry,
  isNormalizedUserDataTelemetry,
} from '../../src/telemetry/userDataNormalization';
import {
  createTelemetryEnvelope,
  decodeTelemetryEnvelope,
  decodeTelemetryEnvelopePreservingNormalizedUserData,
} from '../../src/telemetry/envelope';
import {
  buildTelemetryDelta,
  type TelemetryCursor,
  type TelemetrySessionInput,
} from '../../src/telemetry/payload';
import {
  makeV06TelemetryRecords,
  sequenceV06TelemetryRecords,
  V06_STREAM_NAMES,
} from './user-data-fixtures';
import {
  CURRENT_RULESET_ID,
  DEFAULT_DIFFICULTY_ID,
} from '../../src/engine/core/rules';
import {
  createTelemetryStore,
  type TelemetryDatabase,
} from '../../telemetry/plugin';

interface TestStatement {
  run(...params: unknown[]): void;
  get(...params: unknown[]): Record<string, unknown> | undefined;
}

interface TestDatabase extends TelemetryDatabase {
  prepare(sql: string): TestStatement;
  close(): void;
}

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3') as new (
  filename: string,
) => TestDatabase;

const EMPTY_CURSOR: TelemetryCursor = {
  days: 0,
  actions: 0,
  events: 0,
  reports: 0,
  rivalDecisions: 0,
  modelLabEvents: 0,
  modelPerceptionUpdates: 0,
  cohortDailyStates: 0,
  userFlows: 0,
  dataPolicyOutcomes: 0,
  corpusSliceStates: 0,
  syntheticSettlements: 0,
};

function byteLength(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

function repeatedRecords(days: number) {
  const source = makeV06TelemetryRecords();
  return Object.fromEntries(
    V06_STREAM_NAMES.map((stream) => [
      stream,
      Array.from({ length: days }, (_, dayIndex) =>
        source[stream].map((record) => ({
          ...structuredClone(record),
          day: dayIndex + 1,
        })),
      ).flat(),
    ]),
  ) as ReturnType<typeof makeV06TelemetryRecords>;
}

function compactSession(days = 90) {
  const compact = createNormalizedUserDataTelemetry();
  appendNormalizedUserDataTelemetry(compact, repeatedRecords(days));
  return {
    runId: 'normalized-user-data',
    startedAt: '2026-08-12T00:00:00.000Z',
    seed: 60_602,
    rulesetId: CURRENT_RULESET_ID,
    difficultyId: DEFAULT_DIFFICULTY_ID,
    eventMode: 'off' as const,
    guidanceFocusHistory: [],
    days: [],
    actions: [],
    events: [],
    reports: [],
    rivalDecisions: [],
    modelLabEvents: [],
    modelPerceptionUpdates: [],
    ...compact,
  };
}

describe('lossless normalized schema-4 user/data telemetry', () => {
  it('deduplicates repeated dimensions and explanation text without losing a field', () => {
    const rich = repeatedRecords(90);
    const compact = createNormalizedUserDataTelemetry();
    appendNormalizedUserDataTelemetry(compact, rich);

    expect(isNormalizedUserDataTelemetry(compact)).toBe(true);
    expect(compact.userDataDictionary.cohorts).toHaveLength(2);
    expect(compact.userDataDictionary.evidence.length).toBeLessThan(12);
    expect(byteLength(compact)).toBeLessThan(byteLength(rich) * 0.4);
    expect(decodeNormalizedUserDataTelemetry(compact)).toEqual(
      sequenceV06TelemetryRecords(rich),
    );
  });

  it('keeps each independent cursor absolute across a compact recovery tail', () => {
    const full = compactSession(3);
    const first = buildTelemetryDelta(full as TelemetrySessionInput, EMPTY_CURSOR);
    const base = first.cursor;
    const tail = createNormalizedUserDataTelemetry();
    appendNormalizedUserDataTelemetry(tail, repeatedRecords(1), base);
    const recovered = {
      ...full,
      ...tail,
      recoveryBaseCursor: base,
    };

    const delta = buildTelemetryDelta(
      recovered as TelemetrySessionInput,
      EMPTY_CURSOR,
    );
    const decoded = decodeNormalizedUserDataTelemetry(delta.payload);

    for (const stream of V06_STREAM_NAMES) {
      expect(decoded[stream].map((record) => record.seq), stream).toEqual([
        base[stream] ?? 0,
        (base[stream] ?? 0) + 1,
      ]);
      expect(delta.cursor[stream], stream).toBe((base[stream] ?? 0) + 2);
    }
  });

  it('keeps wire rows compact while the public decoder reconstructs exact DTOs', () => {
    const session = compactSession(2);
    const delta = buildTelemetryDelta(
      session as TelemetrySessionInput,
      EMPTY_CURSOR,
    );
    const envelope = createTelemetryEnvelope(delta.payload);
    const wire = JSON.parse(JSON.stringify(envelope));

    const preserved = decodeTelemetryEnvelopePreservingNormalizedUserData(wire);
    expect(isNormalizedUserDataTelemetry(preserved.payload)).toBe(true);

    const decoded = decodeTelemetryEnvelope(wire);
    expect(isNormalizedUserDataTelemetry(decoded.payload)).toBe(false);
    expect(
      Object.fromEntries(
        V06_STREAM_NAMES.map((stream) => [stream, decoded.payload[stream]]),
      ),
    ).toEqual(decodeNormalizedUserDataTelemetry(delta.payload));
  });

  it('keeps normalized transport idempotent at the SQLite boundary', () => {
    const session = compactSession(2);
    const delta = buildTelemetryDelta(
      session as TelemetrySessionInput,
      EMPTY_CURSOR,
    );
    const envelope = createTelemetryEnvelope(delta.payload);
    const db = new Database(':memory:');
    try {
      const store = createTelemetryStore(db);
      store.writeSession(envelope as never);
      store.writeSession(envelope as never);

      for (const table of [
        'cohort_daily_states',
        'user_flows',
        'data_policy_outcomes',
        'corpus_slice_states',
        'synthetic_settlements',
      ]) {
        expect(db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get()).toEqual({
          count: 4,
        });
      }
      const stored = db
        .prepare(
          'SELECT seq, cohort_id, relationship_before, record ' +
            'FROM cohort_daily_states ORDER BY seq LIMIT 1',
        )
        .get();
      expect(stored).toMatchObject({
        seq: 0,
        cohort_id: 'cohort-enterprise-000001',
      });
      expect(JSON.parse(String(stored?.relationship_before))).toEqual({
        loyalty: 0.62,
        satisfaction: 0.7,
        switchingFriction: 0.58,
      });
      expect(JSON.parse(String(stored?.record))).toMatchObject({
        seq: 0,
        requestedTokens: 32.4,
        servedTokens: 32.4,
      });
    } finally {
      db.close();
    }
  });
});

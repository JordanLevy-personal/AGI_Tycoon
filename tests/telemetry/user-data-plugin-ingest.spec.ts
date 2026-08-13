import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createTelemetryStore,
  type TelemetryDatabase,
} from '../../telemetry/plugin';
import { createTelemetryEnvelope } from '../../src/telemetry/envelope';
import {
  CURRENT_RULESET_ID,
  DEFAULT_DIFFICULTY_ID,
} from '../../src/engine/core/rules';
import {
  makeV06TelemetryRecords,
  sequenceV06TelemetryRecords,
  V06_STREAM_NAMES,
  type V06StreamName,
} from './user-data-fixtures';
import legacyV05TelemetryFixture from '../fixtures/telemetry/v0.5.0-alpha.1.json';
import { TELEMETRY_SCHEMA_VERSION } from '../../src/version';

type Row = Record<string, unknown>;

interface TestStatement {
  run(...params: unknown[]): void;
  all(...params: unknown[]): Row[];
  get(...params: unknown[]): Row | undefined;
}

interface TestDatabase extends TelemetryDatabase {
  prepare(sql: string): TestStatement;
  close(): void;
}

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3') as new (
  filename: string,
) => TestDatabase;

const TABLE_BY_STREAM = {
  cohortDailyStates: 'cohort_daily_states',
  userFlows: 'user_flows',
  dataPolicyOutcomes: 'data_policy_outcomes',
  corpusSliceStates: 'corpus_slice_states',
  syntheticSettlements: 'synthetic_settlements',
} as const satisfies Record<V06StreamName, string>;

const EXPECTED_COLUMNS: Record<V06StreamName, readonly string[]> = {
  cohortDailyStates: [
    'run_id',
    'seq',
    'day',
    'actor_id',
    'actor_kind',
    'cohort_id',
    'segment_id',
    'model_id',
    'subscription_plan_id',
    'users_before',
    'users_after',
    'active_today',
    'active_7d',
    'active_30d',
    'requested_tokens',
    'served_tokens',
    'relationship_before',
    'relationship_after',
    'retention_reasons',
    'loyalty_contributions',
    'record',
  ],
  userFlows: [
    'run_id',
    'seq',
    'day',
    'cohort_id',
    'segment_id',
    'actor_id',
    'model_id',
    'subscription_plan_id',
    'users_before',
    'acquired_users',
    'switched_in_users',
    'switched_out_users',
    'churned_users',
    'users_after',
    'record',
  ],
  dataPolicyOutcomes: [
    'run_id',
    'seq',
    'day',
    'actor_id',
    'actor_kind',
    'cohort_id',
    'segment_id',
    'model_id',
    'subscription_plan_id',
    'policy_id',
    'retention',
    'served_tokens',
    'eligible_tokens',
    'retained_tokens',
    'corpus_tokens_b',
    'consent_rate',
    'consent_quality',
    'requested_trust_delta',
    'applied_trust_delta',
    'requested_satisfaction_delta',
    'applied_satisfaction_delta',
    'record',
  ],
  corpusSliceStates: [
    'run_id',
    'seq',
    'day',
    'actor_id',
    'actor_kind',
    'source_id',
    'provenance',
    'domain',
    'selected',
    'tokens_b',
    'tokens_added_b',
    'quality',
    'freshness',
    'consent_quality',
    'total_tokens_b',
    'usable_tokens_b',
    'usable_quality',
    'collapse_risk',
    'reasons',
    'record',
  ],
  syntheticSettlements: [
    'run_id',
    'seq',
    'day',
    'actor_id',
    'actor_kind',
    'program_id',
    'generator_model_id',
    'requested_compute',
    'compute_consumed',
    'cash_requested',
    'cash_consumed',
    'base_output_tokens_b',
    'output_tokens_b',
    'output_quality',
    'curation_program_id',
    'curation_strength',
    'reasons',
    'record',
  ],
};

function makeCurrentPayload() {
  return {
    runId: 'run-v06-sqlite',
    startedAt: '2026-08-12T16:00:00.000Z',
    seed: 60_602,
    rulesetId: CURRENT_RULESET_ID,
    difficultyId: DEFAULT_DIFFICULTY_ID,
    eventMode: 'off' as const,
    guidanceFocusHistory: [],
    days: [
      {
        day: 9,
        cash: 24_000_000,
        revenueToday: 420_000,
        costToday: 350_000,
        netToday: 70_000,
        degradation: 0.04,
        gpusServing: 21,
        freeGpus: 14,
        reservedGpus: 15,
        rentedGpus: 3,
        hype: 48,
        trust: 52,
        marketShare: 0.11,
        tam: 1_000_000,
        shares: [],
        actorStats: [],
      },
    ],
    actions: [],
    events: [],
    reports: [],
    rivalDecisions: [],
    modelLabEvents: [],
    modelPerceptionUpdates: [],
    ...sequenceV06TelemetryRecords(makeV06TelemetryRecords()),
  };
}

function tableRows(db: TestDatabase, stream: V06StreamName): Row[] {
  return db
    .prepare(`SELECT * FROM ${TABLE_BY_STREAM[stream]} ORDER BY seq`)
    .all();
}

describe('schema-4 user and data SQLite ingest', () => {
  let db: TestDatabase;
  let store: ReturnType<typeof createTelemetryStore>;

  beforeEach(() => {
    db = new Database(':memory:');
    store = createTelemetryStore(db);
  });

  afterEach(() => {
    db.close();
  });

  it('creates one normalized table for every schema-4 stream', () => {
    for (const stream of V06_STREAM_NAMES) {
      const columns = db
        .prepare(`PRAGMA table_info(${TABLE_BY_STREAM[stream]})`)
        .all()
        .map((column) => column.name);
      expect(columns).toEqual(EXPECTED_COLUMNS[stream]);
    }
  });

  it('stores analyzable raw fields and the complete source records', () => {
    const payload = makeCurrentPayload();
    store.writeSession(createTelemetryEnvelope(payload) as never);

    const cohort = tableRows(db, 'cohortDailyStates')[0]!;
    expect(cohort).toMatchObject({
      day: 9,
      actor_id: 'player',
      cohort_id: 'cohort-enterprise-000001',
      segment_id: 'enterprise',
      active_today: 810,
      active_7d: 1_040,
      active_30d: 1_180,
      requested_tokens: 32.4,
      served_tokens: 32.4,
    });
    expect(JSON.parse(String(cohort.relationship_before))).toEqual({
      loyalty: 0.62,
      satisfaction: 0.7,
      switchingFriction: 0.58,
    });

    const flow = tableRows(db, 'userFlows')[0]!;
    expect(flow).toMatchObject({
      users_before: 1_180,
      acquired_users: 28,
      switched_in_users: 4,
      switched_out_users: 8,
      churned_users: 4,
      users_after: 1_200,
    });

    const policy = tableRows(db, 'dataPolicyOutcomes')[1]!;
    expect(policy).toMatchObject({
      retention: 'standard-retention',
      served_tokens: 114,
      retained_tokens: 91.2,
      corpus_tokens_b: 0.0912,
      consent_quality: 0.65,
      requested_trust_delta: -0.006,
      applied_trust_delta: -0.005,
      requested_satisfaction_delta: -0.004,
      applied_satisfaction_delta: -0.003,
    });

    const corpus = tableRows(db, 'corpusSliceStates')[1]!;
    expect(corpus).toMatchObject({
      provenance: 'user',
      domain: 'interaction',
      selected: 0,
      tokens_added_b: 0.0912,
      usable_quality: 0.63,
      collapse_risk: 0.34,
    });

    const synthetic = tableRows(db, 'syntheticSettlements')[1]!;
    expect(synthetic).toMatchObject({
      requested_compute: 20,
      compute_consumed: 18,
      cash_requested: 10_000,
      cash_consumed: 9_000,
      output_tokens_b: 0.31,
      output_quality: 0.72,
    });

    for (const stream of V06_STREAM_NAMES) {
      const rows = tableRows(db, stream);
      expect(rows).toHaveLength(2);
      expect(JSON.parse(String(rows[0]!.record))).toMatchObject({ seq: 0 });
    }
  });

  it('reconstructs current telemetry with rich schema-4 user/data records', () => {
    const payload = makeCurrentPayload();
    store.writeSession(createTelemetryEnvelope(payload) as never);

    const exported = store.readSession(payload.runId);

    expect(exported).toMatchObject({
      schemaVersion: TELEMETRY_SCHEMA_VERSION,
      runId: payload.runId,
      rulesetId: payload.rulesetId,
      difficultyId: payload.difficultyId,
      payload: {
        runId: payload.runId,
        startedAt: payload.startedAt,
        seed: payload.seed,
      },
    });
    expect(exported?.payload.days).toEqual(payload.days);
    for (const stream of V06_STREAM_NAMES) {
      expect(exported?.payload[stream], stream).toEqual(payload[stream]);
      expect(exported?.payload[stream][0], stream).not.toHaveProperty('values');
    }
    expect(exported?.payload).not.toHaveProperty('userDataEncoding');
    expect(exported?.payload).not.toHaveProperty('userDataDictionary');
  });

  it('restores the selected-only meaning of schema-4 rows written before the selection flag', () => {
    const payload = makeCurrentPayload();
    store.writeSession(createTelemetryEnvelope(payload) as never);
    db.prepare(
      "UPDATE corpus_slice_states SET record = json_remove(record, '$.selected') " +
        'WHERE run_id = ? AND seq = 0',
    ).run(payload.runId);

    const restored = store.readSession(payload.runId);

    expect(restored?.payload.corpusSliceStates?.[0]).toMatchObject({
      sourceId: 'publisherDeal',
      selected: true,
    });
  });

  it('replaces replayed sequence rows instead of duplicating them', () => {
    const first = makeCurrentPayload();
    store.writeSession(createTelemetryEnvelope(first) as never);
    store.writeSession(createTelemetryEnvelope(first) as never);

    for (const stream of V06_STREAM_NAMES) {
      expect(tableRows(db, stream)).toHaveLength(2);
    }

    const corrected = makeCurrentPayload();
    corrected.cohortDailyStates[0] = {
      ...corrected.cohortDailyStates[0],
      usersAfter: 1_199,
    };
    store.writeSession(createTelemetryEnvelope(corrected) as never);

    const rows = tableRows(db, 'cohortDailyStates');
    expect(rows).toHaveLength(2);
    expect(rows[0]!.users_after).toBe(1_199);
  });

  it('includes sparse stream days in the monotonic run high-water mark', () => {
    store.writeSession(createTelemetryEnvelope(makeCurrentPayload()) as never);

    const run = db
      .prepare('SELECT last_day FROM runs WHERE id = ?')
      .get('run-v06-sqlite')!;
    expect(run.last_day).toBe(10);
  });

  it('accepts schema 3 but creates no fabricated user or data rows', () => {
    const source = structuredClone(legacyV05TelemetryFixture);
    const snapshot = structuredClone(source);

    expect(() => store.writeSession(source as never)).not.toThrow();
    for (const stream of V06_STREAM_NAMES) {
      expect(tableRows(db, stream)).toEqual([]);
    }
    expect(
      db.prepare('SELECT * FROM model_lab_events WHERE run_id = ? ORDER BY seq')
        .all(source.runId),
    ).toHaveLength(1);
    expect(
      db.prepare('SELECT telemetry_schema_version FROM runs').get()!
        .telemetry_schema_version,
    ).toBe(3);
    expect(source).toEqual(snapshot);
  });
});

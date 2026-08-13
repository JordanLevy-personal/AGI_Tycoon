import { describe, expect, it } from 'vitest';
import {
  buildTelemetryDelta,
  createTelemetryCheckpoint,
  restoreTelemetryCursor,
  telemetryCheckpointExceedsSession,
  type TelemetryCohortDailyState,
  type TelemetryCorpusSliceState,
  type TelemetryCursor,
  type TelemetryDataPolicyOutcome,
  type TelemetrySessionInput,
  type TelemetrySyntheticSettlement,
  type TelemetryUserFlow,
} from '../../src/telemetry/payload';
import {
  createTelemetryEnvelope,
  decodeTelemetryEnvelope,
} from '../../src/telemetry/envelope';
import {
  CURRENT_RULESET_ID,
  DEFAULT_DIFFICULTY_ID,
} from '../../src/engine/core/rules';
import {
  makeV06TelemetryRecords,
  sequenceV06TelemetryRecords,
  V06_STREAM_NAMES,
  type V06StreamName,
  type V06TelemetryRecords,
} from './user-data-fixtures';
import legacyV05TelemetryFixture from '../fixtures/telemetry/v0.5.0-alpha.1.json';
import { TELEMETRY_SCHEMA_VERSION } from '../../src/version';

type V06Cursor = TelemetryCursor & Record<V06StreamName, number>;
type V06Session = TelemetrySessionInput & V06TelemetryRecords;

// This call pins the public schema-4 DTO exports at compile time. The runtime
// contract is pinned by the exact records below.
function acceptPublicV06Types(_records: readonly [
  TelemetryCohortDailyState,
  TelemetryUserFlow,
  TelemetryDataPolicyOutcome,
  TelemetryCorpusSliceState,
  TelemetrySyntheticSettlement,
]): void {}

const EMPTY_V06_CURSOR: V06Cursor = {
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

function makeSession(): V06Session {
  return {
    runId: 'run-v06-user-data',
    startedAt: '2026-08-12T16:00:00.000Z',
    seed: 60_602,
    rulesetId: CURRENT_RULESET_ID,
    difficultyId: DEFAULT_DIFFICULTY_ID,
    eventMode: 'off',
    guidanceFocusHistory: [],
    days: [],
    actions: [],
    events: [],
    reports: [],
    rivalDecisions: [],
    modelLabEvents: [],
    modelPerceptionUpdates: [],
    ...makeV06TelemetryRecords(),
  };
}

function recordsOf(value: unknown): V06TelemetryRecords {
  return value as V06TelemetryRecords;
}

function cursorOf(value: TelemetryCursor): V06Cursor {
  return value as V06Cursor;
}

describe('schema-4 user and data telemetry payload', () => {
  it('exports the five public DTO families', () => {
    const records = makeV06TelemetryRecords();
    acceptPublicV06Types([
      records.cohortDailyStates[0] as unknown as TelemetryCohortDailyState,
      records.userFlows[0] as unknown as TelemetryUserFlow,
      records.dataPolicyOutcomes[0] as unknown as TelemetryDataPolicyOutcome,
      records.corpusSliceStates[0] as unknown as TelemetryCorpusSliceState,
      records.syntheticSettlements[0] as unknown as TelemetrySyntheticSettlement,
    ]);
  });

  it('adds stable absolute sequences and deep-clones every schema-4 stream', () => {
    const session = makeSession();
    const source = structuredClone(session);
    const result = buildTelemetryDelta(session, EMPTY_V06_CURSOR);
    const payload = recordsOf(result.payload);
    const expected = sequenceV06TelemetryRecords(source);

    for (const stream of V06_STREAM_NAMES) {
      expect(payload[stream]).toEqual(expected[stream]);
      expect(payload[stream]).not.toBe(session[stream]);
      expect(payload[stream][0]).not.toBe(session[stream][0]);
    }
    expect(payload.corpusSliceStates.map((record) => record.selected)).toEqual([
      true,
      false,
    ]);
    expect(
      (payload.cohortDailyStates[0].relationshipBefore as object),
    ).not.toBe(session.cohortDailyStates[0].relationshipBefore);
    expect(result.cursor).toEqual({
      days: 0,
      actions: 0,
      events: 0,
      reports: 0,
      rivalDecisions: 0,
      modelLabEvents: 0,
      modelPerceptionUpdates: 0,
      cohortDailyStates: 2,
      userFlows: 2,
      dataPolicyOutcomes: 2,
      corpusSliceStates: 2,
      syntheticSettlements: 2,
    });
    expect(session).toEqual(source);
  });

  it('slices all streams from their independent absolute cursors', () => {
    const session = makeSession();
    const cursor: V06Cursor = {
      ...EMPTY_V06_CURSOR,
      cohortDailyStates: 1,
      userFlows: 1,
      dataPolicyOutcomes: 1,
      corpusSliceStates: 1,
      syntheticSettlements: 1,
    };
    const result = buildTelemetryDelta(session, cursor);
    const payload = recordsOf(result.payload);

    for (const stream of V06_STREAM_NAMES) {
      expect(payload[stream]).toEqual([
        { ...structuredClone(session[stream][1]), seq: 1 },
      ]);
    }
    expect(cursorOf(result.cursor)).toMatchObject({
      cohortDailyStates: 2,
      userFlows: 2,
      dataPolicyOutcomes: 2,
      corpusSliceStates: 2,
      syntheticSettlements: 2,
    });
  });

  it('clamps restored cursors and detects a remote user-data stream ahead', () => {
    const session = makeSession();
    const checkpointCursor: V06Cursor = {
      ...EMPTY_V06_CURSOR,
      cohortDailyStates: 9,
      userFlows: 8,
      dataPolicyOutcomes: 7,
      corpusSliceStates: 6,
      syntheticSettlements: 5,
    };
    const checkpoint = createTelemetryCheckpoint(
      session.runId,
      checkpointCursor,
      10,
    );

    expect(cursorOf(restoreTelemetryCursor(session, checkpoint))).toMatchObject({
      cohortDailyStates: 2,
      userFlows: 2,
      dataPolicyOutcomes: 2,
      corpusSliceStates: 2,
      syntheticSettlements: 2,
    });
    expect(
      telemetryCheckpointExceedsSession(session, {
        runId: session.runId,
        cursor: {
          ...EMPTY_V06_CURSOR,
          syntheticSettlements: 3,
        },
      }),
    ).toBe(true);
  });

  it('keeps absolute sequence numbers when a compact recovery tail reloads', () => {
    const source = makeSession();
    const recoveryBaseCursor: V06Cursor = {
      ...EMPTY_V06_CURSOR,
      actions: 7,
      modelLabEvents: 11,
      modelPerceptionUpdates: 13,
      cohortDailyStates: 17,
      userFlows: 19,
      dataPolicyOutcomes: 23,
      corpusSliceStates: 29,
      syntheticSettlements: 31,
    };
    const session: V06Session = {
      ...source,
      recoveryBaseCursor,
    };

    const result = buildTelemetryDelta(session, EMPTY_V06_CURSOR);
    const payload = recordsOf(result.payload);

    for (const stream of V06_STREAM_NAMES) {
      expect(payload[stream].map((record) => record.seq), stream).toEqual([
        recoveryBaseCursor[stream],
        recoveryBaseCursor[stream] + 1,
      ]);
    }
    expect(cursorOf(result.cursor)).toMatchObject({
      cohortDailyStates: 19,
      userFlows: 21,
      dataPolicyOutcomes: 25,
      corpusSliceStates: 31,
      syntheticSettlements: 33,
    });
  });

  it('keeps all five streams inside the versioned JSON export envelope', () => {
    const session = makeSession();
    const result = buildTelemetryDelta(session, EMPTY_V06_CURSOR);
    const exported = JSON.parse(
      JSON.stringify(createTelemetryEnvelope(result.payload)),
    ) as {
      schemaVersion: number;
      payload: V06TelemetryRecords;
    };

    expect(exported.schemaVersion).toBe(TELEMETRY_SCHEMA_VERSION);
    for (const stream of V06_STREAM_NAMES) {
      expect(exported.payload[stream]).toHaveLength(2);
      expect(Object.hasOwn(exported, stream)).toBe(false);
    }
  });
});

describe('schema-3 v0.5 telemetry compatibility', () => {
  it('decodes a sparse v0.5 envelope without inventing schema-4 records', () => {
    const source = structuredClone(legacyV05TelemetryFixture);
    const snapshot = structuredClone(source);

    const decoded = decodeTelemetryEnvelope(structuredClone(source));
    const legacyCursor: TelemetryCursor = {
      days: 0,
      actions: 0,
      events: 0,
      reports: 0,
      rivalDecisions: 0,
      modelLabEvents: 0,
      modelPerceptionUpdates: 0,
    };
    const delta = buildTelemetryDelta(
      decoded.payload as TelemetrySessionInput,
      legacyCursor,
    );
    const restored = restoreTelemetryCursor(decoded.payload as TelemetrySessionInput, {
      runId: source.runId,
      cursor: legacyCursor,
    });

    expect(decoded).toEqual(source);
    expect(source).toEqual(snapshot);
    for (const stream of V06_STREAM_NAMES) {
      expect(Object.hasOwn(decoded.payload, stream)).toBe(false);
      expect(Object.hasOwn(delta.payload, stream)).toBe(false);
      expect(Object.hasOwn(delta.cursor, stream)).toBe(false);
      expect(Object.hasOwn(restored, stream)).toBe(false);
    }
  });
});

import { describe, expect, it, vi } from 'vitest';
import {
  createTelemetryEnvelope,
  decodeTelemetryEnvelope,
} from '../../src/telemetry/envelope';
import {
  exportCompleteTelemetryEnvelope,
  mergeTelemetryExportEnvelopes,
} from '../../src/telemetry/export';
import type {
  TelemetryDeltaPayload,
  TelemetrySessionInput,
} from '../../src/telemetry/payload';
import {
  makeV06TelemetryRecords,
  sequenceV06TelemetryRecords,
  V06_STREAM_NAMES,
} from './user-data-fixtures';

function identity(runId: string) {
  return {
    runId,
    startedAt: '2026-08-12T19:00:00.000Z',
    seed: 60_612,
    rulesetId: 'v0.6.0',
    difficultyId: 'challenger' as const,
    eventMode: 'off' as const,
    guidanceFocusHistory: [],
  };
}

function basePayload(
  runId: string,
): TelemetryDeltaPayload {
  return {
    ...identity(runId),
    days: [],
    actions: [],
    events: [],
    reports: [],
    rivalDecisions: [],
    modelLabEvents: [],
    modelPerceptionUpdates: [],
    cohortDailyStates: [],
    userFlows: [],
    dataPolicyOutcomes: [],
    corpusSliceStates: [],
    syntheticSettlements: [],
  };
}

function schema4Envelope(payload: TelemetryDeltaPayload) {
  return {
    schemaVersion: 4,
    gameVersion: '0.6.0-alpha.1',
    runId: payload.runId,
    rulesetId: payload.rulesetId,
    difficultyId: payload.difficultyId,
    payload,
  };
}

describe('complete public telemetry export reconstruction', () => {
  it('merges acknowledged SQLite history and the unsynced local tail by stable keys', () => {
    const runId = 'complete-export-merge';
    const userData = sequenceV06TelemetryRecords(makeV06TelemetryRecords());
    const remote = basePayload(runId);
    remote.days.push({
      day: 1,
      cash: 25_000_000,
      revenueToday: 10,
      costToday: 5,
      netToday: 5,
      degradation: 0,
      gpusServing: 1,
      freeGpus: 9,
      reservedGpus: 0,
      rentedGpus: 0,
      hype: 50,
      trust: 50,
      marketShare: 0.1,
      tam: 1_000,
      shares: [],
      actorStats: [],
    });
    remote.actions.push({
      day: 1,
      seq: 0,
      actorId: 'player',
      origin: 'human',
      action: { type: 'setResearchBudget', dollarsPerQuarter: 10_000 },
      status: 'accepted',
      warnings: [],
    });
    remote.modelLabEvents!.push({
      seq: 0,
      kind: 'training-checkpoint',
      day: 1,
      actorId: 'player',
      actorKind: 'player',
      trainingRunId: 'run-1',
      runSequence: 1,
      checkpoint: {
        progress: 0.1,
        investedGpuDays: 10,
        loss: 4,
        projectedBenchmarks: {
          knowledge: 1,
          reasoning: 1,
          coding: 1,
          alignment: 1,
        },
      },
      projection: {
        p10: { knowledge: 1, reasoning: 1, coding: 1, alignment: 1 },
        p50: { knowledge: 2, reasoning: 2, coding: 2, alignment: 2 },
        p90: { knowledge: 3, reasoning: 3, coding: 3, alignment: 3 },
        confidence: 0.5,
      },
    });
    for (const stream of V06_STREAM_NAMES) {
      remote[stream] = [userData[stream][0]!] as never;
    }

    const local = basePayload(runId);
    local.days.push({ ...remote.days[0]!, day: 2, cash: 24_999_995 });
    local.actions.push({
      ...remote.actions[0]!,
      day: 2,
      seq: 1,
      action: { type: 'setResearchBudget', dollarsPerQuarter: 20_000 },
    });
    local.modelLabEvents!.push({
      ...remote.modelLabEvents![0]!,
      seq: 1,
      day: 2,
      checkpoint: {
        ...remote.modelLabEvents![0]!.checkpoint,
        progress: 0.25,
      },
    });
    for (const stream of V06_STREAM_NAMES) {
      local[stream] = [userData[stream][1]!] as never;
    }
    (local as TelemetrySessionInput).recoveryBaseCursor = {
      days: 1,
      actions: 1,
      events: 0,
      reports: 0,
      rivalDecisions: 0,
      modelLabEvents: 1,
      modelPerceptionUpdates: 0,
      cohortDailyStates: 1,
      userFlows: 1,
      dataPolicyOutcomes: 1,
      corpusSliceStates: 1,
      syntheticSettlements: 1,
    };

    const merged = mergeTelemetryExportEnvelopes(
      createTelemetryEnvelope(remote),
      createTelemetryEnvelope(local),
    );

    expect(merged.payload.days.map((row) => row.day)).toEqual([1, 2]);
    expect(merged.payload.actions.map((row) => row.seq)).toEqual([0, 1]);
    expect(merged.payload.modelLabEvents?.map((row) => row.seq)).toEqual([0, 1]);
    for (const stream of V06_STREAM_NAMES) {
      expect(merged.payload[stream]?.map((row) => row.seq), stream).toEqual([
        0,
        1,
      ]);
    }
    expect(Object.hasOwn(merged.payload, 'recoveryBaseCursor')).toBe(false);
    expect(Object.hasOwn(merged.payload, 'userDataEncoding')).toBe(false);
    expect(Object.hasOwn(merged.payload, 'userDataDictionary')).toBe(false);
  });

  it('fetches server history only for a compact recovery tail and returns rich DTO rows', async () => {
    const runId = 'complete-export-fetch';
    const records = sequenceV06TelemetryRecords(makeV06TelemetryRecords());
    const remote = basePayload(runId);
    const local = basePayload(runId);
    for (const stream of V06_STREAM_NAMES) {
      remote[stream] = [records[stream][0]!] as never;
      local[stream] = [records[stream][1]!] as never;
    }
    (local as TelemetrySessionInput).recoveryBaseCursor = {
      days: 0,
      actions: 0,
      events: 0,
      reports: 0,
      rivalDecisions: 0,
      modelLabEvents: 0,
      modelPerceptionUpdates: 0,
      cohortDailyStates: 1,
      userFlows: 1,
      dataPolicyOutcomes: 1,
      corpusSliceStates: 1,
      syntheticSettlements: 1,
    };
    const fetcher = vi.fn(async () =>
      new Response(JSON.stringify(createTelemetryEnvelope(remote)), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const exported = await exportCompleteTelemetryEnvelope(
      createTelemetryEnvelope(local),
      fetcher,
    );
    const rich = decodeTelemetryEnvelope<TelemetryDeltaPayload>(exported);

    expect(fetcher).toHaveBeenCalledWith(
      `/__telemetry?runId=${encodeURIComponent(runId)}`,
      expect.objectContaining({ method: 'GET' }),
    );
    for (const stream of V06_STREAM_NAMES) {
      expect(rich.payload[stream]?.map((row) => row.seq), stream).toEqual([0, 1]);
      expect(rich.payload[stream]?.[0], stream).not.toHaveProperty('values');
    }
  });

  it('keeps a schema-4 merged export sparse instead of inventing schema-5 streams', async () => {
    const runId = 'schema-4-sparse-export';
    const records = sequenceV06TelemetryRecords(makeV06TelemetryRecords());
    const remote = basePayload(runId);
    const local = basePayload(runId);
    remote.cohortDailyStates = [records.cohortDailyStates[0]!];
    local.cohortDailyStates = [records.cohortDailyStates[1]!];
    (local as TelemetrySessionInput).recoveryBaseCursor = {
      days: 0,
      actions: 0,
      events: 0,
      reports: 0,
      rivalDecisions: 0,
      modelLabEvents: 0,
      modelPerceptionUpdates: 0,
      cohortDailyStates: 1,
      userFlows: 0,
      dataPolicyOutcomes: 0,
      corpusSliceStates: 0,
      syntheticSettlements: 0,
    };
    const remoteEnvelope = schema4Envelope(remote);
    const localEnvelope = schema4Envelope(local);

    const merged = mergeTelemetryExportEnvelopes(
      remoteEnvelope,
      localEnvelope,
    );
    const fetcher = vi.fn(async () =>
      new Response(JSON.stringify(remoteEnvelope), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const exported = await exportCompleteTelemetryEnvelope(
      localEnvelope,
      fetcher,
    );

    for (const envelope of [merged, exported]) {
      expect(envelope.schemaVersion).toBe(4);
      expect(envelope.payload.cohortDailyStates?.map((row) => row.seq)).toEqual([
        0,
        1,
      ]);
      for (const stream of [
        'researchProgramDays',
        'researchEffectApplications',
        'talentDomainStates',
        'fundingEvents',
        'capitalSnapshots',
      ] as const) {
        expect(Object.hasOwn(envelope.payload, stream), stream).toBe(false);
      }
    }
  });

  it('uses the complete local session without a server and rejects an incomplete static fallback', async () => {
    const complete = createTelemetryEnvelope(basePayload('complete-local'));
    const fetcher = vi.fn(async () => new Response(undefined, { status: 404 }));

    await expect(exportCompleteTelemetryEnvelope(complete, fetcher)).resolves.toEqual(
      complete,
    );
    expect(fetcher).not.toHaveBeenCalled();

    const compact = basePayload('incomplete-static');
    (compact as TelemetrySessionInput).recoveryBaseCursor = {
      days: 1,
      actions: 0,
      events: 0,
      reports: 0,
      rivalDecisions: 0,
    };
    await expect(
      exportCompleteTelemetryEnvelope(createTelemetryEnvelope(compact), fetcher),
    ).rejects.toThrow(/complete telemetry export.*unavailable/i);

    const staticIndexFallback = vi.fn(async () =>
      new Response('<!doctype html><title>Static app</title>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      }),
    );
    await expect(
      exportCompleteTelemetryEnvelope(
        createTelemetryEnvelope(compact),
        staticIndexFallback,
      ),
    ).rejects.toThrow(/complete telemetry export.*unavailable/i);
  });

  it('rejects server history that does not cover the acknowledged cursor', () => {
    const remote = basePayload('incomplete-server-history');
    const local = basePayload('incomplete-server-history');
    (local as TelemetrySessionInput).recoveryBaseCursor = {
      days: 1,
      actions: 0,
      events: 0,
      reports: 0,
      rivalDecisions: 0,
    };

    expect(() =>
      mergeTelemetryExportEnvelopes(
        createTelemetryEnvelope(remote),
        createTelemetryEnvelope(local),
      ),
    ).toThrow(/does not cover.*recovery cursor/i);
  });
});

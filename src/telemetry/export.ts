import {
  decodeTelemetryEnvelope,
  type TelemetryEnvelope,
} from './envelope.js';
import type {
  GuidanceFocusChange,
  TelemetryCursor,
  TelemetryDeltaPayload,
} from './payload.js';

type RecoveryTelemetryPayload = TelemetryDeltaPayload & {
  recoveryBaseCursor?: TelemetryCursor;
  recoveryLatestDay?: number;
};

export type CompleteTelemetryEnvelope = TelemetryEnvelope<TelemetryDeltaPayload>;

export type TelemetryExportFetcher = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

const CURSOR_FIELDS = [
  'days',
  'actions',
  'events',
  'reports',
  'rivalDecisions',
  'modelLabEvents',
  'modelPerceptionUpdates',
  'cohortDailyStates',
  'userFlows',
  'dataPolicyOutcomes',
  'corpusSliceStates',
  'syntheticSettlements',
  'researchProgramDays',
  'researchEffectApplications',
  'talentDomainStates',
  'fundingEvents',
  'capitalSnapshots',
  'incumbentFinanceEvents',
  'incumbentFinanceSnapshots',
] as const satisfies readonly (keyof TelemetryCursor)[];

function hasAcknowledgedHistory(cursor?: TelemetryCursor): boolean {
  return (
    cursor !== undefined &&
    CURSOR_FIELDS.some((field) => (cursor[field] ?? 0) > 0)
  );
}

function publicEnvelope(
  input: unknown,
): TelemetryEnvelope<RecoveryTelemetryPayload> {
  const decoded = decodeTelemetryEnvelope<RecoveryTelemetryPayload>(input);
  const payload = {
    ...decoded.payload,
  } as RecoveryTelemetryPayload & Record<string, unknown>;
  delete payload.recoveryBaseCursor;
  delete payload.recoveryLatestDay;
  delete payload.userDataEncoding;
  delete payload.userDataDictionary;
  return {
    ...decoded,
    payload,
  };
}

function mergeByKey<T>(
  remote: readonly T[],
  local: readonly T[],
  key: (value: T) => string | number,
  compare: (left: T, right: T) => number,
): T[] {
  const merged = new Map<string | number, T>();
  for (const value of remote) merged.set(key(value), value);
  for (const value of local) merged.set(key(value), value);
  return [...merged.values()].sort(compare);
}

function mergeIndexedTail<T>(
  remote: readonly T[],
  local: readonly T[],
  localBase: number,
): T[] {
  const merged = new Map<number, T>();
  remote.forEach((value, index) => merged.set(index, value));
  local.forEach((value, index) => merged.set(localBase + index, value));
  return [...merged.entries()]
    .sort(([left], [right]) => left - right)
    .map(([, value]) => value);
}

function assertMatchingIdentity(
  remote: TelemetryEnvelope<RecoveryTelemetryPayload>,
  local: TelemetryEnvelope<RecoveryTelemetryPayload>,
): void {
  if (
    remote.runId !== local.runId ||
    remote.schemaVersion !== local.schemaVersion ||
    remote.gameVersion !== local.gameVersion ||
    remote.rulesetId !== local.rulesetId ||
    remote.difficultyId !== local.difficultyId ||
    remote.payload.startedAt !== local.payload.startedAt ||
    remote.payload.seed !== local.payload.seed ||
    remote.payload.eventMode !== local.payload.eventMode
  ) {
    throw new Error('Telemetry export history does not match the active run.');
  }
}

function assertRemoteCoversRecoveryBase(
  remote: RecoveryTelemetryPayload,
  base?: TelemetryCursor,
): void {
  if (!base) return;
  const lengths: Record<keyof TelemetryCursor, number> = {
    days: remote.days.length,
    actions: remote.actions.length,
    events: remote.events.length,
    reports: remote.reports.length,
    rivalDecisions: remote.rivalDecisions.length,
    modelLabEvents: remote.modelLabEvents?.length ?? 0,
    modelPerceptionUpdates: remote.modelPerceptionUpdates?.length ?? 0,
    cohortDailyStates: remote.cohortDailyStates?.length ?? 0,
    userFlows: remote.userFlows?.length ?? 0,
    dataPolicyOutcomes: remote.dataPolicyOutcomes?.length ?? 0,
    corpusSliceStates: remote.corpusSliceStates?.length ?? 0,
    syntheticSettlements: remote.syntheticSettlements?.length ?? 0,
    researchProgramDays: remote.researchProgramDays?.length ?? 0,
    researchEffectApplications:
      remote.researchEffectApplications?.length ?? 0,
    talentDomainStates: remote.talentDomainStates?.length ?? 0,
    fundingEvents: remote.fundingEvents?.length ?? 0,
    capitalSnapshots: remote.capitalSnapshots?.length ?? 0,
    incumbentFinanceEvents: remote.incumbentFinanceEvents?.length ?? 0,
    incumbentFinanceSnapshots: remote.incumbentFinanceSnapshots?.length ?? 0,
  };
  if (CURSOR_FIELDS.some((field) => lengths[field] < (base[field] ?? 0))) {
    throw new Error(
      'Telemetry export history does not cover the acknowledged recovery cursor.',
    );
  }
}

/**
 * Join the acknowledged SQLite history to the compact tab-local recovery tail.
 * The return value is always the rich public DTO contract, never normalized
 * transport rows or recovery metadata.
 */
export function mergeTelemetryExportEnvelopes(
  remoteInput: unknown,
  localInput: unknown,
): CompleteTelemetryEnvelope {
  const remote = decodeTelemetryEnvelope<RecoveryTelemetryPayload>(remoteInput);
  const local = decodeTelemetryEnvelope<RecoveryTelemetryPayload>(localInput);
  assertMatchingIdentity(remote, local);
  const base = local.payload.recoveryBaseCursor;
  assertRemoteCoversRecoveryBase(remote.payload, base);

  const payload: TelemetryDeltaPayload = {
    runId: local.payload.runId,
    startedAt: local.payload.startedAt,
    seed: local.payload.seed,
    rulesetId: local.payload.rulesetId,
    difficultyId: local.payload.difficultyId,
    eventMode: local.payload.eventMode,
    // Recovery snapshots retain this small identity history in full.
    guidanceFocusHistory: local.payload.guidanceFocusHistory.map(
      (change: GuidanceFocusChange) => ({ ...change }),
    ),
    days: mergeByKey(
      remote.payload.days,
      local.payload.days,
      (day) => day.day,
      (left, right) => left.day - right.day,
    ),
    actions: mergeByKey(
      remote.payload.actions,
      local.payload.actions,
      (action) => action.seq,
      (left, right) => left.seq - right.seq,
    ),
    events: mergeIndexedTail(
      remote.payload.events,
      local.payload.events,
      base?.events ?? remote.payload.events.length,
    ),
    reports: mergeByKey(
      remote.payload.reports,
      local.payload.reports,
      (report) => report.quarter,
      (left, right) => left.quarter - right.quarter,
    ),
    rivalDecisions: mergeByKey(
      remote.payload.rivalDecisions,
      local.payload.rivalDecisions,
      (decision) => `${decision.day}\u0000${decision.actorId}`,
      (left, right) =>
        left.day - right.day || left.actorId.localeCompare(right.actorId),
    ),
    modelLabEvents: mergeByKey(
      remote.payload.modelLabEvents ?? [],
      local.payload.modelLabEvents ?? [],
      (event) => event.seq,
      (left, right) => left.seq - right.seq,
    ),
    modelPerceptionUpdates: mergeByKey(
      remote.payload.modelPerceptionUpdates ?? [],
      local.payload.modelPerceptionUpdates ?? [],
      (update) => update.seq,
      (left, right) => left.seq - right.seq,
    ),
    cohortDailyStates: mergeByKey(
      remote.payload.cohortDailyStates ?? [],
      local.payload.cohortDailyStates ?? [],
      (record) => record.seq,
      (left, right) => left.seq - right.seq,
    ),
    userFlows: mergeByKey(
      remote.payload.userFlows ?? [],
      local.payload.userFlows ?? [],
      (record) => record.seq,
      (left, right) => left.seq - right.seq,
    ),
    dataPolicyOutcomes: mergeByKey(
      remote.payload.dataPolicyOutcomes ?? [],
      local.payload.dataPolicyOutcomes ?? [],
      (record) => record.seq,
      (left, right) => left.seq - right.seq,
    ),
    corpusSliceStates: mergeByKey(
      remote.payload.corpusSliceStates ?? [],
      local.payload.corpusSliceStates ?? [],
      (record) => record.seq,
      (left, right) => left.seq - right.seq,
    ),
    syntheticSettlements: mergeByKey(
      remote.payload.syntheticSettlements ?? [],
      local.payload.syntheticSettlements ?? [],
      (record) => record.seq,
      (left, right) => left.seq - right.seq,
    ),
    ...(local.schemaVersion >= 5
      ? {
          researchProgramDays: mergeByKey(
            remote.payload.researchProgramDays ?? [],
            local.payload.researchProgramDays ?? [],
            (record) => record.seq,
            (left, right) => left.seq - right.seq,
          ),
          researchEffectApplications: mergeByKey(
            remote.payload.researchEffectApplications ?? [],
            local.payload.researchEffectApplications ?? [],
            (record) => record.seq,
            (left, right) => left.seq - right.seq,
          ),
          talentDomainStates: mergeByKey(
            remote.payload.talentDomainStates ?? [],
            local.payload.talentDomainStates ?? [],
            (record) => record.seq,
            (left, right) => left.seq - right.seq,
          ),
          fundingEvents: mergeByKey(
            remote.payload.fundingEvents ?? [],
            local.payload.fundingEvents ?? [],
            (record) => record.seq,
            (left, right) => left.seq - right.seq,
          ),
          capitalSnapshots: mergeByKey(
            remote.payload.capitalSnapshots ?? [],
            local.payload.capitalSnapshots ?? [],
            (record) => record.seq,
            (left, right) => left.seq - right.seq,
          ),
          incumbentFinanceEvents: mergeByKey(
            remote.payload.incumbentFinanceEvents ?? [],
            local.payload.incumbentFinanceEvents ?? [],
            (record) => record.seq,
            (left, right) => left.seq - right.seq,
          ),
          incumbentFinanceSnapshots: mergeByKey(
            remote.payload.incumbentFinanceSnapshots ?? [],
            local.payload.incumbentFinanceSnapshots ?? [],
            (record) => record.seq,
            (left, right) => left.seq - right.seq,
          ),
        }
      : {}),
    ...(local.payload.ending !== undefined
      ? { ending: local.payload.ending }
      : remote.payload.ending !== undefined
        ? { ending: remote.payload.ending }
        : {}),
    ...(local.payload.terminalState !== undefined
      ? { terminalState: local.payload.terminalState }
      : remote.payload.terminalState !== undefined
        ? { terminalState: remote.payload.terminalState }
        : {}),
  };

  return {
    schemaVersion: local.schemaVersion,
    gameVersion: local.gameVersion,
    runId: local.runId,
    rulesetId: local.rulesetId,
    difficultyId: local.difficultyId,
    payload,
  };
}

/** Load acknowledged history only when the local recovery copy is a tail. */
export async function exportCompleteTelemetryEnvelope(
  localInput: unknown,
  fetcher: TelemetryExportFetcher = fetch,
): Promise<CompleteTelemetryEnvelope> {
  const local = decodeTelemetryEnvelope<RecoveryTelemetryPayload>(localInput);
  if (!hasAcknowledgedHistory(local.payload.recoveryBaseCursor)) {
    return publicEnvelope(local) as CompleteTelemetryEnvelope;
  }

  let response: Response;
  try {
    response = await fetcher(
      `/__telemetry?runId=${encodeURIComponent(local.runId)}`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
    );
  } catch {
    throw new Error(
      'Complete telemetry export is unavailable because acknowledged server history could not be loaded.',
    );
  }
  if (!response.ok) {
    throw new Error(
      'Complete telemetry export is unavailable because acknowledged server history could not be loaded.',
    );
  }
  try {
    return mergeTelemetryExportEnvelopes(await response.json(), local);
  } catch {
    throw new Error(
      'Complete telemetry export is unavailable because acknowledged server history could not be loaded.',
    );
  }
}

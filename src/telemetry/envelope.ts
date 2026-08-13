import {
  GAME_VERSION,
  TELEMETRY_SCHEMA_VERSION,
} from '../version.js';
import {
  DEFAULT_DIFFICULTY_ID,
  DIFFICULTY_PRESETS,
  LEGACY_V031_RULESET_ID,
  type DifficultyId,
} from '../engine/core/rules.js';
import {
  decodeNormalizedUserDataTelemetry,
  isNormalizedUserDataTelemetry,
} from './userDataNormalization.js';

export const LEGACY_TELEMETRY_GAME_VERSION = 'legacy-unversioned';

export interface TelemetryPayloadIdentity {
  readonly runId: string;
  readonly rulesetId?: string;
  readonly difficultyId?: DifficultyId;
}

export interface CurrentTelemetryPayloadIdentity
  extends TelemetryPayloadIdentity {
  readonly rulesetId: string;
  readonly difficultyId: DifficultyId;
}

export interface TelemetryEnvelope<T extends TelemetryPayloadIdentity> {
  readonly schemaVersion: number;
  readonly gameVersion: string;
  readonly runId: string;
  readonly rulesetId?: string;
  readonly difficultyId?: DifficultyId;
  readonly payload: T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function hasRunId(value: unknown): value is TelemetryPayloadIdentity {
  return isRecord(value) && typeof value.runId === 'string';
}

/** Create the public transport/export boundary around an internal flat delta. */
export function createTelemetryEnvelope<T extends CurrentTelemetryPayloadIdentity>(
  payload: T,
): TelemetryEnvelope<T> {
  if (
    typeof payload.rulesetId !== 'string' ||
    payload.rulesetId.length === 0 ||
    !Object.hasOwn(DIFFICULTY_PRESETS, payload.difficultyId)
  ) {
    throw new Error(
      `Telemetry schema ${TELEMETRY_SCHEMA_VERSION} payload is missing ` +
        'ruleset or difficulty identity.',
    );
  }
  return {
    schemaVersion: TELEMETRY_SCHEMA_VERSION,
    gameVersion: GAME_VERSION,
    runId: payload.runId,
    rulesetId: payload.rulesetId,
    difficultyId: payload.difficultyId,
    payload,
  };
}

function decodeIdentifiedEnvelope<T extends TelemetryPayloadIdentity>(
  input: Record<string, unknown>,
  schemaVersion: number,
): TelemetryEnvelope<T> {
  if (
    typeof input.gameVersion !== 'string' ||
    typeof input.runId !== 'string' ||
    !hasRunId(input.payload)
  ) {
    throw new Error('Telemetry envelope is missing version or run identity.');
  }
  if (input.runId !== input.payload.runId) {
    throw new Error('Telemetry envelope runId does not match its payload.');
  }
  if (
    typeof input.rulesetId !== 'string' ||
    input.rulesetId.length === 0 ||
    typeof input.difficultyId !== 'string' ||
    !Object.hasOwn(DIFFICULTY_PRESETS, input.difficultyId) ||
    typeof input.payload.rulesetId !== 'string' ||
    input.payload.rulesetId.length === 0 ||
    typeof input.payload.difficultyId !== 'string' ||
    !Object.hasOwn(DIFFICULTY_PRESETS, input.payload.difficultyId)
  ) {
    throw new Error(
      `Telemetry schema ${schemaVersion} envelope and payload require ` +
        'ruleset and difficulty identity.',
    );
  }
  const payloadRuleset = input.payload.rulesetId;
  const payloadDifficulty = input.payload.difficultyId as DifficultyId;
  if (
    input.rulesetId !== payloadRuleset ||
    input.difficultyId !== payloadDifficulty
  ) {
    throw new Error(
      'Telemetry envelope ruleset or difficulty does not match its payload.',
    );
  }
  return {
    ...(input as unknown as TelemetryEnvelope<T>),
    schemaVersion,
    rulesetId: input.rulesetId,
    difficultyId: input.difficultyId as DifficultyId,
    payload: input.payload as T,
  };
}

/**
 * Decode current envelopes and every public legacy boundary. The decoder does
 * not mutate its input. Older schemas remain sparse: decoding never invents
 * streams that did not exist in the source contract.
 */
function decodeTelemetryEnvelopeRaw<T extends TelemetryPayloadIdentity>(
  input: unknown,
): TelemetryEnvelope<T> {
  if (!isRecord(input)) {
    throw new Error('Telemetry payload must be an object.');
  }

  if (!('schemaVersion' in input)) {
    if (!hasRunId(input)) {
      throw new Error('Legacy telemetry payload is missing runId.');
    }
    return {
      schemaVersion: 0,
      gameVersion: LEGACY_TELEMETRY_GAME_VERSION,
      runId: input.runId,
      payload: input as T,
    };
  }

  if (input.schemaVersion === 1) {
    if (
      typeof input.gameVersion !== 'string' ||
      typeof input.runId !== 'string' ||
      !hasRunId(input.payload) ||
      input.runId !== input.payload.runId
    ) {
      throw new Error('Telemetry schema 1 envelope is missing version or run identity.');
    }
    const payload = {
      ...input.payload,
      rulesetId: LEGACY_V031_RULESET_ID,
      difficultyId: DEFAULT_DIFFICULTY_ID,
    } as unknown as T;
    return {
      schemaVersion: 1,
      gameVersion: input.gameVersion,
      runId: input.runId,
      rulesetId: LEGACY_V031_RULESET_ID,
      difficultyId: DEFAULT_DIFFICULTY_ID,
      payload,
    };
  }

  if (
    input.schemaVersion === 2 ||
    input.schemaVersion === 3 ||
    input.schemaVersion === 4
  ) {
    return decodeIdentifiedEnvelope<T>(input, input.schemaVersion);
  }

  if (input.schemaVersion !== TELEMETRY_SCHEMA_VERSION) {
    throw new Error(`Unsupported telemetry schema: ${String(input.schemaVersion)}.`);
  }
  return decodeIdentifiedEnvelope<T>(input, TELEMETRY_SCHEMA_VERSION);
}

/**
 * Decode the envelope boundary but retain normalized schema-4 rows. The UI
 * recovery journal uses this form so a reload does not expand repeated labels
 * and reason objects back into a large in-memory graph.
 */
export function decodeTelemetryEnvelopePreservingNormalizedUserData<
  T extends TelemetryPayloadIdentity,
>(input: unknown): TelemetryEnvelope<T> {
  return decodeTelemetryEnvelopeRaw<T>(input);
}

/**
 * Decode current envelopes and reconstruct the exact public schema-4 DTOs.
 * SQLite ingest and analysis callers therefore keep the established record
 * contract even when the JSON wire uses lossless normalized rows.
 */
export function decodeTelemetryEnvelope<T extends TelemetryPayloadIdentity>(
  input: unknown,
): TelemetryEnvelope<T> {
  const decoded = decodeTelemetryEnvelopeRaw<T>(input);
  if (!isNormalizedUserDataTelemetry(decoded.payload)) return decoded;

  const rich = decodeNormalizedUserDataTelemetry(decoded.payload);
  const payload: Record<string, unknown> = {
    ...(decoded.payload as unknown as Record<string, unknown>),
    ...rich,
  };
  delete payload.userDataEncoding;
  delete payload.userDataDictionary;
  return {
    ...decoded,
    payload: payload as unknown as T,
  };
}

import {
  GAME_VERSION,
  TELEMETRY_SCHEMA_VERSION,
} from '../version.js';

export const LEGACY_TELEMETRY_GAME_VERSION = 'legacy-unversioned';

export interface TelemetryPayloadIdentity {
  readonly runId: string;
}

export interface TelemetryEnvelope<T extends TelemetryPayloadIdentity> {
  readonly schemaVersion: number;
  readonly gameVersion: string;
  readonly runId: string;
  readonly payload: T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function hasRunId(value: unknown): value is TelemetryPayloadIdentity {
  return isRecord(value) && typeof value.runId === 'string';
}

/** Create the public transport/export boundary around an internal flat delta. */
export function createTelemetryEnvelope<T extends TelemetryPayloadIdentity>(
  payload: T,
): TelemetryEnvelope<T> {
  return {
    schemaVersion: TELEMETRY_SCHEMA_VERSION,
    gameVersion: GAME_VERSION,
    runId: payload.runId,
    payload,
  };
}

/**
 * Decode current envelopes and the flat payloads written before v0.3.1.
 * The decoder does not mutate either form. Future schemas fail explicitly.
 */
export function decodeTelemetryEnvelope<T extends TelemetryPayloadIdentity>(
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

  if (input.schemaVersion !== TELEMETRY_SCHEMA_VERSION) {
    throw new Error(`Unsupported telemetry schema: ${String(input.schemaVersion)}.`);
  }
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

  return input as unknown as TelemetryEnvelope<T>;
}

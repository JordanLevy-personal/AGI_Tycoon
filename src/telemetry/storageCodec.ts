import {
  gunzipSync,
  gzipSync,
  strFromU8,
  strToU8,
} from 'fflate';

const COMPRESSED_TELEMETRY_PREFIX = 'agi-telemetry-gzip-v1:';

/** Compress the tab-local recovery copy without changing public telemetry. */
export function encodeTelemetryStorage(value: unknown): string {
  const json = JSON.stringify(value);
  const compressed = gzipSync(strToU8(json), { level: 6 });
  return `${COMPRESSED_TELEMETRY_PREFIX}${btoa(
    strFromU8(compressed, true),
  )}`;
}

/** Decode compressed recovery data and the plain JSON used by older builds. */
export function decodeTelemetryStorage(raw: string): unknown {
  if (!raw.startsWith(COMPRESSED_TELEMETRY_PREFIX)) {
    return JSON.parse(raw) as unknown;
  }

  try {
    const encoded = raw.slice(COMPRESSED_TELEMETRY_PREFIX.length);
    const compressed = strToU8(atob(encoded), true);
    return JSON.parse(strFromU8(gunzipSync(compressed))) as unknown;
  } catch (cause) {
    throw new Error('Compressed telemetry session could not be decoded.', {
      cause,
    });
  }
}

import {
  gunzipSync,
  gzipSync,
  strFromU8,
  strToU8,
} from 'fflate';

const COMPRESSED_SAVE_PREFIX = 'agi-save-gzip-v1:';

/**
 * Compact a serialized save for duplicate recovery slots. The primary save
 * remains plain JSON, while autosaves avoid multiplying the same large state
 * envelope several times inside localStorage.
 */
export function encodeSaveStorage(serialized: string): string {
  const compressed = gzipSync(strToU8(serialized), { level: 3 });
  const encoded = `${COMPRESSED_SAVE_PREFIX}${btoa(
    strFromU8(compressed, true),
  )}`;
  return encoded.length < serialized.length ? encoded : serialized;
}

/** Decode new compact recovery slots and every legacy plain-JSON save. */
export function decodeSaveStorage(raw: string): unknown {
  if (!raw.startsWith(COMPRESSED_SAVE_PREFIX)) {
    return JSON.parse(raw) as unknown;
  }

  try {
    const encoded = raw.slice(COMPRESSED_SAVE_PREFIX.length);
    const compressed = strToU8(atob(encoded), true);
    return JSON.parse(strFromU8(gunzipSync(compressed))) as unknown;
  } catch (cause) {
    throw new Error('Compressed save could not be decoded.', { cause });
  }
}

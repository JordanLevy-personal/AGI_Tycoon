import { describe, expect, it } from 'vitest';
import {
  decodeSaveStorage,
  encodeSaveStorage,
} from '../../src/persistence/saveStorageCodec';

describe('save storage codec', () => {
  it('loads the plain JSON format written by every prior release', () => {
    const legacy = {
      schemaVersion: 4,
      gameVersion: '0.6.0-alpha.1',
      presentation: { notice: 'legacy save' },
    };

    expect(decodeSaveStorage(JSON.stringify(legacy))).toEqual(legacy);
  });

  it('round-trips a compact save without changing its decoded payload', () => {
    const envelope = {
      schemaVersion: 5,
      gameVersion: '0.7.0-alpha.1',
      presentation: {
        dailySeries: Array.from({ length: 180 }, (_, day) => ({
          day,
          actor: 'player',
          status: 'serving',
        })),
      },
    };
    const plain = JSON.stringify(envelope);
    const encoded = encodeSaveStorage(plain);

    expect(new TextEncoder().encode(encoded).byteLength).toBeLessThan(
      new TextEncoder().encode(plain).byteLength / 5,
    );
    expect(decodeSaveStorage(encoded)).toEqual(envelope);
  });

  it('rejects a damaged compact save with a stable load error', () => {
    expect(() => decodeSaveStorage('agi-save-gzip-v1:not-base64')).toThrow(
      'Compressed save could not be decoded.',
    );
  });
});

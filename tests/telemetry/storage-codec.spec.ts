import { describe, expect, it } from 'vitest';
import {
  decodeTelemetryStorage,
  encodeTelemetryStorage,
} from '../../src/telemetry/storageCodec';

describe('telemetry session-storage codec', () => {
  it('losslessly compresses a detached Unicode snapshot', () => {
    const source = {
      runId: 'codec-run',
      label: 'Frontier → 模型',
      days: Array.from({ length: 200 }, (_, day) => ({
        day: day + 1,
        actorStats: Array.from({ length: 5 }, (_, actor) => ({
          actorId: `actor-${actor}`,
          revenueToday: day * actor,
          costToday: day + actor,
        })),
      })),
    };
    const before = structuredClone(source);

    const encoded = encodeTelemetryStorage(source);
    const decoded = decodeTelemetryStorage(encoded);

    expect(decoded).toEqual(source);
    expect(source).toEqual(before);
    expect(encoded).toMatch(/^agi-telemetry-gzip-v1:/);
    expect(new TextEncoder().encode(encoded).byteLength).toBeLessThan(
      new TextEncoder().encode(JSON.stringify(source)).byteLength / 2,
    );
  });

  it('keeps plain JSON readable for sessions written before compression', () => {
    const legacy = { runId: 'plain-json', payload: { days: [] } };

    expect(decodeTelemetryStorage(JSON.stringify(legacy))).toEqual(legacy);
  });

  it('rejects a corrupt compressed value instead of inventing a session', () => {
    expect(() =>
      decodeTelemetryStorage('agi-telemetry-gzip-v1:not-base64!'),
    ).toThrow(/telemetry.*compressed|compressed.*telemetry/i);
  });
});

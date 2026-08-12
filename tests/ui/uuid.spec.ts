import { describe, expect, it } from 'vitest';
import { randomRunId, _fallbackUuid } from '../../src/ui/uuid';

const V4_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('randomRunId', () => {
  it('produces a v4-shaped id', () => {
    expect(randomRunId()).toMatch(V4_SHAPE);
  });

  it('produces unique ids', () => {
    const ids = new Set(Array.from({ length: 100 }, () => randomRunId()));
    expect(ids.size).toBe(100);
  });
});

describe('_fallbackUuid (insecure contexts: phone over LAN http)', () => {
  it('matches the v4 shape without touching crypto.randomUUID', () => {
    expect(_fallbackUuid()).toMatch(V4_SHAPE);
  });

  it('is unique across draws', () => {
    const ids = new Set(Array.from({ length: 100 }, () => _fallbackUuid()));
    expect(ids.size).toBe(100);
  });
});

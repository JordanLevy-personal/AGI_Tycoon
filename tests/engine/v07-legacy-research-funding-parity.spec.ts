import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runDay } from '../../src/engine/simulation';
import type { GameState } from '../../src/engine/types';
import {
  canonicalStateHash,
  createSaveEnvelope,
  migrateSave,
} from '../../src/persistence/saveEnvelope';

const FIXTURE_URL = new URL(
  '../fixtures/saves/v0.6.0-alpha.1.json',
  import.meta.url,
);

const FIXTURE_SHA256 =
  '847e104d59685b1c52732d0c08e55595570a5e734fc0185cd508c121a5ef883f';
const CHECKPOINT_HASH = 'fnv1a64:b79c6bf6bcb636aa';
const CONTINUATION_HASH = 'fnv1a64:1af5d36a73dd0186';

function fixtureBytes(): Buffer {
  return readFileSync(FIXTURE_URL);
}

function removeField(record: object, key: string): void {
  delete (record as Record<string, unknown>)[key];
}

/**
 * Schema 5 adds inert portfolio, talent, and capital records to a migrated
 * v0.6 state. Remove only those known additions before hashing so this golden
 * freezes the tagged v0.6 mechanics instead of forbidding the migration shape.
 */
function legacyStateHash(state: Readonly<GameState>): string {
  const projected = structuredClone(state);
  removeField(projected.research, 'portfolio');
  removeField(projected.company, 'talent');
  removeField(projected.company, 'capital');
  for (const rival of projected.rivals) {
    removeField(rival.research, 'portfolio');
    removeField(rival.company, 'talent');
    removeField(rival.company, 'capital');
  }
  return canonicalStateHash(projected);
}

function advance(state: GameState, days: number): GameState {
  let next = state;
  for (let index = 0; index < days; index += 1) {
    next = runDay(next, []).state;
  }
  return next;
}

describe('v0.7 legacy research and funding boundary', () => {
  it('keeps the tagged schema-4 checkpoint byte-exact and immutable', () => {
    const bytes = fixtureBytes();
    const source = JSON.parse(bytes.toString('utf8')) as unknown;
    const before = structuredClone(source);

    expect(createHash('sha256').update(bytes).digest('hex')).toBe(
      FIXTURE_SHA256,
    );
    expect(source).toMatchObject({
      schemaVersion: 4,
      gameVersion: '0.6.0-alpha.1',
      state: { rulesetId: 'v0.6.0', difficultyId: 'challenger' },
    });

    const migrated = migrateSave(source);

    expect(source).toEqual(before);
    expect(migrated.state.rulesetId).toBe('v0.6.0');
    expect(legacyStateHash(migrated.state)).toBe(CHECKPOINT_HASH);
    expect(migrated.state.research).toMatchObject({
      focusNodeId: 'quantization',
      budgetPerQuarter: 1_080_000,
      progress: { quantization: 30 },
      unlocked: [],
    });
    expect(migrated.state.company.ownershipFraction).toBe(0.85);
    expect(migrated.state.lastRoundValuation).toBe(40_000_000);
    expect(migrated.state.pendingOffer).toBeUndefined();
  });

  it('continues research and funding exactly across a save/reload checkpoint', () => {
    const source = JSON.parse(fixtureBytes().toString('utf8')) as unknown;
    const migrated = migrateSave(source);

    const uninterrupted = advance(migrated.state, 30);
    const checkpoint = advance(migrated.state, 15);
    const envelope = createSaveEnvelope(
      checkpoint,
      migrated.presentation,
      '2026-08-12T23:59:00.000Z',
    );
    const restored = migrateSave(JSON.parse(JSON.stringify(envelope))).state;
    const resumed = advance(restored, 15);

    expect(legacyStateHash(uninterrupted)).toBe(CONTINUATION_HASH);
    expect(legacyStateHash(resumed)).toBe(CONTINUATION_HASH);
    expect(resumed.research).toEqual(uninterrupted.research);
    expect(resumed.company.ownershipFraction).toBe(0.85);
    expect(resumed.lastRoundValuation).toBe(40_000_000);
    expect(resumed.pendingOffer).toBeUndefined();
    expect(resumed.research).toMatchObject({
      budgetPerQuarter: 1_080_000,
      progress: { quantization: 50 },
      unlocked: ['quantization'],
      multipliers: { inferenceThroughput: 1.35 },
    });
    expect(resumed.accrual.contributions.cash).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: 'funding', amount: 6_000_000 }),
        expect.objectContaining({ source: 'research', amount: -600_000 }),
      ]),
    );
    expect(
      resumed.accrual.headlines.some((headline) =>
        headline.startsWith('Quantization research complete:'),
      ),
    ).toBe(true);
  });
});

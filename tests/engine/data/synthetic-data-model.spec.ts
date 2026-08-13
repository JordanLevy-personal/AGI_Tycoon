import { describe, expect, it } from 'vitest';
import {
  createSyntheticDataModel,
  type SyntheticDataOutcome,
} from '../../../src/engine/data/SyntheticDataModel';
import {
  deepFreeze,
  expectDeepFrozen,
  syntheticDataInput,
} from './fixtures';

function settled(
  overrides: Parameters<typeof syntheticDataInput>[0] = {},
): SyntheticDataOutcome {
  return createSyntheticDataModel().settle(syntheticDataInput(overrides));
}

function reconciledOutput(outcome: SyntheticDataOutcome): number {
  return outcome.reasons.reduce(
    (tokensB, reason) => tokensB * reason.appliedFactor,
    outcome.baseOutputTokensB,
  );
}

describe('v0.6 SyntheticDataModel contract', () => {
  it('settles only actual delivered compute and affordable cash', () => {
    const outcome = settled();

    expect(outcome.requestedCompute).toBe(120);
    expect(outcome.computeConsumed).toBe(80);
    expect(outcome.cashRequested).toBe(48_000);
    expect(outcome.cashConsumed).toBe(32_000);
    expect(outcome.cashConsumed).toBeLessThanOrEqual(60_000);
    expect(outcome.outputTokensB).toBeGreaterThan(0);
    expect(outcome.outputTokensB).toBe(reconciledOutput(outcome));
    expect(outcome.reasons.map((reason) => reason.code)).toEqual([
      'generator-quality',
      'curation-strength',
    ]);
  });

  it('returns zero output for an absent or unavailable generator and for zero delivered compute', () => {
    const cases = [
      settled({ generator: undefined }),
      settled({
        generator: {
          modelId: 'player-frontier',
          available: false,
          quality: 1.35,
        },
      }),
      settled({ deliveredCompute: 0 }),
    ];

    for (const outcome of cases) {
      expect(outcome.computeConsumed).toBe(0);
      expect(outcome.cashConsumed).toBe(0);
      expect(outcome.baseOutputTokensB).toBe(0);
      expect(outcome.outputTokensB).toBe(0);
    }
  });

  it('caps settlement by the program request, delivered compute, and cash on hand', () => {
    const deliveredBound = settled({ deliveredCompute: 20 });
    const requestBound = settled({ deliveredCompute: 1_000 });
    const cashBound = settled({ availableCash: 4_000 });

    expect(deliveredBound.computeConsumed).toBe(20);
    expect(requestBound.computeConsumed).toBe(120);
    expect(cashBound.computeConsumed).toBe(10);
    expect(cashBound.cashConsumed).toBe(4_000);
    expect(deliveredBound.outputTokensB).toBeLessThan(requestBound.outputTokensB);
    expect(cashBound.outputTokensB).toBeLessThan(deliveredBound.outputTokensB);
  });

  it('makes a strong, curated generator more productive than a weak uncurated generator', () => {
    const strong = settled();
    const weak = settled({
      generator: {
        modelId: 'player-frontier',
        available: true,
        quality: 0.25,
      },
      curationStrength: 0,
    });

    expect(strong.computeConsumed).toBe(weak.computeConsumed);
    expect(strong.cashConsumed).toBe(weak.cashConsumed);
    expect(strong.outputTokensB).toBeGreaterThan(weak.outputTokensB);
    expect(strong.outputQuality).toBeGreaterThan(weak.outputQuality);
  });

  it('uses the same law for player and rival programs', () => {
    const player = settled();
    const rival = settled({
      actorId: 'frontiermax',
      program: {
        ...syntheticDataInput().program,
        id: 'frontiermax-synthetic-1',
      },
    });

    expect({
      ...rival,
      actorId: 'player',
      programId: 'player-synthetic-1',
    }).toEqual(player);
  });

  it('returns canonical, finite, detached, deeply immutable outcomes without mutating input', () => {
    const input = deepFreeze(syntheticDataInput());
    const before = structuredClone(input);
    const outcome = createSyntheticDataModel().settle(input);
    const hostile = settled({
      deliveredCompute: Number.POSITIVE_INFINITY,
      availableCash: Number.NaN,
      curationStrength: -1,
      generator: {
        modelId: 'player-frontier',
        available: true,
        quality: Number.POSITIVE_INFINITY,
      },
    });

    expect(input).toEqual(before);
    expect(outcome.reasons).not.toBe(input.program);
    expectDeepFrozen(outcome);
    expect(Object.isFrozen(createSyntheticDataModel())).toBe(true);
    for (const value of [
      hostile.requestedCompute,
      hostile.computeConsumed,
      hostile.cashRequested,
      hostile.cashConsumed,
      hostile.baseOutputTokensB,
      hostile.outputTokensB,
      hostile.outputQuality,
    ]) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
    }
  });
});

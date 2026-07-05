import { describe, expect, it } from 'vitest';
import {
  capabilityFromCompute,
  posttrainCapability,
  posttrainCeiling,
} from '../../src/engine/_scaling';
import { BASE_POST_TRAIN_HEADROOM, SCALING_K } from '../../src/engine/constants';

// The scaling law is the game's core math and the player-facing skill test:
// capability = SCALING_K * log10(effective compute), where effective compute
// is investedCompute × algoEfficiency (A) × dataQuality (D).

describe('capabilityFromCompute', () => {
  it('returns 0 capability for 0 invested compute', () => {
    expect(capabilityFromCompute(0, 1, 1)).toBe(0);
  });

  it('adds exactly SCALING_K capability per 10x of compute, at any magnitude', () => {
    const at100 = capabilityFromCompute(100, 1, 1);
    const at1k = capabilityFromCompute(1_000, 1, 1);
    const at10k = capabilityFromCompute(10_000, 1, 1);
    expect(at1k - at100).toBeCloseTo(SCALING_K, 6);
    expect(at10k - at1k).toBeCloseTo(SCALING_K, 6);
  });

  it('treats algorithmic efficiency as a compute multiplier', () => {
    expect(capabilityFromCompute(500, 2, 1)).toBeCloseTo(capabilityFromCompute(1_000, 1, 1), 6);
  });

  it('treats data quality as a compute multiplier', () => {
    expect(capabilityFromCompute(500, 1, 2)).toBeCloseTo(capabilityFromCompute(1_000, 1, 1), 6);
  });

  it('never returns negative capability for sub-unit effective compute', () => {
    expect(capabilityFromCompute(0.05, 1, 1)).toBeGreaterThanOrEqual(0);
  });
});

describe('post-training', () => {
  const base = 60;

  it('ceiling sits headroom above base capability', () => {
    expect(posttrainCeiling(base, BASE_POST_TRAIN_HEADROOM)).toBeCloseTo(
      base * (1 + BASE_POST_TRAIN_HEADROOM),
      6,
    );
  });

  it('never exceeds the ceiling no matter how much compute is invested', () => {
    const ceiling = posttrainCeiling(base, BASE_POST_TRAIN_HEADROOM);
    expect(posttrainCapability(base, BASE_POST_TRAIN_HEADROOM, 1e9)).toBeLessThanOrEqual(ceiling);
  });

  it('is monotonically non-decreasing in invested compute', () => {
    let prev = base;
    for (const invested of [0, 100, 500, 2_000, 10_000, 100_000]) {
      const cap = posttrainCapability(base, BASE_POST_TRAIN_HEADROOM, invested);
      expect(cap).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = cap;
    }
  });

  it('has diminishing returns: the first tranche of compute buys more than the second', () => {
    const gainFirst =
      posttrainCapability(base, BASE_POST_TRAIN_HEADROOM, 200) - base;
    const gainSecond =
      posttrainCapability(base, BASE_POST_TRAIN_HEADROOM, 400) -
      posttrainCapability(base, BASE_POST_TRAIN_HEADROOM, 200);
    expect(gainFirst).toBeGreaterThan(gainSecond);
    expect(gainSecond).toBeGreaterThan(0);
  });

  it('a smarter base raises the ceiling: pre-train quality buys post-train headroom', () => {
    expect(posttrainCeiling(80, BASE_POST_TRAIN_HEADROOM)).toBeGreaterThan(
      posttrainCeiling(60, BASE_POST_TRAIN_HEADROOM),
    );
  });
});

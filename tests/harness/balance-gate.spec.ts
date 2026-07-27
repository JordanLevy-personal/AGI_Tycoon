import { describe, expect, it } from 'vitest';
import { DAYS_PER_QUARTER, GAME_LENGTH_QUARTERS } from '../../src/engine/constants';
import { runAutoplay } from '../../src/harness/autoplay';
import type { EndingId } from '../../src/engine/types';

// The executable form of the Cycle 0 baseline: every scripted identity reaches
// its own crown, every degenerate policy loses in its own way, and the
// mediocre policy — one competent model and then nothing — survives without
// ever earning anything. This is the balance gate every later cycle must keep
// green (or consciously retune, with harness numbers in the commit message).

const FULL_RUN = GAME_LENGTH_QUARTERS * DAYS_PER_QUARTER;
const SEEDS = [1, 2, 3];

const EXPECTED_ENDING: Record<string, EndingId> = {
  frontier: 'frontierLab',
  cheap: 'efficientUtility',
  open: 'openEcosystem',
  enterprise: 'trustedEnterprise',
  'starve-inference': 'operatingCollapse',
  'do-nothing': 'marketIrrelevance',
  mediocre: 'alsoRan',
};

describe('scripted balance gate', () => {
  for (const [policyId, expected] of Object.entries(EXPECTED_ENDING)) {
    it(`${policyId} ends ${expected} on seeds ${SEEDS.join(', ')}`, () => {
      for (const seed of SEEDS) {
        const run = runAutoplay({ seed, policyId, days: FULL_RUN });
        expect(run.ending?.primary, `${policyId} seed ${seed}`).toBe(expected);
      }
    });
  }
});

describe('the mediocre policy is the failure gradient', () => {
  it('survives the full run without collapsing', () => {
    const run = runAutoplay({ seed: 1, policyId: 'mediocre', days: FULL_RUN });

    expect(run.endingDay).toBe(FULL_RUN);
    expect(run.final.cash).toBeGreaterThan(0);
    expect(run.ending?.achieved).toEqual([]);
  });

  it('keeps a real book of business, unlike doing nothing', () => {
    const mediocre = runAutoplay({ seed: 1, policyId: 'mediocre', days: FULL_RUN });
    const nothing = runAutoplay({ seed: 1, policyId: 'do-nothing', days: FULL_RUN });

    expect(mediocre.final.marketShareServed).toBeGreaterThan(
      nothing.final.marketShareServed,
    );
    expect(mediocre.final.bestCapability).toBeGreaterThan(
      nothing.final.bestCapability,
    );
  });
});

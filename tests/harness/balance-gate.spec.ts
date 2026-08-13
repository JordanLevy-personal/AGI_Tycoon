import { describe, expect, it } from 'vitest';
import { DAYS_PER_QUARTER, GAME_LENGTH_QUARTERS } from '../../src/engine/constants';
import { LEGACY_V06_RULESET_ID } from '../../src/engine/core/rules';
import { runAutoplay } from '../../src/harness/autoplay';
import type { CrownEndingId } from '../../src/engine/types';

// The executable form of the Cycle 0 baseline: every scripted identity reaches
// its own crown, every degenerate policy loses in its own way, and the
// mediocre policy — one competent model and then nothing — survives without
// ever earning anything. This is the balance gate every later cycle must keep
// green (or consciously retune, with harness numbers in the commit message).

const FULL_RUN = GAME_LENGTH_QUARTERS * DAYS_PER_QUARTER;
const SEEDS = [1, 2, 3];

const MAINTAINED_CROWN = {
  frontier: 'frontierLab',
  cheap: 'efficientUtility',
  open: 'openEcosystem',
  enterprise: 'trustedEnterprise',
} satisfies Record<string, CrownEndingId>;

describe('scripted balance gate', () => {
  describe('maintained crown membership', () => {
    for (const [policyId, expected] of Object.entries(MAINTAINED_CROWN)) {
      it(
        `${policyId} achieves ${expected} on seeds ${SEEDS.join(', ')}`,
        () => {
          for (const seed of SEEDS) {
            const run = runAutoplay({
              seed,
              policyId,
              days: FULL_RUN,
              rulesetId: LEGACY_V06_RULESET_ID,
            });
            expect(
              run.ending?.achieved,
              `${policyId} seed ${seed}`,
            ).toContain(expected);
          }
        },
        90_000,
      );
    }
  });

  it(
    `starve-inference ends operatingCollapse on seeds ${SEEDS.join(', ')}`,
    () => {
      for (const seed of SEEDS) {
        const run = runAutoplay({
          seed,
          policyId: 'starve-inference',
          days: FULL_RUN,
          rulesetId: LEGACY_V06_RULESET_ID,
        });
        expect(run.ending?.primary, `starve-inference seed ${seed}`).toBe(
          'operatingCollapse',
        );
        expect(run.ending?.achieved, `starve-inference seed ${seed}`).toEqual(
          [],
        );
      }
    },
    90_000,
  );

  it(
    `keeps do-nothing solvent but crownless on Challenger seeds ${SEEDS.join(', ')}`,
    () => {
      for (const seed of SEEDS) {
        const run = runAutoplay({
          seed,
          policyId: 'do-nothing',
          days: FULL_RUN,
          rulesetId: LEGACY_V06_RULESET_ID,
        });
        expect(run.endingDay, `do-nothing seed ${seed}`).toBe(FULL_RUN);
        expect(run.final.cash, `do-nothing seed ${seed}`).toBeGreaterThanOrEqual(
          0,
        );
        expect(run.ending?.achieved, `do-nothing seed ${seed}`).toEqual([]);
        expect(
          ['alsoRan', 'marketIrrelevance'],
          `do-nothing seed ${seed}`,
        ).toContain(run.ending?.primary);
      }
    },
    90_000,
  );
});

// Cycle 2 added the solvency requirement: a crown is only a crown if the lab
// that earned it was still making money on the way past the post. The four
// identity policies are the spec of competent play, so each of them has to
// finish its final quarter with a non-negative net.
const CROWNED_POLICIES = Object.keys(MAINTAINED_CROWN);

describe('a crowned run pays for itself', () => {
  for (const policyId of CROWNED_POLICIES) {
    it(
      `${policyId} finishes its final quarter solvent on seeds ${SEEDS.join(', ')}`,
      () => {
        for (const seed of SEEDS) {
          const run = runAutoplay({
            seed,
            policyId,
            days: FULL_RUN,
            rulesetId: LEGACY_V06_RULESET_ID,
          });
          const finalQuarter = run.quarters.at(-1);
          expect(finalQuarter?.quarter, `${policyId} seed ${seed}`).toBe(
            GAME_LENGTH_QUARTERS,
          );
          expect(
            finalQuarter!.netPerDay,
            `${policyId} seed ${seed} net/day`,
          ).toBeGreaterThanOrEqual(0);
          expect(
            run.final.cash,
            `${policyId} seed ${seed} cash`,
          ).toBeGreaterThan(0);
        }
      },
      90_000,
    );
  }
});

describe('the mediocre policy is the failure gradient', () => {
  it(
    'survives the full run without collapsing',
    () => {
      const run = runAutoplay({
        seed: 1,
        policyId: 'mediocre',
        days: FULL_RUN,
        rulesetId: LEGACY_V06_RULESET_ID,
      });

      expect(run.endingDay).toBe(FULL_RUN);
      expect(run.final.cash).toBeGreaterThan(0);
      expect(run.ending?.primary).toBe('alsoRan');
      expect(run.ending?.achieved).toEqual([]);
    },
    30_000,
  );

  it(
    'keeps a real book of business, unlike doing nothing',
    () => {
      const mediocre = runAutoplay({
        seed: 1,
        policyId: 'mediocre',
        days: FULL_RUN,
        rulesetId: LEGACY_V06_RULESET_ID,
      });
      const nothing = runAutoplay({
        seed: 1,
        policyId: 'do-nothing',
        days: FULL_RUN,
        rulesetId: LEGACY_V06_RULESET_ID,
      });

      expect(mediocre.final.marketShareServed).toBeGreaterThan(
        nothing.final.marketShareServed,
      );
      expect(mediocre.final.bestCapability).toBeGreaterThan(
        nothing.final.bestCapability,
      );
    },
    60_000,
  );
});

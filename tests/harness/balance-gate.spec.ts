import { describe, expect, it } from 'vitest';
import { GAME_LENGTH_QUARTERS } from '../../src/engine/constants';
import { LEGACY_V06_RULESET_ID } from '../../src/engine/core/rules';
import type { CrownEndingId } from '../../src/engine/types';
import { SEEDS, campaign } from './campaigns';

// The executable form of the Cycle 0 baseline: every scripted identity reaches
// its own crown. The policies that must lose are in balance-gate-losing.spec.ts.
// This is the balance gate every later cycle must keep green (or consciously
// retune, with harness numbers in the commit message).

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
            const run = campaign({
              seed,
              policyId,
              rulesetId: LEGACY_V06_RULESET_ID,
            });
            expect(
              run.ending?.achieved,
              `${policyId} seed ${seed}`,
            ).toContain(expected);
          }
        },
      );
    }
  });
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
          const run = campaign({
            seed,
            policyId,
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
    );
  }
});

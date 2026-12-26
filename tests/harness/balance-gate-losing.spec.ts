import { describe, expect, it } from 'vitest';
import { LEGACY_V06_RULESET_ID } from '../../src/engine/core/rules';
import { FULL_RUN, SEEDS, campaign } from './campaigns';

// The other half of the balance gate: every degenerate policy loses in its own
// way, and the mediocre policy — one competent model and then nothing —
// survives without ever earning anything.

describe('degenerate policies lose', () => {
  it(
    `starve-inference ends operatingCollapse on seeds ${SEEDS.join(', ')}`,
    () => {
      for (const seed of SEEDS) {
        const run = campaign({
          seed,
          policyId: 'starve-inference',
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
  );

  it(
    `keeps do-nothing solvent but crownless on Challenger seeds ${SEEDS.join(', ')}`,
    () => {
      for (const seed of SEEDS) {
        const run = campaign({
          seed,
          policyId: 'do-nothing',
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
  );
});

describe('the mediocre policy is the failure gradient', () => {
  it(
    'survives the full run without collapsing',
    () => {
      const run = campaign({
        seed: 1,
        policyId: 'mediocre',
        rulesetId: LEGACY_V06_RULESET_ID,
      });

      expect(run.endingDay).toBe(FULL_RUN);
      expect(run.final.cash).toBeGreaterThan(0);
      expect(run.ending?.primary).toBe('alsoRan');
      expect(run.ending?.achieved).toEqual([]);
    },
  );

  it(
    'keeps a real book of business, unlike doing nothing',
    () => {
      const mediocre = campaign({
        seed: 1,
        policyId: 'mediocre',
        rulesetId: LEGACY_V06_RULESET_ID,
      });
      const nothing = campaign({
        seed: 1,
        policyId: 'do-nothing',
        rulesetId: LEGACY_V06_RULESET_ID,
      });

      expect(mediocre.final.marketShareServed).toBeGreaterThan(
        nothing.final.marketShareServed,
      );
      expect(mediocre.final.bestCapability).toBeGreaterThan(
        nothing.final.bestCapability,
      );
    },
  );
});

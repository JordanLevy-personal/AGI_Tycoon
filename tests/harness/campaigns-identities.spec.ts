import { describe, expect, it } from 'vitest';
import { GAME_LENGTH_QUARTERS } from '../../src/engine/constants';
import { V07_RULESET_ID } from '../../src/engine/core/rules';
import { IDENTITY_POLICIES, SEEDS, campaign, expectNoAnomalies } from './campaigns';

describe('identity campaigns are anomaly-free', () => {
  it.each(IDENTITY_POLICIES)(`%s raises nothing on seeds ${SEEDS.join(', ')}`, (policyId) => {
    expectNoAnomalies(policyId);
  });
});

describe('different seeds are different campaigns', () => {
  const sweep = (policyId: string) =>
    SEEDS.map((seed) => campaign({ seed, policyId, rulesetId: V07_RULESET_ID }));

  it('finishes every policy on a different number, and some of them far apart', () => {
    // Measured across the sweep rather than on one hand-picked pair: two seeds
    // of the same policy can legitimately land within a rounding error of each
    // other, and a contract that happens to name that pair is testing luck, not
    // variance. What has to be true is that no two seeds replay the same run,
    // and that the sweep as a whole moves money.
    const spreads = IDENTITY_POLICIES.map((policyId) => {
      const cash = sweep(policyId).map((run) => run.final.cash);
      expect(new Set(cash).size, `${policyId} replayed a seed`).toBe(SEEDS.length);
      return (Math.max(...cash) - Math.min(...cash)) / Math.max(1, ...cash.map(Math.abs));
    });

    expect(Math.max(...spreads)).toBeGreaterThan(0.05);
  });

  it('moves at least one quarterly bench-rank sample across the seed sweep', () => {
    let differing = 0;
    for (const policyId of IDENTITY_POLICIES) {
      const runs = sweep(policyId);
      for (let quarter = 0; quarter < GAME_LENGTH_QUARTERS; quarter += 1) {
        const ranks = runs.map((run) => run.quarters[quarter]?.benchmarkRank);
        if (new Set(ranks).size > 1) {
          differing += 1;
        }
      }
    }
    expect(differing).toBeGreaterThan(0);
  });
});

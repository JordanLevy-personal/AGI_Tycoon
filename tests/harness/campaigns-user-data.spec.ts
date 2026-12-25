import { describe, expect, it } from 'vitest';
import { V07_RULESET_ID } from '../../src/engine/core/rules';
import { SEEDS, USER_DATA_POLICIES, campaign, expectNoAnomalies } from './campaigns';

describe('user-data campaigns are anomaly-free', () => {
  it.each(USER_DATA_POLICIES)(`%s raises nothing on seeds ${SEEDS.join(', ')}`, (policyId) => {
    expectNoAnomalies(policyId);
  });
});

describe('the slow-deployer probe', () => {
  // Not an identity and not part of the balance gate: a shaped probe that
  // trains a frontier model and then sits on it for ten days before shipping.
  // Before the bench-at-ready fix this policy flagged a demand jump on the day
  // the model landed. It must be silent now.
  it.each(SEEDS)('holds a finished model for ten days without moving demand on seed %i', (seed) => {
    const run = campaign({ seed, policyId: 'slow-deployer', rulesetId: V07_RULESET_ID });
    expect(run.anomalies.filter((entry) => entry.detector === 'demand-jump')).toEqual([]);
  });
});

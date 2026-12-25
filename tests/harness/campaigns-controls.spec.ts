import { describe, expect, it } from 'vitest';
import { POLICY_IDS } from '../../src/harness/policies';
import {
  IDENTITY_POLICIES,
  SEEDS,
  USER_DATA_POLICIES,
  expectNoAnomalies,
} from './campaigns';

// Everything the harness can drive that has no file of its own, so a policy
// added later is covered here without anyone listing it.
const elsewhere: readonly string[] = [...IDENTITY_POLICIES, ...USER_DATA_POLICIES];
const controls = POLICY_IDS.filter((policyId) => !elsewhere.includes(policyId));

describe('control campaigns are anomaly-free', () => {
  it('has controls to play', () => {
    expect(controls).toContain('do-nothing');
  });

  it.each(controls)(`%s raises nothing on seeds ${SEEDS.join(', ')}`, (policyId) => {
    expectNoAnomalies(policyId);
  });
});

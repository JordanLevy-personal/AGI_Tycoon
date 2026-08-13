import { describe, expect, it } from 'vitest';
import {
  LEGACY_V06_RULESET_ID,
  V07_RULESET_ID,
} from '../../src/engine/core/rules';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import {
  v07AutoplayResourceActions,
} from '../../src/harness/autoplay';

const MAINTAINED = [
  'frontier',
  'cheap',
  'open',
  'enterprise',
  'privacy-enterprise',
  'consumer-flywheel',
  'mediocre',
] as const;

describe('v0.7 autoplay resource policy hook', () => {
  it('gives every maintained identity canonical daily resource decisions and keeps controls inert', () => {
    const state = createInitialState(70_713, { rulesetId: V07_RULESET_ID });
    for (const policyId of MAINTAINED) {
      const types = v07AutoplayResourceActions(state, policyId).map(
        ({ type }) => type,
      );
      expect(types, policyId).toContain('startResearchProgram');
      expect(types, policyId).toContain('hireAggregateTalent');
      expect(types, policyId).toContain('startFundingRound');
    }
    expect(v07AutoplayResourceActions(state, 'do-nothing')).toEqual([]);
    expect(v07AutoplayResourceActions(state, 'starve-inference')).toEqual([]);
  });

  it('accepts a published offer through the daily hook before it expires', () => {
    let state = createInitialState(70_713, { rulesetId: V07_RULESET_ID });
    let acceptedDay: number | undefined;

    for (let day = 1; day <= 10; day += 1) {
      const actions = v07AutoplayResourceActions(state, 'frontier');
      if (actions.some(({ type }) => type === 'acceptFunding')) {
        acceptedDay = day;
      }
      state = runDay(state, actions).state;
      if (acceptedDay !== undefined) break;
    }

    expect(acceptedDay).toBeDefined();
    expect(acceptedDay).toBeLessThanOrEqual(3);
  });

  it('does not change the v0.6 action clock or action surface', () => {
    const legacy = createInitialState(70_713, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    for (const policyId of [...MAINTAINED, 'do-nothing', 'starve-inference']) {
      expect(v07AutoplayResourceActions(legacy, policyId), policyId).toEqual([]);
    }
  });
});

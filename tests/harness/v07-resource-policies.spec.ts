import { describe, expect, it } from 'vitest';
import {
  LEGACY_V06_RULESET_ID,
  V07_RULESET_ID,
  resolveRuleset,
} from '../../src/engine/core/rules';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../../src/engine/research/programCatalog';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import { V07_RESOURCE_POLICY_PROFILES } from '../../src/engine/strategy/V07ResourceDoctrines';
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
  it('keeps every doctrine prerequisite-closed with resource-matched talent', () => {
    const rules = resolveRuleset(V07_RULESET_ID, 'challenger');
    const definitions = new Map(
      V07_RESEARCH_PROGRAM_DEFINITIONS.map((definition) => [
        definition.id,
        definition,
      ]),
    );
    const openingHeadcount = new Map(
      rules.talent.openingDomains.map((domain) => [
        domain.domain,
        domain.headcount,
      ]),
    );

    for (const [profileId, profile] of Object.entries(
      V07_RESOURCE_POLICY_PROFILES,
    )) {
      const completed = new Set<string>();

      for (const [programIndex, program] of profile.doctrine.programs.entries()) {
        const definition = definitions.get(program.definitionId);
        expect(definition, `${profileId}:${program.definitionId}`).toBeDefined();
        if (!definition) continue;
        expect(
          definition.prerequisiteDefinitionIds.every((id) => completed.has(id)),
          `${profileId}:${program.definitionId} has an unreachable prerequisite`,
        ).toBe(true);
        expect(program).toMatchObject({
          cashBudgetPerDay: definition.minimumCashPerDay,
          computeBudgetPerDay: definition.minimumComputePerDay,
        });
        const matchedTalentCapacity = Math.max(
          definition.talent.minimumCapacity,
          definition.talent.usefulCapacity *
            Math.min(
              definition.minimumCashPerDay / definition.usefulCashPerDay,
              definition.minimumComputePerDay /
                definition.usefulComputePerDay,
            ),
        );
        expect(program.requestedTalentCapacity).toBeCloseTo(
          matchedTalentCapacity,
          12,
        );
        if (programIndex === 0) {
          const openingCapacity = openingHeadcount.get(definition.domain) ?? 0;
          expect(openingCapacity).toBeGreaterThanOrEqual(
            matchedTalentCapacity,
          );
          expect(program.requestedTalentCapacity).toBeLessThanOrEqual(
            openingCapacity,
          );
        }
        completed.add(definition.id);
      }
    }
  });

  it('gives every maintained identity canonical daily resource decisions and keeps controls inert', () => {
    const state = createInitialState(70_713, { rulesetId: V07_RULESET_ID });
    for (const policyId of MAINTAINED) {
      const types = v07AutoplayResourceActions(state, policyId).map(
        ({ type }) => type,
      );
      expect(types, policyId).toContain('startResearchProgram');
      expect(types, policyId).not.toContain('hireAggregateTalent');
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

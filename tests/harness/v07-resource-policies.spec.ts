import { describe, expect, it } from 'vitest';
import {
  LEGACY_V06_RULESET_ID,
  V07_RULESET_ID,
  resolveRuleset,
} from '../../src/engine/core/rules';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../../src/engine/research/programCatalog';
import { projectResearchProgramCompletion } from '../../src/engine/research/ResearchProgramProjection';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import { V07_RESOURCE_POLICY_PROFILES } from '../../src/engine/strategy/V07ResourceDoctrines';
import type { GameState } from '../../src/engine/types';
import {
  runAutoplay,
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

const FUNDED_RESEARCH_IDENTITIES = [
  'frontier',
  'cheap',
  'open',
  'enterprise',
  'privacy-enterprise',
] as const;

const FUNDING_ONLY_COMPARISONS = [
  'consumer-flywheel',
  'mediocre',
] as const;

function growthRunwayState(cash: number): GameState {
  const state = createInitialState(70_713, { rulesetId: V07_RULESET_ID });
  const capital = state.company.capital;
  if (!capital) throw new Error('Missing v0.7 startup capital state.');
  state.quarter = 5;
  state.dayOfQuarter = 1;
  state.company.cash = cash;
  state.lastClosedFinance = {
    quarter: 4,
    closedDay: 360,
    revenue: 0,
    opex: 6_766_000,
    research: 0,
    talent: 0,
    rent: 0,
    dataLicenses: 0,
    recurringCostsTotal: 6_766_000,
    realizedNet: -6_766_000,
    netBurn: 6_766_000,
    runwayQuarters: cash / 6_766_000,
    valuation: 20_000_000,
    cash,
    ownershipFraction: 0.6,
  };
  state.company.capital = {
    ...capital,
    stage: 'series-b',
    rounds: [
      {
        id: 'funding-round-0002',
        stage: 'series-b',
        openedDay: 271,
        closesDay: 302,
        offers: [],
        status: 'accepted',
        publication: {
          publishedDay: 272,
          snapshot: {
            stage: 'series-a',
            revenueRunRate: 0,
            grossMargin: 0,
            growth: 0,
            wau: 0,
            mau: 0,
            retention: 0,
            researchAssetValue: 0,
            frontierPosition: 0,
            risk: 0,
            cash: 0,
            recurringBurn: 0,
          },
          valuation: {
            before: 0,
            low: 0,
            base: 0,
            high: 0,
            contributions: [],
          },
        },
      },
    ],
  };
  return state;
}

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
    const openingQuality = new Map(
      rules.talent.openingDomains.map((domain) => [
        domain.domain,
        domain.quality,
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
        expect(
          projectResearchProgramCompletion({
            definition,
            progress: 0,
            cashPerDay: program.cashBudgetPerDay,
            computePerDay: program.computeBudgetPerDay,
            requestedTalentCapacity: program.requestedTalentCapacity,
            talentQuality: openingQuality.get(definition.domain) ?? 0,
            rules: rules.research.fundedPrograms.settlement,
            researchAutomationMultiplier: 1,
            startDay: 1,
            finalDay: 1_080,
          }).dailyWork,
          `${profileId}:${program.definitionId} cannot bypass the horizon gate`,
        ).toBeGreaterThan(0);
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

  it('gives funded-research identities canonical program decisions', () => {
    const state = createInitialState(70_713, { rulesetId: V07_RULESET_ID });
    for (const policyId of FUNDED_RESEARCH_IDENTITIES) {
      const types = v07AutoplayResourceActions(state, policyId).map(
        ({ type }) => type,
      );
      expect(types, policyId).toContain('startResearchProgram');
      expect(types, policyId).not.toContain('hireAggregateTalent');
      expect(types, policyId).toContain('startFundingRound');
    }
  });

  it('rents only the settled serving shortfall needed to protect an active program', () => {
    const opening = createInitialState(70_713, {
      rulesetId: V07_RULESET_ID,
      difficultyId: 'frontier',
    });
    const firstDay = runDay(
      opening,
      [...v07AutoplayResourceActions(opening, 'frontier')],
    );
    const state = structuredClone(firstDay.state);
    state.company.gpus = 70;
    state.company.rentedGpus = 0;
    state.company.autoRentedGpus = 0;
    state.trainingRuns = [];
    const lastDay = {
      ...firstDay.dayStats,
      gpusServing: 0,
      degradation: 1,
      actorStats: firstDay.dayStats.actorStats.map((actor) =>
        actor.actorId === 'player'
          ? {
              ...actor,
              gpusRequested: 70,
              gpusServing: 0,
              degradation: 1,
            }
          : actor,
      ),
    };

    expect(
      v07AutoplayResourceActions(state, 'frontier', {
        lastDay,
        plannedActions: [],
      }),
    ).toContainEqual({ type: 'setRentedGpus', count: 4 });
  });

  it('does not compete with active or newly planned training for compute', () => {
    const opening = createInitialState(70_713, {
      rulesetId: V07_RULESET_ID,
      difficultyId: 'frontier',
    });
    const firstDay = runDay(
      opening,
      [...v07AutoplayResourceActions(opening, 'frontier')],
    );
    const state = structuredClone(firstDay.state);
    state.trainingRuns = [
      {
        id: 'training-run-1',
        kind: 'pretrain',
        modelId: 'nova-1',
        reservedGpus: 10,
        targetGpuDays: 100,
        investedGpuDays: 10,
      },
    ];

    expect(
      v07AutoplayResourceActions(state, 'frontier', {
        lastDay: firstDay.dayStats,
        plannedActions: [],
      }).some(({ type }) => type === 'setRentedGpus'),
    ).toBe(false);
    state.trainingRuns = [];
    expect(
      v07AutoplayResourceActions(state, 'frontier', {
        lastDay: firstDay.dayStats,
        plannedActions: [
          {
            type: 'startPretrain',
            name: 'Next',
            targetGpuDays: 100,
            reservedGpus: 10,
          },
        ],
      }).some(({ type }) => type === 'setRentedGpus'),
    ).toBe(false);
    expect(
      v07AutoplayResourceActions(state, 'frontier', {
        lastDay: firstDay.dayStats,
        plannedActions: [
          {
            type: 'startPosttrain',
            modelId: 'nova-1',
            reservedGpus: 10,
            targetGpuDays: 100,
          },
        ],
      }).some(({ type }) => type === 'setRentedGpus'),
    ).toBe(false);
  });

  it('treats auto rentals as part of the total and restores a planned release', () => {
    const opening = createInitialState(70_713, {
      rulesetId: V07_RULESET_ID,
      difficultyId: 'frontier',
    });
    const firstDay = runDay(
      opening,
      [...v07AutoplayResourceActions(opening, 'frontier')],
    );
    const state = structuredClone(firstDay.state);
    state.company.gpus = 70;
    state.company.rentedGpus = 2;
    state.company.autoRentedGpus = 2;
    state.trainingRuns = [];
    const lastDay = {
      ...firstDay.dayStats,
      actorStats: firstDay.dayStats.actorStats.map((actor) =>
        actor.actorId === 'player'
          ? { ...actor, gpusRequested: 70 }
          : actor,
      ),
    };

    expect(
      v07AutoplayResourceActions(state, 'frontier', {
        lastDay,
        plannedActions: [],
      }),
    ).toContainEqual({ type: 'setRentedGpus', count: 4 });

    state.company.rentedGpus = 4;
    expect(
      v07AutoplayResourceActions(state, 'frontier', {
        lastDay,
        plannedActions: [],
      }).filter(({ type }) => type === 'setRentedGpus'),
    ).toEqual([]);
    expect(
      v07AutoplayResourceActions(state, 'frontier', {
        lastDay,
        plannedActions: [{ type: 'setRentedGpus', count: 0 }],
      }),
    ).toContainEqual({ type: 'setRentedGpus', count: 4 });
  });

  it('keeps comparison identities funded without buying a research crown', () => {
    const state = createInitialState(70_713, { rulesetId: V07_RULESET_ID });
    for (const policyId of FUNDING_ONLY_COMPARISONS) {
      expect(
        V07_RESOURCE_POLICY_PROFILES[policyId].doctrine.programs,
        policyId,
      ).toEqual([]);
      const types = v07AutoplayResourceActions(state, policyId).map(
        ({ type }) => type,
      );
      expect(types, policyId).not.toContain('startResearchProgram');
      expect(types, policyId).not.toContain('hireAggregateTalent');
      expect(types, policyId).toContain('startFundingRound');
    }
  });

  it('keeps degenerate controls inert', () => {
    const state = createInitialState(70_713, { rulesetId: V07_RULESET_ID });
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

  it('uses the player closed book and preparation-plus-one receipt lead for an early growth round', () => {
    expect(v07AutoplayResourceActions(growthRunwayState(7_375_000), 'frontier')).toContainEqual(
      { type: 'startFundingRound', stage: 'growth' },
    );
    expect(v07AutoplayResourceActions(growthRunwayState(20_600_000), 'frontier')).not.toContainEqual(
      { type: 'startFundingRound', stage: 'growth' },
    );
  });

  it('does not change the v0.6 action clock or action surface', () => {
    const legacy = createInitialState(70_713, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const settled = runDay(legacy, []);
    for (const policyId of [...MAINTAINED, 'do-nothing', 'starve-inference']) {
      expect(v07AutoplayResourceActions(legacy, policyId), policyId).toEqual([]);
      expect(
        v07AutoplayResourceActions(settled.state, policyId, {
          lastDay: settled.dayStats,
          plannedActions: [{ type: 'setRentedGpus', count: 0 }],
        }),
        policyId,
      ).toEqual([]);
    }
  });

  it.each([1, 4])(
    'completes Frontier research without changing the crown for seed %i',
    (seed) => {
      const run = runAutoplay({
        seed,
        policyId: 'frontier',
        difficultyId: 'frontier',
        rulesetId: V07_RULESET_ID,
        days: 1_080,
      });

      expect(run.endingDay).toBe(1_080);
      expect(run.ending?.achieved).toContain('frontierLab');
      expect(run.final.cash).toBeGreaterThan(0);
      expect(run.anomalies).toEqual([]);
      expect(run.releaseEvidence?.research).toMatchObject({
        programsStarted: 1,
        programsCompleted: 1,
        completionEffects: 2,
      });
      expect(run.releaseEvidence?.actions.rejected).toBe(0);
      expect(run.releaseEvidence?.integrity).toMatchObject({
        rejectedActions: 0,
        traceMismatches: 0,
        nonFiniteValues: 0,
        duplicateLifecycleEvents: 0,
      });
    },
    90_000,
  );
});

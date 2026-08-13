import { describe, expect, it } from 'vitest';
import {
  CURRENT_RULESET_ID,
  LEGACY_V05_RULESET_ID,
  resolveRuleset,
} from '../../../src/engine/core/rules';
import { runDay } from '../../../src/engine/simulation';
import { createInitialState } from '../../../src/engine/state';
import { createCohortDemandModel } from '../../../src/engine/users/CohortDemandModel';
import {
  createRetentionModel,
  type RetentionRules,
} from '../../../src/engine/users/RetentionModel';
import { initializeUserEconomy } from '../../../src/engine/users/UserEconomySystem';
import type { CohortDemandInput } from '../../../src/engine/users/contracts';
import {
  COHORT_DEMAND_RULES,
  deepFreeze,
  expectDeepFrozen,
  userCohort,
} from './fixtures';

const UNIQUE_ACTIVITY_RULES = {
  activity: {
    weeklyWindowDays: 7,
    monthlyWindowDays: 30,
    maximumBuckets: 30,
    baseDailyRate: 1,
    reliabilityWeight: 0,
    satisfactionWeight: 0,
    offerValueWeight: 0,
    trustWeight: 0,
    incidentSeverityWeight: 0,
  },
  churn: {
    baseDailyRate: 0,
    reliabilityWeight: 0,
    satisfactionWeight: 0,
    offerValueWeight: 0,
    trustWeight: 0,
    incidentSeverityWeight: 0,
    maximumDailyRate: 0,
  },
} as const satisfies RetentionRules;

describe('v0.6 durable daily activity demand', () => {
  it('seeds a daily activity estimate without storing all initial WAU in one day', () => {
    const ruleset = resolveRuleset(CURRENT_RULESET_ID);
    const rules = ruleset.users;
    const initial = initializeUserEconomy({
      seed: 606_120,
      day: 1,
      actors: [
        {
          actorId: 'player',
          awareness: 50,
          trust: 50,
          models: [
            {
              modelId: 'model-1',
              pricePerMillionTokens: 10,
              qualityBySegment: {
                developers: 1,
                enterprise: 1,
                massMarket: 1,
              },
            },
          ],
        },
      ],
      rules,
      commercialLimits: {
        maximumSubscriptionPlans:
          ruleset.dataEconomy.limits.maximumSubscriptionPlans,
      },
    });

    expect(initial.userMarket.cohorts.length).toBeGreaterThan(0);
    for (const cohort of initial.userMarket.cohorts) {
      expect(cohort.activityBuckets).toEqual([
        {
          day: 0,
          users: Math.round(
            cohort.active7d / rules.demand.activeWindowDays,
          ),
        },
      ]);
      expect(cohort.activityBuckets[0]!.users).toBeLessThan(cohort.active7d);
    }
  });

  it('uses the latest completed daily activity evidence instead of dividing WAU by seven', () => {
    const outcome = createCohortDemandModel(COHORT_DEMAND_RULES).project({
      day: 40,
      cohorts: [
        userCohort({
          id: 'cohort-b',
          users: 1_000,
          active7d: 980,
          active30d: 1_000,
          usage: {
            medianTokensPerActiveUser: 1_000_000,
            tailShape: 0,
            maximumTokensPerUser: 1_000_000,
          },
          activityBuckets: [
            { day: 38, users: 910 },
            { day: 39, users: 420 },
          ],
        }),
        userCohort({
          id: 'cohort-a',
          users: 500,
          active7d: 490,
          active30d: 500,
          usage: {
            medianTokensPerActiveUser: 1_000_000,
            tailShape: 0,
            maximumTokensPerUser: 1_000_000,
          },
          activityBuckets: [
            { day: 38, users: 300 },
            { day: 39, users: 125 },
          ],
        }),
      ],
    });

    expect(outcome).toEqual({
      rows: [
        { cohortId: 'cohort-a', activeUsers: 125, requestedTokens: 125 },
        { cohortId: 'cohort-b', activeUsers: 420, requestedTokens: 420 },
      ],
      activeUsers: 545,
      requestedTokens: 545,
    });
  });

  it('caps duplicate completed-day evidence and ignores current or future buckets', () => {
    const outcome = createCohortDemandModel(COHORT_DEMAND_RULES).project({
      day: 40,
      cohorts: [
        userCohort({
          id: 'bounded-evidence',
          users: 100,
          active7d: 35,
          active30d: 80,
          usage: {
            medianTokensPerActiveUser: 1_000_000,
            tailShape: 0,
            maximumTokensPerUser: 1_000_000,
          },
          activityBuckets: [
            { day: 39, users: 70 },
            { day: 40, users: 1_000 },
            { day: 39, users: 60 },
            { day: 41, users: 1_000 },
          ],
        }),
      ],
    });

    expect(outcome.rows[0]).toEqual({
      cohortId: 'bounded-evidence',
      activeUsers: 100,
      requestedTokens: 100,
    });
  });

  it('reconciles exactly and preserves actor substitution, order independence, and immutability', () => {
    const first = userCohort({
      id: 'cohort-a',
      labId: 'player',
      users: 800,
      active7d: 600,
      activityBuckets: [{ day: 76, users: 320 }],
    });
    const second = userCohort({
      id: 'cohort-b',
      labId: 'player',
      segmentId: 'massMarket',
      users: 1_200,
      active7d: 900,
      activityBuckets: [{ day: 76, users: 510 }],
    });
    const input = deepFreeze<CohortDemandInput>({
      day: 77,
      cohorts: [second, first],
    });
    const before = structuredClone(input);
    const model = createCohortDemandModel(
      deepFreeze(structuredClone(COHORT_DEMAND_RULES)),
    );

    const result = model.project(input);
    const reordered = model.project({ day: 77, cohorts: [first, second] });
    const rival = model.project({
      day: 77,
      cohorts: [
        { ...first, labId: 'rival-frontier' },
        { ...second, labId: 'rival-frontier' },
      ],
    });

    expect(result.activeUsers).toBe(
      result.rows.reduce((sum, row) => sum + row.activeUsers, 0),
    );
    expect(result.requestedTokens).toBe(
      result.rows.reduce((sum, row) => sum + row.requestedTokens, 0),
    );
    expect(reordered).toEqual(result);
    expect(rival).toEqual(result);
    expect(input).toEqual(before);
    expectDeepFrozen(result);
  });

  it('keeps WAU and MAU as unique-user-bounded windows after daily activity settlement', () => {
    const outcome = createRetentionModel(UNIQUE_ACTIVITY_RULES).settle({
      subject: {
        actorId: 'player',
        modelId: 'model-1',
        cohortId: 'cohort-1',
      },
      day: 31,
      users: 100,
      priorActivity: Array.from({ length: 30 }, (_, index) => ({
        day: index + 1,
        activeUsers: 100,
      })),
      evidence: {
        reliability: { requestedTokens: 100, servedTokens: 100 },
        satisfaction: 1,
        offerValue: 1,
        trust: 1,
        incidents: [],
      },
    });

    expect(outcome.activity.activeToday).toBe(100);
    expect(outcome.activity.active7d).toBe(100);
    expect(outcome.activity.active30d).toBe(100);
    expect(outcome.activity.activeToday).toBeLessThanOrEqual(
      outcome.activity.active7d,
    );
    expect(outcome.activity.active7d).toBeLessThanOrEqual(
      outcome.activity.active30d,
    );
    expect(outcome.activity.active30d).toBeLessThanOrEqual(outcome.usersAfter);
  });

  it('leaves the v0.5 installed-token law inactive for user cohorts', () => {
    const state = createInitialState(606_121, {
      rulesetId: LEGACY_V05_RULESET_ID,
    });
    const result = runDay(state, []);

    expect(result.userEconomy).toBeUndefined();
    expect(result.state.userMarket.cohorts).toEqual([]);
    expect(result.dayStats.demandTokens).toBeGreaterThan(0);
  });
});

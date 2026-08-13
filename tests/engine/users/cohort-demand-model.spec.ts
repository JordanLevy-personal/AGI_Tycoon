import { describe, expect, it } from 'vitest';
import {
  createCohortDemandModel,
  type CohortDemandRules,
} from '../../../src/engine/users/CohortDemandModel';
import type {
  CohortDemandInput,
  UserCohort,
} from '../../../src/engine/users/contracts';
import {
  COHORT_DEMAND_RULES,
  deepFreeze,
  expectDeepFrozen,
  userCohort,
} from './fixtures';

function expectedTokensPerActiveUser(
  cohort: UserCohort,
  rules: CohortDemandRules = COHORT_DEMAND_RULES,
): number {
  const shape = Math.min(
    rules.maximumTailShape,
    Math.max(0, cohort.usage.tailShape),
  );
  const median = Math.max(0, cohort.usage.medianTokensPerActiveUser);
  const maximum = Math.max(median, cohort.usage.maximumTokensPerUser);
  const tailFraction = shape / (shape + rules.tailShapeSaturation);
  return Math.min(maximum, median + (maximum - median) * tailFraction);
}

function expectedDailyActiveUsers(
  cohort: UserCohort,
  rules: CohortDemandRules = COHORT_DEMAND_RULES,
): number {
  return Math.min(cohort.users, cohort.active7d) / rules.activeWindowDays;
}

describe('v0.6 CohortDemandModel contract', () => {
  it('projects a canonical token book with explicit engine-unit conversion', () => {
    const cohorts = [
      userCohort({
        id: 'cohort-b',
        segmentId: 'enterprise',
        modelId: 'model-b',
        users: 600,
        active7d: 350,
        active30d: 500,
        usage: {
          medianTokensPerActiveUser: 200_000,
          tailShape: 0.5,
          maximumTokensPerUser: 600_000,
        },
      }),
      userCohort({ id: 'cohort-a' }),
    ];

    const outcome = createCohortDemandModel(COHORT_DEMAND_RULES).project({
      day: 40,
      cohorts,
    });

    expect(outcome.rows.map((row) => row.cohortId)).toEqual([
      'cohort-a',
      'cohort-b',
    ]);
    for (const row of outcome.rows) {
      const cohort = cohorts.find((candidate) => candidate.id === row.cohortId)!;
      const activeUsers = expectedDailyActiveUsers(cohort);
      const requestedTokens =
        (activeUsers * expectedTokensPerActiveUser(cohort)) /
        COHORT_DEMAND_RULES.tokensPerEngineUnit;
      expect(row.activeUsers).toBeCloseTo(activeUsers, 12);
      expect(row.requestedTokens).toBeCloseTo(requestedTokens, 12);
    }
    expect(outcome.activeUsers).toBeCloseTo(
      outcome.rows.reduce((sum, row) => sum + row.activeUsers, 0),
      12,
    );
    expect(outcome.requestedTokens).toBeCloseTo(
      outcome.rows.reduce((sum, row) => sum + row.requestedTokens, 0),
      12,
    );
  });

  it('keeps every projection finite, nonnegative, and below the cohort cap', () => {
    const cohorts = [
      userCohort({
        id: 'oversubscribed-active-window',
        users: 1_000,
        active7d: 1_400,
        active30d: 1_000,
        usage: {
          medianTokensPerActiveUser: 500_000,
          tailShape: COHORT_DEMAND_RULES.maximumTailShape,
          maximumTokensPerUser: 500_000,
        },
      }),
      userCohort({
        id: 'bounded-heavy-tail',
        users: 2_000,
        active7d: 1_750,
        active30d: 1_900,
        usage: {
          medianTokensPerActiveUser: 50_000,
          tailShape: COHORT_DEMAND_RULES.maximumTailShape,
          maximumTokensPerUser: 2_000_000,
        },
      }),
    ];

    const outcome = createCohortDemandModel(COHORT_DEMAND_RULES).project({
      day: 90,
      cohorts,
    });

    expect(Number.isFinite(outcome.activeUsers)).toBe(true);
    expect(Number.isFinite(outcome.requestedTokens)).toBe(true);
    for (const row of outcome.rows) {
      const cohort = cohorts.find((candidate) => candidate.id === row.cohortId)!;
      expect(Number.isFinite(row.activeUsers)).toBe(true);
      expect(Number.isFinite(row.requestedTokens)).toBe(true);
      expect(row.activeUsers).toBeGreaterThanOrEqual(0);
      expect(row.activeUsers).toBeLessThanOrEqual(
        cohort.users / COHORT_DEMAND_RULES.activeWindowDays,
      );
      expect(row.requestedTokens).toBeGreaterThanOrEqual(0);
      expect(row.requestedTokens).toBeLessThanOrEqual(
        (row.activeUsers * cohort.usage.maximumTokensPerUser) /
          COHORT_DEMAND_RULES.tokensPerEngineUnit +
          1e-12,
      );
    }
  });

  it('makes a heavier tail useful without allowing it to cross the cap', () => {
    const base = userCohort({
      id: 'tail-test',
      usage: {
        medianTokensPerActiveUser: 100_000,
        tailShape: 0,
        maximumTokensPerUser: 1_000_000,
      },
    });
    const heavy = userCohort({
      ...base,
      usage: {
        ...base.usage,
        tailShape: COHORT_DEMAND_RULES.maximumTailShape,
      },
    });
    const model = createCohortDemandModel(COHORT_DEMAND_RULES);
    const lightOutcome = model.project({ day: 10, cohorts: [base] });
    const heavyOutcome = model.project({ day: 10, cohorts: [heavy] });
    const heavyRow = heavyOutcome.rows[0]!;

    expect(heavyOutcome.requestedTokens).toBeGreaterThan(
      lightOutcome.requestedTokens,
    );
    expect(heavyRow.requestedTokens).toBeLessThanOrEqual(
      (heavyRow.activeUsers * heavy.usage.maximumTokensPerUser) /
        COHORT_DEMAND_RULES.tokensPerEngineUnit,
    );
  });

  it('returns exact zero totals for no cohorts and zero-sized cohorts', () => {
    const model = createCohortDemandModel(COHORT_DEMAND_RULES);

    expect(model.project({ day: 1, cohorts: [] })).toEqual({
      rows: [],
      activeUsers: 0,
      requestedTokens: 0,
    });
    expect(
      model.project({
        day: 1,
        cohorts: [
          userCohort({
            id: 'empty-cohort',
            users: 0,
            active7d: 0,
            active30d: 0,
            activityBuckets: [],
          }),
        ],
      }),
    ).toEqual({
      rows: [
        { cohortId: 'empty-cohort', activeUsers: 0, requestedTokens: 0 },
      ],
      activeUsers: 0,
      requestedTokens: 0,
    });
  });

  it('does not mutate inputs and returns one detached deeply frozen result', () => {
    const rules = deepFreeze(structuredClone(COHORT_DEMAND_RULES));
    const input = deepFreeze<CohortDemandInput>({
      day: 77,
      cohorts: [userCohort({ id: 'cohort-z' }), userCohort({ id: 'cohort-a' })],
    });
    const before = structuredClone({ rules, input });

    const outcome = createCohortDemandModel(rules).project(input);

    expect({ rules, input }).toEqual(before);
    expect(outcome.rows).not.toBe(input.cohorts);
    expectDeepFrozen(outcome);
  });

  it('is independent of input order and actor identity', () => {
    const first = userCohort({ id: 'cohort-a', labId: 'player' });
    const second = userCohort({
      id: 'cohort-b',
      labId: 'player',
      segmentId: 'massMarket',
      modelId: 'model-2',
    });
    const model = createCohortDemandModel(COHORT_DEMAND_RULES);

    const forward = model.project({ day: 12, cohorts: [first, second] });
    const reversed = model.project({ day: 12, cohorts: [second, first] });
    const rival = model.project({
      day: 12,
      cohorts: [
        { ...first, labId: 'cheapmind' },
        { ...second, labId: 'cheapmind' },
      ],
    });

    expect(reversed).toEqual(forward);
    expect(rival).toEqual(forward);
  });
});

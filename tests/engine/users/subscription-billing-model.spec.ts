import { describe, expect, it } from 'vitest';
import {
  createSubscriptionBillingModel,
  type SubscriptionBillingInput,
} from '../../../src/engine/users/SubscriptionBillingModel';
import type { SubscriptionPlan } from '../../../src/engine/users/SubscriptionPlanValidator';
import type { UserCohort } from '../../../src/engine/users/contracts';
import { deepFreeze, expectDeepFrozen } from '../training/fixtures';

function plan(
  overrides: Partial<SubscriptionPlan> = {},
): SubscriptionPlan {
  return {
    id: 'player-api-v1',
    actorId: 'player',
    modelId: 'nova-1',
    segmentId: 'developers',
    kind: 'paid-api',
    pricePerMonth: 30,
    includedTokens: 30,
    overagePrice: 2,
    startsDay: 1,
    durationDays: 90,
    expiresDay: 90,
    dataPolicyId: 'opt-in-retention',
    ...overrides,
  };
}

function cohort(
  subscriptionPlanId: string,
  overrides: Partial<UserCohort> = {},
): UserCohort {
  return {
    id: 'developers-player-1',
    segmentId: 'developers',
    labId: 'player',
    modelId: 'nova-1',
    subscriptionPlanId,
    acquiredDay: 1,
    users: 100,
    active7d: 80,
    active30d: 95,
    loyalty: 0.5,
    satisfaction: 0.5,
    awareness: 0.8,
    switchingFriction: 0.4,
    usage: {
      medianTokensPerActiveUser: 100_000,
      tailShape: 1,
      maximumTokensPerUser: 500_000,
    },
    activityBuckets: [{ day: 1, users: 80 }],
    ...overrides,
  };
}

function input(): SubscriptionBillingInput {
  const plans = [
    plan(),
    plan({
      id: 'player-free-v1',
      modelId: 'nova-free',
      segmentId: 'massMarket',
      kind: 'free-tier',
      pricePerMonth: 0,
      includedTokens: 60,
      overagePrice: 0,
      dataPolicyId: 'standard-retention',
    }),
    plan({
      id: 'enterpriseai-contract-v1',
      actorId: 'enterpriseai',
      modelId: 'enterpriseai-model',
      segmentId: 'enterprise',
      kind: 'enterprise-contract',
      pricePerMonth: 30_000,
      includedTokens: 30_000,
      overagePrice: 1,
      durationDays: 365,
      expiresDay: 365,
      dataPolicyId: 'zero-retention',
    }),
  ];
  return {
    day: 30,
    daysPerMonth: 30,
    plans,
    cohorts: [
      cohort('player-api-v1'),
      cohort('player-free-v1', {
        id: 'mass-player-1',
        segmentId: 'massMarket',
        modelId: 'nova-free',
      }),
      cohort('enterpriseai-contract-v1', {
        id: 'enterprise-rival-1',
        segmentId: 'enterprise',
        labId: 'enterpriseai',
        modelId: 'enterpriseai-model',
      }),
    ],
    servedUsage: [
      {
        cohortId: 'developers-player-1',
        activeUsers: 10,
        servedTokens: 20,
      },
      {
        cohortId: 'mass-player-1',
        activeUsers: 50,
        servedTokens: 500,
      },
      {
        cohortId: 'enterprise-rival-1',
        activeUsers: 50,
        servedTokens: 2_000,
      },
    ],
  };
}

function allNumbers(value: unknown): number[] {
  if (typeof value === 'number') return [value];
  if (value === null || typeof value !== 'object') return [];
  return Object.values(value).flatMap(allNumbers);
}

describe('v0.6 SubscriptionBillingModel contract', () => {
  it('bills only active subscriptions and actually served tokens under each offer kind', () => {
    const outcome = createSubscriptionBillingModel().settle(input());

    expect(outcome.rows).toEqual([
      {
        cohortId: 'developers-player-1',
        subscriptionPlanId: 'player-api-v1',
        actorId: 'player',
        modelId: 'nova-1',
        segmentId: 'developers',
        kind: 'paid-api',
        activeUsers: 10,
        servedTokens: 20,
        includedTokensApplied: 10,
        overageTokens: 10,
        baseRevenue: 10,
        overageRevenue: 20,
        revenue: 30,
      },
      {
        cohortId: 'enterprise-rival-1',
        subscriptionPlanId: 'enterpriseai-contract-v1',
        actorId: 'enterpriseai',
        modelId: 'enterpriseai-model',
        segmentId: 'enterprise',
        kind: 'enterprise-contract',
        activeUsers: 50,
        servedTokens: 2_000,
        includedTokensApplied: 1_000,
        overageTokens: 1_000,
        baseRevenue: 1_000,
        overageRevenue: 1_000,
        revenue: 2_000,
      },
      {
        cohortId: 'mass-player-1',
        subscriptionPlanId: 'player-free-v1',
        actorId: 'player',
        modelId: 'nova-free',
        segmentId: 'massMarket',
        kind: 'free-tier',
        activeUsers: 50,
        servedTokens: 500,
        includedTokensApplied: 500,
        overageTokens: 0,
        baseRevenue: 0,
        overageRevenue: 0,
        revenue: 0,
      },
    ]);
    expect(outcome.issues).toEqual([]);
  });

  it('converts human-token allowances into the serving engine token unit', () => {
    const paidPlan = plan({
      includedTokens: 5_000_000,
      overagePrice: 2,
    });
    const enterprisePlan = plan({
      id: 'player-enterprise-v1',
      segmentId: 'enterprise',
      kind: 'enterprise-contract',
      pricePerMonth: 30_000,
      includedTokens: 10_000_000,
      overagePrice: 3,
    });
    const paidCohort = cohort(paidPlan.id, { users: 2 });
    const enterpriseCohort = cohort(enterprisePlan.id, {
      id: 'enterprise-player-1',
      segmentId: 'enterprise',
    });

    const outcome = createSubscriptionBillingModel().settle({
      day: 30,
      daysPerMonth: 30,
      tokensPerEngineUnit: 1_000_000,
      plans: [paidPlan, enterprisePlan],
      cohorts: [paidCohort, enterpriseCohort],
      servedUsage: [
        {
          cohortId: paidCohort.id,
          activeUsers: 2,
          servedTokens: 2,
        },
        {
          cohortId: enterpriseCohort.id,
          activeUsers: 50,
          servedTokens: 2,
        },
      ],
    });

    const paid = outcome.rows.find((row) => row.cohortId === paidCohort.id);
    const enterprise = outcome.rows.find(
      (row) => row.cohortId === enterpriseCohort.id,
    );
    expect(paid?.includedTokensApplied).toBeCloseTo(1 / 3, 12);
    expect(paid?.overageTokens).toBeCloseTo(5 / 3, 12);
    expect(paid?.overageRevenue).toBeCloseTo(10 / 3, 12);
    expect(enterprise?.includedTokensApplied).toBeCloseTo(1 / 3, 12);
    expect(enterprise?.overageTokens).toBeCloseTo(5 / 3, 12);
    expect(enterprise?.overageRevenue).toBeCloseTo(5, 12);
  });

  it('reconciles cohort rows exactly through model, actor, and day totals', () => {
    const outcome = createSubscriptionBillingModel().settle(input());

    for (const model of outcome.models) {
      const rows = outcome.rows.filter(
        (row) => row.actorId === model.actorId && row.modelId === model.modelId,
      );
      expect(model.activeUsers).toBe(
        rows.reduce((sum, row) => sum + row.activeUsers, 0),
      );
      expect(model.servedTokens).toBe(
        rows.reduce((sum, row) => sum + row.servedTokens, 0),
      );
      expect(model.baseRevenue).toBe(
        rows.reduce((sum, row) => sum + row.baseRevenue, 0),
      );
      expect(model.overageRevenue).toBe(
        rows.reduce((sum, row) => sum + row.overageRevenue, 0),
      );
      expect(model.revenue).toBe(
        rows.reduce((sum, row) => sum + row.revenue, 0),
      );
    }
    for (const actor of outcome.actors) {
      const models = outcome.models.filter(
        (model) => model.actorId === actor.actorId,
      );
      for (const key of [
        'activeUsers',
        'servedTokens',
        'baseRevenue',
        'overageRevenue',
        'revenue',
      ] as const) {
        expect(actor[key]).toBe(
          models.reduce((sum, model) => sum + model[key], 0),
        );
      }
    }
    for (const key of [
      'activeUsers',
      'servedTokens',
      'baseRevenue',
      'overageRevenue',
      'revenue',
    ] as const) {
      expect(outcome[key]).toBe(
        outcome.actors.reduce((sum, actor) => sum + actor[key], 0),
      );
    }
  });

  it('keeps accepted enterprise terms frozen for their duration and does not select a newer offer by subject', () => {
    const oldPlan = plan({
      id: 'enterprise-contract-v1',
      segmentId: 'enterprise',
      kind: 'enterprise-contract',
      pricePerMonth: 30_000,
      includedTokens: 30_000,
      overagePrice: 1,
      durationDays: 365,
      expiresDay: 365,
    });
    const replacement = plan({
      id: 'enterprise-contract-v2',
      segmentId: 'enterprise',
      kind: 'enterprise-contract',
      pricePerMonth: 90_000,
      includedTokens: 15_000,
      overagePrice: 4,
      startsDay: 31,
      durationDays: 365,
      expiresDay: 395,
    });
    const accepted = cohort(oldPlan.id, {
      id: 'accepted-enterprise-contract',
      segmentId: 'enterprise',
    });

    const outcome = createSubscriptionBillingModel().settle({
      day: 60,
      daysPerMonth: 30,
      plans: [replacement, oldPlan],
      cohorts: [accepted],
      servedUsage: [
        {
          cohortId: accepted.id,
          activeUsers: 100,
          servedTokens: 2_000,
        },
      ],
    });

    expect(outcome.rows[0]).toMatchObject({
      subscriptionPlanId: oldPlan.id,
      baseRevenue: 1_000,
      overageRevenue: 1_000,
      revenue: 2_000,
    });
  });

  it('never adds the legacy per-token model price to subscription revenue', () => {
    const baseline = input();
    const withLegacyPrices = {
      ...baseline,
      servedUsage: baseline.servedUsage.map((usage) => ({
        ...usage,
        legacyModelPricePerMillionTokens: 999_999,
      })),
    };
    const model = createSubscriptionBillingModel();

    expect(model.settle(withLegacyPrices)).toEqual(model.settle(baseline));
  });

  it('is canonical, actor-neutral, finite, detached, and deeply immutable', () => {
    const original = input();
    const canonical = deepFreeze(structuredClone(original));
    const shuffled = deepFreeze({
      ...structuredClone(original),
      plans: [...original.plans].reverse(),
      cohorts: [...original.cohorts].reverse(),
      servedUsage: [...original.servedUsage].reverse(),
    });
    const before = structuredClone({ canonical, shuffled });
    const model = createSubscriptionBillingModel();

    const first = model.settle(canonical);
    const replay = model.settle(shuffled);

    expect(replay).toEqual(first);
    expect({ canonical, shuffled }).toEqual(before);
    expect(first.rows).not.toBe(canonical.servedUsage);
    expectDeepFrozen(first);
    expect(Object.isFrozen(model)).toBe(true);

    const extreme = model.settle({
      ...input(),
      servedUsage: input().servedUsage.map((usage, index) => ({
        ...usage,
        activeUsers: index === 0 ? Number.NaN : Number.MAX_VALUE,
        servedTokens: index === 1 ? -1 : Number.MAX_VALUE,
      })),
      plans: input().plans.map((candidate, index) =>
        index === 0
          ? { ...candidate, pricePerMonth: Number.MAX_VALUE }
          : candidate,
      ),
    });
    for (const value of allNumbers(extreme)) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
    }
  });
});

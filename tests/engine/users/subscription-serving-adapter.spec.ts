import { describe, expect, it } from 'vitest';
import {
  createSubscriptionServingAdapter,
  type SubscriptionServingInput,
} from '../../../src/engine/users/SubscriptionServingAdapter';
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
  overrides: Partial<UserCohort> = {},
): UserCohort {
  return {
    id: 'cohort-player-a',
    segmentId: 'developers',
    labId: 'player',
    modelId: 'nova-1',
    subscriptionPlanId: 'player-api-v1',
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

function input(): SubscriptionServingInput {
  return {
    day: 30,
    daysPerMonth: 30,
    plans: [
      plan(),
      plan({
        id: 'player-api-v2',
        pricePerMonth: 300,
        includedTokens: 0,
        overagePrice: 8,
        startsDay: 20,
        durationDays: 90,
        expiresDay: 109,
      }),
      plan({
        id: 'rival-api-v1',
        actorId: 'rival',
        modelId: 'rival-model',
      }),
    ],
    cohorts: [
      cohort(),
      cohort({
        id: 'cohort-player-b',
        subscriptionPlanId: 'player-api-v2',
      }),
      cohort({
        id: 'cohort-rival-a',
        labId: 'rival',
        modelId: 'rival-model',
        subscriptionPlanId: 'rival-api-v1',
      }),
    ],
    cohortDemand: {
      rows: [
        {
          cohortId: 'cohort-player-a',
          activeUsers: 10,
          requestedTokens: 1,
        },
        {
          cohortId: 'cohort-player-b',
          activeUsers: 20,
          requestedTokens: 2,
        },
        {
          cohortId: 'cohort-rival-a',
          activeUsers: 30,
          requestedTokens: 3,
        },
      ],
      activeUsers: 60,
      requestedTokens: 6,
    },
    capacityRows: [
      {
        actorId: 'player',
        modelId: 'nova-1',
        requestedTokens: 3,
        servedTokens: 1,
      },
      {
        actorId: 'rival',
        modelId: 'rival-model',
        requestedTokens: 3,
        servedTokens: 1.25,
      },
    ],
  };
}

describe('v0.6 SubscriptionServingAdapter contract', () => {
  it('maps actor/model capacity to cohort usage with an exact canonical residual', () => {
    const outcome = createSubscriptionServingAdapter().settle(input());

    expect(outcome.cohorts).toEqual([
      expect.objectContaining({
        cohortId: 'cohort-player-a',
        actorId: 'player',
        modelId: 'nova-1',
        subscriptionPlanId: 'player-api-v1',
        activeUsers: 10,
        requestedTokens: 1,
        servedTokens: 1 / 3,
      }),
      expect.objectContaining({
        cohortId: 'cohort-player-b',
        actorId: 'player',
        modelId: 'nova-1',
        subscriptionPlanId: 'player-api-v2',
        activeUsers: 20,
        requestedTokens: 2,
        servedTokens: 1 - 1 / 3,
      }),
      expect.objectContaining({
        cohortId: 'cohort-rival-a',
        actorId: 'rival',
        modelId: 'rival-model',
        subscriptionPlanId: 'rival-api-v1',
        activeUsers: 30,
        requestedTokens: 3,
        servedTokens: 1.25,
      }),
    ]);

    const playerRows = outcome.cohorts.filter(
      (row) => row.actorId === 'player' && row.modelId === 'nova-1',
    );
    expect(playerRows.reduce((sum, row) => sum + row.servedTokens, 0)).toBe(1);
    expect(outcome.reconciliations).toEqual([
      {
        actorId: 'player',
        modelId: 'nova-1',
        cohortRequestedTokens: 3,
        capacityRequestedTokens: 3,
        capacityServedTokens: 1,
        allocatedServedTokens: 1,
        unallocatedServedTokens: 0,
      },
      {
        actorId: 'rival',
        modelId: 'rival-model',
        cohortRequestedTokens: 3,
        capacityRequestedTokens: 3,
        capacityServedTokens: 1.25,
        allocatedServedTokens: 1.25,
        unallocatedServedTokens: 0,
      },
    ]);
    expect(outcome.requestedTokens).toBe(6);
    expect(outcome.servedTokens).toBe(2.25);
    expect(outcome.unservedTokens).toBe(3.75);
    expect(outcome.unallocatedServedTokens).toBe(0);
  });

  it('bills each cohort against its accepted immutable plan version', () => {
    const outcome = createSubscriptionServingAdapter().settle(input());
    const oldPlan = outcome.billing.rows.find(
      (row) => row.cohortId === 'cohort-player-a',
    );
    const newPlan = outcome.billing.rows.find(
      (row) => row.cohortId === 'cohort-player-b',
    );

    expect(oldPlan).toMatchObject({
      subscriptionPlanId: 'player-api-v1',
      baseRevenue: 10,
      overageRevenue: 0,
    });
    expect(newPlan).toMatchObject({
      subscriptionPlanId: 'player-api-v2',
      baseRevenue: 200,
      overageRevenue: (1 - 1 / 3) * 8,
    });
    expect(outcome.billing.servedTokens).toBe(outcome.servedTokens);
  });

  it('reports excess capacity settlement as an unallocated residual and never overserves a cohort', () => {
    const original = input();
    const outcome = createSubscriptionServingAdapter().settle({
      ...original,
      capacityRows: original.capacityRows.map((row) =>
        row.actorId === 'player'
          ? { ...row, requestedTokens: 300, servedTokens: 30 }
          : row,
      ),
    });
    const player = outcome.reconciliations.find(
      (row) => row.actorId === 'player',
    );

    expect(player).toEqual({
      actorId: 'player',
      modelId: 'nova-1',
      cohortRequestedTokens: 3,
      capacityRequestedTokens: 300,
      capacityServedTokens: 30,
      allocatedServedTokens: 3,
      unallocatedServedTokens: 27,
    });
    expect(
      outcome.cohorts
        .filter((row) => row.actorId === 'player')
        .every((row) => row.servedTokens <= row.requestedTokens),
    ).toBe(true);
    expect(outcome.unallocatedServedTokens).toBe(27);
    expect(outcome.billing.servedTokens).toBe(outcome.servedTokens);
  });

  it('is deterministic, actor-neutral, detached, and deeply immutable', () => {
    const original = input();
    const canonical = deepFreeze(structuredClone(original));
    const shuffled = deepFreeze({
      ...structuredClone(original),
      plans: [...original.plans].reverse(),
      cohorts: [...original.cohorts].reverse(),
      cohortDemand: {
        ...original.cohortDemand,
        rows: [...original.cohortDemand.rows].reverse(),
      },
      capacityRows: [...original.capacityRows].reverse(),
    });
    const before = structuredClone({ canonical, shuffled });
    const adapter = createSubscriptionServingAdapter();

    const first = adapter.settle(canonical);
    const replay = adapter.settle(shuffled);

    expect(replay).toEqual(first);
    expect({ canonical, shuffled }).toEqual(before);
    expect(first.cohorts).not.toBe(canonical.cohortDemand.rows);
    expectDeepFrozen(first);
    expect(Object.isFrozen(adapter)).toBe(true);
    expect(first.billing.actors.map((actor) => actor.actorId)).toEqual([
      'player',
      'rival',
    ]);
    expect(
      first.cohorts.find((row) => row.actorId === 'rival')?.servedTokens,
    ).toBe(1.25);
  });

  it('does not read a legacy model price from the serving result', () => {
    const baseline = input();
    const withLegacyPrice = {
      ...baseline,
      capacityRows: baseline.capacityRows.map((row) => ({
        ...row,
        legacyModelPricePerMillionTokens: 999_999,
        price: 999_999,
        revenue: Number.MAX_VALUE,
      })),
    };
    const adapter = createSubscriptionServingAdapter();

    expect(adapter.settle(withLegacyPrice)).toEqual(adapter.settle(baseline));
  });
});

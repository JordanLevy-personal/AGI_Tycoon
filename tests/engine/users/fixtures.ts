import type {
  CohortDemandRules,
} from '../../../src/engine/users/CohortDemandModel';
import type { UserCohort } from '../../../src/engine/users/contracts';

/**
 * Red-first v0.6 shape. The production UserCohort contract must promote this
 * required billing and data-policy provenance field before the allocator can
 * become Green.
 */
export type SubscriptionUserCohort = UserCohort & {
  readonly subscriptionPlanId: string;
};

export const COHORT_DEMAND_RULES = {
  activeWindowDays: 7,
  tokensPerEngineUnit: 1_000_000,
  tailShapeSaturation: 1,
  maximumTailShape: 4,
} as const satisfies CohortDemandRules;

export function userCohort(
  overrides: Partial<SubscriptionUserCohort> = {},
): SubscriptionUserCohort {
  return {
    id: 'cohort-developers-player-1',
    segmentId: 'developers',
    labId: 'player',
    modelId: 'nova-1',
    subscriptionPlanId: 'player-paid-api',
    acquiredDay: 1,
    users: 1_000,
    active7d: 700,
    active30d: 900,
    loyalty: 0.4,
    satisfaction: 0.6,
    awareness: 0.8,
    switchingFriction: 0.3,
    usage: {
      medianTokensPerActiveUser: 100_000,
      tailShape: 1,
      maximumTokensPerUser: 500_000,
    },
    activityBuckets: [{ day: 1, users: 700 }],
    ...overrides,
  };
}

export function deepFreeze<T>(value: T): Readonly<T> {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}

export function expectDeepFrozen(value: unknown): void {
  if (value === null || typeof value !== 'object') return;
  if (!Object.isFrozen(value)) {
    throw new Error('Expected every returned cohort-demand record to be frozen');
  }
  for (const child of Object.values(value as Record<string, unknown>)) {
    expectDeepFrozen(child);
  }
}

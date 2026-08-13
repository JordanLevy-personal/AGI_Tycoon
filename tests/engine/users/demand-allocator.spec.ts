import { describe, expect, it } from 'vitest';
import {
  createDemandAllocator,
  type DemandAllocatorRules,
  type PublicUserOffer,
  type UserAllocationInput,
  type UserFlowRecord,
} from '../../../src/engine/users/DemandAllocator';
import type { UserPopulationState } from '../../../src/engine/users/PopulationSeeder';
import type { Segment } from '../../../src/engine/types';
import {
  deepFreeze,
  expectDeepFrozen,
  userCohort,
  type SubscriptionUserCohort,
} from './fixtures';

const RULES = {
  acquisition: {
    maximumUnallocatedFractionPerDay: 0.25,
  },
  switching: {
    minimumMovableFraction: 0.02,
    maximumMovableFractionPerDay: 0.25,
    offerAdvantageForMaximumRate: 0.5,
  },
  scoreWeights: {
    awareness: 0,
    reliability: 0,
    offerValue: 1,
    trust: 0,
    identityFit: 0,
  },
} as const satisfies DemandAllocatorRules;

function offer(
  overrides: Partial<PublicUserOffer> = {},
): PublicUserOffer {
  return {
    offerId: 'offer-player-nova',
    segmentId: 'developers',
    labId: 'player',
    modelId: 'nova-1',
    subscriptionPlanId: 'player-paid-api',
    publicEvidence: {
      awareness: 1,
      reliability: 0.99,
      offerValue: 1,
      trust: 0.7,
      identityFit: 0.7,
    },
    ...overrides,
  };
}

function emptySegment(segmentId: Segment) {
  return {
    segmentId,
    totalUsers: 0,
    unallocatedUsers: 0,
    initialRelationship: {
      loyalty: 0.2,
      satisfaction: 0.55,
      switchingFriction: 0.15,
    },
    usage: {
      medianTokensPerActiveUser: 100_000,
      tailShape: 1,
      maximumTokensPerUser: 1_000_000,
    },
  } as const;
}

function market(
  overrides: Partial<UserPopulationState> = {},
): UserPopulationState {
  return {
    segmentPopulations: [
      {
        ...emptySegment('developers'),
        totalUsers: 1_200,
        unallocatedUsers: 200,
      },
      emptySegment('enterprise'),
      emptySegment('massMarket'),
    ],
    cohorts: [
      userCohort({
        id: 'cohort-developers-000007',
        segmentId: 'developers',
        labId: 'player',
        modelId: 'nova-1',
        subscriptionPlanId: 'player-paid-api',
        acquiredDay: 1,
        users: 1_000,
        active7d: 700,
        active30d: 900,
        loyalty: 1,
        switchingFriction: 1,
      }),
    ],
    nextCohortSequence: 41,
    maximumCohorts: 256,
    ...overrides,
  };
}

function input(overrides: Partial<UserAllocationInput> = {}): UserAllocationInput {
  return {
    day: 40,
    market: market(),
    offers: [
      offer(),
      offer({
        offerId: 'offer-rival-frontier',
        labId: 'rival-frontier',
        modelId: 'frontier-2',
        subscriptionPlanId: 'frontier-free-tier',
        publicEvidence: {
          awareness: 1,
          reliability: 0.99,
          offerValue: 1.5,
          trust: 0.7,
          identityFit: 0.7,
        },
      }),
    ],
    ...overrides,
  };
}

function reconciles(flow: UserFlowRecord): boolean {
  return (
    flow.usersBefore +
      flow.acquiredUsers +
      flow.switchedInUsers -
      flow.switchedOutUsers -
      flow.churnedUsers ===
    flow.usersAfter
  );
}

function assignedUsers(
  cohorts: readonly SubscriptionUserCohort[],
  segmentId: Segment,
): number {
  return cohorts
    .filter((cohort) => cohort.segmentId === segmentId)
    .reduce((total, cohort) => total + cohort.users, 0);
}

describe('v0.6 DemandAllocator contract', () => {
  it('defers new assignments when the durable cohort sequence is exhausted', () => {
    const source = input({
      market: market({ nextCohortSequence: Number.MAX_SAFE_INTEGER }),
    });
    const before = structuredClone(source);

    const outcome = createDemandAllocator(RULES).allocate(source);

    expect(source).toEqual(before);
    expect(outcome.market.nextCohortSequence).toBe(Number.MAX_SAFE_INTEGER);
    expect(outcome.market.cohorts).toHaveLength(1);
    expect(outcome.capacity.deferredAcquisitionUsers).toBe(50);
    expect(outcome.capacity.deferredSwitchingUsers).toBe(20);
  });

  it('allocates only finite new users and the movable installed users across labs and models', () => {
    const outcome = createDemandAllocator(RULES).allocate(input());
    const source = outcome.market.cohorts.find(
      (cohort) => cohort.id === 'cohort-developers-000007',
    )!;
    const target = outcome.market.cohorts.find(
      (cohort) => cohort.id === 'cohort-developers-000041',
    )!;
    const developerPopulation = outcome.market.segmentPopulations.find(
      (segment) => segment.segmentId === 'developers',
    )!;

    expect(source.users).toBe(980);
    expect(target).toEqual(
      expect.objectContaining({
        id: 'cohort-developers-000041',
        segmentId: 'developers',
        labId: 'rival-frontier',
        modelId: 'frontier-2',
        subscriptionPlanId: 'frontier-free-tier',
        acquiredDay: 40,
        users: 70,
      }),
    );
    expect(outcome.market.nextCohortSequence).toBe(42);
    expect(developerPopulation.unallocatedUsers).toBe(150);
    expect(
      assignedUsers(
        outcome.market.cohorts as readonly SubscriptionUserCohort[],
        'developers',
      ) + developerPopulation.unallocatedUsers,
    ).toBe(developerPopulation.totalUsers);
    expect(
      outcome.flows.reduce((total, flow) => total + flow.acquiredUsers, 0),
    ).toBe(50);
    expect(
      outcome.flows.reduce((total, flow) => total + flow.switchedOutUsers, 0),
    ).toBe(20);
    expect(outcome.capacity.deferredAcquisitionUsers).toBe(0);
    expect(outcome.capacity.deferredSwitchingUsers).toBe(0);
  });

  it('shares finite acquisition across materially competitive public offers', () => {
    const outcome = createDemandAllocator(RULES).allocate(
      input({
        offers: [
          offer(),
          offer({
            offerId: 'offer-rival-frontier',
            labId: 'rival-frontier',
            modelId: 'frontier-2',
            subscriptionPlanId: 'frontier-free-tier',
            publicEvidence: {
              awareness: 1,
              reliability: 0.99,
              offerValue: 1.1,
              trust: 0.7,
              identityFit: 0.7,
            },
          }),
        ],
      }),
    );
    const acquiredByLab = new Map<string, number>();
    for (const flow of outcome.flows) {
      acquiredByLab.set(
        flow.labId,
        (acquiredByLab.get(flow.labId) ?? 0) + flow.acquiredUsers,
      );
    }

    expect(acquiredByLab.get('player')).toBeGreaterThan(0);
    expect(acquiredByLab.get('rival-frontier')).toBeGreaterThan(
      acquiredByLab.get('player') ?? 0,
    );
    expect(
      outcome.flows.reduce((total, flow) => total + flow.acquiredUsers, 0),
    ).toBe(50);
    expect(
      assignedUsers(
        outcome.market.cohorts as readonly SubscriptionUserCohort[],
        'developers',
      ) +
        outcome.market.segmentPopulations.find(
          (segment) => segment.segmentId === 'developers',
        )!.unallocatedUsers,
    ).toBe(1_200);
  });

  it('population-weights newcomers instead of granting a mature cohort relationship and activity', () => {
    const source = input({
      offers: [offer()],
    });
    const sourceSnapshot = structuredClone(source);
    const outcome = createDemandAllocator(RULES).allocate(source);
    const cohort = outcome.market.cohorts.find(
      (entry) => entry.id === 'cohort-developers-000007',
    )!;

    expect(cohort.users).toBe(1_050);
    expect(cohort.loyalty).toBeCloseTo((1_000 * 1 + 50 * 0.2) / 1_050, 12);
    expect(cohort.satisfaction).toBeCloseTo(
      (1_000 * 0.6 + 50 * 0.55) / 1_050,
      12,
    );
    expect(cohort.awareness).toBeCloseTo(
      (1_000 * 0.8 + 50 * 1) / 1_050,
      12,
    );
    expect(cohort.switchingFriction).toBeCloseTo(
      (1_000 * 1 + 50 * 0.15) / 1_050,
      12,
    );
    expect(cohort.active7d).toBe(700);
    expect(cohort.active30d).toBe(900);
    expect(
      outcome.market.segmentPopulations.find(
        (segment) => segment.segmentId === 'developers',
      )!.unallocatedUsers + assignedUsers(
        outcome.market.cohorts as readonly SubscriptionUserCohort[],
        'developers',
      ),
    ).toBe(1_200);
    expect(source).toEqual(sourceSnapshot);
    expectDeepFrozen(outcome);
  });

  it('transfers switching users with their relationship and activity evidence', () => {
    const mature = market({
      segmentPopulations: [
        {
          ...emptySegment('developers'),
          totalUsers: 1_100,
          unallocatedUsers: 0,
        },
        emptySegment('enterprise'),
        emptySegment('massMarket'),
      ],
      cohorts: [
        userCohort({
          id: 'cohort-developers-000007',
          segmentId: 'developers',
          labId: 'player',
          modelId: 'nova-1',
          subscriptionPlanId: 'player-paid-api',
          users: 1_000,
          active7d: 700,
          active30d: 900,
          loyalty: 1,
          satisfaction: 0.9,
          awareness: 1,
          switchingFriction: 1,
          activityBuckets: [{ day: 39, users: 700 }],
        }),
        userCohort({
          id: 'cohort-developers-000008',
          segmentId: 'developers',
          labId: 'rival-frontier',
          modelId: 'frontier-2',
          subscriptionPlanId: 'frontier-free-tier',
          users: 100,
          active7d: 50,
          active30d: 80,
          loyalty: 0.1,
          satisfaction: 0.2,
          awareness: 0.3,
          switchingFriction: 0.1,
          activityBuckets: [{ day: 39, users: 50 }],
        }),
      ],
    });
    const outcome = createDemandAllocator(RULES).allocate(
      input({
        market: mature,
        offers: [
          offer({ publicEvidence: { ...offer().publicEvidence, offerValue: 1.5 } }),
          offer({
            offerId: 'offer-rival-frontier',
            labId: 'rival-frontier',
            modelId: 'frontier-2',
            subscriptionPlanId: 'frontier-free-tier',
            publicEvidence: { ...offer().publicEvidence, offerValue: 1 },
          }),
        ],
      }),
    );
    const target = outcome.market.cohorts.find(
      (cohort) => cohort.id === 'cohort-developers-000007',
    )!;
    const source = outcome.market.cohorts.find(
      (cohort) => cohort.id === 'cohort-developers-000008',
    )!;
    const switched = outcome.flows.find(
      (flow) => flow.cohortId === source.id,
    )!.switchedOutUsers;

    expect(switched).toBeGreaterThan(0);
    expect(target.loyalty).toBeCloseTo(
      (1_000 * 1 + switched * 0.1) / (1_000 + switched),
      12,
    );
    expect(target.satisfaction).toBeCloseTo(
      (1_000 * 0.9 + switched * 0.2) / (1_000 + switched),
      12,
    );
    expect(target.active7d).toBeGreaterThan(700);
    expect(source.active7d).toBeLessThan(50);
    expect(
      outcome.flows.reduce((total, flow) => total + flow.switchedInUsers, 0),
    ).toBe(
      outcome.flows.reduce((total, flow) => total + flow.switchedOutUsers, 0),
    );
  });

  it('emits exact actor and cohort flow records with zero-sum switching', () => {
    const outcome = createDemandAllocator(RULES).allocate(input());
    const sourceFlow = outcome.flows.find(
      (flow) => flow.cohortId === 'cohort-developers-000007',
    )!;
    const targetFlow = outcome.flows.find(
      (flow) => flow.cohortId === 'cohort-developers-000041',
    )!;

    expect(sourceFlow).toEqual({
      day: 40,
      segmentId: 'developers',
      cohortId: 'cohort-developers-000007',
      labId: 'player',
      modelId: 'nova-1',
      subscriptionPlanId: 'player-paid-api',
      usersBefore: 1_000,
      acquiredUsers: 0,
      switchedInUsers: 0,
      switchedOutUsers: 20,
      churnedUsers: 0,
      usersAfter: 980,
    });
    expect(targetFlow).toEqual({
      day: 40,
      segmentId: 'developers',
      cohortId: 'cohort-developers-000041',
      labId: 'rival-frontier',
      modelId: 'frontier-2',
      subscriptionPlanId: 'frontier-free-tier',
      usersBefore: 0,
      acquiredUsers: 50,
      switchedInUsers: 20,
      switchedOutUsers: 0,
      churnedUsers: 0,
      usersAfter: 70,
    });
    expect(outcome.flows.every(reconciles)).toBe(true);
    expect(
      outcome.flows.reduce((total, flow) => total + flow.switchedInUsers, 0),
    ).toBe(
      outcome.flows.reduce(
        (total, flow) => total + flow.switchedOutUsers,
        0,
      ),
    );
  });

  it('uses only named public offer evidence and keeps every score explained', () => {
    const outcome = createDemandAllocator(RULES).allocate(input());

    expect(outcome.offerScores.map((entry) => entry.offerId)).toEqual([
      'offer-player-nova',
      'offer-rival-frontier',
    ]);
    for (const offerScore of outcome.offerScores) {
      expect(offerScore.contributions.map((entry) => entry.sourceKind)).toEqual([
        'awareness',
        'reliability',
        'offer-value',
        'trust',
        'identity-fit',
      ]);
      expect(offerScore.score).toBeCloseTo(
        offerScore.contributions.reduce(
          (total, contribution) => total + contribution.contribution,
          0,
        ),
        12,
      );
      expect(
        offerScore.contributions.every(
          (contribution) =>
            Number.isFinite(contribution.input) &&
            Number.isFinite(contribution.weight) &&
            Number.isFinite(contribution.contribution),
        ),
      ).toBe(true);
    }
  });

  it('keeps the movable floor even at maximum loyalty and switching friction', () => {
    const outcome = createDemandAllocator(RULES).allocate(input());
    const sourceFlow = outcome.flows.find(
      (flow) => flow.cohortId === 'cohort-developers-000007',
    )!;

    expect(sourceFlow.switchedOutUsers).toBe(
      Math.ceil(1_000 * RULES.switching.minimumMovableFraction),
    );
    expect(sourceFlow.switchedOutUsers).toBeLessThanOrEqual(
      Math.ceil(1_000 * RULES.switching.maximumMovableFractionPerDay),
    );
  });

  it('keeps explicitly locked cohorts out of switching with actor-neutral immutable input', () => {
    const locked = deepFreeze({
      ...input(),
      lockedCohortIds: ['cohort-developers-000007'],
    });
    const before = structuredClone(locked);
    const allocator = createDemandAllocator(RULES);

    const player = allocator.allocate(locked);
    const source = player.flows.find(
      (flow) => flow.cohortId === 'cohort-developers-000007',
    );

    expect(source?.switchedOutUsers).toBe(0);
    expect(
      player.flows.reduce((total, flow) => total + flow.switchedOutUsers, 0),
    ).toBe(0);
    expect(locked).toEqual(before);
    expectDeepFrozen(player);

    const substituted = allocator.allocate({
      ...structuredClone(locked),
      market: {
        ...structuredClone(locked.market),
        cohorts: locked.market.cohorts.map((cohort) => ({
          ...cohort,
          labId:
            cohort.labId === 'player'
              ? 'rival-frontier'
              : cohort.labId === 'rival-frontier'
                ? 'player'
                : cohort.labId,
        })),
      },
      offers: locked.offers.map((entry) => ({
        ...entry,
        labId:
          entry.labId === 'player'
            ? 'rival-frontier'
            : entry.labId === 'rival-frontier'
              ? 'player'
              : entry.labId,
      })),
    });
    const normalized = {
      ...structuredClone(substituted),
      market: {
        ...structuredClone(substituted.market),
        cohorts: substituted.market.cohorts.map((cohort) => ({
          ...cohort,
          labId:
            cohort.labId === 'player'
              ? 'rival-frontier'
              : cohort.labId === 'rival-frontier'
                ? 'player'
                : cohort.labId,
        })),
      },
      flows: substituted.flows.map((flow) => ({
        ...flow,
        labId:
          flow.labId === 'player'
            ? 'rival-frontier'
            : flow.labId === 'rival-frontier'
              ? 'player'
              : flow.labId,
      })),
    };
    expect(normalized).toEqual(player);
  });

  it('merges compatible assignment buckets and keeps total cohort state bounded', () => {
    const compatible = [
      userCohort({
        id: 'cohort-developers-000009',
        users: 40,
        active7d: 28,
        active30d: 36,
        activityBuckets: [{ day: 1, users: 28 }],
      }),
      userCohort({
        id: 'cohort-developers-000008',
        users: 60,
        active7d: 42,
        active30d: 54,
        activityBuckets: [{ day: 1, users: 42 }],
      }),
    ];
    const source = market({
      segmentPopulations: [
        {
          ...emptySegment('developers'),
          totalUsers: 100,
          unallocatedUsers: 0,
        },
        emptySegment('enterprise'),
        emptySegment('massMarket'),
      ],
      cohorts: compatible,
      maximumCohorts: 2,
    });

    const outcome = createDemandAllocator(RULES).allocate({
      day: 40,
      market: source,
      offers: [offer()],
    });

    expect(outcome.market.cohorts).toHaveLength(1);
    expect(outcome.market.cohorts[0]).toEqual(
      expect.objectContaining({
        id: 'cohort-developers-000008',
        users: 100,
        active7d: 70,
        active30d: 90,
      }),
    );
    expect(outcome.market.cohorts.length).toBeLessThanOrEqual(
      outcome.market.maximumCohorts,
    );
    expect(outcome.capacity.cohortsBefore).toBe(2);
    expect(outcome.capacity.cohortsAfter).toBe(1);
  });

  it('defers acquisition and switching when the cap is full and no compatible bucket exists', () => {
    const cappedInput = input({
      market: market({ maximumCohorts: 1 }),
    });

    const outcome = createDemandAllocator(RULES).allocate(cappedInput);

    expect(outcome.market.cohorts).toHaveLength(1);
    expect(outcome.market.cohorts[0]!.users).toBe(1_000);
    expect(outcome.market.nextCohortSequence).toBe(41);
    expect(
      outcome.market.segmentPopulations.find(
        (segment) => segment.segmentId === 'developers',
      )!.unallocatedUsers,
    ).toBe(200);
    expect(outcome.capacity).toEqual({
      maximumCohorts: 1,
      cohortsBefore: 1,
      cohortsAfter: 1,
      deferredAcquisitionUsers: 50,
      deferredSwitchingUsers: 20,
    });
    expect(outcome.flows.every((flow) => reconciles(flow))).toBe(true);
  });

  it('is canonical, immutable, and substitutes player and rival identities', () => {
    const canonical = deepFreeze(input());
    const reordered = deepFreeze({
      ...structuredClone(canonical),
      market: {
        ...structuredClone(canonical.market),
        segmentPopulations: [...canonical.market.segmentPopulations].reverse(),
        cohorts: [...canonical.market.cohorts].reverse(),
      },
      offers: [...canonical.offers].reverse(),
    });
    const before = structuredClone({ canonical, reordered });
    const allocator = createDemandAllocator(deepFreeze(structuredClone(RULES)));
    const first = allocator.allocate(canonical);
    const replay = allocator.allocate(structuredClone(canonical));
    const reversed = allocator.allocate(reordered);

    expect(replay).toEqual(first);
    expect(reversed).toEqual(first);
    expect({ canonical, reordered }).toEqual(before);
    expectDeepFrozen(first);

    const swapped = {
      ...structuredClone(canonical),
      market: {
        ...structuredClone(canonical.market),
        cohorts: canonical.market.cohorts.map((cohort) => ({
          ...cohort,
          labId:
            cohort.labId === 'player'
              ? 'rival-frontier'
              : cohort.labId === 'rival-frontier'
                ? 'player'
                : cohort.labId,
        })),
      },
      offers: canonical.offers.map((entry) => ({
        ...entry,
        labId:
          entry.labId === 'player'
            ? 'rival-frontier'
            : entry.labId === 'rival-frontier'
              ? 'player'
              : entry.labId,
      })),
    };
    const substituted = allocator.allocate(swapped);
    const normalized = {
      ...structuredClone(substituted),
      market: {
        ...structuredClone(substituted.market),
        cohorts: substituted.market.cohorts.map((cohort) => ({
          ...cohort,
          labId:
            cohort.labId === 'player'
              ? 'rival-frontier'
              : cohort.labId === 'rival-frontier'
                ? 'player'
                : cohort.labId,
        })),
      },
      flows: substituted.flows.map((flow) => ({
        ...flow,
        labId:
          flow.labId === 'player'
            ? 'rival-frontier'
            : flow.labId === 'rival-frontier'
              ? 'player'
              : flow.labId,
      })),
    };

    expect(normalized).toEqual(first);
  });
});

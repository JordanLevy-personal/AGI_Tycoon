import { streamDraw } from '../rng.js';
import type { Segment } from '../types.js';
import type {
  InitialUserRelationship,
  SegmentPopulationState,
  UsageDistribution,
  UserCohort,
  UserPopulationState,
} from './contracts.js';

export type {
  SegmentPopulationState,
  UserPopulationState,
} from './contracts.js';

export interface SegmentPopulationRules {
  readonly segmentId: Segment;
  readonly initialUsers: number;
  readonly initialVariationFraction: number;
  readonly maximumUsers: number;
  readonly organicUsersPerDay: number;
  readonly organicVariationFraction: number;
  readonly initialRelationship: InitialUserRelationship;
  readonly usage: UsageDistribution;
}

export interface PopulationSeederRules {
  readonly maximumCohorts: number;
  readonly segments: readonly SegmentPopulationRules[];
}

/** One stable aggregate draw. Population code never draws once per person. */
export type StablePopulationDraw = (
  seed: number,
  stream: string,
  coords?: readonly number[],
) => number;

export interface PopulationSeedInput {
  readonly gameSeed: number;
  readonly day: number;
}

export interface PopulationAdvanceInput extends PopulationSeedInput {
  readonly market: UserPopulationState;
}

export interface PopulationAddition {
  readonly segmentId: Segment;
  readonly usersAdded: number;
  readonly populationBefore: number;
  readonly populationAfter: number;
}

export interface PopulationAdvanceOutcome {
  readonly market: UserPopulationState;
  readonly additions: readonly PopulationAddition[];
}

export interface PopulationSeeder {
  seed(input: PopulationSeedInput): UserPopulationState;
  advance(input: PopulationAdvanceInput): PopulationAdvanceOutcome;
}

const SEGMENT_COORDINATE: Readonly<Record<Segment, number>> = Object.freeze({
  developers: 1,
  enterprise: 2,
  massMarket: 3,
});

function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function nonnegativeInteger(value: number): number {
  return Math.min(
    Number.MAX_SAFE_INTEGER,
    Math.max(0, Math.round(finite(value))),
  );
}

function positiveInteger(value: number): number {
  return Math.max(1, nonnegativeInteger(value));
}

function unit(value: number): number {
  return Math.min(1, Math.max(0, finite(value, 0.5)));
}

function boundedFraction(value: number): number {
  return Math.min(1, Math.max(0, finite(value)));
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}

function normalizedRelationship(
  relationship: InitialUserRelationship,
): InitialUserRelationship {
  return {
    loyalty: boundedFraction(relationship.loyalty),
    satisfaction: boundedFraction(relationship.satisfaction),
    switchingFriction: boundedFraction(relationship.switchingFriction),
  };
}

function normalizedUsage(usage: UsageDistribution): UsageDistribution {
  const median = Math.max(0, finite(usage.medianTokensPerActiveUser));
  return {
    medianTokensPerActiveUser: median,
    tailShape: Math.max(0, finite(usage.tailShape)),
    maximumTokensPerUser: Math.max(
      median,
      Math.max(0, finite(usage.maximumTokensPerUser)),
    ),
  };
}

function normalizedRules(
  rules: PopulationSeederRules,
): {
  readonly maximumCohorts: number;
  readonly segments: readonly SegmentPopulationRules[];
} {
  const bySegment = new Map<Segment, SegmentPopulationRules>();
  for (const rule of rules.segments) {
    const maximumUsers = nonnegativeInteger(rule.maximumUsers);
    bySegment.set(rule.segmentId, {
      segmentId: rule.segmentId,
      initialUsers: Math.min(maximumUsers, nonnegativeInteger(rule.initialUsers)),
      initialVariationFraction: boundedFraction(
        rule.initialVariationFraction,
      ),
      maximumUsers,
      organicUsersPerDay: nonnegativeInteger(rule.organicUsersPerDay),
      organicVariationFraction: boundedFraction(
        rule.organicVariationFraction,
      ),
      initialRelationship: normalizedRelationship(rule.initialRelationship),
      usage: normalizedUsage(rule.usage),
    });
  }
  return {
    maximumCohorts: positiveInteger(rules.maximumCohorts),
    segments: [...bySegment.values()].sort((left, right) =>
      left.segmentId.localeCompare(right.segmentId),
    ),
  };
}

function variedInteger(
  baseline: number,
  fraction: number,
  draw: number,
): number {
  const multiplier = 1 + (unit(draw) * 2 - 1) * fraction;
  return nonnegativeInteger(baseline * multiplier);
}

function copyCohort(cohort: UserCohort): UserCohort {
  return {
    ...cohort,
    usage: { ...cohort.usage },
    activityBuckets: cohort.activityBuckets.map((bucket) => ({ ...bucket })),
  };
}

function copyPopulation(segment: SegmentPopulationState): SegmentPopulationState {
  return {
    ...segment,
    initialRelationship: { ...segment.initialRelationship },
    usage: { ...segment.usage },
  };
}

function seedMarket(
  input: PopulationSeedInput,
  rules: ReturnType<typeof normalizedRules>,
  draw: StablePopulationDraw,
): UserPopulationState {
  const segmentPopulations = rules.segments.map((segment) => {
    const varied = variedInteger(
      segment.initialUsers,
      segment.initialVariationFraction,
      draw(input.gameSeed, 'v0.6-user-population-initial', [
        SEGMENT_COORDINATE[segment.segmentId],
      ]),
    );
    const totalUsers = Math.min(segment.maximumUsers, varied);
    return {
      segmentId: segment.segmentId,
      totalUsers,
      unallocatedUsers: totalUsers,
      initialRelationship: { ...segment.initialRelationship },
      usage: { ...segment.usage },
    };
  });
  return deepFreeze({
    segmentPopulations,
    cohorts: [],
    nextCohortSequence: 1,
    maximumCohorts: rules.maximumCohorts,
  });
}

function advanceMarket(
  input: PopulationAdvanceInput,
  rules: ReturnType<typeof normalizedRules>,
  draw: StablePopulationDraw,
): PopulationAdvanceOutcome {
  const priorBySegment = new Map(
    input.market.segmentPopulations.map((segment) => [
      segment.segmentId,
      segment,
    ]),
  );
  const additions: PopulationAddition[] = [];
  const segmentPopulations = rules.segments.map((rule) => {
    const prior = priorBySegment.get(rule.segmentId) ?? {
      segmentId: rule.segmentId,
      totalUsers: 0,
      unallocatedUsers: 0,
      initialRelationship: rule.initialRelationship,
      usage: rule.usage,
    };
    const populationBefore = Math.min(
      rule.maximumUsers,
      nonnegativeInteger(prior.totalUsers),
    );
    const unallocatedBefore = Math.min(
      populationBefore,
      nonnegativeInteger(prior.unallocatedUsers),
    );
    const requested = variedInteger(
      rule.organicUsersPerDay,
      rule.organicVariationFraction,
      draw(input.gameSeed, 'v0.6-user-population-organic', [
        SEGMENT_COORDINATE[rule.segmentId],
        nonnegativeInteger(input.day),
      ]),
    );
    const usersAdded = Math.min(
      requested,
      rule.maximumUsers - populationBefore,
    );
    const populationAfter = populationBefore + usersAdded;
    additions.push({
      segmentId: rule.segmentId,
      usersAdded,
      populationBefore,
      populationAfter,
    });
    return {
      ...copyPopulation(prior),
      totalUsers: populationAfter,
      unallocatedUsers: unallocatedBefore + usersAdded,
    };
  });

  return deepFreeze({
    market: {
      segmentPopulations,
      cohorts: [...input.market.cohorts]
        .sort((left, right) => left.id.localeCompare(right.id))
        .map(copyCohort),
      nextCohortSequence: positiveInteger(input.market.nextCohortSequence),
      maximumCohorts: positiveInteger(input.market.maximumCohorts),
    },
    additions,
  });
}

/** Create the pure, deterministic finite-population source. */
export function createPopulationSeeder(
  inputRules: PopulationSeederRules,
  draw: StablePopulationDraw = streamDraw,
): PopulationSeeder {
  const rules = normalizedRules(inputRules);
  return Object.freeze({
    seed(input: PopulationSeedInput): UserPopulationState {
      return seedMarket(input, rules, draw);
    },
    advance(input: PopulationAdvanceInput): PopulationAdvanceOutcome {
      return advanceMarket(input, rules, draw);
    },
  });
}

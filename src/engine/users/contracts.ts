import type { Segment } from '../types.js';

/** Bounded tokens used by one active person during one projected day. */
export interface UsageDistribution {
  readonly medianTokensPerActiveUser: number;
  readonly tailShape: number;
  readonly maximumTokensPerUser: number;
}

/** One durable trailing-activity entry used by later retention slices. */
export interface ActivityBucket {
  readonly day: number;
  readonly users: number;
}

/**
 * A deterministic group of users assigned to one actor, model, and segment.
 *
 * Cohorts are value records. User-domain services return detached replacements
 * and never change a record supplied by a caller.
 */
export interface UserCohort {
  readonly id: string;
  readonly segmentId: Segment;
  readonly labId: string;
  readonly modelId: string;
  /** Immutable billing and data-policy terms accepted by this cohort. */
  readonly subscriptionPlanId: string;
  readonly acquiredDay: number;
  readonly users: number;
  readonly active7d: number;
  readonly active30d: number;
  readonly loyalty: number;
  readonly satisfaction: number;
  readonly awareness: number;
  readonly switchingFriction: number;
  readonly usage: UsageDistribution;
  readonly activityBuckets: readonly ActivityBucket[];
}

/** Initial relationship values attached to newly allocated segment users. */
export interface InitialUserRelationship {
  readonly loyalty: number;
  readonly satisfaction: number;
  readonly switchingFriction: number;
}

/** One finite segment population in the global user ledger. */
export interface SegmentPopulationState {
  readonly segmentId: Segment;
  readonly totalUsers: number;
  readonly unallocatedUsers: number;
  readonly initialRelationship: InitialUserRelationship;
  readonly usage: UsageDistribution;
}

/** The bounded global user ledger. Switching can cross actor boundaries. */
export interface UserPopulationState {
  readonly segmentPopulations: readonly SegmentPopulationState[];
  readonly cohorts: readonly UserCohort[];
  readonly nextCohortSequence: number;
  readonly maximumCohorts: number;
}

export interface CohortDemandInput {
  readonly day: number;
  readonly cohorts: readonly UserCohort[];
}

/** Demand in the engine's configured token unit for one cohort. */
export interface CohortDemandRow {
  readonly cohortId: string;
  readonly activeUsers: number;
  readonly requestedTokens: number;
}

export interface CohortDemandOutcome {
  readonly rows: readonly CohortDemandRow[];
  readonly activeUsers: number;
  readonly requestedTokens: number;
}

export interface CohortDemandModel {
  project(input: CohortDemandInput): CohortDemandOutcome;
}

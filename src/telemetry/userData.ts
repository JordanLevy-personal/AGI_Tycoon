import type { Segment } from '../engine/types.js';
import type {
  LoyaltyContribution,
  RelationshipState,
} from '../engine/users/LoyaltyModel.js';
import type { RetentionReason } from '../engine/users/RetentionModel.js';
import type {
  CorpusQualityReason,
  DataDomain,
  DataProvenance,
  DataRetention,
  SyntheticDataReason,
} from '../engine/data/contracts.js';

export type TelemetryUserDataActorKind = 'player' | 'rival';

/** One settled cohort snapshot after allocation, service, and retention. */
export interface TelemetryCohortDailyState {
  readonly day: number;
  readonly actorId: string;
  readonly actorKind: TelemetryUserDataActorKind;
  readonly cohortId: string;
  readonly segmentId: Segment;
  readonly modelId: string;
  readonly subscriptionPlanId: string;
  readonly usersBefore: number;
  readonly usersAfter: number;
  readonly activeToday: number;
  readonly active7d: number;
  readonly active30d: number;
  readonly requestedTokens: number;
  readonly servedTokens: number;
  readonly relationshipBefore: RelationshipState;
  readonly relationshipAfter: RelationshipState;
  readonly retentionReasons: readonly RetentionReason[];
  readonly loyaltyContributions: readonly LoyaltyContribution[];
}

/** Exact finite-population movements for one cohort on one day. */
export interface TelemetryUserFlow {
  readonly day: number;
  readonly cohortId: string;
  readonly segmentId: Segment;
  readonly actorId: string;
  readonly modelId: string;
  readonly subscriptionPlanId: string;
  readonly usersBefore: number;
  readonly acquiredUsers: number;
  readonly switchedInUsers: number;
  readonly switchedOutUsers: number;
  readonly churnedUsers: number;
  readonly usersAfter: number;
}

/** Settled usage-data eligibility, consent, and relationship consequence. */
export interface TelemetryDataPolicyOutcome {
  readonly day: number;
  readonly actorId: string;
  readonly actorKind: TelemetryUserDataActorKind;
  readonly cohortId: string;
  readonly segmentId: Segment;
  readonly modelId: string;
  readonly subscriptionPlanId: string;
  readonly policyId: string;
  readonly retention: DataRetention;
  readonly servedTokens: number;
  readonly eligibleTokens: number;
  readonly retainedTokens: number;
  readonly corpusTokensB: number;
  readonly consentRate: number;
  readonly consentQuality: number;
  readonly requestedTrustDelta: number;
  readonly appliedTrustDelta: number;
  readonly requestedSatisfactionDelta: number;
  readonly appliedSatisfactionDelta: number;
}

/** One provenance-aware corpus slice plus its aggregate usable-data result. */
export interface TelemetryCorpusSliceState {
  readonly day: number;
  readonly actorId: string;
  readonly actorKind: TelemetryUserDataActorKind;
  readonly sourceId: string;
  /** Whether this owned slice contributed to the day's aggregate quality. */
  readonly selected: boolean;
  readonly provenance: DataProvenance;
  readonly domain: DataDomain;
  readonly tokensB: number;
  readonly tokensAddedB: number;
  readonly quality: number;
  readonly freshness: number;
  readonly consentQuality: number;
  readonly totalTokensB: number;
  readonly usableTokensB: number;
  readonly usableQuality: number;
  readonly collapseRisk: number;
  readonly reasons: readonly CorpusQualityReason[];
}

/** One bounded synthetic-data program settlement. */
export interface TelemetrySyntheticSettlement {
  readonly day: number;
  readonly actorId: string;
  readonly actorKind: TelemetryUserDataActorKind;
  readonly programId: string;
  readonly generatorModelId: string;
  readonly requestedCompute: number;
  readonly computeConsumed: number;
  readonly cashRequested: number;
  readonly cashConsumed: number;
  readonly baseOutputTokensB: number;
  readonly outputTokensB: number;
  readonly outputQuality: number;
  readonly curationProgramId?: string;
  readonly curationStrength: number;
  readonly reasons: readonly SyntheticDataReason[];
}

export type SequencedTelemetryCohortDailyState =
  TelemetryCohortDailyState & { readonly seq: number };
export type SequencedTelemetryUserFlow = TelemetryUserFlow & {
  readonly seq: number;
};
export type SequencedTelemetryDataPolicyOutcome =
  TelemetryDataPolicyOutcome & { readonly seq: number };
export type SequencedTelemetryCorpusSliceState =
  TelemetryCorpusSliceState & { readonly seq: number };
export type SequencedTelemetrySyntheticSettlement =
  TelemetrySyntheticSettlement & { readonly seq: number };

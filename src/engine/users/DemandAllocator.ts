import type { Segment } from '../types.js';
import type {
  SegmentPopulationState,
  UserCohort,
  UserPopulationState,
} from './contracts.js';

export interface DemandAllocatorRules {
  readonly acquisition: {
    readonly maximumUnallocatedFractionPerDay: number;
  };
  readonly switching: {
    readonly minimumMovableFraction: number;
    readonly maximumMovableFractionPerDay: number;
    readonly offerAdvantageForMaximumRate: number;
  };
  readonly scoreWeights: {
    readonly awareness: number;
    readonly reliability: number;
    readonly offerValue: number;
    readonly trust: number;
    readonly identityFit: number;
  };
}

export interface PublicOfferEvidence {
  readonly awareness: number;
  readonly reliability: number;
  readonly offerValue: number;
  readonly trust: number;
  readonly identityFit: number;
}

export interface PublicUserOffer {
  readonly offerId: string;
  readonly segmentId: Segment;
  readonly labId: string;
  readonly modelId: string;
  readonly subscriptionPlanId: string;
  readonly publicEvidence: PublicOfferEvidence;
}

export interface UserAllocationInput {
  readonly day: number;
  readonly market: UserPopulationState;
  readonly offers: readonly PublicUserOffer[];
  readonly lockedCohortIds?: readonly string[];
}

export type OfferScoreContributionKind =
  | 'awareness'
  | 'reliability'
  | 'offer-value'
  | 'trust'
  | 'identity-fit';

export interface OfferScoreContribution {
  readonly sourceKind: OfferScoreContributionKind;
  readonly input: number;
  readonly weight: number;
  readonly contribution: number;
}

export interface PublicOfferScore {
  readonly offerId: string;
  readonly segmentId: Segment;
  readonly modelId: string;
  readonly subscriptionPlanId: string;
  readonly score: number;
  readonly contributions: readonly OfferScoreContribution[];
}

export interface UserFlowRecord {
  readonly day: number;
  readonly segmentId: Segment;
  readonly cohortId: string;
  readonly labId: string;
  readonly modelId: string;
  readonly subscriptionPlanId: string;
  readonly usersBefore: number;
  readonly acquiredUsers: number;
  readonly switchedInUsers: number;
  readonly switchedOutUsers: number;
  readonly churnedUsers: number;
  readonly usersAfter: number;
}

export interface AllocationCapacityRecord {
  readonly maximumCohorts: number;
  readonly cohortsBefore: number;
  readonly cohortsAfter: number;
  readonly deferredAcquisitionUsers: number;
  readonly deferredSwitchingUsers: number;
}

export interface UserAllocationOutcome {
  readonly market: UserPopulationState;
  readonly flows: readonly UserFlowRecord[];
  readonly offerScores: readonly PublicOfferScore[];
  readonly capacity: AllocationCapacityRecord;
}

export interface DemandAllocator {
  allocate(input: UserAllocationInput): UserAllocationOutcome;
}

interface NormalizedRules {
  readonly acquisitionFraction: number;
  readonly minimumMovableFraction: number;
  readonly maximumMovableFraction: number;
  readonly advantageForMaximumRate: number;
  readonly scoreWeights: DemandAllocatorRules['scoreWeights'];
}

interface MutableCohort extends UserCohort {
  users: number;
  active7d: number;
  active30d: number;
  loyalty: number;
  satisfaction: number;
  awareness: number;
  switchingFriction: number;
  activityBuckets: { day: number; users: number }[];
}

interface MutableFlow extends UserFlowRecord {
  acquiredUsers: number;
  switchedInUsers: number;
  switchedOutUsers: number;
  usersAfter: number;
}

interface Assignment {
  readonly segment: SegmentPopulationState;
  readonly offer: PublicUserOffer;
  readonly cohort: MutableCohort;
  readonly flow: MutableFlow;
}

interface AcquisitionShare {
  readonly offer: PublicUserOffer;
  readonly users: number;
}

interface IncomingCohortEvidence {
  readonly loyalty: number;
  readonly satisfaction: number;
  readonly awareness: number;
  readonly switchingFriction: number;
  readonly active7d: number;
  readonly active30d: number;
  readonly activityBuckets: readonly { day: number; users: number }[];
}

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

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, finite(value, minimum)));
}

function boundedFraction(value: number): number {
  return clamp(value, 0, 1);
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

function normalizeRules(rules: DemandAllocatorRules): NormalizedRules {
  return {
    acquisitionFraction: boundedFraction(
      rules.acquisition.maximumUnallocatedFractionPerDay,
    ),
    minimumMovableFraction: boundedFraction(
      rules.switching.minimumMovableFraction,
    ),
    maximumMovableFraction: boundedFraction(
      Math.max(
        rules.switching.minimumMovableFraction,
        rules.switching.maximumMovableFractionPerDay,
      ),
    ),
    advantageForMaximumRate: Math.max(
      Number.EPSILON,
      finite(rules.switching.offerAdvantageForMaximumRate, 1),
    ),
    scoreWeights: {
      awareness: finite(rules.scoreWeights.awareness),
      reliability: finite(rules.scoreWeights.reliability),
      offerValue: finite(rules.scoreWeights.offerValue),
      trust: finite(rules.scoreWeights.trust),
      identityFit: finite(rules.scoreWeights.identityFit),
    },
  };
}

function copyCohort(cohort: UserCohort): MutableCohort {
  return {
    ...cohort,
    users: nonnegativeInteger(cohort.users),
    active7d: nonnegativeInteger(cohort.active7d),
    active30d: nonnegativeInteger(cohort.active30d),
    usage: { ...cohort.usage },
    activityBuckets: cohort.activityBuckets.map((bucket) => ({ ...bucket })),
  };
}

function copyPopulation(segment: SegmentPopulationState): SegmentPopulationState {
  const totalUsers = nonnegativeInteger(segment.totalUsers);
  return {
    ...segment,
    totalUsers,
    unallocatedUsers: Math.min(
      totalUsers,
      nonnegativeInteger(segment.unallocatedUsers),
    ),
    initialRelationship: { ...segment.initialRelationship },
    usage: { ...segment.usage },
  };
}

function scoreOffer(
  offer: PublicUserOffer,
  rules: NormalizedRules,
): PublicOfferScore {
  const contributions: OfferScoreContribution[] = [
    ['awareness', offer.publicEvidence.awareness, rules.scoreWeights.awareness],
    [
      'reliability',
      offer.publicEvidence.reliability,
      rules.scoreWeights.reliability,
    ],
    ['offer-value', offer.publicEvidence.offerValue, rules.scoreWeights.offerValue],
    ['trust', offer.publicEvidence.trust, rules.scoreWeights.trust],
    ['identity-fit', offer.publicEvidence.identityFit, rules.scoreWeights.identityFit],
  ].map(([sourceKind, input, weight]) => {
    const finiteInput = finite(input as number);
    const finiteWeight = finite(weight as number);
    return {
      sourceKind: sourceKind as OfferScoreContributionKind,
      input: finiteInput,
      weight: finiteWeight,
      contribution: finite(finiteInput * finiteWeight),
    };
  });
  return {
    offerId: offer.offerId,
    segmentId: offer.segmentId,
    modelId: offer.modelId,
    subscriptionPlanId: offer.subscriptionPlanId,
    score: contributions.reduce(
      (total, contribution) => finite(total + contribution.contribution),
      0,
    ),
    contributions,
  };
}

function cohortAssignmentKey(cohort: UserCohort): string {
  return [
    cohort.segmentId,
    cohort.labId,
    cohort.modelId,
    cohort.subscriptionPlanId,
    String(cohort.acquiredDay),
    String(cohort.loyalty),
    String(cohort.satisfaction),
    String(cohort.awareness),
    String(cohort.switchingFriction),
    String(cohort.usage.medianTokensPerActiveUser),
    String(cohort.usage.tailShape),
    String(cohort.usage.maximumTokensPerUser),
  ].join('\u0000');
}

function mergeCompatibleCohorts(cohorts: readonly UserCohort[]): MutableCohort[] {
  const groups = new Map<string, MutableCohort>();
  for (const input of [...cohorts].sort((left, right) =>
    left.id.localeCompare(right.id),
  )) {
    const cohort = copyCohort(input);
    const key = cohortAssignmentKey(cohort);
    const current = groups.get(key);
    if (!current) {
      groups.set(key, cohort);
      continue;
    }
    current.users = nonnegativeInteger(current.users + cohort.users);
    current.active7d = Math.min(
      current.users,
      nonnegativeInteger(current.active7d + cohort.active7d),
    );
    current.active30d = Math.min(
      current.users,
      nonnegativeInteger(current.active30d + cohort.active30d),
    );
    const bucketByDay = new Map<number, number>();
    for (const bucket of [...current.activityBuckets, ...cohort.activityBuckets]) {
      bucketByDay.set(
        bucket.day,
        nonnegativeInteger((bucketByDay.get(bucket.day) ?? 0) + bucket.users),
      );
    }
    current.activityBuckets = [...bucketByDay]
      .sort(([left], [right]) => left - right)
      .map(([day, users]) => ({ day, users: Math.min(current.users, users) }));
  }
  return [...groups.values()].sort((left, right) =>
    left.id.localeCompare(right.id),
  );
}

function newFlow(day: number, cohort: UserCohort, usersBefore: number): MutableFlow {
  return {
    day: nonnegativeInteger(day),
    segmentId: cohort.segmentId,
    cohortId: cohort.id,
    labId: cohort.labId,
    modelId: cohort.modelId,
    subscriptionPlanId: cohort.subscriptionPlanId,
    usersBefore,
    acquiredUsers: 0,
    switchedInUsers: 0,
    switchedOutUsers: 0,
    churnedUsers: 0,
    usersAfter: usersBefore,
  };
}

function targetCohort(
  segment: SegmentPopulationState,
  offer: PublicUserOffer,
  day: number,
  sequence: number,
): MutableCohort {
  return {
    id: `cohort-${segment.segmentId}-${String(sequence).padStart(6, '0')}`,
    segmentId: segment.segmentId,
    labId: offer.labId,
    modelId: offer.modelId,
    subscriptionPlanId: offer.subscriptionPlanId,
    acquiredDay: nonnegativeInteger(day),
    users: 0,
    active7d: 0,
    active30d: 0,
    loyalty: boundedFraction(segment.initialRelationship.loyalty),
    satisfaction: boundedFraction(segment.initialRelationship.satisfaction),
    awareness: boundedFraction(offer.publicEvidence.awareness),
    switchingFriction: boundedFraction(
      segment.initialRelationship.switchingFriction,
    ),
    usage: { ...segment.usage },
    activityBuckets: [],
  };
}

function sameAssignment(cohort: UserCohort, offer: PublicUserOffer): boolean {
  return (
    cohort.segmentId === offer.segmentId &&
    cohort.labId === offer.labId &&
    cohort.modelId === offer.modelId &&
    cohort.subscriptionPlanId === offer.subscriptionPlanId
  );
}

function canonicalOffers(offers: readonly PublicUserOffer[]): PublicUserOffer[] {
  const byId = new Map<string, PublicUserOffer>();
  for (const offer of offers) {
    byId.set(offer.offerId, {
      ...offer,
      publicEvidence: { ...offer.publicEvidence },
    });
  }
  return [...byId.values()].sort((left, right) =>
    left.offerId.localeCompare(right.offerId),
  );
}

function bestOfferForSegment(
  segmentId: Segment,
  offers: readonly PublicUserOffer[],
  scores: ReadonlyMap<string, number>,
): PublicUserOffer | undefined {
  return offers
    .filter((offer) => offer.segmentId === segmentId)
    .sort(
      (left, right) =>
        (scores.get(right.offerId) ?? 0) -
          (scores.get(left.offerId) ?? 0) ||
        left.offerId.localeCompare(right.offerId),
    )[0];
}

function acquisitionSharesForSegment(
  segmentId: Segment,
  requestedUsers: number,
  offers: readonly PublicUserOffer[],
  scores: ReadonlyMap<string, number>,
  competitiveScoreRange: number,
): AcquisitionShare[] {
  const segmentOffers = offers.filter(
    (offer) => offer.segmentId === segmentId,
  );
  const best = bestOfferForSegment(segmentId, segmentOffers, scores);
  if (!best || requestedUsers <= 0) return [];

  // A lab with ten near-identical model cards must not receive ten tickets in
  // the finite acquisition pool. Users first compare labs, using each lab's
  // best public offer for this segment; the chosen offer still keeps the exact
  // model and immutable subscription plan for downstream cohort settlement.
  const bestByLab = new Map<string, PublicUserOffer>();
  for (const offer of segmentOffers) {
    const incumbent = bestByLab.get(offer.labId);
    if (
      !incumbent ||
      (scores.get(offer.offerId) ?? 0) >
        (scores.get(incumbent.offerId) ?? 0) ||
      ((scores.get(offer.offerId) ?? 0) ===
        (scores.get(incumbent.offerId) ?? 0) &&
        offer.offerId.localeCompare(incumbent.offerId) < 0)
    ) {
      bestByLab.set(offer.labId, offer);
    }
  }
  const labOffers = [...bestByLab.values()].sort((left, right) =>
    left.offerId.localeCompare(right.offerId),
  );

  const bestScore = scores.get(best.offerId) ?? 0;
  const weighted = labOffers
    .map((offer) => {
      const score = scores.get(offer.offerId) ?? 0;
      const scoreGap = Math.max(
        0,
        finite(bestScore - score, competitiveScoreRange),
      );
      return {
        offer,
        score,
        weight:
          scoreGap >= competitiveScoreRange
            ? 0
            : clamp(1 - scoreGap / competitiveScoreRange, 0, 1),
      };
    })
    .filter((entry) => entry.weight > 0);
  const totalWeight = weighted.reduce(
    (total, entry) => total + entry.weight,
    0,
  );
  if (weighted.length === 0 || totalWeight <= 0) return [];

  // Give every competitive offer one user when the finite pool permits it.
  // Hamilton apportionment then keeps the remaining split score-weighted and
  // exact. Score and offer-id tie-breakers make the integer result canonical.
  const guaranteedUsers = requestedUsers >= weighted.length ? 1 : 0;
  const remainingUsers =
    requestedUsers - guaranteedUsers * weighted.length;
  const allocations = weighted.map((entry) => {
    const exactExtraUsers = (remainingUsers * entry.weight) / totalWeight;
    const extraUsers = Math.floor(exactExtraUsers);
    return {
      ...entry,
      users: guaranteedUsers + extraUsers,
      remainder: exactExtraUsers - extraUsers,
    };
  });
  let usersLeft =
    requestedUsers -
    allocations.reduce((total, entry) => total + entry.users, 0);
  const remainderOrder = [...allocations].sort(
    (left, right) =>
      right.remainder - left.remainder ||
      right.score - left.score ||
      left.offer.offerId.localeCompare(right.offer.offerId),
  );
  for (let index = 0; usersLeft > 0; index += 1) {
    remainderOrder[index % remainderOrder.length]!.users += 1;
    usersLeft -= 1;
  }

  return allocations
    .filter((entry) => entry.users > 0)
    .sort((left, right) =>
      left.offer.offerId.localeCompare(right.offer.offerId),
    )
    .map((entry) => ({ offer: entry.offer, users: entry.users }));
}

function addUsers(
  assignment: Assignment,
  acquiredUsers: number,
  switchedUsers: number,
  incoming: IncomingCohortEvidence,
): void {
  const usersBefore = assignment.cohort.users;
  const addedUsers = nonnegativeInteger(acquiredUsers + switchedUsers);
  const usersAfter = nonnegativeInteger(usersBefore + addedUsers);
  const weighted = (current: number, next: number): number =>
    usersAfter <= 0
      ? 0
      : boundedFraction(
          (boundedFraction(current) * usersBefore +
            boundedFraction(next) * addedUsers) /
            usersAfter,
        );
  assignment.cohort.loyalty = weighted(
    assignment.cohort.loyalty,
    incoming.loyalty,
  );
  assignment.cohort.satisfaction = weighted(
    assignment.cohort.satisfaction,
    incoming.satisfaction,
  );
  assignment.cohort.awareness = weighted(
    assignment.cohort.awareness,
    incoming.awareness,
  );
  assignment.cohort.switchingFriction = weighted(
    assignment.cohort.switchingFriction,
    incoming.switchingFriction,
  );
  assignment.cohort.users = usersAfter;
  assignment.cohort.active7d = Math.min(
    usersAfter,
    nonnegativeInteger(assignment.cohort.active7d + incoming.active7d),
  );
  assignment.cohort.active30d = Math.min(
    usersAfter,
    Math.max(
      assignment.cohort.active7d,
      nonnegativeInteger(assignment.cohort.active30d + incoming.active30d),
    ),
  );
  const activityByDay = new Map(
    assignment.cohort.activityBuckets.map((bucket) => [bucket.day, bucket.users]),
  );
  for (const bucket of incoming.activityBuckets) {
    activityByDay.set(
      bucket.day,
      nonnegativeInteger((activityByDay.get(bucket.day) ?? 0) + bucket.users),
    );
  }
  assignment.cohort.activityBuckets = [...activityByDay]
    .sort(([left], [right]) => left - right)
    .map(([day, users]) => ({ day, users: Math.min(usersAfter, users) }));
  assignment.flow.acquiredUsers += acquiredUsers;
  assignment.flow.switchedInUsers += switchedUsers;
  assignment.flow.usersAfter = usersAfter;
}

function initialEvidence(
  segment: SegmentPopulationState,
  offer: PublicUserOffer,
): IncomingCohortEvidence {
  return {
    loyalty: segment.initialRelationship.loyalty,
    satisfaction: segment.initialRelationship.satisfaction,
    awareness: offer.publicEvidence.awareness,
    switchingFriction: segment.initialRelationship.switchingFriction,
    active7d: 0,
    active30d: 0,
    activityBuckets: [],
  };
}

function removeSwitchingEvidence(
  source: MutableCohort,
  users: number,
): IncomingCohortEvidence {
  const usersBefore = Math.max(1, source.users);
  const proportional = (value: number): number =>
    Math.min(users, nonnegativeInteger((value * users) / usersBefore));
  const active7d = proportional(source.active7d);
  const active30d = Math.max(active7d, proportional(source.active30d));
  const activityBuckets = source.activityBuckets.map((bucket) => ({
    day: bucket.day,
    users: proportional(bucket.users),
  }));
  const evidence: IncomingCohortEvidence = {
    loyalty: source.loyalty,
    satisfaction: source.satisfaction,
    awareness: source.awareness,
    switchingFriction: source.switchingFriction,
    active7d,
    active30d,
    activityBuckets,
  };
  source.users -= users;
  source.active7d = Math.min(source.users, source.active7d - active7d);
  source.active30d = Math.min(
    source.users,
    Math.max(source.active7d, source.active30d - active30d),
  );
  source.activityBuckets = source.activityBuckets
    .map((bucket, index) => ({
      ...bucket,
      users: Math.max(0, bucket.users - (activityBuckets[index]?.users ?? 0)),
    }))
    .filter((bucket) => bucket.users > 0);
  return evidence;
}

function allocate(
  input: UserAllocationInput,
  rules: NormalizedRules,
): UserAllocationOutcome {
  const offers = canonicalOffers(input.offers);
  const offerScores = offers.map((offer) => scoreOffer(offer, rules));
  const scores = new Map(
    offerScores.map((offerScore) => [offerScore.offerId, offerScore.score]),
  );
  const maximumCohorts = positiveInteger(input.market.maximumCohorts);
  const cohortsBefore = input.market.cohorts.length;
  const cohorts = mergeCompatibleCohorts(input.market.cohorts);
  const lockedCohortIds = new Set(input.lockedCohortIds ?? []);
  const installedUsersByCohort = new Map(
    cohorts.map((cohort) => [cohort.id, cohort.users]),
  );
  const populations = [...input.market.segmentPopulations]
    .sort((left, right) => left.segmentId.localeCompare(right.segmentId))
    .map(copyPopulation);
  const flowByCohort = new Map(
    cohorts.map((cohort) => [cohort.id, newFlow(input.day, cohort, cohort.users)]),
  );
  let nextSequence = positiveInteger(input.market.nextCohortSequence);
  let deferredAcquisitionUsers = 0;
  let deferredSwitchingUsers = 0;

  const getTarget = (
    segment: SegmentPopulationState,
    offer: PublicUserOffer,
  ): Assignment | undefined => {
    const existing = cohorts.find((cohort) => sameAssignment(cohort, offer));
    if (existing) {
      return {
        segment,
        offer,
        cohort: existing,
        flow: flowByCohort.get(existing.id)!,
      };
    }
    if (
      cohorts.length >= maximumCohorts ||
      nextSequence >= Number.MAX_SAFE_INTEGER
    ) {
      return undefined;
    }
    const cohort = targetCohort(segment, offer, input.day, nextSequence);
    nextSequence += 1;
    const flow = newFlow(input.day, cohort, 0);
    cohorts.push(cohort);
    flowByCohort.set(cohort.id, flow);
    return { segment, offer, cohort, flow };
  };

  for (const segment of populations) {
    const best = bestOfferForSegment(segment.segmentId, offers, scores);
    if (!best) continue;
    const requestedAcquisition = Math.min(
      segment.unallocatedUsers,
      Math.floor(segment.unallocatedUsers * rules.acquisitionFraction),
    );
    const acquisitionShares = acquisitionSharesForSegment(
      segment.segmentId,
      requestedAcquisition,
      offers,
      scores,
      rules.advantageForMaximumRate,
    );
    for (const share of acquisitionShares) {
      const target = getTarget(segment, share.offer);
      if (target) {
        addUsers(target, share.users, 0, initialEvidence(segment, share.offer));
        (segment as { unallocatedUsers: number }).unallocatedUsers -=
          share.users;
      } else {
        deferredAcquisitionUsers += share.users;
      }
    }

    for (const source of [...cohorts].sort((left, right) =>
      left.id.localeCompare(right.id),
    )) {
      if (
        source.segmentId !== segment.segmentId ||
        sameAssignment(source, best) ||
        lockedCohortIds.has(source.id)
      ) {
        continue;
      }
      const sourceOffer = offers.find((offer) => sameAssignment(source, offer));
      const sourceScore = sourceOffer ? scores.get(sourceOffer.offerId) ?? 0 : 0;
      const advantage = (scores.get(best.offerId) ?? 0) - sourceScore;
      if (advantage <= 0) continue;
      const installedUsers = installedUsersByCohort.get(source.id) ?? 0;
      if (installedUsers <= 0) continue;
      const targetAssignment = getTarget(segment, best);
      const minimum = Math.ceil(
        installedUsers * rules.minimumMovableFraction,
      );
      const relationshipResistance = boundedFraction(
        (boundedFraction(source.loyalty) +
          boundedFraction(source.switchingFriction)) /
          2,
      );
      const maximumRate =
        rules.minimumMovableFraction +
        (rules.maximumMovableFraction - rules.minimumMovableFraction) *
          (1 - relationshipResistance);
      const advantageFraction = clamp(
        advantage / rules.advantageForMaximumRate,
        0,
        1,
      );
      const requested = Math.min(
        installedUsers,
        Math.max(
          minimum,
          Math.ceil(installedUsers * maximumRate * advantageFraction),
        ),
      );
      if (!targetAssignment) {
        deferredSwitchingUsers += requested;
        continue;
      }
      const switchingEvidence = removeSwitchingEvidence(source, requested);
      const sourceFlow = flowByCohort.get(source.id)!;
      sourceFlow.switchedOutUsers += requested;
      sourceFlow.usersAfter = source.users;
      addUsers(targetAssignment, 0, requested, switchingEvidence);
    }
  }

  const finalCohorts = cohorts
    .filter((cohort) => cohort.users > 0)
    .sort((left, right) => left.id.localeCompare(right.id));
  const finalIds = new Set(finalCohorts.map((cohort) => cohort.id));
  const flows = [...flowByCohort.values()]
    .filter(
      (flow) =>
        finalIds.has(flow.cohortId) ||
        flow.usersBefore > 0 ||
        flow.acquiredUsers > 0 ||
        flow.switchedInUsers > 0 ||
        flow.switchedOutUsers > 0,
    )
    .sort((left, right) => left.cohortId.localeCompare(right.cohortId));

  return deepFreeze({
    market: {
      segmentPopulations: populations,
      cohorts: finalCohorts,
      nextCohortSequence: nextSequence,
      maximumCohorts,
    },
    flows,
    offerScores,
    capacity: {
      maximumCohorts,
      cohortsBefore,
      cohortsAfter: finalCohorts.length,
      deferredAcquisitionUsers,
      deferredSwitchingUsers,
    },
  });
}

/** Create the pure actor-neutral finite-user allocator. */
export function createDemandAllocator(
  inputRules: DemandAllocatorRules,
): DemandAllocator {
  const rules = normalizeRules(inputRules);
  return Object.freeze({
    allocate(input: UserAllocationInput): UserAllocationOutcome {
      return allocate(input, rules);
    },
  });
}

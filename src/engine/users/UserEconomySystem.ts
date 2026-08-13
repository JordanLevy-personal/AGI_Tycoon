import type { UserEconomyRules } from '../core/rules.js';
import {
  LAUNCH_RAMP_DAYS,
  REFERENCE_PRICE,
  SEGMENTS as MARKET_SEGMENTS,
} from '../constants.js';
import type {
  ActorDataEconomyState,
  DataEconomyState,
  Segment,
} from '../types.js';
import {
  createCohortDemandModel,
} from './CohortDemandModel.js';
import {
  createDemandAllocator,
  type PublicOfferScore,
  type PublicUserOffer,
  type UserFlowRecord,
} from './DemandAllocator.js';
import {
  createLoyaltyModel,
  type LoyaltyContribution,
  type RelationshipState,
} from './LoyaltyModel.js';
import { createPopulationSeeder } from './PopulationSeeder.js';
import {
  createRetentionModel,
  type RetentionReason,
} from './RetentionModel.js';
import type { CohortServingRow } from './SubscriptionServingAdapter.js';
import type { SubscriptionPlan } from './SubscriptionPlanValidator.js';
import type {
  CohortDemandOutcome,
  SegmentPopulationState,
  UserCohort,
  UserPopulationState,
} from './contracts.js';

const SEGMENTS = [
  'developers',
  'enterprise',
  'massMarket',
] as const satisfies readonly Segment[];

/** Public model evidence available to the user allocator. */
export interface UserMarketModelSnapshot {
  readonly modelId: string;
  /** Absolute day the model first became public. Zero/absent means pre-game. */
  readonly releasedDay?: number;
  readonly pricePerMillionTokens: number;
  readonly qualityBySegment: Readonly<Record<Segment, number>>;
}

/** One lab's public catalogue. No controller-private state enters allocation. */
export interface UserMarketActorSnapshot {
  readonly actorId: string;
  readonly awareness: number;
  readonly trust: number;
  readonly models: readonly UserMarketModelSnapshot[];
}

/** Rules-owned limits for automatic commercial state creation. */
export interface CommercialStateLimits {
  readonly maximumSubscriptionPlans: number;
}

export interface InitialUserEconomyInput {
  readonly seed: number;
  readonly day: number;
  readonly actors: readonly UserMarketActorSnapshot[];
  readonly rules: UserEconomyRules;
  readonly commercialLimits: CommercialStateLimits;
}

export interface InitialUserEconomyState {
  readonly userMarket: UserPopulationState;
  readonly dataEconomy: DataEconomyState;
}

export interface UserModelRequest {
  readonly actorId: string;
  readonly modelId: string;
  readonly tokensBySegment: Readonly<Record<Segment, number>>;
  readonly requestedTokens: number;
}

export interface PreparedUserEconomy {
  readonly day: number;
  readonly market: UserPopulationState;
  readonly dataEconomy: DataEconomyState;
  readonly offers: readonly PublicUserOffer[];
  readonly offerScores: readonly PublicOfferScore[];
  readonly allocationFlows: readonly UserFlowRecord[];
  readonly cohortDemand: CohortDemandOutcome;
  readonly modelRequests: readonly UserModelRequest[];
}

export interface PrepareUserEconomyInput {
  readonly seed: number;
  readonly day: number;
  readonly market: UserPopulationState;
  readonly dataEconomy: DataEconomyState;
  readonly actors: readonly UserMarketActorSnapshot[];
  readonly rules: UserEconomyRules;
  readonly commercialLimits: CommercialStateLimits;
}

export interface CohortDayRow extends UserFlowRecord {
  readonly actorId: string;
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

export interface UserActorDaySummary {
  readonly actorId: string;
  readonly users: number;
  readonly activeToday: number;
  readonly active7d: number;
  readonly active30d: number;
  readonly requestedTokens: number;
  readonly servedTokens: number;
}

/** Transient, exact user outcome for telemetry and player explanations. */
export interface UserEconomyDay {
  readonly day: number;
  readonly cohorts: readonly CohortDayRow[];
  readonly flows: readonly UserFlowRecord[];
  readonly actorSummaries: readonly UserActorDaySummary[];
  readonly offerScores: readonly PublicOfferScore[];
}

export interface SettleUserEconomyInput {
  readonly prepared: PreparedUserEconomy;
  readonly serving: readonly CohortServingRow[];
  readonly actorTrust: Readonly<Record<string, number>>;
  readonly dataPolicyHarmByCohortId?: Readonly<Record<string, number>>;
  readonly rules: UserEconomyRules;
}

export interface SettledUserEconomy {
  readonly market: UserPopulationState;
  readonly day: UserEconomyDay;
}

function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, finite(value, minimum)));
}

function nonnegativeInteger(value: number): number {
  return Math.min(
    Number.MAX_SAFE_INTEGER,
    Math.max(0, Math.round(finite(value))),
  );
}

function cappedAdd(left: number, right: number): number {
  const safe = Math.max(0, finite(right));
  return left > Number.MAX_VALUE - safe ? Number.MAX_VALUE : left + safe;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * Cumulative launch exposure with zero slope at both ends.
 *
 * A new offer starts with a small discoverable audience. It then follows the
 * same slow-fast-slow timing as the legacy launch ramp without making
 * `demandBase` authoritative for v0.6 cohorts.
 */
function launchExposure(releasedDay: number | undefined, day: number): number {
  if (releasedDay === undefined || releasedDay <= 0) return 1;
  const progress = clamp((day - releasedDay) / LAUNCH_RAMP_DAYS, 0, 1);
  const smoothstep =
    progress * progress * progress *
    (progress * (progress * 6 - 15) + 10);
  const launchFloor = 0.1;
  return launchFloor + (1 - launchFloor) * smoothstep;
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

function actorData(actorId: string): ActorDataEconomyState {
  const policyId = `${actorId}-opt-in-retention`;
  return {
    actorId,
    subscriptionPlans: [],
    subscriptionPriceChanges: [],
    corpus: {
      labId: actorId,
      slices: [],
      policy: { id: policyId, retention: 'opt-in-retention' },
    },
    corpusSelection: { selectedSourceIds: [], curationStrength: 0 },
    syntheticPrograms: [],
    nextSubscriptionPlanSequence: 1,
    nextSyntheticProgramSequence: 1,
  };
}

function copyActorData(actor: ActorDataEconomyState): ActorDataEconomyState {
  return {
    ...actor,
    subscriptionPlans: actor.subscriptionPlans.map((plan) => ({ ...plan })),
    subscriptionPriceChanges: actor.subscriptionPriceChanges.map((fact) => ({
      ...fact,
    })),
    corpus: {
      ...actor.corpus,
      policy: { ...actor.corpus.policy },
      slices: actor.corpus.slices.map((slice) => ({ ...slice })),
    },
    corpusSelection: {
      selectedSourceIds: [...actor.corpusSelection.selectedSourceIds],
      curationStrength: actor.corpusSelection.curationStrength,
    },
    syntheticPrograms: actor.syntheticPrograms.map((program) => ({ ...program })),
    latestCorpusQuality: actor.latestCorpusQuality
      ? structuredClone(actor.latestCorpusQuality)
      : undefined,
  };
}

function defaultPlan(
  actor: ActorDataEconomyState,
  model: UserMarketModelSnapshot,
  segmentId: Segment,
  day: number,
): SubscriptionPlan {
  const sequence = Math.max(1, nonnegativeInteger(actor.nextSubscriptionPlanSequence));
  const startsDay = Math.max(1, nonnegativeInteger(day));
  const durationDays = 10_000;
  return {
    id: `${actor.actorId}-subscription-${String(sequence).padStart(6, '0')}`,
    actorId: actor.actorId,
    modelId: model.modelId,
    segmentId,
    kind: 'paid-api',
    pricePerMonth: 0,
    includedTokens: 0,
    overagePrice: Math.max(0, finite(model.pricePerMillionTokens)),
    startsDay,
    durationDays,
    expiresDay: startsDay + durationDays - 1,
    dataPolicyId: actor.corpus.policy.id,
  };
}

function ensureCommercialState(
  dataEconomy: DataEconomyState,
  actors: readonly UserMarketActorSnapshot[],
  day: number,
  limits: CommercialStateLimits,
): DataEconomyState {
  const maximumSubscriptionPlans = Math.min(
    Number.MAX_SAFE_INTEGER,
    Math.max(0, Math.floor(finite(limits.maximumSubscriptionPlans))),
  );
  const byId = new Map(
    dataEconomy.actors.map((actor) => [actor.actorId, copyActorData(actor)]),
  );
  for (const snapshot of [...actors].sort((left, right) =>
    compareText(left.actorId, right.actorId),
  )) {
    const actor = byId.get(snapshot.actorId) ?? actorData(snapshot.actorId);
    const superseded = new Set(
      actor.subscriptionPriceChanges.map(
        (fact) => fact.previousSubscriptionPlanId,
      ),
    );
    for (const model of [...snapshot.models].sort((left, right) =>
      compareText(left.modelId, right.modelId),
    )) {
      const missingSegments = SEGMENTS.filter((segmentId) => {
        const active = actor.subscriptionPlans.some(
          (plan) =>
            plan.modelId === model.modelId &&
            plan.segmentId === segmentId &&
            !superseded.has(plan.id) &&
            plan.startsDay <= day &&
            plan.expiresDay >= day,
        );
        return !active;
      });
      if (
        actor.subscriptionPlans.length + missingSegments.length >
          maximumSubscriptionPlans ||
        !Number.isSafeInteger(actor.nextSubscriptionPlanSequence) ||
        actor.nextSubscriptionPlanSequence < 1 ||
        actor.nextSubscriptionPlanSequence >
          Number.MAX_SAFE_INTEGER - missingSegments.length
      ) {
        continue;
      }
      for (const segmentId of missingSegments) {
        actor.subscriptionPlans.push(defaultPlan(actor, model, segmentId, day));
        actor.nextSubscriptionPlanSequence += 1;
      }
    }
    actor.subscriptionPlans.sort((left, right) => compareText(left.id, right.id));
    byId.set(snapshot.actorId, actor);
  }
  return {
    actors: [...byId.values()].sort((left, right) =>
      compareText(left.actorId, right.actorId),
    ),
  };
}

function publicOffer(
  actor: UserMarketActorSnapshot,
  model: UserMarketModelSnapshot,
  plan: SubscriptionPlan,
  day: number,
): PublicUserOffer {
  const quality = Math.max(0, finite(model.qualityBySegment[plan.segmentId]));
  const includedMillions = Math.max(0, finite(plan.includedTokens)) / 1_000_000;
  const basePricePerMillion =
    includedMillions > 0
      ? Math.max(0, finite(plan.pricePerMonth)) / includedMillions
      : Math.max(0, finite(plan.pricePerMonth));
  const price = Math.max(
    0.01,
    basePricePerMillion + Math.max(0, finite(plan.overagePrice)),
  );
  // `qualityBySegment` contains product quality only. Immutable subscription
  // terms are the sole price authority for current-ruleset user allocation.
  // The segment elasticity is the same law used by legacy demand, so default
  // paid-API terms preserve the old price response without counting it twice.
  const offerValue = clamp(
    quality *
      (REFERENCE_PRICE / price) **
        MARKET_SEGMENTS[plan.segmentId].elasticity,
    0,
    2,
  );
  return {
    offerId: plan.id,
    segmentId: plan.segmentId,
    labId: actor.actorId,
    modelId: model.modelId,
    subscriptionPlanId: plan.id,
    publicEvidence: {
      awareness:
        clamp(actor.awareness / 100, 0, 1) *
        launchExposure(model.releasedDay, day),
      reliability: clamp(actor.trust / 100, 0, 1),
      offerValue,
      trust: clamp(actor.trust / 100, 0, 1),
      identityFit: clamp(quality / (1 + quality), 0, 1),
    },
  };
}

function offersFor(
  actors: readonly UserMarketActorSnapshot[],
  dataEconomy: DataEconomyState,
  day: number,
): PublicUserOffer[] {
  const actorsById = new Map(actors.map((actor) => [actor.actorId, actor]));
  const offers: PublicUserOffer[] = [];
  for (const actorDataState of dataEconomy.actors) {
    const actor = actorsById.get(actorDataState.actorId);
    if (!actor) continue;
    const modelsById = new Map(actor.models.map((model) => [model.modelId, model]));
    const superseded = new Set(
      actorDataState.subscriptionPriceChanges.map(
        (fact) => fact.previousSubscriptionPlanId,
      ),
    );
    const planBySlot = new Map<string, SubscriptionPlan>();
    for (const plan of actorDataState.subscriptionPlans) {
      if (plan.startsDay > day || plan.expiresDay < day) continue;
      if (superseded.has(plan.id)) continue;
      const model = modelsById.get(plan.modelId);
      if (!model) continue;
      const slot = `${plan.modelId}\u0000${plan.segmentId}\u0000${plan.kind}`;
      const incumbent = planBySlot.get(slot);
      if (
        incumbent &&
        (incumbent.startsDay > plan.startsDay ||
          (incumbent.startsDay === plan.startsDay &&
            compareText(incumbent.id, plan.id) <= 0))
      ) {
        continue;
      }
      planBySlot.set(slot, plan);
    }
    for (const plan of planBySlot.values()) {
      const model = modelsById.get(plan.modelId);
      if (!model) continue;
      offers.push(publicOffer(actor, model, plan, day));
    }
  }
  return offers.sort((left, right) => compareText(left.offerId, right.offerId));
}

function offerScore(offer: PublicUserOffer, rules: UserEconomyRules): number {
  const weights = rules.allocation.scoreWeights;
  return Math.max(
    Number.EPSILON,
    offer.publicEvidence.awareness * weights.awareness +
      offer.publicEvidence.reliability * weights.reliability +
      offer.publicEvidence.offerValue * weights.offerValue +
      offer.publicEvidence.trust * weights.trust +
      offer.publicEvidence.identityFit * weights.identityFit,
  );
}

type MutableUserFlow = {
  -readonly [Key in keyof UserFlowRecord]: UserFlowRecord[Key];
};

interface ResolvedSubscriptionLifecycle {
  readonly market: UserPopulationState;
  readonly flows: readonly UserFlowRecord[];
}

function sameOfferAssignment(
  cohort: UserCohort,
  offer: PublicUserOffer,
): boolean {
  return (
    cohort.segmentId === offer.segmentId &&
    cohort.labId === offer.labId &&
    cohort.modelId === offer.modelId &&
    cohort.subscriptionPlanId === offer.subscriptionPlanId
  );
}

function activePlan(plan: SubscriptionPlan | undefined, day: number): boolean {
  return Boolean(plan && plan.startsDay <= day && plan.expiresDay >= day);
}

function activeEnterpriseCohortIds(
  market: UserPopulationState,
  dataEconomy: DataEconomyState,
  day: number,
): readonly string[] {
  const plansById = new Map(
    dataEconomy.actors.flatMap((actor) =>
      actor.subscriptionPlans.map((plan) => [plan.id, plan] as const),
    ),
  );
  return market.cohorts
    .filter((cohort) => {
      const plan = plansById.get(cohort.subscriptionPlanId);
      return (
        plan?.kind === 'enterprise-contract' &&
        plan.actorId === cohort.labId &&
        plan.modelId === cohort.modelId &&
        plan.segmentId === cohort.segmentId &&
        activePlan(plan, day)
      );
    })
    .map((cohort) => cohort.id)
    .sort(compareText);
}

function lifecycleTarget(
  cohort: UserCohort,
  offers: readonly PublicUserOffer[],
  scores: ReadonlyMap<string, number>,
): PublicUserOffer | undefined {
  return offers
    .filter((offer) => offer.segmentId === cohort.segmentId)
    .sort(
      (left, right) =>
        (scores.get(right.offerId) ?? 0) -
          (scores.get(left.offerId) ?? 0) ||
        compareText(left.offerId, right.offerId),
    )[0];
}

function mutableFlow(day: number, cohort: UserCohort): MutableUserFlow {
  return {
    day,
    segmentId: cohort.segmentId,
    cohortId: cohort.id,
    labId: cohort.labId,
    modelId: cohort.modelId,
    subscriptionPlanId: cohort.subscriptionPlanId,
    usersBefore: cohort.users,
    acquiredUsers: 0,
    switchedInUsers: 0,
    switchedOutUsers: 0,
    churnedUsers: 0,
    usersAfter: cohort.users,
  };
}

function mergeCohortActivity(target: UserCohort, source: UserCohort): UserCohort {
  const users = nonnegativeInteger(target.users + source.users);
  const buckets = new Map<number, number>();
  for (const bucket of [...target.activityBuckets, ...source.activityBuckets]) {
    buckets.set(
      bucket.day,
      nonnegativeInteger((buckets.get(bucket.day) ?? 0) + bucket.users),
    );
  }
  const weighted = (field: 'loyalty' | 'satisfaction' | 'awareness' | 'switchingFriction') =>
    users > 0
      ? (target[field] * target.users + source[field] * source.users) / users
      : target[field];
  return {
    ...target,
    users,
    active7d: Math.min(
      users,
      nonnegativeInteger(target.active7d + source.active7d),
    ),
    active30d: Math.min(
      users,
      nonnegativeInteger(target.active30d + source.active30d),
    ),
    loyalty: weighted('loyalty'),
    satisfaction: weighted('satisfaction'),
    awareness: weighted('awareness'),
    switchingFriction: weighted('switchingFriction'),
    usage: { ...target.usage },
    activityBuckets: [...buckets]
      .sort(([left], [right]) => left - right)
      .map(([bucketDay, bucketUsers]) => ({
        day: bucketDay,
        users: Math.min(users, bucketUsers),
      })),
  };
}

/**
 * Resolve every inactive accepted plan before the cohort becomes demand.
 *
 * The normal allocator may already move a bounded share toward today's best
 * offer. Expiry is a hard boundary, so this pass completes that renewal or
 * switch. With no available offer, the remaining users return to the finite
 * unallocated population. Billing therefore never needs an expired fallback.
 */
function resolveSubscriptionLifecycle(
  market: UserPopulationState,
  flows: readonly UserFlowRecord[],
  dataEconomy: DataEconomyState,
  offers: readonly PublicUserOffer[],
  offerScores: readonly PublicOfferScore[],
  day: number,
): ResolvedSubscriptionLifecycle {
  const plans = new Map(
    dataEconomy.actors.flatMap((actor) =>
      actor.subscriptionPlans.map((plan) => [plan.id, plan] as const),
    ),
  );
  const scores = new Map(
    offerScores.map((score) => [score.offerId, score.score] as const),
  );
  const flowByCohort = new Map<string, MutableUserFlow>(
    flows.map((flow) => [flow.cohortId, { ...flow }]),
  );
  const cohorts: UserCohort[] = market.cohorts.map((cohort) => ({
    ...cohort,
    usage: { ...cohort.usage },
    activityBuckets: cohort.activityBuckets.map((bucket) => ({ ...bucket })),
  }));
  const populations = market.segmentPopulations.map((population) => ({
    ...population,
    initialRelationship: { ...population.initialRelationship },
    usage: { ...population.usage },
  }));
  let nextSequence = Math.max(1, nonnegativeInteger(market.nextCohortSequence));

  for (const original of [...cohorts].sort((left, right) =>
    compareText(left.id, right.id),
  )) {
    const sourceIndex = cohorts.findIndex((cohort) => cohort.id === original.id);
    if (sourceIndex < 0) continue;
    const source = cohorts[sourceIndex]!;
    if (activePlan(plans.get(source.subscriptionPlanId), day)) continue;

    const sourceFlow = flowByCohort.get(source.id) ?? mutableFlow(day, source);
    const targetOffer = lifecycleTarget(source, offers, scores);
    if (!targetOffer) {
      sourceFlow.churnedUsers += source.users;
      sourceFlow.usersAfter = 0;
      flowByCohort.set(source.id, sourceFlow);
      cohorts.splice(sourceIndex, 1);
      const population = populations.find(
        (candidate) => candidate.segmentId === source.segmentId,
      );
      if (population) {
        population.unallocatedUsers = Math.min(
          population.totalUsers,
          population.unallocatedUsers + source.users,
        );
      }
      continue;
    }

    sourceFlow.switchedOutUsers += source.users;
    sourceFlow.usersAfter = 0;
    flowByCohort.set(source.id, sourceFlow);
    cohorts.splice(sourceIndex, 1);

    const existingIndex = cohorts.findIndex((cohort) =>
      sameOfferAssignment(cohort, targetOffer),
    );
    if (existingIndex >= 0) {
      const target = cohorts[existingIndex]!;
      cohorts[existingIndex] = mergeCohortActivity(target, source);
      const targetFlow =
        flowByCohort.get(target.id) ?? mutableFlow(day, target);
      targetFlow.switchedInUsers += source.users;
      targetFlow.usersAfter += source.users;
      flowByCohort.set(target.id, targetFlow);
      continue;
    }

    if (nextSequence >= Number.MAX_SAFE_INTEGER) {
      // The target offer is valid, but no durable cohort ID remains. Do not
      // create an unsafe sequence or reuse an ID. The unresolved users churn
      // back into the finite segment population instead.
      sourceFlow.switchedOutUsers -= source.users;
      sourceFlow.churnedUsers += source.users;
      flowByCohort.set(source.id, sourceFlow);
      const population = populations.find(
        (candidate) => candidate.segmentId === source.segmentId,
      );
      if (population) {
        population.unallocatedUsers = Math.min(
          population.totalUsers,
          population.unallocatedUsers + source.users,
        );
      }
      continue;
    }

    let targetId = `cohort-${source.segmentId}-${String(nextSequence).padStart(6, '0')}`;
    while (
      cohorts.some((cohort) => cohort.id === targetId) ||
      flowByCohort.has(targetId)
    ) {
      nextSequence += 1;
      targetId = `cohort-${source.segmentId}-${String(nextSequence).padStart(6, '0')}`;
    }
    nextSequence += 1;
    const target: UserCohort = {
      ...source,
      id: targetId,
      labId: targetOffer.labId,
      modelId: targetOffer.modelId,
      subscriptionPlanId: targetOffer.subscriptionPlanId,
      acquiredDay: day,
      awareness: targetOffer.publicEvidence.awareness,
      usage: { ...source.usage },
      activityBuckets: source.activityBuckets.map((bucket) => ({ ...bucket })),
    };
    cohorts.push(target);
    flowByCohort.set(target.id, {
      ...mutableFlow(day, target),
      usersBefore: 0,
      switchedInUsers: target.users,
    });
  }

  return {
    market: {
      segmentPopulations: populations,
      cohorts: cohorts.sort((left, right) => compareText(left.id, right.id)),
      nextCohortSequence: nextSequence,
      maximumCohorts: market.maximumCohorts,
    },
    flows: [...flowByCohort.values()].sort((left, right) =>
      compareText(left.cohortId, right.cohortId),
    ),
  };
}

function initialCohorts(
  market: UserPopulationState,
  offers: readonly PublicUserOffer[],
  day: number,
  rules: UserEconomyRules,
): UserPopulationState {
  const cohorts: UserCohort[] = [];
  const segmentPopulations: SegmentPopulationState[] = [];
  let sequence = market.nextCohortSequence;

  for (const segment of market.segmentPopulations) {
    const candidates = offers.filter((offer) => offer.segmentId === segment.segmentId);
    const allocatedTotal = Math.min(
      segment.totalUsers,
      nonnegativeInteger(segment.totalUsers * rules.initialAllocatedFraction),
    );
    const scoreTotal = candidates.reduce(
      (total, offer) => total + offerScore(offer, rules),
      0,
    );
    let allocated = 0;
    for (const [index, offer] of candidates.entries()) {
      const users =
        index === candidates.length - 1
          ? allocatedTotal - allocated
          : Math.floor(allocatedTotal * (offerScore(offer, rules) / scoreTotal));
      allocated += users;
      if (users <= 0 || cohorts.length >= market.maximumCohorts) continue;
      const active7d = Math.min(
        users,
        nonnegativeInteger(users * rules.initialWeeklyActiveFraction),
      );
      const active30d = Math.min(
        users,
        Math.max(
          active7d,
          nonnegativeInteger(users * rules.initialMonthlyActiveFraction),
        ),
      );
      const initialDailyActive = Math.min(
        users,
        nonnegativeInteger(
          active7d /
            Math.max(1, finite(rules.demand.activeWindowDays, 1)),
        ),
      );
      cohorts.push({
        id: `cohort-${segment.segmentId}-${String(sequence).padStart(6, '0')}`,
        segmentId: segment.segmentId,
        labId: offer.labId,
        modelId: offer.modelId,
        subscriptionPlanId: offer.subscriptionPlanId,
        acquiredDay: 0,
        users,
        active7d,
        active30d,
        loyalty: segment.initialRelationship.loyalty,
        satisfaction: segment.initialRelationship.satisfaction,
        awareness: offer.publicEvidence.awareness,
        switchingFriction: segment.initialRelationship.switchingFriction,
        usage: { ...segment.usage },
        activityBuckets:
          initialDailyActive > 0
            ? [{ day: Math.max(0, day - 1), users: initialDailyActive }]
            : [],
      });
      sequence += 1;
    }
    segmentPopulations.push({
      ...segment,
      initialRelationship: { ...segment.initialRelationship },
      usage: { ...segment.usage },
      unallocatedUsers: Math.max(0, segment.totalUsers - allocated),
    });
  }

  return {
    segmentPopulations,
    cohorts,
    nextCohortSequence: sequence,
    maximumCohorts: market.maximumCohorts,
  };
}

export function initializeUserEconomy(
  input: InitialUserEconomyInput,
): InitialUserEconomyState {
  if (!input.rules.enabled) {
    return deepFreeze({
      userMarket: {
        segmentPopulations: [],
        cohorts: [],
        nextCohortSequence: 1,
        maximumCohorts: input.rules.population.maximumCohorts,
      },
      dataEconomy: { actors: [] },
    });
  }

  const seeded = createPopulationSeeder(input.rules.population).seed({
    gameSeed: input.seed,
    day: input.day,
  });
  const dataEconomy = ensureCommercialState(
    { actors: [] },
    input.actors,
    input.day,
    input.commercialLimits,
  );
  const offers = offersFor(input.actors, dataEconomy, input.day);
  return deepFreeze({
    userMarket: initialCohorts(seeded, offers, input.day, input.rules),
    dataEconomy,
  });
}

function aggregateRequests(
  market: UserPopulationState,
  demand: CohortDemandOutcome,
): UserModelRequest[] {
  const cohorts = new Map(market.cohorts.map((cohort) => [cohort.id, cohort]));
  const byModel = new Map<string, UserModelRequest>();
  for (const row of demand.rows) {
    const cohort = cohorts.get(row.cohortId);
    if (!cohort) continue;
    const key = `${cohort.labId}\u0000${cohort.modelId}`;
    const current = byModel.get(key) ?? {
      actorId: cohort.labId,
      modelId: cohort.modelId,
      tokensBySegment: {
        developers: 0,
        enterprise: 0,
        massMarket: 0,
      },
      requestedTokens: 0,
    };
    const tokensBySegment = { ...current.tokensBySegment };
    tokensBySegment[cohort.segmentId] = cappedAdd(
      tokensBySegment[cohort.segmentId],
      row.requestedTokens,
    );
    byModel.set(key, {
      ...current,
      tokensBySegment,
      requestedTokens: cappedAdd(current.requestedTokens, row.requestedTokens),
    });
  }
  return [...byModel.values()].sort(
    (left, right) =>
      compareText(left.actorId, right.actorId) ||
      compareText(left.modelId, right.modelId),
  );
}

export function prepareUserEconomy(
  input: PrepareUserEconomyInput,
): PreparedUserEconomy {
  const dataEconomy = ensureCommercialState(
    input.dataEconomy,
    input.actors,
    input.day,
    input.commercialLimits,
  );
  const population = createPopulationSeeder(input.rules.population).advance({
    gameSeed: input.seed,
    day: input.day,
    market: input.market,
  }).market;
  const offers = offersFor(input.actors, dataEconomy, input.day);
  const allocation = createDemandAllocator(input.rules.allocation).allocate({
    day: input.day,
    market: population,
    offers,
    lockedCohortIds: activeEnterpriseCohortIds(
      population,
      dataEconomy,
      input.day,
    ),
  });
  const lifecycle = resolveSubscriptionLifecycle(
    allocation.market,
    allocation.flows,
    dataEconomy,
    offers,
    allocation.offerScores,
    input.day,
  );
  const cohortDemand = createCohortDemandModel(input.rules.demand).project({
    day: input.day,
    cohorts: lifecycle.market.cohorts,
  });
  return deepFreeze({
    day: input.day,
    market: lifecycle.market,
    dataEconomy,
    offers,
    offerScores: allocation.offerScores,
    allocationFlows: lifecycle.flows,
    cohortDemand,
    modelRequests: aggregateRequests(lifecycle.market, cohortDemand),
  });
}

function effectivePriceChange(
  dataEconomy: DataEconomyState,
  cohort: UserCohort,
  day: number,
): { readonly previousPrice: number; readonly currentPrice: number } | undefined {
  const actor = dataEconomy.actors.find(
    (candidate) => candidate.actorId === cohort.labId,
  );
  const fact = actor?.subscriptionPriceChanges
    .filter(
      (candidate) =>
        candidate.effectiveDay === day &&
        candidate.previousSubscriptionPlanId === cohort.subscriptionPlanId,
    )
    .sort((left, right) =>
      compareText(
        left.currentSubscriptionPlanId,
        right.currentSubscriptionPlanId,
      ),
    )[0];
  return fact
    ? {
        // A plan-level reprice normally changes the monthly contract price.
        // The compatibility `setPrice` command changes the per-million
        // overage term while preserving the contract fee. In both cases the
        // term that actually moved is the public loyalty evidence.
        previousPrice:
          fact.previousPricePerMonth !== fact.currentPricePerMonth
            ? fact.previousPricePerMonth
            : fact.previousOveragePrice,
        currentPrice:
          fact.previousPricePerMonth !== fact.currentPricePerMonth
            ? fact.currentPricePerMonth
            : fact.currentOveragePrice,
      }
    : undefined;
}

function dataPolicyHarm(plan: SubscriptionPlan | undefined): number {
  if (!plan) return 0;
  return plan.dataPolicyId.includes('standard-retention')
    ? 0.5
    : plan.dataPolicyId.includes('opt-in-retention')
      ? 0.1
      : 0;
}

function emptyFlow(day: number, cohort: UserCohort): UserFlowRecord {
  return {
    day,
    segmentId: cohort.segmentId,
    cohortId: cohort.id,
    labId: cohort.labId,
    modelId: cohort.modelId,
    subscriptionPlanId: cohort.subscriptionPlanId,
    usersBefore: cohort.users,
    acquiredUsers: 0,
    switchedInUsers: 0,
    switchedOutUsers: 0,
    churnedUsers: 0,
    usersAfter: cohort.users,
  };
}

export function settleUserEconomy(
  input: SettleUserEconomyInput,
): SettledUserEconomy {
  const retention = createRetentionModel(input.rules.retention);
  const loyalty = createLoyaltyModel(input.rules.loyalty);
  const servingByCohort = new Map(
    input.serving.map((row) => [row.cohortId, row]),
  );
  const demandByCohort = new Map(
    input.prepared.cohortDemand.rows.map((row) => [row.cohortId, row]),
  );
  const flowByCohort = new Map(
    input.prepared.allocationFlows.map((flow) => [flow.cohortId, flow]),
  );
  const offerByPlan = new Map(
    input.prepared.offers.map((offer) => [offer.subscriptionPlanId, offer]),
  );
  const planById = new Map(
    input.prepared.dataEconomy.actors.flatMap((actor) =>
      actor.subscriptionPlans.map((plan) => [plan.id, plan] as const),
    ),
  );
  const cohorts: UserCohort[] = [];
  const rows: CohortDayRow[] = [];
  const retentionChurnBySegment = new Map<Segment, number>();

  for (const cohort of [...input.prepared.market.cohorts].sort((left, right) =>
    compareText(left.id, right.id),
  )) {
    const serving = servingByCohort.get(cohort.id);
    const demand = demandByCohort.get(cohort.id);
    const offer = offerByPlan.get(cohort.subscriptionPlanId);
    const plan = planById.get(cohort.subscriptionPlanId);
    const priceChange = effectivePriceChange(
      input.prepared.dataEconomy,
      cohort,
      input.prepared.day,
    );
    const requestedTokens = demand?.requestedTokens ?? 0;
    const servedTokens = serving?.servedTokens ?? 0;
    const serviceShortfall =
      requestedTokens > 0
        ? clamp(1 - servedTokens / requestedTokens, 0, 1)
        : 0;
    const incidents =
      serviceShortfall > 0
        ? [{ incidentId: 'service-shortfall', severity: serviceShortfall }]
        : [];
    const trust = clamp((input.actorTrust[cohort.labId] ?? 50) / 100, 0, 1);
    const offerValue = offer?.publicEvidence.offerValue ?? 1;
    const retentionOutcome = retention.settle({
      subject: {
        actorId: cohort.labId,
        modelId: cohort.modelId,
        cohortId: cohort.id,
      },
      day: input.prepared.day,
      users: cohort.users,
      priorActivity: cohort.activityBuckets.map((bucket) => ({
        day: bucket.day,
        activeUsers: bucket.users,
      })),
      evidence: {
        reliability: { requestedTokens, servedTokens },
        satisfaction: cohort.satisfaction,
        offerValue,
        trust,
        incidents,
      },
    });
    const loyaltyOutcome = loyalty.update({
      subject: {
        actorId: cohort.labId,
        modelId: cohort.modelId,
        cohortId: cohort.id,
      },
      day: input.prepared.day,
      users: retentionOutcome.usersAfter,
      relationship: {
        loyalty: cohort.loyalty,
        satisfaction: cohort.satisfaction,
        switchingFriction: cohort.switchingFriction,
      },
      evidence: {
        reliability: { requestedTokens, servedTokens },
        offerValue,
        trust,
        identityFit: offer?.publicEvidence.identityFit ?? 0.5,
        incidents,
        priceChange: {
          previousPrice: priceChange?.previousPrice ?? plan?.pricePerMonth ?? 0,
          currentPrice: priceChange?.currentPrice ?? plan?.pricePerMonth ?? 0,
        },
        dataPolicy: {
          policyId: plan?.dataPolicyId ?? 'unknown',
          harmSeverity:
            input.dataPolicyHarmByCohortId?.[cohort.id] ??
            dataPolicyHarm(plan),
        },
      },
    });
    const nextCohort: UserCohort = {
      ...cohort,
      users: retentionOutcome.usersAfter,
      active7d: retentionOutcome.activity.active7d,
      active30d: retentionOutcome.activity.active30d,
      loyalty: loyaltyOutcome.after.loyalty,
      satisfaction: loyaltyOutcome.after.satisfaction,
      switchingFriction: loyaltyOutcome.after.switchingFriction,
      usage: { ...cohort.usage },
      activityBuckets: retentionOutcome.activity.buckets.map((bucket) => ({
        day: bucket.day,
        users: bucket.activeUsers,
      })),
    };
    if (nextCohort.users > 0) cohorts.push(nextCohort);
    const allocationFlow = flowByCohort.get(cohort.id) ??
      emptyFlow(input.prepared.day, cohort);
    retentionChurnBySegment.set(
      cohort.segmentId,
      (retentionChurnBySegment.get(cohort.segmentId) ?? 0) +
        retentionOutcome.churnedUsers,
    );
    rows.push({
      ...allocationFlow,
      actorId: cohort.labId,
      churnedUsers:
        allocationFlow.churnedUsers + retentionOutcome.churnedUsers,
      usersAfter: nextCohort.users,
      activeToday: Math.min(
        nextCohort.active7d,
        demand?.activeUsers ?? retentionOutcome.activity.activeToday,
      ),
      active7d: nextCohort.active7d,
      active30d: nextCohort.active30d,
      requestedTokens,
      servedTokens,
      relationshipBefore: {
        loyalty: cohort.loyalty,
        satisfaction: cohort.satisfaction,
        switchingFriction: cohort.switchingFriction,
      },
      relationshipAfter: { ...loyaltyOutcome.after },
      retentionReasons: retentionOutcome.reasons,
      loyaltyContributions: loyaltyOutcome.contributions,
    });
  }

  const actorIds = [...new Set(rows.map((row) => row.actorId))].sort(compareText);
  const actorSummaries = actorIds.map((actorId): UserActorDaySummary => {
    const actorRows = rows.filter((row) => row.actorId === actorId);
    return {
      actorId,
      users: actorRows.reduce((sum, row) => sum + row.usersAfter, 0),
      activeToday: actorRows.reduce((sum, row) => sum + row.activeToday, 0),
      active7d: actorRows.reduce((sum, row) => sum + row.active7d, 0),
      active30d: actorRows.reduce((sum, row) => sum + row.active30d, 0),
      requestedTokens: actorRows.reduce(
        (sum, row) => sum + row.requestedTokens,
        0,
      ),
      servedTokens: actorRows.reduce((sum, row) => sum + row.servedTokens, 0),
    };
  });
  const settledFlows = new Map(
    input.prepared.allocationFlows.map(
      (flow) => [flow.cohortId, { ...flow }] as const,
    ),
  );
  for (const row of rows) {
    settledFlows.set(row.cohortId, {
      day: row.day,
      segmentId: row.segmentId,
      cohortId: row.cohortId,
      labId: row.labId,
      modelId: row.modelId,
      subscriptionPlanId: row.subscriptionPlanId,
      usersBefore: row.usersBefore,
      acquiredUsers: row.acquiredUsers,
      switchedInUsers: row.switchedInUsers,
      switchedOutUsers: row.switchedOutUsers,
      churnedUsers: row.churnedUsers,
      usersAfter: row.usersAfter,
    });
  }
  const flows = [...settledFlows.values()].sort((left, right) =>
    compareText(left.cohortId, right.cohortId),
  );

  return deepFreeze({
    market: {
      ...input.prepared.market,
      segmentPopulations: input.prepared.market.segmentPopulations.map(
        (segment) => {
          const churnedUsers =
            retentionChurnBySegment.get(segment.segmentId) ?? 0;
          return {
            ...segment,
            unallocatedUsers: Math.min(
              segment.totalUsers,
              segment.unallocatedUsers + churnedUsers,
            ),
            initialRelationship: { ...segment.initialRelationship },
            usage: { ...segment.usage },
          };
        },
      ),
      cohorts,
    },
    day: {
      day: input.prepared.day,
      cohorts: rows,
      flows,
      actorSummaries,
      offerScores: input.prepared.offerScores,
    },
  });
}

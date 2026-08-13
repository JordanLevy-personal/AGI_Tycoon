import type { DataRetention } from '../engine/data/contracts';
import type {
  DataEconomyDay,
  SyntheticSettlementRecord,
} from '../engine/data/DataEconomySystem';
import type {
  DataEconomyState,
  PlayerAction,
  Segment,
} from '../engine/types';
import type { UserEconomyDay } from '../engine/users/UserEconomySystem';
import type { SubscriptionPlanKind } from '../engine/users/SubscriptionPlanValidator';
import type {
  UserCohort,
  UserPopulationState,
} from '../engine/users/contracts';

const SEGMENTS = [
  'developers',
  'enterprise',
  'massMarket',
] as const satisfies readonly Segment[];

const DATA_RETENTION_OPTIONS = [
  {
    id: 'zero-retention',
    label: 'Zero retention',
    description:
      'Do not retain user interactions. This protects consent and limits future corpus growth.',
  },
  {
    id: 'opt-in-retention',
    label: 'Opt-in retention',
    description:
      'Retain only interactions with explicit consent. This balances corpus growth and user trust.',
  },
  {
    id: 'standard-retention',
    label: 'Standard retention',
    description:
      'Retain eligible interactions by default. This grows data faster but increases consent and trust risk.',
  },
] as const satisfies readonly {
  readonly id: DataRetention;
  readonly label: string;
  readonly description: string;
}[];

type ActionOf<TType extends PlayerAction['type']> = Extract<
  PlayerAction,
  { readonly type: TType }
>;

export interface UsersDataModelOption {
  readonly modelId: string;
  readonly label: string;
  readonly serving: boolean;
}

export interface UsersDataViewInput {
  readonly actorId: string;
  readonly day: number;
  readonly market: UserPopulationState;
  readonly dataEconomy: DataEconomyState;
  readonly latestDay?: UserEconomyDay;
  readonly latestDataEconomy?: DataEconomyDay;
  readonly models: readonly UsersDataModelOption[];
}

export interface UserFlowView {
  readonly usersBefore: number;
  readonly acquired: number;
  readonly switchedIn: number;
  readonly switchedOut: number;
  readonly churned: number;
  readonly usersAfter: number;
  readonly netChange: number;
}

export interface UserReasonTermView {
  readonly category: 'retention' | 'loyalty';
  readonly sourceKind: string;
  readonly sourceId: string;
  readonly message: string;
  readonly signal: number;
  readonly effects: Readonly<Record<string, number>>;
}

export interface UserCohortView {
  readonly cohortId: string;
  readonly segmentId: Segment;
  readonly modelId: string;
  readonly modelLabel: string;
  readonly subscriptionPlanId: string;
  readonly users: number;
  readonly activeToday: number;
  readonly wau: number;
  readonly mau: number;
  readonly loyalty: number;
  readonly satisfaction: number;
  readonly awareness: number;
  readonly switchingFriction: number;
  readonly flow: UserFlowView;
  readonly reasonTerms: readonly UserReasonTermView[];
}

export interface UserTotalsView {
  readonly users: number;
  readonly activeToday: number;
  readonly wau: number;
  readonly mau: number;
  readonly acquired: number;
  readonly switchedIn: number;
  readonly switchedOut: number;
  readonly churned: number;
  readonly netChange: number;
}

export interface UserSegmentView extends UserTotalsView {
  readonly segmentId: Segment;
  readonly unallocatedUsers: number;
}

export interface SubscriptionOfferView {
  readonly id: string;
  readonly modelId: string;
  readonly modelLabel: string;
  readonly segmentId: Segment;
  readonly kind: SubscriptionPlanKind;
  readonly pricePerMonth: number;
  readonly includedTokens: number;
  readonly overagePrice: number;
  readonly startsDay: number;
  readonly durationDays: number;
  readonly expiresDay: number;
  readonly dataPolicyId: string;
  readonly active: boolean;
}

export interface DataPolicyOptionView {
  readonly id: DataRetention;
  readonly label: string;
  readonly description: string;
  readonly selected: boolean;
}

export interface DataPolicyView {
  readonly id: string;
  readonly retention: DataRetention;
  readonly options: readonly DataPolicyOptionView[];
}

export interface CorpusRowView {
  readonly sourceId: string;
  readonly provenance: string;
  readonly domain: string;
  readonly tokensB: number;
  readonly quality: number;
  readonly freshness: number;
  readonly consentQuality: number;
  readonly selected: boolean;
}

export interface CorpusReasonView {
  readonly code: string;
  readonly message: string;
  readonly appliedFactor: number;
}

export interface CorpusInventoryView {
  readonly rows: readonly CorpusRowView[];
  readonly selectedSourceIds: readonly string[];
  readonly curationStrength: number;
  readonly totalTokensB?: number;
  readonly usableTokensB?: number;
  readonly usableQuality?: number;
  readonly freshness?: number;
  readonly consentQuality?: number;
  readonly collapseRisk?: number;
  readonly reasons: readonly CorpusReasonView[];
}

export interface SyntheticProgramView {
  readonly id: string;
  readonly generatorModelId: string;
  readonly generatorLabel: string;
  readonly computePerDay: number;
  readonly cashPerDay: number;
  readonly curationProgramId?: string;
  readonly settlement?: SyntheticProgramSettlementView;
}

export type SyntheticProgramSettlementStatus = 'full' | 'limited' | 'zero';

export interface SyntheticProgramSettlementView {
  readonly day: number;
  readonly requestedCompute: number;
  readonly actualCompute: number;
  readonly requestedCash: number;
  readonly actualCash: number;
  readonly outputTokensB: number;
  readonly outputQuality: number;
  readonly status: SyntheticProgramSettlementStatus;
  readonly reasonCode: string;
  readonly reason: string;
}

export interface UsersDataView {
  readonly actorId: string;
  readonly day: number;
  readonly totals: UserTotalsView;
  readonly segments: readonly UserSegmentView[];
  readonly cohorts: readonly UserCohortView[];
  readonly offers: readonly SubscriptionOfferView[];
  readonly dataPolicy: DataPolicyView;
  readonly corpus: CorpusInventoryView;
  readonly syntheticPrograms: readonly SyntheticProgramView[];
  readonly modelOptions: readonly UsersDataModelOption[];
  readonly generatorOptions: readonly Omit<UsersDataModelOption, 'serving'>[];
}

export interface MarketUserActorInput {
  readonly actorId: string;
  readonly label: string;
  readonly isPlayer: boolean;
}

export interface MarketUserTotalsInput {
  readonly market: UserPopulationState;
  readonly actors: readonly MarketUserActorInput[];
  readonly latestDay?: UserEconomyDay;
  readonly day?: number;
}

export interface MarketUserActorView extends MarketUserActorInput {
  readonly users: number;
  readonly activeToday: number;
  readonly wau: number;
  readonly mau: number;
}

export interface MarketUserTotalsView {
  readonly populationUsers: number;
  readonly allocatedUsers: number;
  readonly unallocatedUsers: number;
  readonly actors: readonly MarketUserActorView[];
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

function textId(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

function finiteNonnegative(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

function positiveWholeDay(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

function nonnegativeMetric(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function settlementPresentation(
  settlement: SyntheticSettlementRecord,
): SyntheticProgramSettlementView {
  const requestedCompute = nonnegativeMetric(settlement.requestedCompute);
  const actualCompute = nonnegativeMetric(settlement.computeConsumed);
  const requestedCash = nonnegativeMetric(settlement.cashRequested);
  const actualCash = nonnegativeMetric(settlement.cashConsumed);
  const outputTokensB = nonnegativeMetric(settlement.outputTokensB);
  const outputQuality = nonnegativeMetric(settlement.outputQuality);
  const deliveredCompute = nonnegativeMetric(settlement.deliveredCompute);
  const availableCash = nonnegativeMetric(settlement.availableCash);
  const generatorQuality = nonnegativeMetric(settlement.generatorQuality);
  const lessThan = (actual: number, requested: number): boolean =>
    actual + Number.EPSILON < requested;

  let status: SyntheticProgramSettlementStatus = 'full';
  let reasonCode = 'settled';
  let reason = 'Settled as requested.';

  if (actualCompute <= 0 || outputTokensB <= 0) {
    status = 'zero';
    if (generatorQuality <= 0) {
      reasonCode = 'generator-unavailable';
      reason = 'The generator was unavailable or had zero quality.';
    } else if (deliveredCompute <= 0) {
      reasonCode = 'idle-compute';
      reason = 'No idle compute was available for this program.';
    } else if (availableCash <= 0 || requestedCash <= 0) {
      reasonCode = 'cash-unavailable';
      reason = 'No cash budget was available for this program.';
    } else {
      const zeroReason = settlement.reasons.find(
        (candidate) => candidate.appliedFactor <= 0,
      );
      reasonCode = zeroReason?.code ?? 'no-output';
      reason = zeroReason?.message ?? 'The settlement produced no output.';
    }
  } else if (lessThan(actualCompute, requestedCompute)) {
    status = 'limited';
    if (lessThan(deliveredCompute, requestedCompute)) {
      reasonCode = 'idle-compute';
      reason = 'Idle compute limited this program.';
    } else if (lessThan(availableCash, requestedCash)) {
      reasonCode = 'available-cash';
      reason = 'Available cash limited this program.';
    } else if (!lessThan(actualCash, requestedCash)) {
      reasonCode = 'program-cash-budget';
      reason = 'The program cash budget limited compute use.';
    } else {
      reasonCode = 'resource-capacity';
      reason = 'Settled resource capacity limited this program.';
    }
  } else {
    const limitingReason = [...settlement.reasons]
      .filter((candidate) => candidate.appliedFactor < 1)
      .sort(
        (left, right) =>
          left.appliedFactor - right.appliedFactor ||
          left.code.localeCompare(right.code),
      )[0];
    if (limitingReason) {
      status = 'limited';
      reasonCode = limitingReason.code;
      reason = limitingReason.message;
    }
  }

  return {
    day: settlement.day,
    requestedCompute,
    actualCompute,
    requestedCash,
    actualCash,
    outputTokensB,
    outputQuality,
    status,
    reasonCode,
    reason,
  };
}

function activeTodayFromCohort(cohort: UserCohort, day: number): number {
  return cohort.activityBuckets
    .filter((bucket) => bucket.day === day)
    .reduce((total, bucket) => total + bucket.users, 0);
}

function emptyFlow(users: number): UserFlowView {
  return {
    usersBefore: users,
    acquired: 0,
    switchedIn: 0,
    switchedOut: 0,
    churned: 0,
    usersAfter: users,
    netChange: 0,
  };
}

function reasonTerms(
  row: UserEconomyDay['cohorts'][number] | undefined,
): UserReasonTermView[] {
  if (!row) return [];
  return [
    ...row.retentionReasons.map((reason) => ({
      category: 'retention' as const,
      sourceKind: reason.sourceKind,
      sourceId: reason.sourceId,
      message: reason.message,
      signal: reason.signal,
      effects: {
        activityRate: reason.activityRateDelta,
        churnRate: reason.churnRateDelta,
      },
    })),
    ...row.loyaltyContributions.map((reason) => ({
      category: 'loyalty' as const,
      sourceKind: reason.sourceKind,
      sourceId: reason.sourceId,
      message: reason.message,
      signal: reason.signal,
      effects: {
        loyalty: reason.appliedDelta.loyalty,
        satisfaction: reason.appliedDelta.satisfaction,
        switchingFriction: reason.appliedDelta.switchingFriction,
      },
    })),
  ];
}

function flowFor(
  cohort: UserCohort,
  row: UserEconomyDay['cohorts'][number] | undefined,
): UserFlowView {
  if (!row) return emptyFlow(cohort.users);
  const netChange =
    row.acquiredUsers +
    row.switchedInUsers -
    row.switchedOutUsers -
    row.churnedUsers;
  return {
    usersBefore: row.usersBefore,
    acquired: row.acquiredUsers,
    switchedIn: row.switchedInUsers,
    switchedOut: row.switchedOutUsers,
    churned: row.churnedUsers,
    usersAfter: row.usersAfter,
    netChange,
  };
}

function addTotals(
  rows: readonly UserCohortView[],
): UserTotalsView {
  return rows.reduce<UserTotalsView>(
    (totals, row) => ({
      users: totals.users + row.users,
      activeToday: totals.activeToday + row.activeToday,
      wau: totals.wau + row.wau,
      mau: totals.mau + row.mau,
      acquired: totals.acquired + row.flow.acquired,
      switchedIn: totals.switchedIn + row.flow.switchedIn,
      switchedOut: totals.switchedOut + row.flow.switchedOut,
      churned: totals.churned + row.flow.churned,
      netChange: totals.netChange + row.flow.netChange,
    }),
    {
      users: 0,
      activeToday: 0,
      wau: 0,
      mau: 0,
      acquired: 0,
      switchedIn: 0,
      switchedOut: 0,
      churned: 0,
      netChange: 0,
    },
  );
}

function compareCohorts(left: UserCohortView, right: UserCohortView): number {
  const leftSegment = SEGMENTS.indexOf(left.segmentId);
  const rightSegment = SEGMENTS.indexOf(right.segmentId);
  return (
    leftSegment - rightSegment ||
    left.modelId.localeCompare(right.modelId) ||
    left.cohortId.localeCompare(right.cohortId)
  );
}

export function buildUsersDataView(input: UsersDataViewInput): UsersDataView {
  const modelLabels = new Map(
    input.models.map((model) => [model.modelId, model.label]),
  );
  const latestRows = new Map(
    (input.latestDay?.cohorts ?? [])
      .filter((row) => row.actorId === input.actorId)
      .map((row) => [row.cohortId, row]),
  );
  const cohorts = input.market.cohorts
    .filter((cohort) => cohort.labId === input.actorId)
    .map<UserCohortView>((cohort) => {
      const latest = latestRows.get(cohort.id);
      return {
        cohortId: cohort.id,
        segmentId: cohort.segmentId,
        modelId: cohort.modelId,
        modelLabel: modelLabels.get(cohort.modelId) ?? cohort.modelId,
        subscriptionPlanId: cohort.subscriptionPlanId,
        users: cohort.users,
        activeToday:
          latest?.activeToday ?? activeTodayFromCohort(cohort, input.day),
        wau: latest?.active7d ?? cohort.active7d,
        mau: latest?.active30d ?? cohort.active30d,
        loyalty: cohort.loyalty,
        satisfaction: cohort.satisfaction,
        awareness: cohort.awareness,
        switchingFriction: cohort.switchingFriction,
        flow: flowFor(cohort, latest),
        reasonTerms: reasonTerms(latest),
      };
    })
    .sort(compareCohorts);
  const totals = addTotals(cohorts);
  const populations = new Map(
    input.market.segmentPopulations.map((population) => [
      population.segmentId,
      population,
    ]),
  );
  const segments = SEGMENTS.map<UserSegmentView>((segmentId) => ({
    segmentId,
    unallocatedUsers: populations.get(segmentId)?.unallocatedUsers ?? 0,
    ...addTotals(cohorts.filter((cohort) => cohort.segmentId === segmentId)),
  }));

  const actorData = input.dataEconomy.actors.find(
    (actor) => actor.actorId === input.actorId,
  );
  const supersededPlanIds = new Set(
    (actorData?.subscriptionPriceChanges ?? []).map(
      (fact) => fact.previousSubscriptionPlanId,
    ),
  );
  const fallbackPolicy = {
    id: `${input.actorId}-zero-retention`,
    retention: 'zero-retention' as const,
  };
  const policy = actorData?.corpus.policy ?? fallbackPolicy;
  const selectedSourceIds = [
    ...(actorData?.corpusSelection?.selectedSourceIds ??
      actorData?.latestCorpusQuality?.selectedSourceIds ??
      []),
  ].sort();
  const selected = new Set(selectedSourceIds);
  const quality = actorData?.latestCorpusQuality;
  const rows = (actorData?.corpus.slices ?? [])
    .map<CorpusRowView>((row) => ({
      sourceId: row.sourceId,
      provenance: row.provenance,
      domain: row.domain,
      tokensB: row.tokensB,
      quality: row.quality,
      freshness: row.freshness,
      consentQuality: row.consentQuality,
      selected: selected.has(row.sourceId),
    }))
    .sort((left, right) => left.sourceId.localeCompare(right.sourceId));
  const modelOptions = input.models
    .map((model) => ({ ...model }))
    .sort((left, right) => left.label.localeCompare(right.label));
  const syntheticSettlementByProgram = new Map(
    (input.latestDataEconomy?.syntheticSettlements ?? [])
      .filter((settlement) => settlement.actorId === input.actorId)
      .map((settlement) => [settlement.programId, settlement] as const),
  );

  return deepFreeze({
    actorId: input.actorId,
    day: input.day,
    totals,
    segments,
    cohorts,
    offers: (actorData?.subscriptionPlans ?? [])
      .map<SubscriptionOfferView>((plan) => ({
        ...plan,
        modelLabel: modelLabels.get(plan.modelId) ?? plan.modelId,
        active:
          input.day >= plan.startsDay &&
          input.day <= plan.expiresDay &&
          !supersededPlanIds.has(plan.id),
      }))
      .sort(
        (left, right) =>
          left.startsDay - right.startsDay || left.id.localeCompare(right.id),
      ),
    dataPolicy: {
      id: policy.id,
      retention: policy.retention,
      options: DATA_RETENTION_OPTIONS.map((option) => ({
        ...option,
        selected: option.id === policy.retention,
      })),
    },
    corpus: {
      rows,
      selectedSourceIds,
      curationStrength: actorData?.corpusSelection?.curationStrength ?? 0,
      totalTokensB: quality?.totalTokensB,
      usableTokensB: quality?.usableTokensB,
      usableQuality: quality?.usableQuality,
      freshness: quality?.freshness,
      consentQuality: quality?.consentQuality,
      collapseRisk: quality?.collapseRisk,
      reasons: (quality?.reasons ?? []).map((reason) => ({ ...reason })),
    },
    syntheticPrograms: (actorData?.syntheticPrograms ?? [])
      .map<SyntheticProgramView>((program) => {
        const settlement = syntheticSettlementByProgram.get(program.id);
        return {
          ...program,
          curationProgramId: program.curationProgramId,
          generatorLabel:
            modelLabels.get(program.generatorModelId) ?? program.generatorModelId,
          ...(settlement
            ? { settlement: settlementPresentation(settlement) }
            : {}),
        };
      })
      .sort((left, right) => left.id.localeCompare(right.id)),
    modelOptions,
    generatorOptions: modelOptions
      .filter((model) => model.serving)
      .map(({ modelId, label }) => ({ modelId, label })),
  });
}

function actorDurableTotals(
  actorId: string,
  market: UserPopulationState,
  day: number,
): Pick<MarketUserActorView, 'users' | 'activeToday' | 'wau' | 'mau'> {
  return market.cohorts
    .filter((cohort) => cohort.labId === actorId)
    .reduce(
      (totals, cohort) => ({
        users: totals.users + cohort.users,
        activeToday: totals.activeToday + activeTodayFromCohort(cohort, day),
        wau: totals.wau + cohort.active7d,
        mau: totals.mau + cohort.active30d,
      }),
      { users: 0, activeToday: 0, wau: 0, mau: 0 },
    );
}

export function buildMarketUserTotalsView(
  input: MarketUserTotalsInput,
): MarketUserTotalsView {
  const day = input.latestDay?.day ?? input.day ?? 0;
  const summaries = new Map(
    (input.latestDay?.actorSummaries ?? []).map((summary) => [
      summary.actorId,
      summary,
    ]),
  );
  const actors = input.actors
    .map<MarketUserActorView>((actor) => {
      const summary = summaries.get(actor.actorId);
      const durable = actorDurableTotals(actor.actorId, input.market, day);
      return {
        ...actor,
        users: summary?.users ?? durable.users,
        activeToday: summary?.activeToday ?? durable.activeToday,
        wau: summary?.active7d ?? durable.wau,
        mau: summary?.active30d ?? durable.mau,
      };
    })
    .sort(
      (left, right) =>
        Number(right.isPlayer) - Number(left.isPlayer) ||
        left.label.localeCompare(right.label) ||
        left.actorId.localeCompare(right.actorId),
    );

  return deepFreeze({
    populationUsers: input.market.segmentPopulations.reduce(
      (total, segment) => total + segment.totalUsers,
      0,
    ),
    allocatedUsers: input.market.cohorts.reduce(
      (total, cohort) => total + cohort.users,
      0,
    ),
    unallocatedUsers: input.market.segmentPopulations.reduce(
      (total, segment) => total + segment.unallocatedUsers,
      0,
    ),
    actors,
  });
}

export interface PublishSubscriptionOfferInput {
  readonly modelId: string;
  readonly segmentId: Segment;
  readonly kind: SubscriptionPlanKind;
  readonly pricePerMonth: number;
  readonly includedTokens: number;
  readonly overagePrice: number;
  readonly durationDays: number;
  readonly dataPolicyId: string;
}

export function createPublishSubscriptionOfferAction(
  input: PublishSubscriptionOfferInput,
): ActionOf<'publishSubscriptionOffer'> | undefined {
  const modelId = textId(input.modelId);
  const dataPolicyId = textId(input.dataPolicyId);
  const validKind =
    input.kind === 'free-tier' ||
    input.kind === 'paid-api' ||
    input.kind === 'enterprise-contract';
  const validSegment = SEGMENTS.includes(input.segmentId);
  const validNumbers =
    finiteNonnegative(input.pricePerMonth) &&
    finiteNonnegative(input.includedTokens) &&
    finiteNonnegative(input.overagePrice) &&
    positiveWholeDay(input.durationDays);
  const validTerms =
    (input.kind !== 'free-tier' ||
      (input.pricePerMonth === 0 && input.overagePrice === 0)) &&
    (input.kind !== 'paid-api' ||
      input.pricePerMonth > 0 ||
      input.overagePrice > 0) &&
    (input.kind !== 'enterprise-contract' || input.durationDays >= 30);
  if (
    !modelId ||
    !dataPolicyId ||
    !validKind ||
    !validSegment ||
    !validNumbers ||
    !validTerms
  ) {
    return undefined;
  }
  return {
    type: 'publishSubscriptionOffer',
    modelId,
    segmentId: input.segmentId,
    kind: input.kind,
    pricePerMonth: input.pricePerMonth,
    includedTokens: input.includedTokens,
    overagePrice: input.overagePrice,
    durationDays: input.durationDays,
    dataPolicyId,
  };
}

export interface RepriceSubscriptionOfferInput {
  readonly subscriptionPlanId: string;
  readonly pricePerMonth: number;
  readonly includedTokens: number;
  readonly overagePrice: number;
  readonly durationDays: number;
  readonly dataPolicyId?: string;
}

export function createRepriceSubscriptionOfferAction(
  input: RepriceSubscriptionOfferInput,
): ActionOf<'repriceSubscriptionOffer'> | undefined {
  const subscriptionPlanId = textId(input.subscriptionPlanId);
  const dataPolicyId = input.dataPolicyId
    ? textId(input.dataPolicyId)
    : undefined;
  if (
    !subscriptionPlanId ||
    !finiteNonnegative(input.pricePerMonth) ||
    !finiteNonnegative(input.includedTokens) ||
    !finiteNonnegative(input.overagePrice) ||
    !positiveWholeDay(input.durationDays)
  ) {
    return undefined;
  }
  return {
    type: 'repriceSubscriptionOffer',
    subscriptionPlanId,
    pricePerMonth: input.pricePerMonth,
    includedTokens: input.includedTokens,
    overagePrice: input.overagePrice,
    durationDays: input.durationDays,
    ...(dataPolicyId ? { dataPolicyId } : {}),
  };
}

export function createSetDataPolicyAction(input: {
  readonly retention: DataRetention;
}): ActionOf<'setDataPolicy'> | undefined {
  if (!DATA_RETENTION_OPTIONS.some((option) => option.id === input.retention)) {
    return undefined;
  }
  return { type: 'setDataPolicy', retention: input.retention };
}

export function createSetCorpusSelectionAction(input: {
  readonly selectedSourceIds: readonly string[];
  readonly curationStrength: number;
}): ActionOf<'setCorpusSelection'> | undefined {
  if (
    !Number.isFinite(input.curationStrength) ||
    input.curationStrength < 0 ||
    input.curationStrength > 1
  ) {
    return undefined;
  }
  const selectedSourceIds = [
    ...new Set(input.selectedSourceIds.flatMap((sourceId) => textId(sourceId) ?? [])),
  ].sort();
  return {
    type: 'setCorpusSelection',
    selectedSourceIds,
    curationStrength: input.curationStrength,
  };
}

export interface SyntheticProgramInput {
  readonly generatorModelId: string;
  readonly computePerDay: number;
  readonly cashPerDay: number;
  readonly curationProgramId?: string;
}

function syntheticTerms(
  input: SyntheticProgramInput,
): Omit<ActionOf<'startSyntheticDataProgram'>, 'type'> | undefined {
  const generatorModelId = textId(input.generatorModelId);
  const curationProgramId = input.curationProgramId
    ? textId(input.curationProgramId)
    : undefined;
  if (
    !generatorModelId ||
    !finiteNonnegative(input.computePerDay) ||
    !finiteNonnegative(input.cashPerDay)
  ) {
    return undefined;
  }
  return {
    generatorModelId,
    computePerDay: input.computePerDay,
    cashPerDay: input.cashPerDay,
    ...(curationProgramId ? { curationProgramId } : {}),
  };
}

export function createStartSyntheticDataProgramAction(
  input: SyntheticProgramInput,
): ActionOf<'startSyntheticDataProgram'> | undefined {
  const terms = syntheticTerms(input);
  return terms ? { type: 'startSyntheticDataProgram', ...terms } : undefined;
}

export function createAdjustSyntheticDataProgramAction(
  input: SyntheticProgramInput & { readonly programId: string },
): ActionOf<'adjustSyntheticDataProgram'> | undefined {
  const programId = textId(input.programId);
  const terms = syntheticTerms(input);
  return programId && terms
    ? { type: 'adjustSyntheticDataProgram', programId, ...terms }
    : undefined;
}

export function createStopSyntheticDataProgramAction(input: {
  readonly programId: string;
}): ActionOf<'stopSyntheticDataProgram'> | undefined {
  const programId = textId(input.programId);
  return programId ? { type: 'stopSyntheticDataProgram', programId } : undefined;
}

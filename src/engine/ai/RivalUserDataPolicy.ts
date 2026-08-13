import {
  DAYS_PER_QUARTER,
  GAME_LENGTH_QUARTERS,
} from '../constants.js';
import type { DataRetention } from '../data/contracts.js';
import type {
  ActorDataEconomyState,
  PlayerAction,
  Rival,
  RivalStrategy,
  Segment,
} from '../types.js';
import type {
  SubscriptionPlan,
  SubscriptionPlanKind,
} from '../users/SubscriptionPlanValidator.js';

/** Actor-owned and public facts that a user/data policy can read. */
export interface RivalUserDataObservation {
  readonly actorData: ActorDataEconomyState;
  readonly assignedUsersBySegment: Readonly<Record<Segment, number>>;
  readonly unallocatedUsersBySegment: Readonly<Record<Segment, number>>;
  /** Compute left after the visible serving book and training holds. */
  readonly idleComputeGpus: number;
}

export interface RivalUserDataPlan {
  readonly actions: readonly PlayerAction[];
  readonly rationale: string;
}

interface OfferPosture {
  readonly segmentId: Segment;
  readonly kind: SubscriptionPlanKind;
  readonly pricePerMonth: number;
  readonly includedTokens: number;
  readonly overagePrice: number;
  readonly durationDays: number;
}

interface SyntheticPosture {
  readonly targetComputePerDay: number;
  readonly cashPerCompute: number;
  readonly curationProgramId: string;
}

interface UserDataPosture {
  readonly retention: DataRetention;
  readonly offer: OfferPosture;
  readonly curationStrength: number;
  readonly synthetic?: SyntheticPosture;
}

// A cohort keeps the immutable plan ID it accepted. Keep autonomous opening
// terms valid through the run so a policy does not create an expiry that the
// current cohort contract cannot renew on its own.
const FULL_RUN_OFFER_DAYS = GAME_LENGTH_QUARTERS * DAYS_PER_QUARTER;

const USER_DATA_POSTURES: Readonly<Record<RivalStrategy, UserDataPosture>> = {
  frontier: {
    retention: 'opt-in-retention',
    offer: {
      segmentId: 'developers',
      kind: 'paid-api',
      pricePerMonth: 199,
      includedTokens: 10_000_000,
      overagePrice: 20,
      durationDays: FULL_RUN_OFFER_DAYS,
    },
    curationStrength: 0.7,
    synthetic: {
      targetComputePerDay: 16,
      cashPerCompute: 400,
      curationProgramId: 'frontier-review',
    },
  },
  cheap: {
    retention: 'standard-retention',
    offer: {
      segmentId: 'massMarket',
      kind: 'paid-api',
      pricePerMonth: 0,
      includedTokens: 0,
      overagePrice: 3,
      durationDays: FULL_RUN_OFFER_DAYS,
    },
    curationStrength: 0.45,
  },
  open: {
    retention: 'opt-in-retention',
    offer: {
      segmentId: 'developers',
      kind: 'free-tier',
      pricePerMonth: 0,
      includedTokens: 2_000_000,
      overagePrice: 0,
      durationDays: FULL_RUN_OFFER_DAYS,
    },
    curationStrength: 0.6,
    synthetic: {
      targetComputePerDay: 10,
      cashPerCompute: 400,
      curationProgramId: 'community-review',
    },
  },
  enterprise: {
    retention: 'zero-retention',
    offer: {
      segmentId: 'enterprise',
      kind: 'enterprise-contract',
      pricePerMonth: 1_200,
      includedTokens: 5_000_000,
      overagePrice: 8,
      durationDays: FULL_RUN_OFFER_DAYS,
    },
    curationStrength: 0.85,
  },
};

function finiteNonnegative(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

function servingModels(rival: Rival): Rival['models'] {
  return rival.models.filter(
    (model) =>
      model.status === 'serving' || model.status === 'openWeights',
  );
}

function newestServingModel(rival: Rival): Rival['models'][number] | undefined {
  return servingModels(rival).reduce<Rival['models'][number] | undefined>(
    (newest, model) => {
      if (!newest) return model;
      const newestDay =
        newest.releasedDay ??
        (newest.releasedQuarter ?? -1) * DAYS_PER_QUARTER;
      const modelDay =
        model.releasedDay ??
        (model.releasedQuarter ?? -1) * DAYS_PER_QUARTER;
      if (modelDay !== newestDay) return modelDay > newestDay ? model : newest;
      return model.id.localeCompare(newest.id) > 0 ? model : newest;
    },
    undefined,
  );
}

function activePlans(
  actor: ActorDataEconomyState,
  day: number,
): SubscriptionPlan[] {
  const superseded = new Set(
    actor.subscriptionPriceChanges.map(
      (change) => change.previousSubscriptionPlanId,
    ),
  );
  return actor.subscriptionPlans
    .filter(
      (plan) =>
        !superseded.has(plan.id) &&
        plan.startsDay <= day &&
        plan.expiresDay >= day,
    )
    .sort((left, right) => left.id.localeCompare(right.id));
}

function effectivePricePerMillion(plan: {
  readonly pricePerMonth: number;
  readonly includedTokens: number;
  readonly overagePrice: number;
}): number {
  const includedMillions = finiteNonnegative(plan.includedTokens) / 1_000_000;
  const subscriptionRate =
    includedMillions > 0
      ? finiteNonnegative(plan.pricePerMonth) / includedMillions
      : finiteNonnegative(plan.pricePerMonth);
  return subscriptionRate + finiteNonnegative(plan.overagePrice);
}

function planOfferActions(
  day: number,
  rival: Rival,
  actor: ActorDataEconomyState,
  posture: UserDataPosture,
): PlayerAction[] {
  const model = newestServingModel(rival);
  if (!model) return [];
  const offer = posture.offer;
  const matchingPlans = activePlans(actor, day).filter(
    (plan) =>
      plan.modelId === model.id &&
      plan.segmentId === offer.segmentId &&
      plan.kind === offer.kind,
  );
  if (matchingPlans.length === 0) {
    return [
      {
        type: 'publishSubscriptionOffer',
        modelId: model.id,
        segmentId: offer.segmentId,
        kind: offer.kind,
        pricePerMonth: offer.pricePerMonth,
        includedTokens: offer.includedTokens,
        overagePrice: offer.overagePrice,
        durationDays: offer.durationDays,
        dataPolicyId: `${rival.id}-${posture.retention}`,
      },
    ];
  }

  const current = matchingPlans.reduce((highest, plan) =>
    effectivePricePerMillion(plan) > effectivePricePerMillion(highest)
      ? plan
      : highest,
  );
  const desiredPrice = effectivePricePerMillion(offer);
  const currentPrice = effectivePricePerMillion(current);
  const plainlyUncompetitive =
    currentPrice > Math.max(desiredPrice * 1.5, desiredPrice + 1);
  if (plainlyUncompetitive) {
    return [
      {
        type: 'repriceSubscriptionOffer',
        subscriptionPlanId: current.id,
        pricePerMonth: offer.pricePerMonth,
        includedTokens: offer.includedTokens,
        overagePrice: offer.overagePrice,
        durationDays: offer.durationDays,
      },
    ];
  }

  return [];
}

function planCorpusAction(
  actor: ActorDataEconomyState,
  curationStrength: number,
): PlayerAction[] {
  const ownedSourceIds = actor.corpus.slices
    .map((slice) => slice.sourceId)
    .filter((sourceId, index, all) => all.indexOf(sourceId) === index)
    .sort((left, right) => left.localeCompare(right));
  if (ownedSourceIds.length === 0) return [];
  const selectedSourceIds = [...actor.corpusSelection.selectedSourceIds].sort(
    (left, right) => left.localeCompare(right),
  );
  const sameSelection =
    ownedSourceIds.length === selectedSourceIds.length &&
    ownedSourceIds.every(
      (sourceId, index) => sourceId === selectedSourceIds[index],
    );
  const sameCuration =
    Math.abs(actor.corpusSelection.curationStrength - curationStrength) < 1e-9;
  if (sameSelection && sameCuration) return [];
  return [
    {
      type: 'setCorpusSelection',
      selectedSourceIds: ownedSourceIds,
      curationStrength,
    },
  ];
}

function availableGeneratorIds(rival: Rival): Set<string> {
  return new Set(
    rival.models
      .filter(
        (model) =>
          model.status === 'serving' ||
          model.status === 'openWeights' ||
          model.status === 'ready',
      )
      .map((model) => model.id),
  );
}

function planSyntheticActions(
  rival: Rival,
  evidence: RivalUserDataObservation,
  posture: UserDataPosture,
): PlayerAction[] {
  const programs = [...evidence.actorData.syntheticPrograms].sort((left, right) =>
    left.id.localeCompare(right.id),
  );
  const generatorIds = availableGeneratorIds(rival);
  const unavailable = programs.find(
    (program) => !generatorIds.has(program.generatorModelId),
  );
  if (unavailable) {
    return [{ type: 'stopSyntheticDataProgram', programId: unavailable.id }];
  }

  const synthetic = posture.synthetic;
  if (!synthetic) return [];
  const generator = newestServingModel(rival);
  const availableCompute = Math.floor(
    finiteNonnegative(evidence.idleComputeGpus),
  );
  const computePerDay = Math.min(
    synthetic.targetComputePerDay,
    availableCompute,
  );
  const cashPerDay = computePerDay * synthetic.cashPerCompute;
  if (
    !generator ||
    computePerDay <= 0 ||
    rival.company.cash < Math.max(1_000_000, cashPerDay * 30)
  ) {
    return [];
  }

  if (programs.length === 0) {
    return [
      {
        type: 'startSyntheticDataProgram',
        generatorModelId: generator.id,
        computePerDay,
        cashPerDay,
        curationProgramId: synthetic.curationProgramId,
      },
    ];
  }

  const current = programs[0];
  const alreadyDesired =
    current.generatorModelId === generator.id &&
    current.computePerDay === computePerDay &&
    current.cashPerDay === cashPerDay &&
    current.curationProgramId === synthetic.curationProgramId;
  if (alreadyDesired) return [];
  return [
    {
      type: 'adjustSyntheticDataProgram',
      programId: current.id,
      generatorModelId: generator.id,
      computePerDay,
      cashPerDay,
      curationProgramId: synthetic.curationProgramId,
    },
  ];
}

/**
 * Plan user and data commands from one bounded observation.
 *
 * The function is pure. The canonical executor owns validation and mutation.
 */
export function selectRivalUserDataPlan(input: {
  readonly day: number;
  readonly rival: Rival;
  readonly evidence?: RivalUserDataObservation;
}): RivalUserDataPlan {
  if (!input.evidence) return { actions: [], rationale: '' };
  if (input.evidence.actorData.actorId !== input.rival.id) {
    return { actions: [], rationale: '' };
  }
  const posture = USER_DATA_POSTURES[input.rival.strategy];
  const actor = input.evidence.actorData;
  const actions: PlayerAction[] = [];
  const streams: string[] = [];

  if (actor.corpus.policy.retention !== posture.retention) {
    actions.push({ type: 'setDataPolicy', retention: posture.retention });
    streams.push('data policy');
  }

  const offerActions = planOfferActions(
    input.day,
    input.rival,
    actor,
    posture,
  );
  if (offerActions.length > 0) streams.push('customer offer');
  actions.push(...offerActions);

  const corpusActions = planCorpusAction(actor, posture.curationStrength);
  if (corpusActions.length > 0) streams.push('corpus selection');
  actions.push(...corpusActions);

  const syntheticActions = planSyntheticActions(
    input.rival,
    input.evidence,
    posture,
  );
  if (syntheticActions.length > 0) streams.push('synthetic data');
  actions.push(...syntheticActions);

  return {
    actions,
    rationale:
      streams.length > 0
        ? `${input.rival.name} updates its ${streams.join(', ')} from visible user and operating evidence.`
        : '',
  };
}

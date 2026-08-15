import {
  GPU_RENT_PER_QUARTER,
  GAME_LENGTH_QUARTERS,
  REFERENCE_PARAMS_B,
  RIVAL_BENCH_PRESSURE_BONUS,
  RIVAL_IDLE_TRAINING_GPUS,
  RIVAL_IDLE_TRAINING_MIN_CASH,
  RIVAL_IDLE_TRAINING_MIN_QUARTERS,
  RIVAL_PARAMS_FLEET_REFERENCE,
  SCALING_K,
} from '../constants';
import { canFocus } from '../_research';
import {
  CURRENT_BASE_RULESET,
  type AcquiredSourceModelLabCorpusIdRules,
  type DataEconomyFeatureRules,
  type FinanceRules,
  type ModelLabRules,
  type ResearchRules,
  type RivalRules,
  type TalentRules,
  type TrainingRules,
} from '../core/rules';
import { isTechNodeEnabled } from '../data/techTree';
import { isDistillationEnabled } from '../featureFlags';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../research/programCatalog';
import { planV07ResearchTalentFinance } from '../strategy/ActorResearchTalentFinancePolicy';
import {
  createV07FundingOfferSelector,
  v07ResourceProfileForRival,
} from '../strategy/V07ResourceDoctrines';
import { MINIMUM_ENTERPRISE_TERM_DAYS } from '../users/SubscriptionPlanValidator';
import type {
  ActorDataEconomyState,
  ModelEntity,
  PlayerAction,
  Rival,
  RivalStrategy,
  TrainingRun,
} from '../types';
import { composeRivalActions } from './RivalActionComposer';
import { latestCompletedShareLoss } from './RivalMarketMemory';
import {
  selectRivalResponse,
  type RivalResponseState,
} from './RivalResponse';
import {
  RIVAL_SERVICE_DOCTRINES,
  selectRivalServiceResponse,
  type RivalServiceResponse,
} from './RivalServiceResponse';
import {
  selectRivalFundingResponse,
  type RivalFundingResponse,
} from './RivalFundingResponse';
import {
  selectRivalComputePlan,
  type RivalComputePlan,
} from './RivalComputePlan';
import {
  competitiveAnchorPrice,
  dominatingOffer,
  rivalDoctrinePrice,
  type MarketPriceOffer,
} from './RivalPricing';
import { createRivalModelLabStartAction } from './RivalModelLabPlanner';
import { selectRivalPriceLadderActions } from './RivalPriceLadder';
import {
  selectRivalUserDataPlan,
  type RivalUserDataObservation,
} from './RivalUserDataPolicy';

/**
 * The bounded information a rival policy receives at a decision point.
 *
 * Policies own decisions, not mutation: the simulation remains responsible for
 * validating and applying every returned command through the canonical action
 * executor.
 */
export interface RivalObservation {
  day: number;
  quarter: number;
  playerBestCapability: number;
  benchmarkCeiling: number;
  rival: Rival;
  /** Cycle 3: today's live rental quote off the one shared compute market.
   * A lab decides whether one more rented GPU pays for itself against the
   * rate it will actually be billed, not against a constant. Optional so a
   * pre-Cycle-3 caller keeps the old reference-rate behaviour. */
  rentPerQuarter?: number;
  /** Today's spot price for a GPU bought off the producer's queue. Without it
   * a lab cannot compare owning with renting, and does neither. */
  gpuSpotPrice?: number;
  /** Units this lab already has standing in that queue. One lab, one place in
   * the line, so any non-zero value means it cannot order again yet. */
  openGpuOrderUnits?: number;
  /** The fleet its own settled book asked for. A rival's models carry no
   * demand curve, so this is the only serving forecast it has. */
  servingForecastGpus?: number;
  /** Balance pass 2: every model anybody can buy today, as capability against
   * price. A lab reads this to find out whether its own flagship is dominated
   * — strictly beaten on both axes — which is the one price signal it was
   * missing. Absent means "no market visibility", and pricing falls back to
   * pure doctrine, exactly as it behaved before this cycle. */
  marketOffers?: readonly MarketPriceOffer[];
  /** The training law used by both capability evaluation and its inverse. */
  trainingRules?: TrainingRules;
  /** The versioned rich-plan law. Undefined keeps pre-v0.5 callers legacy. */
  modelLabRules?: ModelLabRules;
  /** v0.6 acquired-source identity law for dynamic training descriptors. */
  acquiredSourceModelLabCorpusIds?: AcquiredSourceModelLabCorpusIdRules;
  /** Difficulty-specific rival ambition. The simulation supplies this from the
   * immutable ruleset stored on the game. */
  rivalRules?: RivalRules;
  /** v0.6 actor-owned and public user/data evidence. Its absence keeps older
   * rulesets inert and preserves their exact policy output. */
  userData?: RivalUserDataObservation;
  /** Resolved replay-law bounds for commands that append commercial history.
   * The policy uses these only with its injected actor-owned v0.6 ledger. */
  commercialLimits?: Pick<
    DataEconomyFeatureRules['limits'],
    'maximumSubscriptionPlans' | 'maximumSubscriptionPriceChanges'
  >;
  /** Explicit v0.7 resource laws. Their absence preserves legacy policy output. */
  resourceRules?: {
    readonly research: ResearchRules;
    readonly talent: TalentRules;
    readonly finance: FinanceRules;
  };
}

/** A deterministic batch of canonical commands plus its player-facing intent. */
export interface RivalCorePlan {
  actions: PlayerAction[];
  rationale: string;
}

export interface RivalPlan extends RivalCorePlan {
  response: {
    previousProgram: RivalStrategy;
    activeProgram: RivalStrategy;
    ruleId: string;
    evidenceDay?: number;
    lastPivotDay?: number;
    lastResponseEvidenceDay?: number;
    marketResponse?: Rival['decision']['marketResponse'];
    rationale: string;
  };
  operating: Pick<
    RivalServiceResponse,
    'ruleId' | 'evidenceDay' | 'rationale'
  > & {
    acted: boolean;
  };
  funding: Pick<
    RivalFundingResponse,
    | 'ruleId'
    | 'evidenceDay'
    | 'evidenceQuarter'
    | 'runwayQuarters'
    | 'rationale'
  > & {
    acted: boolean;
  };
  compute: Pick<RivalComputePlan, 'ruleId' | 'rationale'> & {
    acted: boolean;
    /** Units committed today, if any. Zero is the ordinary answer. */
    orderedUnits: number;
  };
}

/** Small, substitutable strategy seam for autonomous company behaviour. */
export interface RivalPolicy {
  readonly id: string;
  readonly strategy: RivalStrategy;
  plan(observation: RivalObservation): RivalCorePlan;
}

/**
 * What a doctrine trains, and how ambitious it is about it.
 *
 * Balance pass 2 added the parameter dimension. Until this cycle every rival
 * model in the game was exactly `REFERENCE_PARAMS_B`, because nothing here
 * named a size and `trainingTarget` solved the scaling law without the params
 * factor — which is why Jordan only ever saw 10B rival models, and why the
 * cheap lab could not actually be cheap: parameter count is where serving cost
 * comes from (`perGpuDailyThroughput` divides by it) and where capability comes
 * from (`capabilityFromCompute` multiplies effective compute by the injected
 * parameter-size law). Small is cheap to serve and expensive to train up; big
 * is the reverse. That trade is the whole difference between the doctrines.
 */
export type TrainingProfile = {
  capabilityStep: number;
  /** Capability offset from the player's best this doctrine steers toward.
   * Negative is a deliberate step behind; zero or positive is a lab that
   * intends to hold the frontier itself. */
  playerLead: number;
  minimumGpuDays: number;
  reserveFraction: number;
  releaseIntervalQuarters: number;
  posttrainGpuDays: number;
  maximumBaseCapability: number;
  maximumTrainingDays: number;
  /** Model size this doctrine builds at `RIVAL_PARAMS_FLEET_REFERENCE` racks. */
  paramsB: number;
  /** Size floor, whatever the fleet says. A frontier lab with ten GPUs is not
   * suddenly a small-model shop; it is a frontier lab that cannot afford a run. */
  minimumParamsB: number;
  /** Size ceiling. An unbounded fleet does not buy an unbounded model — past a
   * point the serving cost is unsellable at any price the doctrine charges. */
  maximumParamsB: number;
  /**
   * Days a run of this doctrine takes at minimum, however many racks are free.
   *
   * A pretrain is not divisible to zero: parallelism limits, the data pipeline,
   * and the evals in between are calendar time you cannot buy down with more
   * GPUs. Balance pass 2 needs it for a second reason — without it FrontierMax
   * put 195 racks on an 1,140 GPU-day run, finished in six days, and could
   * therefore answer any player release inside the same quarter it happened.
   * A competitor who always answers before the books close is a competitor you
   * are never actually ahead of, which is why the baseline recorded zero rival
   * lead-takes in twelve quarters. The reservation is paced to this instead.
   */
  minimumTrainingDays: number;
};

export interface RivalProgram {
  readonly id: RivalStrategy;
  researchBudget: number;
  researchRoadmap: readonly string[];
  dataRoadmap: readonly string[];
  rentalBase: number;
  rentalGrowthPerQuarter: number;
  rentalCap: number;
};

/**
 * The frontier doctrine, post-balance-pass-2: hold the frontier, do not trail
 * it. `playerLead` −2 was the politest number in the file — it guaranteed that
 * however hard a player pushed, FrontierMax's next run landed two points short,
 * which is exactly the plateau Jordan watched for twelve quarters. +2 means the
 * lab whose entire identity is "we are the frontier" aims to be, bounded by its
 * own compute and cash rather than by manners.
 */
const FRONTIER_TRAINING: TrainingProfile = {
  // 6 -> 3. `capabilityStep` is the metronome — progress for its own sake,
  // whatever anyone else is doing — and at 6 it was most of this doctrine's
  // growth: FrontierMax reached capability 86 by Q3 against a player still on
  // its opening model, then had nothing left to answer the player's first real
  // release with. Halving the metronome and raising the ceiling moves the same
  // ambition onto the responsive term (`playerLead` + `RIVAL_BENCH_PRESSURE_
  // BONUS`), so the lab advances steadily while unopposed and *hard* the
  // quarter you ship something that beats it. That is the difference between a
  // rival that is merely fast and a rival that is competing with you.
  capabilityStep: 3,
  playerLead: 2,
  minimumGpuDays: 1_200,
  reserveFraction: 0.78,
  releaseIntervalQuarters: 2,
  posttrainGpuDays: 220,
  // 83 -> 88. The old ceiling was the second half of the politeness: even with
  // `playerLead` fixed, a hard cap that landed FrontierMax at 91.4 against a
  // competent player's 92 meant the lab could not take the frontier back
  // however much compute it had. Each point of ceiling is worth ~1.14 points of
  // realized capability once its post-train lands: 83 -> 91.4 (never leads
  // again after the player's first real model), 88 -> 97.1 (leads every quarter
  // of every run and the frontier identity loses its crown outright). 85 lands
  // it at ~93.5 — above Titan and below Titan-2, which is the window where the
  // lead can change hands twice in one run.
  maximumBaseCapability: 85,
  maximumTrainingDays: 60,
  paramsB: 40,
  minimumParamsB: 16,
  minimumTrainingDays: 45,
  maximumParamsB: 80,
};

/**
 * The value doctrine: strong SMALL models. It gives up ground on the benchmark
 * (a 3B model needs ~1.8x the compute of a 10B one to reach the same score) and
 * takes it back at the serving desk (~3.3x the tokens per GPU), which is what
 * lets it hold a sub-$2 price without bleeding. `maximumBaseCapability` 62 -> 72
 * because a lab that stops improving at 62 stops being a competitor at all —
 * Jordan watched CheapMind retrain the same model for a year.
 */
const CHEAP_TRAINING: TrainingProfile = {
  capabilityStep: 2,
  playerLead: -8,
  minimumGpuDays: 40,
  reserveFraction: 0.48,
  releaseIntervalQuarters: 2,
  posttrainGpuDays: 0,
  maximumBaseCapability: 72,
  maximumTrainingDays: 70,
  paramsB: 5,
  minimumParamsB: 2,
  minimumTrainingDays: 30,
  maximumParamsB: 8,
};

const OPEN_TRAINING: TrainingProfile = {
  capabilityStep: 5,
  playerLead: -2,
  minimumGpuDays: 800,
  reserveFraction: 0.62,
  releaseIntervalQuarters: 2,
  posttrainGpuDays: 160,
  maximumBaseCapability: 78,
  maximumTrainingDays: 65,
  paramsB: 20,
  minimumParamsB: 8,
  minimumTrainingDays: 40,
  maximumParamsB: 32,
};

const ENTERPRISE_TRAINING: TrainingProfile = {
  capabilityStep: 4,
  playerLead: -3,
  minimumGpuDays: 500,
  reserveFraction: 0.5,
  releaseIntervalQuarters: 2,
  posttrainGpuDays: 160,
  maximumBaseCapability: 80,
  maximumTrainingDays: 65,
  paramsB: 16,
  minimumParamsB: 6,
  minimumTrainingDays: 40,
  maximumParamsB: 28,
};

/** Every doctrine's training profile, by archetype. Exported so a contract test
 * can assert the ambition rather than infer it from a run's outcome. */
export const RIVAL_TRAINING_PROFILES: Readonly<
  Record<RivalStrategy, TrainingProfile>
> = {
  frontier: FRONTIER_TRAINING,
  cheap: CHEAP_TRAINING,
  open: OPEN_TRAINING,
  enterprise: ENTERPRISE_TRAINING,
};

/**
 * The model size a doctrine builds with the fleet it actually has.
 *
 * A lab does not choose a parameter count in a vacuum: a big model is only
 * worth training if there are racks to serve it on. Size therefore scales
 * linearly with the fleet against `RIVAL_PARAMS_FLEET_REFERENCE`, clamped into
 * the doctrine's own band — so FrontierMax's 220 opening racks buy a 44B model
 * and CheapMind's 110 buy a 2.75B one, and both grow as their fleets do.
 */
export function rivalTrainingParamsB(
  strategy: RivalStrategy,
  fleetGpus: number,
): number {
  return _profileParamsB(RIVAL_TRAINING_PROFILES[strategy], fleetGpus);
}

function _profileParamsB(profile: TrainingProfile, fleetGpus: number): number {
  const scaled =
    (profile.paramsB * Math.max(0, fleetGpus)) / RIVAL_PARAMS_FLEET_REFERENCE;
  const bounded = Math.min(
    profile.maximumParamsB,
    Math.max(profile.minimumParamsB, scaled),
  );
  return Math.round(bounded * 100) / 100;
}

const FRONTIER_PROGRAM: RivalProgram = {
  id: 'frontier',
  researchBudget: 1_800_000,
  researchRoadmap: ['scalingRecipes', 'moe', 'syntheticData', 'longContext'],
  dataRoadmap: ['refinedCrawl', 'scientificCorpus'],
  rentalBase: 40,
  rentalGrowthPerQuarter: 8,
  rentalCap: 128,
};

const CHEAP_PROGRAM: RivalProgram = {
  id: 'cheap',
  researchBudget: 1_200_000,
  researchRoadmap: ['quantization', 'speculativeDecoding', 'rlhfStack', 'distillation'],
  dataRoadmap: ['refinedCrawl', 'interactionLogs'],
  rentalBase: 16,
  rentalGrowthPerQuarter: 4,
  rentalCap: 60,
};

const OPEN_PROGRAM: RivalProgram = {
  id: 'open',
  researchBudget: 1_350_000,
  researchRoadmap: ['syntheticData', 'scalingRecipes', 'rlhfStack'],
  dataRoadmap: ['refinedCrawl', 'codeArchive', 'scientificCorpus'],
  rentalBase: 24,
  // OpenForge already pays to sustain a broad data commons and, after an
  // enterprise recovery, licensed provenance. Grow capacity deliberately so
  // its open program remains solvent instead of becoming a zombie competitor.
  rentalGrowthPerQuarter: 5,
  rentalCap: 90,
};

const ENTERPRISE_PROGRAM: RivalProgram = {
  id: 'enterprise',
  researchBudget: 1_200_000,
  researchRoadmap: ['quantization', 'speculativeDecoding', 'rlhfStack'],
  dataRoadmap: ['publisherDeal', 'interactionLogs'],
  rentalBase: 24,
  rentalGrowthPerQuarter: 5,
  rentalCap: 80,
};

function plan(actions: PlayerAction[], rationale: string): RivalCorePlan {
  return { actions, rationale };
}

export const RIVAL_PROGRAM_REGISTRY: Readonly<
  Record<RivalStrategy, RivalProgram>
> = {
  frontier: FRONTIER_PROGRAM,
  cheap: CHEAP_PROGRAM,
  open: OPEN_PROGRAM,
  enterprise: ENTERPRISE_PROGRAM,
};

const RIVAL_RECOVERY_PROGRAM: Readonly<
  Record<RivalStrategy, RivalStrategy>
> = {
  frontier: 'cheap',
  cheap: 'open',
  open: 'enterprise',
  enterprise: 'frontier',
};

function activeProgram(observation: RivalObservation): RivalProgram {
  return RIVAL_PROGRAM_REGISTRY[
    observation.rival.decision.activeProgram ?? observation.rival.strategy
  ];
}

function servingModels(rival: Rival): ModelEntity[] {
  return rival.models.filter((model) => model.status === 'serving');
}

function newestServingModel(rival: Rival): ModelEntity | undefined {
  return servingModels(rival).reduce<ModelEntity | undefined>((newest, model) => {
    if (!newest) {
      return model;
    }
    const newestQuarter = newest.releasedQuarter ?? -1;
    const modelQuarter = model.releasedQuarter ?? -1;
    if (modelQuarter !== newestQuarter) {
      return modelQuarter > newestQuarter ? model : newest;
    }
    return model.id.localeCompare(newest.id) > 0 ? model : newest;
  }, undefined);
}

function activeNonSupersededPlans(
  actor: ActorDataEconomyState,
  modelId: string,
  day: number,
) {
  const superseded = new Set(
    actor.subscriptionPriceChanges.map(
      (fact) => fact.previousSubscriptionPlanId,
    ),
  );
  return actor.subscriptionPlans.filter(
    (plan) =>
      plan.modelId === modelId &&
      plan.startsDay <= day &&
      plan.expiresDay >= day &&
      !superseded.has(plan.id),
  );
}

function activeBillablePlanCount(
  actor: ActorDataEconomyState,
  modelId: string,
  day: number,
): number {
  return activeNonSupersededPlans(actor, modelId, day).filter(
    (plan) => plan.kind !== 'free-tier',
  ).length;
}

function hasEnterpriseContractBelowMinimumRemainingTerm(
  actor: ActorDataEconomyState,
  modelId: string,
  day: number,
): boolean {
  return activeNonSupersededPlans(actor, modelId, day).some(
    (plan) =>
      plan.kind === 'enterprise-contract' &&
      plan.expiresDay - day + 1 < MINIMUM_ENTERPRISE_TERM_DAYS,
  );
}

/**
 * Keep autonomous list-price commands inside the same bounded append-only
 * ledger that the canonical executor validates. Other commands retain their
 * composed order and reserve their own known commercial append capacity.
 */
function retainCommerciallyBoundedPrices(
  actions: readonly PlayerAction[],
  observation: RivalObservation,
): PlayerAction[] {
  const actor = observation.userData?.actorData;
  const limits = observation.commercialLimits;
  if (!actor || !limits || actor.actorId !== observation.rival.id) {
    return [...actions];
  }

  const nonPriceReservations = actions.reduce(
    (reserved, action) => {
      if (action.type === 'publishSubscriptionOffer') {
        reserved.plans += 1;
      } else if (action.type === 'repriceSubscriptionOffer') {
        reserved.plans += 1;
        reserved.facts += 1;
      }
      return reserved;
    },
    { plans: 0, facts: 0 },
  );
  let plannedPlans =
    actor.subscriptionPlans.length + nonPriceReservations.plans;
  let plannedFacts =
    actor.subscriptionPriceChanges.length + nonPriceReservations.facts;
  const retained: PlayerAction[] = [];

  for (const action of actions) {
    if (action.type !== 'setPrice') {
      retained.push(action);
      continue;
    }
    if (
      observation.resourceRules?.finance.mode === 'startup-rounds' &&
      hasEnterpriseContractBelowMinimumRemainingTerm(
        actor,
        action.modelId,
        observation.day,
      )
    ) {
      continue;
    }
    const appendCount = activeBillablePlanCount(
      actor,
      action.modelId,
      observation.day,
    );
    if (
      plannedPlans + appendCount > limits.maximumSubscriptionPlans ||
      plannedFacts + appendCount > limits.maximumSubscriptionPriceChanges
    ) {
      continue;
    }
    plannedPlans += appendCount;
    plannedFacts += appendCount;
    retained.push(action);
  }

  return retained;
}

function bestReadyModel(rival: Rival): ModelEntity | undefined {
  return rival.models
    .filter((model) => model.status === 'ready')
    .reduce<ModelEntity | undefined>((best, model) => {
      if (!best || model.stats.capability > best.stats.capability) {
        return model;
      }
      if (
        model.stats.capability === best.stats.capability &&
        model.id.localeCompare(best.id) < 0
      ) {
        return model;
      }
      return best;
    }, undefined);
}

function hasActivePretrain(trainingRuns: readonly TrainingRun[]): boolean {
  return trainingRuns.some((run) => run.kind === 'pretrain');
}

function hasAnyActiveTraining(trainingRuns: readonly TrainingRun[]): boolean {
  return trainingRuns.length > 0;
}

function nextModelName(rival: Rival): string {
  const prefix = rival.modelName.replace(/-\d+$/, '') || rival.name;
  const nextVersion = Math.max(rival.modelVersion, rival.decision.modelCounter) + 1;
  return `${prefix}-${nextVersion}`;
}

function freeTrainingGpus(rival: Rival, reserveFraction: number): number {
  const fleet = Math.max(0, rival.company.gpus + rival.company.rentedGpus);
  const alreadyReserved = rival.trainingRuns.reduce(
    (total, run) => total + Math.max(0, run.reservedGpus),
    0,
  );
  const free = Math.max(0, fleet - alreadyReserved);
  return Math.min(free, Math.max(1, Math.floor(fleet * reserveFraction)));
}

function rivalFleet(rival: Rival): number {
  return Math.max(0, rival.company.gpus + rival.company.rentedGpus);
}

/** Losing the benchmark to the player is evidence, and evidence should change
 * the size of the next run — not only whether there is one. */
function benchPressureBonus(observation: RivalObservation): number {
  return observation.playerBestCapability > observation.rival.capability
    ? RIVAL_BENCH_PRESSURE_BONUS
    : 0;
}

function desiredCapability(
  observation: RivalObservation,
  profile: TrainingProfile,
): number {
  const { rival } = observation;
  const ambitionOffset =
    observation.rivalRules?.ambitionOffset ??
    CURRENT_BASE_RULESET.rivals.ambitionOffset;
  return Math.min(
    profile.maximumBaseCapability,
    Math.max(
      rival.capability + profile.capabilityStep,
      observation.playerBestCapability +
        profile.playerLead +
        ambitionOffset +
        benchPressureBonus(observation),
    ),
  );
}

/**
 * GPU-days to reach the capability this doctrine is aiming at, at the model
 * size it is aiming to build.
 *
 * The params factor is the piece balance pass 2 added. `capabilityFromCompute`
 * multiplies effective compute by the injected parameter-size factor, so
 * inverting the scaling law has to divide by the same term. Without it every
 * rival solved the law as though it were training a 10B model, which is exactly
 * what it then trained.
 *
 * `minimumGpuDays` is applied BEFORE that division, in reference-size days.
 * Applied after, a doctrine's floor turned into free capability the moment it
 * trained big — FrontierMax's 1,200-day minimum landed a 44B model at
 * capability 68 in Q1 instead of 61, and it held 83 by Q3 with the player still
 * on its opening model. The floor says "a run worth doing is this much
 * compute", not "a run worth doing is this much capability".
 */
function trainingTarget(
  observation: RivalObservation,
  profile: TrainingProfile,
  paramsB: number,
): number {
  const { rival } = observation;
  const effectiveTrainingMultiplier =
    rival.research.multipliers.algoEfficiency *
    rival.research.multipliers.dataQuality;
  const trainingRules =
    observation.trainingRules ?? CURRENT_BASE_RULESET.training;
  const paramsFactor =
    (Math.max(0.01, paramsB) /
      Math.max(0.01, trainingRules.referenceParamsB)) **
    trainingRules.paramsCapabilityExponent;
  const referenceSizeTarget = Math.max(
    profile.minimumGpuDays,
    10 ** (desiredCapability(observation, profile) / SCALING_K) /
      Math.max(0.01, effectiveTrainingMultiplier),
  );
  const fleet = Math.max(1, rivalFleet(rival));
  return Math.ceil(
    Math.min(referenceSizeTarget / paramsFactor, fleet * profile.maximumTrainingDays),
  );
}

/**
 * Idle capacity as an argument for training: racks beyond what yesterday's book
 * asked for and beyond what today's runs already hold, with money in the bank
 * and headroom left on the doctrine's ceiling.
 *
 * What it actually buys is a *cadence*, not a licence. A lab under this rule
 * ships the quarter after its last release instead of waiting out the
 * doctrine's two — Jordan's "rivals that fully use their resources and punish
 * idle play". Without that clock the rule is a runaway: FrontierMax's 220 racks
 * finish a 1,140 GPU-day run in a week, so it shipped a generation every ten
 * days and held capability 85 by the end of Q1 with the player still on its
 * opening model. Serving is never robbed either way — the reservation is sized
 * off the same forecast and `_enforceRivalServeFirst` outranks it.
 *
 * An undefined forecast means the caller has no market visibility, and an
 * unscheduled run is not started on a guess.
 */
function idleFleetPressure(
  observation: RivalObservation,
  profile: TrainingProfile,
): boolean {
  const { rival } = observation;
  if (observation.servingForecastGpus === undefined) {
    return false;
  }
  if (
    observation.quarter - rival.lastReleaseQuarter <
    RIVAL_IDLE_TRAINING_MIN_QUARTERS
  ) {
    return false;
  }
  const reserved = rival.trainingRuns.reduce(
    (total, run) => total + Math.max(0, run.reservedGpus),
    0,
  );
  const idle =
    rivalFleet(rival) -
    Math.max(0, observation.servingForecastGpus) -
    reserved;
  return (
    idle >= RIVAL_IDLE_TRAINING_GPUS &&
    rival.company.cash >= RIVAL_IDLE_TRAINING_MIN_CASH &&
    // Idle racks are not a reason to burn a quarter of opex on a run that
    // cannot move the number. A lab already at its doctrine's ceiling holds.
    desiredCapability(observation, profile) > rival.capability
  );
}

function needsAnotherPretrain(
  observation: RivalObservation,
  profile: TrainingProfile,
): boolean {
  if (observation.rival.decision.modelCounter <= 1) {
    return true;
  }
  const responsiveTarget =
    observation.playerBestCapability +
    profile.playerLead +
    (observation.rivalRules?.ambitionOffset ??
      CURRENT_BASE_RULESET.rivals.ambitionOffset) +
    benchPressureBonus(observation);
  const playerThreat = observation.rival.capability + 1 < responsiveTarget;
  // Under bench pressure the schedule tightens by a quarter: a lab that has
  // just lost the frontier does not wait out its usual cadence to answer.
  const interval = Math.max(
    1,
    profile.releaseIntervalQuarters -
      (benchPressureBonus(observation) > 0 ? 1 : 0),
  );
  const scheduledUpgrade =
    observation.quarter - observation.rival.lastReleaseQuarter >= interval;
  // Idle racks and money in the bank are their own argument. Serving is not
  // robbed: the reservation below is still sized off the same forecast, and
  // `_enforceRivalServeFirst` still outranks any training hold.
  return playerThreat || scheduledUpgrade || idleFleetPressure(observation, profile);
}

function startPretrain(
  observation: RivalObservation,
  profile: TrainingProfile,
): Extract<PlayerAction, { type: 'startPretrain' }> | undefined {
  const { rival } = observation;
  if (hasActivePretrain(rival.trainingRuns) || hasAnyActiveTraining(rival.trainingRuns)) {
    return undefined;
  }
  const capacity = freeTrainingGpus(rival, profile.reserveFraction);
  if (capacity <= 0) {
    return undefined;
  }
  const paramsB = _profileParamsB(profile, rivalFleet(rival));
  const targetGpuDays = trainingTarget(observation, profile, paramsB);
  if (observation.modelLabRules?.enabled) {
    return createRivalModelLabStartAction({
      actorId: rival.id,
      strategy: rival.strategy,
      runSequence: rival.nextTrainingRunSequence ?? 1,
      name: nextModelName(rival),
      doctrineParameterCountB: paramsB,
      doctrineComputeBudgetGpuDays: targetGpuDays,
      algorithmicEfficiency: rival.research.multipliers.algoEfficiency,
      doctrineDataQuality: rival.research.multipliers.dataQuality,
      maximumRequestedGpus: capacity,
      minimumTrainingDays: profile.minimumTrainingDays,
      fleetGpus: rivalFleet(rival),
      acquiredDataSourceIds: rival.dataSources,
      actorData: observation.userData?.actorData,
      acquiredSourceModelLabCorpusIds:
        observation.acquiredSourceModelLabCorpusIds,
      trainingRules:
        observation.trainingRules ?? CURRENT_BASE_RULESET.training,
      rules: observation.modelLabRules,
    });
  }
  // Pace the reservation to the doctrine's minimum run length rather than
  // throwing every free rack at it. See `TrainingProfile.minimumTrainingDays`:
  // the racks this leaves alone are racks serving customers.
  const paced = Math.max(
    1,
    Math.ceil(targetGpuDays / Math.max(1, profile.minimumTrainingDays)),
  );
  const requestedGpus = Math.min(capacity, paced);
  return {
    type: 'startPretrain',
    name: nextModelName(rival),
    targetGpuDays,
    reservedGpus: requestedGpus,
    paramsB,
  };
}

function startPosttrain(
  rival: Rival,
  model: ModelEntity,
  profile: TrainingProfile,
): Extract<PlayerAction, { type: 'startPosttrain' }> | undefined {
  if (
    profile.posttrainGpuDays <= 0 ||
    model.paramsB < REFERENCE_PARAMS_B ||
    model.investedPosttrainCompute > 0 ||
    hasAnyActiveTraining(rival.trainingRuns)
  ) {
    return undefined;
  }
  const reservedGpus = freeTrainingGpus(rival, profile.reserveFraction);
  if (reservedGpus <= 0) {
    return undefined;
  }
  return {
    type: 'startPosttrain',
    modelId: model.id,
    reservedGpus,
    targetGpuDays: profile.posttrainGpuDays,
  };
}

function sameIds(left: readonly string[], right: readonly string[]): boolean {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

/**
 * Shared strategic scaffolding. Each setter is emitted only when it changes
 * state; the rental target advances once per quarter, making the recurring
 * review an effectful capacity decision instead of telemetry padding.
 */
function programActions(
  observation: RivalObservation,
  program: RivalProgram,
  legacyResearchEnabled = true,
): PlayerAction[] {
  const { quarter, rival } = observation;
  const actions: PlayerAction[] = [];
  // A node this build has parked is not "remaining" — leaving it in would hold
  // the research budget open forever against a purchase that can never clear.
  const researchRemaining = program.researchRoadmap.filter(
    (nodeId) =>
      !rival.research.unlocked.includes(nodeId) && isTechNodeEnabled(nodeId),
  );

  const desiredFocus = legacyResearchEnabled ? researchRemaining.find(
    (nodeId) => canFocus(nodeId, rival.research.unlocked).ok,
  ) : undefined;
  if (
    legacyResearchEnabled &&
    desiredFocus &&
    rival.research.focusNodeId !== desiredFocus &&
    !program.researchRoadmap.includes(rival.research.focusNodeId ?? '')
  ) {
    actions.push({ type: 'setResearchFocus', nodeId: desiredFocus });
  }

  if (
    legacyResearchEnabled &&
    researchRemaining.length > 0 &&
    rival.research.budgetPerQuarter !== program.researchBudget
  ) {
    actions.push({
      type: 'setResearchBudget',
      dollarsPerQuarter: program.researchBudget,
    });
  } else if (
    legacyResearchEnabled &&
    researchRemaining.length === 0 &&
    rival.research.budgetPerQuarter !== 0
  ) {
    actions.push({ type: 'setResearchBudget', dollarsPerQuarter: 0 });
  }

  const desiredQueue = researchRemaining.filter(
    (nodeId) =>
      nodeId !==
      (desiredFocus ?? rival.research.focusNodeId),
  );
  if (
    legacyResearchEnabled &&
    researchRemaining.length > 0 &&
    !sameIds(rival.research.queue, desiredQueue)
  ) {
    actions.push({ type: 'setResearchQueue', nodeIds: desiredQueue });
  }

  const acquiredProgramData = program.dataRoadmap.filter((sourceId) =>
    rival.dataSources.includes(sourceId),
  ).length;
  const dataMilestone = Math.min(
    program.dataRoadmap.length,
    Math.ceil(quarter / 2),
  );
  if (acquiredProgramData < dataMilestone) {
    const sourceId = program.dataRoadmap.find(
      (candidate) => !rival.dataSources.includes(candidate),
    );
    if (sourceId) {
      actions.push({ type: 'acquireDataSource', sourceId });
    }
  }

  const targetRental = Math.min(
    program.rentalCap,
    program.rentalBase + (quarter - 1) * program.rentalGrowthPerQuarter,
  );
  // Program reviews establish a floor. A later service response may add
  // profitable capacity; the static program must not undo that recovery on
  // the next healthy review.
  if (rival.company.rentedGpus < targetRental) {
    actions.push({ type: 'setRentedGpus', count: targetRental });
  }

  return actions;
}

function v07ResourceActions(observation: RivalObservation): PlayerAction[] {
  const resourceRules = observation.resourceRules;
  const { rival } = observation;
  if (
    resourceRules?.research.mode !== 'funded-programs' ||
    resourceRules.talent.mode !== 'aggregate' ||
    rival.research.portfolio === undefined ||
    rival.company.talent === undefined
  ) {
    return [];
  }
  const profile = v07ResourceProfileForRival(rival.strategy);
  return [
    ...planV07ResearchTalentFinance(
      {
        actorId: rival.id,
        day: observation.day,
        quarter: observation.quarter,
        cash: rival.company.cash,
        ...(rival.finance.lastClosed
          ? { lastClosedFinance: rival.finance.lastClosed }
          : {}),
        daysPerQuarter: resourceRules.research.daysPerQuarter,
        cashReceiptLeadDays:
          resourceRules.finance.startupRounds.preparationDays +
          rival.decision.cadenceDays,
        portfolio: rival.research.portfolio,
        talent: rival.company.talent,
        ...(resourceRules.finance.mode === 'startup-rounds' &&
        rival.strategy !== 'enterprise' &&
        rival.company.capital !== undefined
          ? { capital: rival.company.capital }
          : {}),
        ...(resourceRules.finance.mode === 'startup-rounds' &&
        rival.strategy === 'enterprise' &&
        resourceRules.finance.publicIncumbent !== undefined &&
        rival.company.incumbentFinance !== undefined
          ? { incumbentFinance: rival.company.incumbentFinance }
          : {}),
        definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
        programHorizon: {
          finalDay:
            GAME_LENGTH_QUARTERS * resourceRules.research.daysPerQuarter,
          settlementRules:
            resourceRules.research.fundedPrograms.settlement,
        },
        limits: {
          ...resourceRules.research.fundedPrograms.limits,
          maximumPendingHires:
            resourceRules.talent.hiring.maximumPendingHires,
          maximumHeadcountPerDomain:
            resourceRules.talent.hiring.maximumHeadcountPerDomain,
          ...(resourceRules.finance.publicIncumbent
            ? {
                publicIncumbent: {
                  maximumCapitalBudget:
                    resourceRules.finance.publicIncumbent.maximumCapitalBudget,
                  maximumBudgetRequestAmount:
                    resourceRules.finance.publicIncumbent
                      .maximumBudgetRequestAmount,
                },
              }
            : {}),
        },
      },
      profile.doctrine,
      createV07FundingOfferSelector(profile),
    ),
  ];
}

function programNote(program: readonly PlayerAction[]): string {
  const programStreams = new Set<string>();
  for (const action of program) {
    if (
      action.type === 'setResearchBudget' ||
      action.type === 'setResearchQueue' ||
      action.type === 'setResearchFocus' ||
      action.type === 'startResearchProgram' ||
      action.type === 'setResearchProgramBudgets' ||
      action.type === 'setResearchTalentAllocation' ||
      action.type === 'setResearchProgramActive'
    ) {
      programStreams.add('research roadmap');
    } else if (action.type === 'hireAggregateTalent') {
      programStreams.add('talent plan');
    } else if (action.type === 'acquireDataSource') {
      programStreams.add('data portfolio');
    } else if (
      action.type === 'setRentedGpus' ||
      action.type === 'buyGpus'
    ) {
      programStreams.add('compute capacity');
    }
  }
  return (
    programStreams.size > 0
      ? `Program review advances its ${[...programStreams].join(', ')}.`
      : ''
  );
}

function idleTrainingRationale(
  rival: Rival,
  strategy: string,
): RivalCorePlan {
  return plan(
    [],
    `${rival.name} stays on its ${strategy} course while the active training run advances.`,
  );
}

function noComputePlan(
  rival: Rival,
  desiredRental: number,
  strategy: string,
): RivalCorePlan {
  const target = Math.max(rival.company.rentedGpus, desiredRental);
  const computeActions: PlayerAction[] =
    target === rival.company.rentedGpus
      ? []
      : [{ type: 'setRentedGpus', count: target }];
  return plan(
    computeActions,
    `${rival.name} rents compute so its ${strategy} program can begin at the next review.`,
  );
}

const frontierPolicy: RivalPolicy = {
  id: 'frontier-policy-v2',
  strategy: 'frontier',
  plan(observation) {
    const { rival } = observation;
    const ready = bestReadyModel(rival);
    if (ready) {
      const posttrain = startPosttrain(rival, ready, FRONTIER_TRAINING);
      if (posttrain) {
        return plan(
          [posttrain],
          `${rival.name} post-trains ${ready.name} before exposing its new frontier model to the market.`,
        );
      }
      return plan(
        [
          {
            type: 'deploy',
            modelId: ready.id,
            price: rivalDoctrinePrice('frontier', ready),
          },
        ],
        `${rival.name} ships ${ready.name} at a frontier premium after completing its compute-backed run.`,
      );
    }

    if (hasAnyActiveTraining(rival.trainingRuns)) {
      return idleTrainingRationale(rival, 'frontier-scale');
    }
    if (!needsAnotherPretrain(observation, FRONTIER_TRAINING)) {
      return plan(
        [],
        `${rival.name} holds its frontier position while waiting for a capability threat worth another major run.`,
      );
    }

    const action = startPretrain(observation, FRONTIER_TRAINING);
    if (!action) {
      return noComputePlan(rival, 48, 'frontier-scale');
    }
    return plan(
      [action],
      `${rival.name} commits most of its fleet to ${action.name}, aiming to stay ahead of the capability frontier.`,
    );
  },
};

const cheapPolicy: RivalPolicy = {
  id: 'cheap-policy-v2',
  strategy: 'cheap',
  plan(observation) {
    const { rival } = observation;
    const ready = bestReadyModel(rival);
    if (ready) {
      const posttrain = startPosttrain(rival, ready, CHEAP_TRAINING);
      if (posttrain) {
        return plan(
          [posttrain],
          `${rival.name} tunes ${ready.name} for a better capability-per-dollar release.`,
        );
      }
      return plan(
        [
          {
            type: 'deploy',
            modelId: ready.id,
            price: rivalDoctrinePrice('cheap', ready),
          },
        ],
        `${rival.name} deploys ${ready.name} with a price-to-performance bid for the mass market.`,
      );
    }

    const serving = newestServingModel(rival);

    if (hasAnyActiveTraining(rival.trainingRuns)) {
      return idleTrainingRationale(rival, 'cost-efficient');
    }

    // Parity with the player: the canonical executor rejects a distill either
    // way, but a controller that keeps issuing an action it knows is refused is
    // a controller lying about its plan on The Wire.
    if (
      isDistillationEnabled() &&
      serving &&
      rival.research.unlocked.includes('distillation') &&
      !rival.models.some((model) => model.paramsB < REFERENCE_PARAMS_B)
    ) {
      return plan(
        [
          {
            type: 'distill',
            sourceModelId: serving.id,
            name: `${serving.name}-Lite`,
          },
        ],
        `${rival.name} distills ${serving.name} into a smaller utility model before the next price campaign.`,
      );
    }

    if (!needsAnotherPretrain(observation, CHEAP_TRAINING)) {
      return plan(
        [],
        `${rival.name} holds its value lead and waits for the market to justify another efficient training run.`,
      );
    }

    const action = startPretrain(observation, CHEAP_TRAINING);
    if (!action) {
      return noComputePlan(rival, 24, 'cost-efficient');
    }
    return plan(
      [action],
      `${rival.name} starts the compute-efficient ${action.name} program while protecting serving capacity.`,
    );
  },
};

const openPolicy: RivalPolicy = {
  id: 'open-policy-v2',
  strategy: 'open',
  plan(observation) {
    const { rival } = observation;
    const ready = bestReadyModel(rival);
    if (ready) {
      const posttrain = startPosttrain(rival, ready, OPEN_TRAINING);
      if (posttrain) {
        return plan(
          [posttrain],
          `${rival.name} aligns ${ready.name} before making the next open release durable and useful.`,
        );
      }
      return plan(
        [
          {
            type: 'deploy',
            modelId: ready.id,
            price: rivalDoctrinePrice('open', ready),
          },
          { type: 'releaseOpenWeights', modelId: ready.id },
        ],
        `${rival.name} deploys ${ready.name} and immediately opens its weights to grow the developer ecosystem.`,
      );
    }

    const serving = newestServingModel(rival);
    if (serving) {
      return plan(
        [{ type: 'releaseOpenWeights', modelId: serving.id }],
        `${rival.name} releases ${serving.name}'s serving weights to turn adoption into an ecosystem moat.`,
      );
    }

    if (hasAnyActiveTraining(rival.trainingRuns)) {
      return idleTrainingRationale(rival, 'open-ecosystem');
    }
    if (!needsAnotherPretrain(observation, OPEN_TRAINING)) {
      return plan(
        [],
        `${rival.name} lets its open ecosystem compound until a stronger model is needed.`,
      );
    }

    const action = startPretrain(observation, OPEN_TRAINING);
    if (!action) {
      return noComputePlan(rival, 32, 'open-ecosystem');
    }
    return plan(
      [action],
      `${rival.name} trains ${action.name} as the next foundation for its open ecosystem.`,
    );
  },
};

const enterprisePolicy: RivalPolicy = {
  id: 'enterprise-policy-v2',
  strategy: 'enterprise',
  plan(observation) {
    const { rival } = observation;
    const ready = bestReadyModel(rival);
    if (ready) {
      const posttrain = startPosttrain(rival, ready, ENTERPRISE_TRAINING);
      if (posttrain) {
        return plan(
          [posttrain],
          `${rival.name} safety-tunes ${ready.name} before its enterprise launch.`,
        );
      }
      return plan(
        [
          {
            type: 'deploy',
            modelId: ready.id,
            price: rivalDoctrinePrice('enterprise', ready),
          },
        ],
        `${rival.name} deploys ${ready.name} at an enterprise price backed by its reliability program.`,
      );
    }

    if (hasAnyActiveTraining(rival.trainingRuns)) {
      return idleTrainingRationale(rival, 'enterprise-reliability');
    }
    if (!needsAnotherPretrain(observation, ENTERPRISE_TRAINING)) {
      return plan(
        [],
        `${rival.name} protects service quality while waiting for an enterprise capability gap.`,
      );
    }

    const action = startPretrain(observation, ENTERPRISE_TRAINING);
    if (!action) {
      return noComputePlan(rival, 32, 'enterprise-reliability');
    }
    return plan(
      [action],
      `${rival.name} begins ${action.name} without sacrificing its enterprise serving reserve.`,
    );
  },
};

export const RIVAL_POLICY_REGISTRY: Readonly<Record<RivalStrategy, RivalPolicy>> = {
  frontier: frontierPolicy,
  cheap: cheapPolicy,
  open: openPolicy,
  enterprise: enterprisePolicy,
};

/** Resolve the substitutable policy implementation for a rival archetype. */
export function getRivalPolicy(strategy: RivalStrategy): RivalPolicy {
  return RIVAL_POLICY_REGISTRY[strategy];
}

/** Stable simulation entry point: select a policy and return its pure plan. */
export function planRivalDecision(
  observation: RivalObservation,
  rivalRules: RivalRules = CURRENT_BASE_RULESET.rivals,
): RivalPlan {
  const { rival } = observation;
  const previousProgram =
    rival.decision.activeProgram ?? rival.strategy;
  const selectorState: RivalResponseState = {
    coreStrategy: rival.strategy,
    recoveryStrategy:
      previousProgram === rival.strategy ? undefined : previousProgram,
    recoveryStartedDay: rival.decision.lastPivotDay,
    recoveryUntilDay:
      previousProgram !== rival.strategy &&
      rival.decision.lastPivotDay !== undefined
        ? rival.decision.lastPivotDay + 90
        : undefined,
    lastEvaluatedEvidenceDay: rival.decision.lastResponseEvidenceDay,
  };
  const selection = selectRivalResponse({
    day: observation.day,
    coreStrategy: rival.strategy,
    recoveryPolicy: RIVAL_RECOVERY_PROGRAM,
    memory: rival.decision.marketMemory ?? [],
    state: selectorState,
  });
  const changedProgram = selection.strategy !== previousProgram;
  const ruleId = changedProgram
    ? selection.mode === 'recovery'
      ? 'quarter-share-erosion'
      : 'recovery-complete'
    : selection.mode === 'recovery'
      ? 'recovery-cooldown'
      : 'core-hold';
  const signal = latestCompletedShareLoss(
    rival.decision.marketMemory ?? [],
    observation.day,
  );
  const marketResponse = changedProgram
    ? selection.mode === 'recovery' && signal
      ? {
          summary: `Q${signal.quarter} share fell ${(signal.shareLoss * 100).toFixed(0)}%; ${rival.name} opened a ${selection.strategy} recovery program.`,
          evidence: `Q${signal.quarter} ${(signal.opened.marketShare * 100).toFixed(1)}% → ${(signal.closed.marketShare * 100).toFixed(1)}% share`,
          evidenceDay: signal.closed.day,
        }
      : {
          summary: `${rival.name} completed its temporary program and returned to ${rival.strategy}.`,
          evidence: `Recovery window completed after D${rival.decision.lastPivotDay ?? observation.day}`,
          evidenceDay:
            selection.evidenceDay ??
            rival.decision.lastResponseEvidenceDay ??
            Math.max(1, observation.day - 1),
        }
    : rival.decision.marketResponse;
  const plannedRival: Rival = {
    ...rival,
    decision: {
      ...rival.decision,
      activeProgram: selection.strategy,
    },
  };
  const effectiveRivalRules = observation.rivalRules ?? rivalRules;
  const plannedObservation: RivalObservation = {
    ...observation,
    rival: plannedRival,
    trainingRules:
      observation.trainingRules ?? CURRENT_BASE_RULESET.training,
    rivalRules: effectiveRivalRules,
  };
  const fundedResearch =
    plannedObservation.resourceRules?.research.mode === 'funded-programs';
  const program = programActions(
    plannedObservation,
    activeProgram(plannedObservation),
    !fundedResearch,
  );
  const resources = v07ResourceActions(plannedObservation);
  const resourceFundingActions = resources.filter(
    ({ type }) =>
      type === 'startFundingRound' ||
      type === 'acceptFunding' ||
      type === 'requestIncumbentCapitalBudget',
  );
  const resourceProgramActions = resources.filter(
    ({ type }) =>
      type !== 'startFundingRound' &&
      type !== 'acceptFunding' &&
      type !== 'requestIncumbentCapitalBudget',
  );
  const corePlan = getRivalPolicy(rival.strategy).plan(plannedObservation);
  const serviceDoctrine = RIVAL_SERVICE_DOCTRINES[rival.strategy];
  // Price posture follows the *active* program, so a pivot is finally visible
  // on the price tag rather than only in the rationale text. Balance pass 2
  // adds the other half: what the rest of the market is charging for the same
  // capability. A flagship somebody strictly beats on both axes is a product
  // nobody rational buys, and the anchor moves under it.
  const pricedModel = newestServingModel(rival);
  const dominator = pricedModel
    ? dominatingOffer(
        {
          actorId: rival.id,
          capability: pricedModel.stats.capability,
          price: pricedModel.price,
        },
        observation.marketOffers ?? [],
      )
    : undefined;
  const servicePlan = selectRivalServiceResponse(
    {
      day: observation.day,
      strategy: rival.strategy,
      currentRentedGpus: rival.company.rentedGpus,
      rentPerQuarter: observation.rentPerQuarter,
      evidence: rival.lastDayStats,
      servingModel: pricedModel,
      doctrinePrice: pricedModel
        ? competitiveAnchorPrice(
            rival.strategy,
            selection.strategy,
            pricedModel,
            dominator,
          )
        : undefined,
      dominated: dominator !== undefined,
      healthyServiceDays: rival.decision.healthyServiceDays ?? 0,
      programChanged: changedProgram,
      trainingRuns: rival.trainingRuns,
      eligibleResearchNodeIds:
        (fundedResearch ? [] : serviceDoctrine.inferenceResearchPriority).filter(
          (nodeId) => canFocus(nodeId, rival.research.unlocked).ok,
        ),
      currentResearchFocusNodeId: rival.research.focusNodeId,
    },
    effectiveRivalRules,
  );
  const ladderPriceActions = observation.modelLabRules?.enabled
    ? selectRivalPriceLadderActions({
        day: observation.day,
        actorId: rival.id,
        coreStrategy: rival.strategy,
        activeProgram: selection.strategy,
        servingModels: servingModels(rival),
        marketOffers: observation.marketOffers ?? [],
        evidence: rival.lastDayStats,
        healthyServiceDays: rival.decision.healthyServiceDays ?? 0,
        programChanged: changedProgram,
        rules: effectiveRivalRules,
      })
    : [];
  const fundingPlan = selectRivalFundingResponse({
    day: observation.day,
    quarter: observation.quarter,
    strategy: rival.strategy,
    cash: rival.company.cash,
    pendingOffer: rival.pendingOffer,
    priorQuarter: rival.finance.lastClosed,
  });
  const computePlan = selectRivalComputePlan({
    day: observation.day,
    quarter: observation.quarter,
    strategy: rival.strategy,
    cash: rival.company.cash,
    ownedGpus: rival.company.gpus,
    rentedGpus: rival.company.rentedGpus,
    inTransitGpus: rival.pendingGpuDeliveries.reduce(
      (sum, delivery) => sum + delivery.count,
      0,
    ),
    openOrderUnits: observation.openGpuOrderUnits ?? 0,
    servingForecastGpus: observation.servingForecastGpus ?? 0,
    spotPricePerGpu: observation.gpuSpotPrice ?? 0,
    rentPerQuarter: observation.rentPerQuarter ?? GPU_RENT_PER_QUARTER,
    settledQuarter: rival.finance.lastClosed,
    autoRent: rival.company.autoRent,
  });
  const userDataPlan = selectRivalUserDataPlan({
    day: observation.day,
    rival,
    evidence: observation.userData,
  });
  const actions = retainCommerciallyBoundedPrices(
    composeRivalActions([
      {
        source: 'funding',
        actions:
          plannedObservation.resourceRules?.finance.mode === 'startup-rounds'
            ? resourceFundingActions
            : fundingPlan.actions,
      },
      {
        source: 'service',
        actions: [...ladderPriceActions, ...servicePlan.actions],
      },
      { source: 'compute', actions: computePlan.actions },
      { source: 'core', actions: corePlan.actions },
      {
        source: 'program',
        actions: [
          ...userDataPlan.actions,
          ...resourceProgramActions,
          ...program,
        ],
      },
    ]),
    observation,
  );
  const responseRationale = changedProgram
    ? selection.rationale
    : selection.mode === 'recovery'
      ? marketResponse?.summary ?? selection.rationale
      : '';
  const operatingRationale =
    servicePlan.actions.length > 0 ? servicePlan.rationale : '';
  const orderedUnits = computePlan.actions.reduce(
    (sum, action) => sum + (action.type === 'buyGpus' ? action.count : 0),
    0,
  );
  const computeRationale = orderedUnits > 0 ? computePlan.rationale : '';
  const fundingRationale =
    resourceFundingActions.length > 0
      ? `${rival.name} follows its v0.7 finance doctrine.`
      : rival.pendingOffer
        ? fundingPlan.rationale
        : '';

  return {
    actions,
    rationale: [
      responseRationale,
      fundingRationale,
      operatingRationale,
      computeRationale,
      corePlan.rationale,
      userDataPlan.rationale,
      programNote(program),
      programNote(resourceProgramActions),
    ]
      .filter(Boolean)
      .join(' '),
    response: {
      previousProgram,
      activeProgram: selection.strategy,
      ruleId,
      evidenceDay:
        selection.evidenceDay ??
        rival.decision.lastResponseEvidenceDay,
      lastPivotDay: changedProgram
        ? observation.day
        : rival.decision.lastPivotDay,
      lastResponseEvidenceDay:
        selection.state.lastEvaluatedEvidenceDay,
      marketResponse,
      rationale: selection.rationale,
    },
    operating: {
      ruleId: servicePlan.ruleId,
      acted: servicePlan.actions.length > 0,
      ...(servicePlan.evidenceDay !== undefined
        ? { evidenceDay: servicePlan.evidenceDay }
        : {}),
      rationale: servicePlan.rationale,
    },
    funding: {
      ruleId:
        plannedObservation.resourceRules?.finance.mode === 'startup-rounds'
          ? 'v07-resource-doctrine'
          : fundingPlan.ruleId,
      acted:
        plannedObservation.resourceRules?.finance.mode === 'startup-rounds'
          ? resourceFundingActions.length > 0
          : fundingPlan.actions.length > 0,
      ...(fundingPlan.evidenceDay !== undefined
        ? { evidenceDay: fundingPlan.evidenceDay }
        : {}),
      ...(fundingPlan.evidenceQuarter !== undefined
        ? { evidenceQuarter: fundingPlan.evidenceQuarter }
        : {}),
      ...(fundingPlan.runwayQuarters !== undefined
        ? { runwayQuarters: fundingPlan.runwayQuarters }
        : {}),
      rationale: fundingPlan.rationale,
    },
    compute: {
      ruleId: computePlan.ruleId,
      acted: computePlan.actions.length > 0,
      orderedUnits,
      rationale: computePlan.rationale,
    },
  };
}

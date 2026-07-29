import {
  GPU_RENT_PER_QUARTER,
  REFERENCE_PARAMS_B,
  SCALING_K,
} from '../constants';
import { canFocus } from '../_research';
import { isTechNodeEnabled } from '../data/techTree';
import { isDistillationEnabled } from '../featureFlags';
import type {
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
import { programAnchorPrice, rivalDoctrinePrice } from './RivalPricing';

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

type TrainingProfile = {
  capabilityStep: number;
  playerLead: number;
  minimumGpuDays: number;
  reserveFraction: number;
  releaseIntervalQuarters: number;
  posttrainGpuDays: number;
  maximumBaseCapability: number;
  maximumTrainingDays: number;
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

const FRONTIER_TRAINING: TrainingProfile = {
  capabilityStep: 6,
  playerLead: -2,
  minimumGpuDays: 1_200,
  reserveFraction: 0.78,
  releaseIntervalQuarters: 2,
  posttrainGpuDays: 220,
  maximumBaseCapability: 83,
  maximumTrainingDays: 60,
};

const CHEAP_TRAINING: TrainingProfile = {
  capabilityStep: 2,
  playerLead: -12,
  minimumGpuDays: 40,
  reserveFraction: 0.48,
  releaseIntervalQuarters: 2,
  posttrainGpuDays: 0,
  maximumBaseCapability: 62,
  maximumTrainingDays: 70,
};

const OPEN_TRAINING: TrainingProfile = {
  capabilityStep: 5,
  playerLead: -5,
  minimumGpuDays: 800,
  reserveFraction: 0.62,
  releaseIntervalQuarters: 2,
  posttrainGpuDays: 160,
  maximumBaseCapability: 78,
  maximumTrainingDays: 65,
};

const ENTERPRISE_TRAINING: TrainingProfile = {
  capabilityStep: 4,
  playerLead: -6,
  minimumGpuDays: 500,
  reserveFraction: 0.5,
  releaseIntervalQuarters: 2,
  posttrainGpuDays: 160,
  maximumBaseCapability: 80,
  maximumTrainingDays: 65,
};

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

function trainingTarget(
  observation: RivalObservation,
  profile: TrainingProfile,
): number {
  const { rival } = observation;
  const desiredCapability = Math.min(
    profile.maximumBaseCapability,
    Math.max(
      rival.capability + profile.capabilityStep,
      observation.playerBestCapability + profile.playerLead,
    ),
  );
  const effectiveTrainingMultiplier =
    rival.research.multipliers.algoEfficiency *
    rival.research.multipliers.dataQuality;
  const scalingTarget = Math.ceil(
    10 ** (desiredCapability / SCALING_K) /
      Math.max(0.01, effectiveTrainingMultiplier),
  );
  const fleet = Math.max(1, rival.company.gpus + rival.company.rentedGpus);
  const boundedTarget = Math.min(
    scalingTarget,
    fleet * profile.maximumTrainingDays,
  );
  return Math.ceil(Math.max(profile.minimumGpuDays, boundedTarget));
}

function needsAnotherPretrain(
  observation: RivalObservation,
  profile: TrainingProfile,
): boolean {
  if (observation.rival.decision.modelCounter <= 1) {
    return true;
  }
  const responsiveTarget = observation.playerBestCapability + profile.playerLead;
  const playerThreat = observation.rival.capability + 1 < responsiveTarget;
  const scheduledUpgrade =
    observation.quarter - observation.rival.lastReleaseQuarter >=
    profile.releaseIntervalQuarters;
  return playerThreat || scheduledUpgrade;
}

function startPretrain(
  observation: RivalObservation,
  profile: TrainingProfile,
): Extract<PlayerAction, { type: 'startPretrain' }> | undefined {
  const { rival } = observation;
  if (hasActivePretrain(rival.trainingRuns) || hasAnyActiveTraining(rival.trainingRuns)) {
    return undefined;
  }
  const reservedGpus = freeTrainingGpus(rival, profile.reserveFraction);
  if (reservedGpus <= 0) {
    return undefined;
  }
  return {
    type: 'startPretrain',
    name: nextModelName(rival),
    targetGpuDays: trainingTarget(observation, profile),
    reservedGpus,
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
): PlayerAction[] {
  const { quarter, rival } = observation;
  const actions: PlayerAction[] = [];
  // A node this build has parked is not "remaining" — leaving it in would hold
  // the research budget open forever against a purchase that can never clear.
  const researchRemaining = program.researchRoadmap.filter(
    (nodeId) =>
      !rival.research.unlocked.includes(nodeId) && isTechNodeEnabled(nodeId),
  );

  const desiredFocus = researchRemaining.find(
    (nodeId) => canFocus(nodeId, rival.research.unlocked).ok,
  );
  if (
    desiredFocus &&
    rival.research.focusNodeId !== desiredFocus &&
    !program.researchRoadmap.includes(rival.research.focusNodeId ?? '')
  ) {
    actions.push({ type: 'setResearchFocus', nodeId: desiredFocus });
  }

  if (
    researchRemaining.length > 0 &&
    rival.research.budgetPerQuarter !== program.researchBudget
  ) {
    actions.push({
      type: 'setResearchBudget',
      dollarsPerQuarter: program.researchBudget,
    });
  } else if (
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

function programNote(program: readonly PlayerAction[]): string {
  const programStreams = new Set<string>();
  for (const action of program) {
    if (
      action.type === 'setResearchBudget' ||
      action.type === 'setResearchQueue' ||
      action.type === 'setResearchFocus'
    ) {
      programStreams.add('research roadmap');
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
export function planRivalDecision(observation: RivalObservation): RivalPlan {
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
  const plannedObservation = {
    ...observation,
    rival: plannedRival,
  };
  const program = programActions(
    plannedObservation,
    activeProgram(plannedObservation),
  );
  const corePlan = getRivalPolicy(rival.strategy).plan(plannedObservation);
  const serviceDoctrine = RIVAL_SERVICE_DOCTRINES[rival.strategy];
  // Price posture follows the *active* program, so a pivot is finally visible
  // on the price tag rather than only in the rationale text.
  const pricedModel = newestServingModel(rival);
  const servicePlan = selectRivalServiceResponse({
    day: observation.day,
    strategy: rival.strategy,
    currentRentedGpus: rival.company.rentedGpus,
    rentPerQuarter: observation.rentPerQuarter,
    evidence: rival.lastDayStats,
    servingModel: pricedModel,
    doctrinePrice: pricedModel
      ? programAnchorPrice(rival.strategy, selection.strategy, pricedModel)
      : undefined,
    healthyServiceDays: rival.decision.healthyServiceDays ?? 0,
    programChanged: changedProgram,
    trainingRuns: rival.trainingRuns,
    eligibleResearchNodeIds:
      serviceDoctrine.inferenceResearchPriority.filter(
        (nodeId) => canFocus(nodeId, rival.research.unlocked).ok,
      ),
    currentResearchFocusNodeId: rival.research.focusNodeId,
  });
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
  const actions = composeRivalActions([
    { source: 'funding', actions: fundingPlan.actions },
    { source: 'service', actions: servicePlan.actions },
    { source: 'compute', actions: computePlan.actions },
    { source: 'core', actions: corePlan.actions },
    { source: 'program', actions: program },
  ]);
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
    rival.pendingOffer ? fundingPlan.rationale : '';

  return {
    actions,
    rationale: [
      responseRationale,
      fundingRationale,
      operatingRationale,
      computeRationale,
      corePlan.rationale,
      programNote(program),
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
      ruleId: fundingPlan.ruleId,
      acted: fundingPlan.actions.length > 0,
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

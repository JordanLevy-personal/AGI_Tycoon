import {
  DAYS_PER_QUARTER,
  DISTILL_CAPABILITY_FACTOR,
  DISTILL_COMPUTE_FRACTION,
  DISTILL_EFFICIENCY,
  DISTILL_PARAMS_FACTOR,
  GPU_LEAD_TIME_DAYS,
  GPU_PRICE_DRIFT,
  GPU_PRICE_SCARCITY,
  GPU_RENT_PER_QUARTER,
  GPU_SUPPLY_GROWTH,
  HYPE_DECAY,
  HYPE_DEMAND_WEIGHT,
  HYPE_ON_MODEL_COMPLETE,
  HYPE_RANK_BONUS,
  LAUNCH_DEMAND_BASE,
  LAUNCH_RAMP_DAYS,
  MOMENTUM_DECAY_DAILY,
  MOMENTUM_ON_DEGRADED_DAY,
  MOMENTUM_ON_RANK_GAIN,
  MOMENTUM_ON_RELEASE,
  MOMENTUM_RIVAL_SHARE_WEIGHT,
  MOMENTUM_SENTIMENT_DRIFT,
  OPEN_WEIGHTS_RAMP_DAYS,
  PRICE_ELASTICITY,
  REFERENCE_PRICE,
  REFERENCE_PARAMS_B,
  RESEARCH_DOLLARS_PER_POINT,
  RIVAL_DEMAND_SCALE,
  SEGMENTS,
  SENTIMENT_BAD_VALUE_RELEASE,
  SENTIMENT_DEGRADATION_DAY,
  SENTIMENT_DEPRECATION,
  SENTIMENT_OPEN_RELEASE,
  SENTIMENT_PRICE_CUT,
  SENTIMENT_PRICE_HIKE,
  TAM_START,
  TRUST_PENALTY_UNSERVED,
  TRUST_RECOVERY_MIN_CAPABILITY,
  TRUST_RECOVERY_NO_OUTAGE,
} from './constants';
import {
  computeDailyServing,
  dailyDemandTokens,
  demandSwitchingDeltas,
  defaultDemandMix,
  emptySegments,
  normalizeFromTotals,
  perGpuDailyThroughput,
  segmentScore,
} from './_demand';
import { quarterlyOpex } from './_economy';
import { drawEvent } from './_events';
import { computeValuation, maybeGenerateOffer } from './_funding';
import { advanceRivalsDaily, applyRivalReleases, checkSaturation, playerBenchmarkRank, playerPricePerfRank } from './_market';
import { deprecationOutcome, openReleaseOutcome } from './_portfolio';
import { advanceResearchBy, canFocus } from './_research';
import { findTechNode } from './data/techTree';
import {
  capabilityFromCompute,
  posttrainBenchGains,
  posttrainCapability,
  pretrainBenchSplit,
} from './_scaling';
import { createRng } from './rng';
import { findDataSource } from './data/dataSources';
import type {
  Contribution,
  DayResult,
  DayStats,
  GameEvent,
  GameState,
  MetricTrace,
  ModelEntity,
  PlayerAction,
  QuarterAccrual,
  QuarterReport,
  QuarterResult,
  Rng,
  Segment,
  TrainingRun,
} from './types';

interface ReservationPlan {
  effectiveByRunId: Map<string, number>;
  totalEffectiveReserved: number;
  freeGpus: number;
}

interface ActionContext {
  deprecationToday: number;
}

export function applyActions(
  state: GameState,
  actions: PlayerAction[],
): { state: GameState; warnings: string[] } {
  const next = _cloneState(state);
  next.accrual = _cloneAccrual(state.accrual);
  _snapshotQuarterStart(next);
  const warningStart = next.accrual.warnings.length;
  _applyActions(next, actions);
  return { state: next, warnings: next.accrual.warnings.slice(warningStart) };
}

export function runDay(state: GameState, actions: PlayerAction[], rng?: Rng): DayResult {
  const next = _cloneState(state);
  next.accrual = _cloneAccrual(state.accrual);
  const day = (state.quarter - 1) * DAYS_PER_QUARTER + state.dayOfQuarter;
  const events: GameEvent[] = [];

  _snapshotQuarterStart(next);
  const actionContext = _applyActions(next, actions);
  _receiveDeliveries(next, day, events);
  _growTamDaily(next);
  _advanceRivalsDaily(next);
  const reservations = _planReservations(next);
  const momentumKick = _advanceTraining(next, reservations, events);
  const researchSpend = _advanceResearch(next, events);
  const rampingModelIds = _advanceDemandRamps(next);
  _switchDemandDaily(next);
  const serving = _serveDaily(next, reservations.freeGpus, rampingModelIds);
  _updateTrust(next, serving.degradation, actionContext.deprecationToday);
  _updateSentimentForServing(next, serving.degradation);
  _updateMomentum(next, serving.degradation, momentumKick);
  _decayHype(next);
  const opex = _bookOpex(next);
  const rent = _bookRent(next);
  const dataLicenses = _bookDataLicenses(next);

  const dayStats: DayStats = {
    day,
    demandTokens: serving.demandTokens,
    servedTokens: serving.servedTokens,
    degradation: serving.degradation,
    freeGpus: reservations.freeGpus,
    reservedGpus: reservations.totalEffectiveReserved,
    cash: next.company.cash,
    revenueToday: serving.revenueToday,
    costToday: opex + rent + researchSpend + dataLicenses,
    netToday: serving.revenueToday - opex - rent - researchSpend - dataLicenses,
    gpusServing: serving.gpusServing,
    rentedGpus: next.company.rentedGpus,
    hype: next.company.hype,
    trust: next.company.trust,
    ecosystem: next.company.ecosystem,
    sentiment: next.company.sentiment,
    momentum: next.company.momentum,
    tam: next.market.tamTokens,
    ..._marketShareStats(next, serving.demandTokens),
    segmentDemand: serving.segmentDemand,
    models: serving.models,
  };

  if (state.dayOfQuarter === DAYS_PER_QUARTER) {
    const quarterReport = _closeQuarter(next, rng ?? createRng(state.seed + state.quarter), events);
    return { state: next, dayStats, events, quarterReport };
  }

  next.dayOfQuarter += 1;
  return { state: next, dayStats, events };
}

export function runQuarter(state: GameState, actions: PlayerAction[], rng?: Rng): QuarterResult {
  let result = runDay(state, actions, rng);
  while (!result.quarterReport) {
    result = runDay(result.state, []);
  }
  return { state: result.state, report: result.quarterReport };
}

function _snapshotQuarterStart(state: GameState): void {
  if (state.dayOfQuarter !== 1 || Object.keys(state.accrual.startValues).length > 0) {
    return;
  }

  state.accrual.startValues = {
    cash: state.company.cash,
    hype: state.company.hype,
    trust: state.company.trust,
    ecosystem: state.company.ecosystem,
    sentiment: state.company.sentiment,
    gpus: state.company.gpus,
    gpuSupply: state.gpuMarket.availableThisQuarter,
    valuation: state.company.valuation,
    benchmarkRank: playerBenchmarkRank(state),
  };

  for (const model of _servableModels(state)) {
    state.accrual.startValues[_modelDemandMetric(model.id)] = model.demandBase;
  }
}

function _applyActions(state: GameState, actions: PlayerAction[]): ActionContext {
  let deprecationToday = 0;

  for (const action of actions) {
    switch (action.type) {
      case 'buyGpus':
        if (action.count <= 0) {
          _warn(state, 'buyGpus rejected: count must be positive');
          break;
        }
        const currentAbsoluteDay = (state.quarter - 1) * DAYS_PER_QUARTER + state.dayOfQuarter;
        const filled = Math.min(action.count, Math.floor(state.gpuMarket.availableThisQuarter));
        if (filled < action.count) {
          _warn(state, `buyGpus clamped: only ${filled} GPUs left in this quarter's supply`);
        }
        if (filled === 0) {
          break;
        }
        _mutateCash(state, 'capex', 'GPU purchase', -filled * state.gpuMarket.pricePerGpu);
        state.gpuMarket.availableThisQuarter -= filled;
        state.pendingGpuDeliveries.push({
          count: filled,
          arrivesOnDay: currentAbsoluteDay + GPU_LEAD_TIME_DAYS,
        });
        break;

      case 'setRentedGpus':
        if (action.count < 0) {
          _warn(state, 'setRentedGpus rejected: count must be non-negative');
          break;
        }
        // The whole point of renting: the fleet changes the moment you click.
        state.company.rentedGpus = action.count;
        break;

      case 'setPrice': {
        const model = _findModel(state, action.modelId);
        if (!model || (model.status !== 'serving' && model.status !== 'openWeights')) {
          _warn(state, `setPrice rejected: unknown model ${action.modelId}`);
          break;
        }
        const oldPrice = model.price;
        model.price = action.price;
        if (oldPrice > 0 && action.price > oldPrice) {
          const increasePct = ((action.price - oldPrice) / oldPrice) * 100;
          _mutateSentiment(
            state,
            'priceChange',
            `Sentiment penalty from ${model.name} price hike`,
            -SENTIMENT_PRICE_HIKE * (increasePct / 10),
          );
        } else if (oldPrice > 0 && action.price < oldPrice) {
          const decreasePct = ((oldPrice - action.price) / oldPrice) * 100;
          _mutateSentiment(
            state,
            'priceChange',
            `Sentiment lift from ${model.name} price cut`,
            SENTIMENT_PRICE_CUT * (decreasePct / 10),
          );
        }
        break;
      }

      case 'setResearchBudget':
        if (action.dollarsPerQuarter < 0) {
          _warn(state, 'setResearchBudget rejected: budget must be non-negative');
          break;
        }
        state.research.budgetPerQuarter = action.dollarsPerQuarter;
        break;

      case 'setResearchFocus': {
        const focus = canFocus(action.nodeId, state.research.unlocked);
        if (!focus.ok) {
          _warn(state, focus.reason ?? `setResearchFocus rejected: unknown node ${action.nodeId}`);
          break;
        }
        state.research.focusNodeId = action.nodeId;
        break;
      }

      case 'setResearchQueue': {
        const queue: string[] = [];
        for (const nodeId of action.nodeIds) {
          const node = findTechNode(nodeId);
          if (!node) {
            _warn(state, `setResearchQueue dropped unknown node: ${nodeId}`);
            continue;
          }
          if (state.research.unlocked.includes(nodeId)) {
            _warn(state, `setResearchQueue dropped already unlocked node: ${nodeId}`);
            continue;
          }
          queue.push(node.id);
        }
        state.research.queue = queue;
        break;
      }

      case 'acquireDataSource': {
        const source = findDataSource(action.sourceId);
        if (!source) {
          _warn(state, `acquireDataSource rejected: unknown source ${action.sourceId}`);
          break;
        }
        if (state.dataSources.includes(source.id)) {
          _warn(state, `acquireDataSource rejected: already acquired ${action.sourceId}`);
          break;
        }
        state.dataSources.push(source.id);
        _mutateCash(state, 'dataAcquisition', `Acquired ${source.name}`, -source.cost);
        state.research.multipliers.dataQuality *= source.dataQualityFactor;
        break;
      }

      case 'startPretrain': {
        const model = _createTrainingModel(state, action.name, action.paramsB ?? REFERENCE_PARAMS_B);
        // Rent BEFORE clamping so the reservation can count the new capacity.
        const rentedForRun = _rentForRun(state, action.rentGpusForRun, action.type);
        const reservedGpus = _clampReservation(state, action.reservedGpus, action.type);
        state.models.push(model);
        state.trainingRuns.push({
          id: _nextRunId(state),
          kind: 'pretrain',
          modelId: model.id,
          reservedGpus,
          autoReserve: action.autoReserve,
          rentedForRun,
          targetGpuDays: action.targetGpuDays,
          investedGpuDays: 0,
          chainedPosttrainGpuDays:
            action.posttrainGpuDays !== undefined && action.posttrainGpuDays > 0
              ? action.posttrainGpuDays
              : undefined,
        });
        break;
      }

      case 'startPosttrain': {
        const model = _findModel(state, action.modelId);
        if (!model || model.status === 'training' || model.status === 'deprecated') {
          _warn(state, `startPosttrain rejected: unknown model ${action.modelId}`);
          break;
        }
        const alreadyRunning = state.trainingRuns.some(
          (run) => run.kind === 'posttrain' && run.modelId === action.modelId,
        );
        if (alreadyRunning) {
          _warn(state, `startPosttrain rejected: ${action.modelId} already has a post-train running`);
          break;
        }
        const rentedForRun = _rentForRun(state, action.rentGpusForRun, action.type);
        state.trainingRuns.push({
          id: _nextRunId(state),
          kind: 'posttrain',
          modelId: model.id,
          reservedGpus: _clampReservation(state, action.reservedGpus, action.type),
          autoReserve: action.autoReserve,
          rentedForRun,
          targetGpuDays: action.targetGpuDays,
          investedGpuDays: 0,
        });
        break;
      }

      case 'distill': {
        if (!state.research.unlocked.includes('distillation')) {
          _warn(state, 'distill rejected: distillation research is not unlocked');
          break;
        }
        const source = _findModel(state, action.sourceModelId);
        if (
          !source ||
          (source.status !== 'serving' && source.status !== 'openWeights' && source.status !== 'ready')
        ) {
          _warn(state, `distill rejected: unknown model ${action.sourceModelId}`);
          break;
        }
        const model = _createTrainingModel(state, action.name, source.paramsB * DISTILL_PARAMS_FACTOR);
        model.stats.efficiency = DISTILL_EFFICIENCY;
        model.stats.safety = source.stats.safety;
        const targetGpuDays = DISTILL_COMPUTE_FRACTION * source.investedPretrainCompute;
        // Distills default to AUTO: soak idle GPUs with serving protected,
        // like any other run. (They used to reserve one GPU per GPU-day and
        // swallow the fleet.) An explicit reservation opts out of auto.
        const distillAuto = action.autoReserve ?? action.reservedGpus === undefined;
        const requestedGpus = action.reservedGpus ?? 0;
        state.models.push(model);
        state.trainingRuns.push({
          id: _nextRunId(state),
          kind: 'distill',
          modelId: model.id,
          reservedGpus: _clampReservation(state, requestedGpus, action.type),
          autoReserve: distillAuto,
          targetGpuDays,
          investedGpuDays: 0,
          distillCapability: DISTILL_CAPABILITY_FACTOR * source.stats.capability,
          distillKnowledge: DISTILL_CAPABILITY_FACTOR * source.stats.knowledge,
          distillAlignment: DISTILL_CAPABILITY_FACTOR * source.stats.alignment,
        });
        break;
      }

      case 'setTrainingReservation': {
        const run = state.trainingRuns.find((candidate) => candidate.id === action.runId);
        if (!run) {
          _warn(state, `setTrainingReservation rejected: unknown run ${action.runId}`);
          break;
        }
        run.reservedGpus = _clampReservation(state, action.reservedGpus, action.type);
        run.autoReserve = false;
        break;
      }

      case 'setTrainingAutoReserve': {
        const run = state.trainingRuns.find((candidate) => candidate.id === action.runId);
        if (!run) {
          _warn(state, `setTrainingAutoReserve rejected: unknown run ${action.runId}`);
          break;
        }
        run.autoReserve = action.autoReserve;
        break;
      }

      case 'deploy': {
        const model = _findModel(state, action.modelId);
        if (!model || model.status !== 'ready') {
          _warn(state, `deploy rejected: unknown model ${action.modelId}`);
          break;
        }
        model.status = 'serving';
        model.price = action.price;
        model.releasedQuarter = state.quarter;
        const seeds = emptySegments();
        for (const segment of _segmentKeys()) {
          const score = segmentScore(model, segment);
          seeds[segment] =
            LAUNCH_DEMAND_BASE *
            (1 + state.company.hype / 100) *
            (score / 50) *
            SEGMENTS[segment].tamShare;
        }
        const launchDemand = _sumSegments(seeds);
        model.demandBase = 0;
        model.demandMix = normalizeFromTotals(seeds);
        model.demandRamp = _foldRamp(model.demandRamp, launchDemand, LAUNCH_RAMP_DAYS);
        if (_isBadValueRelease(state, model)) {
          _mutateSentiment(
            state,
            'badValueRelease',
            `Sentiment penalty from weak value release for ${model.name}`,
            SENTIMENT_BAD_VALUE_RELEASE,
          );
        }
        break;
      }

      case 'deprecate': {
        const model = _findServingModel(state, action.modelId);
        if (!model) {
          _warn(state, `deprecate rejected: unknown model ${action.modelId}`);
          break;
        }
        const totalServingDemandBase = state.models
          .filter((candidate) => candidate.status === 'serving')
          .reduce((sum, candidate) => sum + candidate.demandBase, 0);
        const outcome = deprecationOutcome(model.demandBase, totalServingDemandBase);
        const remaining = state.models.filter(
          (candidate) => candidate.status === 'serving' && candidate.id !== model.id,
        );
        const remainingDemand = remaining.reduce((sum, candidate) => sum + candidate.demandBase, 0);
        const removedDemand = -model.demandBase;

        model.status = 'deprecated';
        model.demandBase = 0;
        model.demandMix = normalizeFromTotals(model.demandMix);
        _accrueDemand(state, model, 'deprecation', `Deprecated ${model.name}`, removedDemand);

        if (remainingDemand > 0) {
          for (const survivor of remaining) {
            const migrated = outcome.migratedDemand * (survivor.demandBase / remainingDemand);
            survivor.demandBase += migrated;
            _accrueDemand(
              state,
              survivor,
              'deprecation',
              `Demand migrated to ${survivor.name}`,
              migrated,
            );
          }
        }

        deprecationToday += outcome.trustPenalty;
        _mutateTrust(state, 'deprecation', 'Trust penalty from deprecation', -outcome.trustPenalty);
        _mutateSentiment(
          state,
          'deprecation',
          `Sentiment penalty from deprecating ${model.name}`,
          SENTIMENT_DEPRECATION,
        );
        break;
      }

      case 'releaseOpenWeights': {
        const model = _findServingModel(state, action.modelId);
        if (!model) {
          _warn(state, `releaseOpenWeights rejected: unknown model ${action.modelId}`);
          break;
        }
        const previousDemandBase = model.demandBase;
        const outcome = openReleaseOutcome(model);
        model.status = 'openWeights';
        model.demandMix = normalizeFromTotals(model.demandMix);
        model.demandRamp = _foldRamp(
          model.demandRamp,
          -(previousDemandBase - outcome.retainedDemandBase),
          OPEN_WEIGHTS_RAMP_DAYS,
        );
        _mutateHype(state, 'openRelease', `Open release hype for ${model.name}`, outcome.hypeSpike);
        _mutateEcosystem(
          state,
          'openRelease',
          `Open release ecosystem for ${model.name}`,
          outcome.ecosystemGain,
        );
        _mutateSentiment(
          state,
          'openRelease',
          `Sentiment lift from open release for ${model.name}`,
          SENTIMENT_OPEN_RELEASE,
        );
        break;
      }

      case 'acceptFunding': {
        const offer = state.pendingOffer;
        if (!offer) {
          _warn(state, 'acceptFunding rejected: no funding offer pending');
          break;
        }
        _mutateCash(state, 'funding', 'Funding round proceeds', offer.amount);
        state.company.ownershipFraction *= 1 - offer.equityFraction;
        state.lastRoundValuation = offer.valuation;
        state.pendingOffer = undefined;
        break;
      }
    }
  }

  return { deprecationToday };
}

function _planReservations(state: GameState): ReservationPlan {
  const fleet = _fleetGpus(state);
  const autoRuns = state.trainingRuns.filter((run) => run.autoReserve);
  const manualReserved = state.trainingRuns.reduce(
    (sum, run) => sum + (run.autoReserve ? 0 : Math.max(0, run.reservedGpus)),
    0,
  );
  const demandGpus = _servableModels(state).reduce((sum, model) => {
    const throughput = perGpuDailyThroughput(
      model,
      state.research.multipliers.inferenceThroughput,
    );
    if (throughput <= 0) {
      return sum;
    }
    return (
      sum +
      dailyDemandTokens(model, state.company.hype, state.company.ecosystem) / throughput
    );
  }, 0);
  const idle = Math.max(0, fleet - manualReserved - demandGpus);
  const autoReserved = autoRuns.length > 0 ? idle / autoRuns.length : 0;
  const totalReserved = manualReserved + autoReserved * autoRuns.length;
  const scale = totalReserved > fleet && totalReserved > 0 ? fleet / totalReserved : 1;
  const effectiveByRunId = new Map<string, number>();
  let totalEffectiveReserved = 0;

  for (const run of state.trainingRuns) {
    const planned = run.autoReserve ? autoReserved : Math.max(0, run.reservedGpus);
    const effective = planned * scale;
    effectiveByRunId.set(run.id, effective);
    totalEffectiveReserved += effective;
  }

  return {
    effectiveByRunId,
    totalEffectiveReserved,
    freeGpus: Math.max(0, fleet - totalEffectiveReserved),
  };
}

function _receiveDeliveries(
  state: GameState,
  currentAbsoluteDay: number,
  events: GameEvent[],
): void {
  const pending = [];

  for (const delivery of state.pendingGpuDeliveries) {
    if (delivery.arrivesOnDay <= currentAbsoluteDay) {
      state.company.gpus += delivery.count;
      _accrue(state, 'gpus', 'delivery', 'GPUs came online', delivery.count);
      state.accrual.headlines.push(`${delivery.count} GPUs came online`);
      events.push({
        kind: 'gpusOnline',
        message: `${delivery.count} GPUs came online`,
      });
    } else {
      pending.push(delivery);
    }
  }

  state.pendingGpuDeliveries = pending;
}

function _growTamDaily(state: GameState): void {
  if (state.market.tamGrowthPerQuarter === 0) {
    return;
  }
  state.market.tamTokens *= (1 + state.market.tamGrowthPerQuarter) ** (1 / DAYS_PER_QUARTER);
}

function _advanceRivalsDaily(state: GameState): void {
  state.rivals = advanceRivalsDaily(
    state.rivals,
    _bestPlayerCapability(state),
    state.dayOfQuarter - 1,
  );
}

function _advanceTraining(
  state: GameState,
  reservations: ReservationPlan,
  events: GameEvent[],
): number {
  const remaining: TrainingRun[] = [];
  let momentumKick = 0;

  for (const run of state.trainingRuns) {
    const investedToday = reservations.effectiveByRunId.get(run.id) ?? 0;
    // The final day invests only what the run still needs — no overshoot.
    const advanced = {
      ...run,
      investedGpuDays: Math.min(
        run.targetGpuDays,
        run.investedGpuDays +
          (run.autoReserve ? investedToday : Math.min(run.reservedGpus, investedToday)),
      ),
    };

    if (advanced.investedGpuDays < advanced.targetGpuDays) {
      remaining.push(advanced);
      continue;
    }

    const model = _findModel(state, advanced.modelId);
    if (!model) {
      continue;
    }

    _releaseRunRentals(state, advanced, model.name);

    if (advanced.kind === 'pretrain') {
      const capability = capabilityFromCompute(
        advanced.investedGpuDays,
        model.algoEfficiency,
        model.dataQuality,
        model.paramsB,
      );
      const split = pretrainBenchSplit(capability);
      model.status = 'ready';
      model.baseCapability = capability;
      model.stats.capability = capability;
      model.stats.knowledge = split.knowledge;
      model.stats.alignment = split.alignment;
      model.investedPretrainCompute = advanced.investedGpuDays;
      _mutateHype(
        state,
        'modelComplete',
        `Model completion hype for ${model.name}`,
        HYPE_ON_MODEL_COMPLETE,
      );
      state.accrual.headlines.push(`${model.name} completed training`);
      events.push({
        kind: 'modelReady',
        message: `${model.name} finished training - ready to deploy`,
        modelId: model.id,
      });
      momentumKick += MOMENTUM_ON_RELEASE;
      _chainPosttrain(state, remaining, advanced, model);
    } else if (advanced.kind === 'posttrain') {
      const previousCapability = model.stats.capability;
      model.stats.capability = posttrainCapability(
        model.baseCapability,
        state.research.multipliers.postTrainHeadroom,
        model.investedPosttrainCompute + advanced.investedGpuDays,
      );
      const gains = posttrainBenchGains(model.stats.capability - previousCapability);
      model.stats.knowledge += gains.knowledge;
      model.stats.alignment += gains.alignment;
      model.stats.capability = (model.stats.knowledge + model.stats.alignment) / 2;
      model.investedPosttrainCompute += advanced.investedGpuDays;
      state.accrual.headlines.push(`${model.name} completed post-training`);
      events.push({
        kind: 'modelReady',
        message: `${model.name} post-training complete`,
        modelId: model.id,
      });
    } else {
      const capability = advanced.distillCapability ?? model.stats.capability;
      const split = pretrainBenchSplit(capability);
      model.status = 'ready';
      model.baseCapability = capability;
      model.stats.capability = capability;
      model.stats.knowledge = advanced.distillKnowledge ?? split.knowledge;
      model.stats.alignment = advanced.distillAlignment ?? split.alignment;
      model.stats.efficiency = DISTILL_EFFICIENCY;
      model.investedPretrainCompute = advanced.investedGpuDays;
      state.accrual.headlines.push(`${model.name} completed distillation`);
      events.push({
        kind: 'modelReady',
        message: `${model.name} finished training - ready to deploy`,
        modelId: model.id,
      });
      momentumKick += MOMENTUM_ON_RELEASE;
    }
  }

  state.trainingRuns = remaining;
  return momentumKick;
}

/** Pre-allocated post-training: a completing pretrain with a chained budget
 * immediately rolls its reservation into a posttrain run on the new model. */
function _chainPosttrain(
  state: GameState,
  remaining: TrainingRun[],
  completedPretrain: TrainingRun,
  model: ModelEntity,
): void {
  const budget = completedPretrain.chainedPosttrainGpuDays ?? 0;
  if (budget <= 0) {
    return;
  }

  remaining.push({
    id: _nextRunId(state, remaining),
    kind: 'posttrain',
    modelId: model.id,
    reservedGpus: completedPretrain.reservedGpus,
    autoReserve: completedPretrain.autoReserve,
    targetGpuDays: budget,
    investedGpuDays: 0,
  });
  state.accrual.headlines.push(`${model.name} moved to post-training`);
}

function _advanceResearch(state: GameState, events: GameEvent[]): number {
  if (!state.research.focusNodeId && state.research.budgetPerQuarter > 0) {
    const eligibleId = state.research.queue.find(
      (nodeId) => canFocus(nodeId, state.research.unlocked).ok,
    );
    if (eligibleId) {
      state.research.focusNodeId = eligibleId;
      state.research.queue = state.research.queue.filter((nodeId) => nodeId !== eligibleId);
    }
  }

  if (!state.research.focusNodeId) {
    const idleWarning = 'Research budget idle: no research focus selected';
    if (state.research.budgetPerQuarter > 0 && !state.accrual.warnings.includes(idleWarning)) {
      _warn(state, idleWarning);
    }
    return 0;
  }

  const dailyCost = state.research.budgetPerQuarter / DAYS_PER_QUARTER;
  if (dailyCost > 0) {
    _mutateCash(state, 'research', 'Research budget', -dailyCost);
  }

  const points =
    state.research.budgetPerQuarter / RESEARCH_DOLLARS_PER_POINT / DAYS_PER_QUARTER;
  const result = advanceResearchBy(state.research, points);
  state.research = result.research;
  if (result.completedNode) {
    state.accrual.headlines.push(
      `${result.completedNode.name} research complete: ${result.completedNode.description}`,
    );
    events.push({
      kind: 'researchComplete',
      message: `${result.completedNode.name} research complete`,
    });
  }
  return dailyCost;
}

function _serveDaily(
  state: GameState,
  freeGpus: number,
  suppressDemandEvolutionIds = new Set<string>(),
): {
  demandTokens: number;
  servedTokens: number;
  degradation: number;
  revenueToday: number;
  gpusServing: number;
  models: DayStats['models'];
  segmentDemand: DayStats['segmentDemand'];
} {
  const models = _servableModels(state);
  const outcome = computeDailyServing({
    models,
    freeGpus,
    hype: state.company.hype,
    ecosystem: state.company.ecosystem,
    trust: state.company.trust,
    sentiment: state.company.sentiment,
    momentum: state.company.momentum,
    inferenceThroughput: state.research.multipliers.inferenceThroughput,
    tamGrowthPerQuarter: state.market.tamGrowthPerQuarter,
    suppressDemandEvolutionIds,
  });

  for (const modelOutcome of outcome.models) {
    const model = models.find((candidate) => candidate.id === modelOutcome.modelId);
    if (!model) {
      continue;
    }
    _mutateCash(
      state,
      `serving:${model.id}`,
      `Revenue from ${model.name}`,
      modelOutcome.revenue,
    );
    model.lifetime.revenue += modelOutcome.revenue;
    model.lifetime.cost += modelOutcome.cost;

    const demandDelta = modelOutcome.nextDemandBase - model.demandBase;
    model.demandBase = modelOutcome.nextDemandBase;
    model.demandMix = modelOutcome.nextDemandMix;
    if (demandDelta !== 0) {
      _accrueDemand(
        state,
        model,
        `serving:${model.id}`,
        `Demand update for ${model.name}`,
        demandDelta,
      );
    }
  }

  const segmentDemand = emptySegments();
  for (const model of outcome.models) {
    for (const segment of _segmentKeys()) {
      segmentDemand[segment] += model.demandBySegment[segment];
    }
  }

  return {
    demandTokens: outcome.demandTokens,
    servedTokens: outcome.servedTokens,
    // Honest signal: the fraction of today's demand that went unserved.
    degradation: outcome.degradation,
    revenueToday: outcome.models.reduce((sum, model) => sum + model.revenue, 0),
    gpusServing: outcome.models.reduce((sum, model) => sum + model.gpusUsed, 0),
    segmentDemand,
    models: outcome.models.map((model) => ({
      modelId: model.modelId,
      demandTokens: model.demandTokens,
      servedTokens: model.servedTokens,
      revenue: model.revenue,
      gpusUsed: model.gpusUsed,
      cost: model.cost,
      demandFactors: model.demandFactors,
      demandBySegment: model.demandBySegment,
    })),
  };
}

function _marketShareStats(
  state: GameState,
  playerTokens: number,
): Pick<DayStats, 'marketShare' | 'shares'> {
  // Rival demand rides the same adoption wave the player does — otherwise
  // TAM growth hands the player free market share (v2.6 balance pass).
  const tamFactor = state.market.tamTokens / TAM_START;
  const rivalEntries = state.rivals.map((rival) => {
    const tokens =
      RIVAL_DEMAND_SCALE *
      tamFactor *
      (rival.capability / 50) *
      (REFERENCE_PRICE / Math.max(rival.price, 0.01)) ** PRICE_ELASTICITY *
      (1 + (rival.hype / 100) * HYPE_DEMAND_WEIGHT) *
      (1 + rival.momentum * MOMENTUM_RIVAL_SHARE_WEIGHT);
    return {
      lab: rival.name,
      tokens,
      isPlayer: false,
    };
  });
  const totalTokens = playerTokens + rivalEntries.reduce((sum, entry) => sum + entry.tokens, 0);
  const playerShare = totalTokens > 0 ? playerTokens / totalTokens : 1;
  const shares = [
    { lab: 'You', share: playerShare, isPlayer: true },
    ...rivalEntries.map((entry) => ({
      lab: entry.lab,
      share: totalTokens > 0 ? entry.tokens / totalTokens : 0,
      isPlayer: entry.isPlayer,
    })),
  ];

  return {
    marketShare: playerShare,
    shares,
  };
}

function _advanceDemandRamps(state: GameState): Set<string> {
  const rampingModelIds = new Set<string>();
  for (const model of _servableModels(state)) {
    const ramp = model.demandRamp;
    if (!ramp) {
      continue;
    }
    rampingModelIds.add(model.id);

    const nextDay = ramp.day + 1;
    const transfer =
      nextDay >= ramp.days
        ? ramp.remaining
        : ramp.remaining * (_rampWeight(nextDay, ramp.days) / _remainingRampWeight(nextDay, ramp.days));
    model.demandBase = Math.max(0, model.demandBase + transfer);
    _accrueDemand(
      state,
      model,
      transfer >= 0 ? 'launch' : 'openRelease',
      transfer >= 0 ? `Launch adoption for ${model.name}` : `Open release demand shift for ${model.name}`,
      transfer,
    );

    const remaining = ramp.remaining - transfer;
    if (nextDay >= ramp.days) {
      model.demandRamp = undefined;
    } else {
      model.demandRamp = { ...ramp, remaining, day: nextDay };
    }
  }
  return rampingModelIds;
}

function _switchDemandDaily(state: GameState): void {
  const models = _servableModels(state);
  const deltas = demandSwitchingDeltas(models);
  if (deltas.size === 0) {
    return;
  }

  for (const model of models) {
    const bySegment = emptySegments();
    const mix = normalizeFromTotals(model.demandMix);
    for (const segment of _segmentKeys()) {
      bySegment[segment] = Math.max(
        0,
        model.demandBase * mix[segment] + (deltas.get(model.id)?.[segment] ?? 0),
      );
    }

    const nextDemandBase = _sumSegments(bySegment);
    const delta = nextDemandBase - model.demandBase;
    model.demandBase = nextDemandBase;
    model.demandMix = nextDemandBase > 0 ? normalizeFromTotals(bySegment) : mix;
    if (delta !== 0) {
      _accrueDemand(
        state,
        model,
        'switching',
        'Users switching between models',
        delta,
      );
    }
  }
}

function _remainingRampWeight(day: number, days: number): number {
  let total = 0;
  for (let cursor = day; cursor <= days; cursor += 1) {
    total += _rampWeight(cursor, days);
  }
  return total;
}

function _rampWeight(day: number, days: number): number {
  return Math.sin((Math.PI * day) / (days + 1)) ** 2;
}

function _updateTrust(
  state: GameState,
  degradation: number,
  deprecationToday: number,
): void {
  if (degradation > 0) {
    const penalty = (TRUST_PENALTY_UNSERVED * degradation) / DAYS_PER_QUARTER;
    _mutateTrust(state, 'unservedDemand', 'Trust penalty from unmet demand', -penalty);
    return;
  }

  const bestServingCapability = Math.max(
    0,
    ..._servableModels(state).map((model) => model.stats.capability),
  );
  if (
    deprecationToday === 0 &&
    _servableModels(state).length > 0 &&
    bestServingCapability >= TRUST_RECOVERY_MIN_CAPABILITY &&
    state.company.trust < 100
  ) {
    const recovery = Math.min(TRUST_RECOVERY_NO_OUTAGE / DAYS_PER_QUARTER, 100 - state.company.trust);
    _mutateTrust(state, 'trustRecovery', 'Trust rebuilt by flawless serving', recovery);
  }
}

function _updateSentimentForServing(state: GameState, degradation: number): void {
  if (degradation <= 0) {
    return;
  }
  _mutateSentiment(
    state,
    'degradation',
    'Sentiment penalty from degraded serving',
    -SENTIMENT_DEGRADATION_DAY * degradation,
  );
}

function _updateMomentum(state: GameState, degradation: number, kick: number): void {
  const drift =
    state.company.sentiment > 60
      ? MOMENTUM_SENTIMENT_DRIFT
      : state.company.sentiment < 40
        ? -MOMENTUM_SENTIMENT_DRIFT
        : 0;
  const degraded = degradation > 0 ? MOMENTUM_ON_DEGRADED_DAY : 0;
  state.company.momentum = Math.min(
    1,
    Math.max(-1, state.company.momentum * MOMENTUM_DECAY_DAILY + drift + degraded + kick),
  );
}

function _decayHype(state: GameState): void {
  const nextHype = state.company.hype * HYPE_DECAY ** (1 / DAYS_PER_QUARTER);
  _mutateHype(state, 'hypeDecay', 'Daily hype decay', nextHype - state.company.hype);
}

function _bookOpex(state: GameState): number {
  // Owned GPUs only: rented GPUs carry no opex, just the rent line below.
  const dailyOpex = quarterlyOpex(state.company.gpus) / DAYS_PER_QUARTER;
  _mutateCash(state, 'opex', 'Operating expenses', -dailyOpex);
  return dailyOpex;
}

function _bookRent(state: GameState): number {
  if (state.company.rentedGpus <= 0) {
    return 0;
  }
  const dailyRent = (state.company.rentedGpus * GPU_RENT_PER_QUARTER) / DAYS_PER_QUARTER;
  _mutateCash(state, 'rent', 'Hyperscaler rent', -dailyRent);
  return dailyRent;
}

function _bookDataLicenses(state: GameState): number {
  const quarterlyFees = state.dataSources.reduce((sum, sourceId) => {
    const source = findDataSource(sourceId);
    return sum + (source?.feePerQuarter ?? 0);
  }, 0);
  if (quarterlyFees <= 0) {
    return 0;
  }

  const dailyFees = quarterlyFees / DAYS_PER_QUARTER;
  _mutateCash(state, 'dataLicenses', 'Data license fees', -dailyFees);
  return dailyFees;
}

function _closeQuarter(state: GameState, rng: Rng, events: GameEvent[]): QuarterReport {
  const quarter = state.quarter;
  const startRank = state.accrual.startValues.benchmarkRank ?? playerBenchmarkRank(state);
  const rivalResult = applyRivalReleases(state.rivals, quarter);
  const releasedNames = new Set(
    state.rivals
      .filter((rival, index) => rivalResult.rivals[index].modelVersion !== rival.modelVersion)
      .map((rival) => rival.id),
  );
  state.rivals = rivalResult.rivals;
  state.accrual.headlines.push(...rivalResult.headlines);
  for (const rival of rivalResult.rivals) {
    if (releasedNames.has(rival.id)) {
      events.push({
        kind: 'rivalRelease',
        message: `${rival.name} released ${rival.modelName} — capability ${rival.capability.toFixed(0)}`,
      });
    }
  }

  const saturation = checkSaturation(state.market, _maxBenchmarkCapability(state));
  state.market = saturation.market;
  if (saturation.headline) {
    state.accrual.headlines.push(saturation.headline);
  }

  const endRank = playerBenchmarkRank(state);
  const rankBonus = _rankHypeBonus(startRank, endRank);
  if (rankBonus !== 0) {
    _mutateHype(state, 'benchmarkRank', 'Benchmark rank improvement hype', rankBonus);
    state.company.momentum = Math.min(1, Math.max(-1, state.company.momentum + MOMENTUM_ON_RANK_GAIN));
  }

  _applyEvent(state, rng);
  _advanceGpuMarket(state);

  const quarterRevenue = _sumContributions(
    state.accrual.contributions.cash?.filter((contribution) =>
      contribution.source.startsWith('serving:'),
    ) ?? [],
  );
  const newValuation = computeValuation(quarterRevenue, state.company.hype);
  _mutateValuation(
    state,
    'valuationUpdate',
    'Valuation marked to revenue and hype',
    newValuation - state.company.valuation,
  );

  const opex = _sourceTotal(state, 'cash', 'opex');
  const research = _sourceTotal(state, 'cash', 'research');
  const netBurn = Math.max(0, -opex + -research - quarterRevenue);
  state.pendingOffer = maybeGenerateOffer(
    state.company.valuation,
    state.company.hype,
    state.company.cash,
    netBurn,
    state.lastRoundValuation,
  );
  if (state.pendingOffer) {
    events.push({
      kind: 'offerReceived',
      message: 'Investors are offering a round',
    });
  }

  const report: QuarterReport = {
    quarter,
    traces: _buildTraces(state),
    headlines: [...state.accrual.headlines],
    warnings: [...state.accrual.warnings],
    benchmarkRank: endRank,
    pricePerfRank: playerPricePerfRank(state),
  };

  state.quarter += 1;
  state.dayOfQuarter = 1;
  state.accrual = { startValues: {}, contributions: {}, headlines: [], warnings: [] };
  return report;
}

function _applyEvent(state: GameState, rng: Rng): void {
  if (!state.eventsEnabled) {
    return;
  }
  const card = drawEvent(rng);
  const source = `event:${card.id}`;
  state.accrual.headlines.push(card.headline);
  if (card.effects.cash) {
    _mutateCash(state, source, card.headline, card.effects.cash);
  }
  if (card.effects.hype) {
    _mutateHype(state, source, card.headline, card.effects.hype);
  }
  if (card.effects.trust) {
    _mutateTrust(state, source, card.headline, card.effects.trust);
  }
}

function _advanceGpuMarket(state: GameState): void {
  const supplyStart = state.accrual.startValues.gpuSupply ?? state.gpuMarket.availableThisQuarter;
  const bought = supplyStart - state.gpuMarket.availableThisQuarter;
  const fraction = supplyStart > 0 ? bought / supplyStart : 0;

  state.gpuMarket.pricePerGpu *= GPU_PRICE_DRIFT * (1 + GPU_PRICE_SCARCITY * fraction);
  state.gpuMarket.availableThisQuarter = Math.round(supplyStart * GPU_SUPPLY_GROWTH);
}

function _buildTraces(state: GameState): MetricTrace[] {
  return Object.entries(state.accrual.startValues)
    .filter(([metric]) => metric !== 'benchmarkRank' && metric !== 'gpuSupply')
    .map(([metric, before]) => ({
      metric,
      before,
      after: _metricValue(state, metric),
      contributions: state.accrual.contributions[metric] ?? [],
    }));
}

function _metricValue(state: GameState, metric: string): number {
  switch (metric) {
    case 'cash':
      return state.company.cash;
    case 'hype':
      return state.company.hype;
    case 'trust':
      return state.company.trust;
    case 'ecosystem':
      return state.company.ecosystem;
    case 'sentiment':
      return state.company.sentiment;
    case 'gpus':
      return state.company.gpus;
    case 'valuation':
      return state.company.valuation;
    default:
      if (metric.startsWith('model:') && metric.endsWith(':demandBase')) {
        const modelId = metric.slice('model:'.length, -':demandBase'.length);
        return _findModel(state, modelId)?.demandBase ?? 0;
      }
      return state.accrual.startValues[metric] ?? 0;
  }
}

function _mutateCash(state: GameState, source: string, label: string, amount: number): void {
  state.company.cash += amount;
  _accrue(state, 'cash', source, label, amount);
}

function _mutateHype(state: GameState, source: string, label: string, amount: number): void {
  state.company.hype += amount;
  _accrue(state, 'hype', source, label, amount);
}

function _mutateTrust(state: GameState, source: string, label: string, amount: number): void {
  const before = state.company.trust;
  state.company.trust = Math.min(100, Math.max(0, before + amount));
  _accrue(state, 'trust', source, label, state.company.trust - before);
}

function _mutateSentiment(state: GameState, source: string, label: string, amount: number): void {
  const before = state.company.sentiment;
  state.company.sentiment = Math.min(100, Math.max(0, before + amount));
  _accrue(state, 'sentiment', source, label, state.company.sentiment - before);
}

function _mutateEcosystem(state: GameState, source: string, label: string, amount: number): void {
  state.company.ecosystem += amount;
  _accrue(state, 'ecosystem', source, label, amount);
}

function _mutateValuation(state: GameState, source: string, label: string, amount: number): void {
  state.company.valuation += amount;
  _accrue(state, 'valuation', source, label, amount);
}

function _accrueDemand(
  state: GameState,
  model: ModelEntity,
  source: string,
  label: string,
  amount: number,
): void {
  _accrue(state, _modelDemandMetric(model.id), source, label, amount);
}

function _accrue(
  state: GameState,
  metric: string,
  source: string,
  label: string,
  amount: number,
): void {
  if (amount === 0) {
    return;
  }
  if (state.accrual.startValues[metric] === undefined) {
    state.accrual.startValues[metric] = _metricValue(state, metric) - amount;
  }
  const existing = state.accrual.contributions[metric] ?? [];
  const current = existing.find(
    (contribution) => contribution.source === source && contribution.label === label,
  );
  if (current) {
    current.amount += amount;
  } else {
    existing.push({ source, label, amount });
  }
  state.accrual.contributions[metric] = existing;
}

function _warn(state: GameState, warning: string): void {
  state.accrual.warnings.push(warning);
}

function _clampReservation(state: GameState, requested: number, action: string): number {
  const normalized = Math.max(0, requested);
  const clamped = Math.min(normalized, _fleetGpus(state));
  if (clamped !== normalized) {
    _warn(state, `${action} reservation clamped to the GPU fleet (owned + rented)`);
  }
  return clamped;
}

/** The fleet every reservation and serving decision sees: owned + rented.
 * Only capex, opex, and deliveries stay owned-only. */
function _fleetGpus(state: GameState): number {
  return state.company.gpus + state.company.rentedGpus;
}

/** Rent GPUs for one training run at action time. Returns the count the run
 * must release on completion, or undefined when nothing was rented. */
function _rentForRun(
  state: GameState,
  requested: number | undefined,
  action: string,
): number | undefined {
  if (requested === undefined || requested === 0) {
    return undefined;
  }
  if (requested < 0) {
    _warn(state, `${action} rentGpusForRun ignored: must be non-negative`);
    return undefined;
  }
  state.company.rentedGpus += requested;
  return requested;
}

function _releaseRunRentals(state: GameState, run: TrainingRun, modelName: string): void {
  if (!run.rentedForRun) {
    return;
  }
  state.company.rentedGpus = Math.max(0, state.company.rentedGpus - run.rentedForRun);
  state.accrual.headlines.push(`Released ${run.rentedForRun} rented GPUs after ${modelName}`);
}

function _createTrainingModel(state: GameState, name: string, paramsB: number): ModelEntity {
  const segmentBias = _trainingSegmentBias(state);
  return {
    id: _nextModelId(state),
    name,
    status: 'training',
    stats: { capability: 0, knowledge: 0, alignment: 0, efficiency: 50, safety: 50 },
    paramsB,
    baseCapability: 0,
    investedPretrainCompute: 0,
    investedPosttrainCompute: 0,
    dataQuality: state.research.multipliers.dataQuality,
    algoEfficiency: state.research.multipliers.algoEfficiency,
    price: 0,
    demandBase: 0,
    demandMix: defaultDemandMix(),
    segmentBias,
    lifetime: { revenue: 0, cost: 0 },
  };
}

function _trainingSegmentBias(state: GameState): Partial<Record<Segment, number>> | undefined {
  const bias = _segmentKeys().reduce(
    (acc, segment) => ({ ...acc, [segment]: 1 }),
    {} as Record<Segment, number>,
  );
  let hasBias = false;

  for (const sourceId of state.dataSources) {
    const source = findDataSource(sourceId);
    if (!source?.segmentBias) {
      continue;
    }
    hasBias = true;
    for (const segment of _segmentKeys()) {
      bias[segment] *= source.segmentBias[segment] ?? 1;
    }
  }

  if (!hasBias) {
    return undefined;
  }

  return bias;
}

function _nextModelId(state: GameState): string {
  let counter = state.models.length + 1;
  let id = `model-${counter}`;
  while (state.models.some((model) => model.id === id)) {
    counter += 1;
    id = `model-${counter}`;
  }
  return id;
}

function _nextRunId(state: GameState, extraRuns: TrainingRun[] = []): string {
  const taken = (id: string) =>
    state.trainingRuns.some((run) => run.id === id) || extraRuns.some((run) => run.id === id);
  let counter = state.trainingRuns.length + extraRuns.length + 1;
  let id = `run-${state.quarter}-${counter}`;
  while (taken(id)) {
    counter += 1;
    id = `run-${state.quarter}-${counter}`;
  }
  return id;
}

function _findModel(state: GameState, modelId: string): ModelEntity | undefined {
  return state.models.find((model) => model.id === modelId);
}

function _findServingModel(state: GameState, modelId: string): ModelEntity | undefined {
  return state.models.find((model) => model.id === modelId && model.status === 'serving');
}

function _servableModels(state: GameState): ModelEntity[] {
  return state.models.filter(
    (model) => model.status === 'serving' || model.status === 'openWeights',
  );
}

function _benchmarkEligibleModels(state: GameState): ModelEntity[] {
  return state.models.filter(
    (model) =>
      model.status === 'serving' || model.status === 'openWeights' || model.status === 'ready',
  );
}

function _maxBenchmarkCapability(state: GameState): number {
  const rivalMax = Math.max(0, ...state.rivals.map((rival) => rival.capability));
  const playerMax = Math.max(
    0,
    ..._benchmarkEligibleModels(state).map((model) => model.stats.capability),
  );
  return Math.max(rivalMax, playerMax);
}

function _bestPlayerCapability(state: GameState): number | undefined {
  const capabilities = _benchmarkEligibleModels(state).map((model) => model.stats.capability);
  return capabilities.length > 0 ? Math.max(...capabilities) : undefined;
}

function _rankHypeBonus(startRank: number, endRank: number): number {
  if (endRank >= startRank) {
    return 0;
  }
  return HYPE_RANK_BONUS[endRank - 1] ?? 0;
}

function _modelDemandMetric(modelId: string): string {
  return `model:${modelId}:demandBase`;
}

function _foldRamp(
  current: ModelEntity['demandRamp'],
  amount: number,
  days: number,
): ModelEntity['demandRamp'] {
  if (!current) {
    return { remaining: amount, day: 0, days };
  }
  return {
    remaining: current.remaining + amount,
    day: current.day,
    days: Math.max(current.days, days),
  };
}

function _isBadValueRelease(state: GameState, model: ModelEntity): boolean {
  if (state.rivals.length === 0 || model.price <= 0) {
    return false;
  }
  const value = model.stats.capability / model.price;
  return state.rivals.every((rival) => rival.capability / Math.max(rival.price, 0.01) > value);
}

function _sourceTotal(state: GameState, metric: string, source: string): number {
  return (state.accrual.contributions[metric] ?? [])
    .filter((contribution) => contribution.source === source)
    .reduce((sum, contribution) => sum + contribution.amount, 0);
}

function _sumContributions(contributions: Contribution[]): number {
  return contributions.reduce((sum, contribution) => sum + contribution.amount, 0);
}

function _sumSegments(values: Record<Segment, number>): number {
  return _segmentKeys().reduce((sum, segment) => sum + values[segment], 0);
}

function _segmentKeys(): Segment[] {
  return Object.keys(SEGMENTS) as Segment[];
}

function _cloneState(state: GameState): GameState {
  return {
    ...state,
    company: { ...state.company },
    models: state.models.map((model) => ({
      ...model,
      stats: { ...model.stats },
      demandMix: { ...model.demandMix },
      demandRamp: model.demandRamp ? { ...model.demandRamp } : undefined,
      segmentBias: model.segmentBias ? { ...model.segmentBias } : undefined,
      lifetime: { ...model.lifetime },
    })),
    trainingRuns: state.trainingRuns.map((run) => ({ ...run })),
    research: {
      ...state.research,
      queue: [...state.research.queue],
      progress: { ...state.research.progress },
      unlocked: [...state.research.unlocked],
      multipliers: { ...state.research.multipliers },
    },
    rivals: state.rivals.map((rival) => ({ ...rival })),
    market: { ...state.market },
    gpuMarket: { ...state.gpuMarket },
    pendingGpuDeliveries: state.pendingGpuDeliveries.map((delivery) => ({ ...delivery })),
    dataSources: [...state.dataSources],
    pendingOffer: state.pendingOffer ? { ...state.pendingOffer } : undefined,
    accrual: _cloneAccrual(state.accrual),
  };
}

function _cloneAccrual(accrual: QuarterAccrual): QuarterAccrual {
  return {
    startValues: { ...accrual.startValues },
    contributions: Object.fromEntries(
      Object.entries(accrual.contributions).map(([metric, contributions]) => [
        metric,
        contributions.map((contribution) => ({ ...contribution })),
      ]),
    ),
    headlines: [...accrual.headlines],
    warnings: [...accrual.warnings],
  };
}

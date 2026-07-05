import {
  DISTILL_CAPABILITY_FACTOR,
  DISTILL_COMPUTE_FRACTION,
  DISTILL_EFFICIENCY,
  HYPE_DECAY,
  HYPE_ON_MODEL_COMPLETE,
  HYPE_RANK_BONUS,
  LAUNCH_DEMAND_BASE,
  TRUST_PENALTY_UNSERVED,
  TRUST_RECOVERY_NO_OUTAGE,
} from './constants';
import { computeServing } from './_demand';
import { computeCapex, quarterlyOpex, servingRevenue } from './_economy';
import { drawEvent } from './_events';
import { computeValuation, maybeGenerateOffer } from './_funding';
import { advanceRivals, checkSaturation, playerBenchmarkRank, playerPricePerfRank } from './_market';
import { deprecationOutcome, openReleaseOutcome } from './_portfolio';
import { advanceResearch, canFocus } from './_research';
import { capabilityFromCompute, posttrainCapability } from './_scaling';
import { createRng } from './rng';
import type {
  Contribution,
  GameState,
  MetricTrace,
  ModelEntity,
  PlayerAction,
  QuarterReport,
  QuarterResult,
  Rng,
  TrainingRun,
} from './types';

interface ActionResult {
  warnings: string[];
  capex: number;
  hypeContributions: Contribution[];
  cashContributions: Contribution[];
  ecosystemContributions: Contribution[];
  computeCapacityContributions: Contribution[];
  demandContributions: Map<string, Contribution[]>;
  deprecationTrustPenalty: number;
}

interface TrainingResult {
  hypeSpikes: number;
  headlines: string[];
}

interface ServingResult {
  revenueContributions: Contribution[];
  trustPenalty: number;
  demandTraces: MetricTrace[];
}

export function runQuarter(state: GameState, actions: PlayerAction[], rng?: Rng): QuarterResult {
  const next = _cloneState(state);
  const quarterRng = rng ?? createRng(state.seed + state.quarter);
  void quarterRng;
  const startRank = playerBenchmarkRank(state);

  const beforeCash = state.company.cash;
  const beforeHype = state.company.hype;
  const beforeTrust = state.company.trust;
  const beforeEcosystem = state.company.ecosystem;
  const beforeComputeCapacity = state.company.computeCapacity;
  const beforeValuation = state.company.valuation;
  const beforeDemandBases = _demandBaseSnapshot(state);

  const actionResult = _applyActions(next, actions);
  const researchResult = advanceResearch(next.research);
  next.research = researchResult.research;
  const trainingResult = _advanceTraining(next);
  if (researchResult.completedNode) {
    trainingResult.headlines.unshift(
      `${researchResult.completedNode.name} research complete: ${researchResult.completedNode.description}`,
    );
  }
  const rivalResult = advanceRivals(next.rivals, next.quarter);
  next.rivals = rivalResult.rivals;
  trainingResult.headlines.push(...rivalResult.headlines);

  const saturation = checkSaturation(next.market, _maxBenchmarkCapability(next));
  next.market = saturation.market;
  if (saturation.headline) {
    trainingResult.headlines.push(saturation.headline);
  }

  const servingResult = _serveModels(
    next,
    beforeHype,
    beforeEcosystem,
    beforeTrust,
    beforeDemandBases,
    actionResult.demandContributions,
  );

  const trustRecovery = _trustRecovery(
    next,
    servingResult.trustPenalty,
    actionResult.deprecationTrustPenalty,
    beforeTrust,
  );
  next.company.trust =
    beforeTrust -
    servingResult.trustPenalty -
    actionResult.deprecationTrustPenalty +
    trustRecovery;
  const endRank = playerBenchmarkRank(next);
  const pricePerfRank = playerPricePerfRank(next);
  const rankHypeBonus = _rankHypeBonus(startRank, endRank);
  next.company.hype =
    beforeHype * HYPE_DECAY +
    trainingResult.hypeSpikes +
    rankHypeBonus +
    _sumContributions(actionResult.hypeContributions);

  const opex = quarterlyOpex(next.company.computeCapacity);
  const cashContributions = [
    ...actionResult.cashContributions,
    ...servingResult.revenueContributions,
    _contribution('opex', 'Quarterly operating expenses', -opex),
  ];
  if (actionResult.capex > 0) {
    cashContributions.push(_contribution('capex', 'Compute capacity purchase', -actionResult.capex));
  }
  next.company.cash = beforeCash + _sumContributions(cashContributions);

  const totalServingRevenue = _sumContributions(servingResult.revenueContributions);
  const newValuation = computeValuation(totalServingRevenue, next.company.hype);
  const valuationContributions =
    newValuation === beforeValuation
      ? []
      : [
          _contribution(
            'valuationUpdate',
            'Valuation marked to revenue and hype',
            newValuation - beforeValuation,
          ),
        ];
  next.company.valuation = newValuation;
  const netBurn = Math.max(0, opex - totalServingRevenue);
  next.pendingOffer = maybeGenerateOffer(
    newValuation,
    next.company.hype,
    next.company.cash,
    netBurn,
    next.lastRoundValuation,
  );

  const eventContributions = _applyEvent(next, quarterRng, trainingResult.headlines);

  const traces = _buildTraces(
    beforeCash,
    beforeHype,
    beforeTrust,
    next,
    cashContributions,
    trainingResult.hypeSpikes,
    actionResult,
    servingResult.trustPenalty,
    trustRecovery,
    servingResult.demandTraces,
    beforeEcosystem,
    beforeComputeCapacity,
    rankHypeBonus,
    beforeValuation,
    valuationContributions,
    eventContributions,
  );

  const report: QuarterReport = {
    quarter: state.quarter,
    traces,
    headlines: trainingResult.headlines,
    warnings: actionResult.warnings,
    benchmarkRank: endRank,
    pricePerfRank,
  };

  next.quarter += 1;
  return { state: next, report };
}

function _applyActions(state: GameState, actions: PlayerAction[]): ActionResult {
  const warnings: string[] = [];
  let capex = 0;
  const hypeContributions: Contribution[] = [];
  const cashContributions: Contribution[] = [];
  const ecosystemContributions: Contribution[] = [];
  const computeCapacityContributions: Contribution[] = [];
  const demandContributions = new Map<string, Contribution[]>();
  let deprecationTrustPenalty = 0;

  for (const action of actions) {
    switch (action.type) {
      case 'buyCompute':
        if (action.units <= 0) {
          warnings.push('buyCompute rejected: units must be positive');
          break;
        }
        state.company.computeCapacity += action.units;
        capex += computeCapex(action.units);
        computeCapacityContributions.push(
          _contribution('capex', 'Compute capacity purchase', action.units),
        );
        break;
      case 'startPretrain':
        _tryAction(state, warnings, action.type, () => {
          const model = _createTrainingModel(state, action.name);
          const run: TrainingRun = {
            id: _nextRunId(state),
            kind: 'pretrain',
            modelId: model.id,
            computePerQuarter: action.computePerQuarter,
            targetCompute: action.targetCompute,
            investedCompute: 0,
          };
          state.models.push(model);
          state.trainingRuns.push(run);
        });
        break;
      case 'startPosttrain': {
        const target = _findModel(state, action.modelId);
        if (!target) {
          warnings.push(`startPosttrain rejected: unknown model ${action.modelId}`);
          break;
        }
        if (target.status === 'training' || target.status === 'deprecated') {
          warnings.push(`startPosttrain rejected: model ${action.modelId} is ${target.status}`);
          break;
        }
        _tryAction(state, warnings, action.type, () => {
          state.trainingRuns.push({
            id: _nextRunId(state),
            kind: 'posttrain',
            modelId: action.modelId,
            computePerQuarter: action.computePerQuarter,
            targetCompute: action.targetCompute,
            investedCompute: 0,
          });
        });
        break;
      }
      case 'deploy': {
        const model = _findModel(state, action.modelId);
        if (!model || model.status !== 'ready') {
          warnings.push(`deploy rejected: model ${action.modelId} is not ready`);
          break;
        }
        _tryAction(state, warnings, action.type, () => {
          model.status = 'serving';
          model.price = action.price;
          model.allocatedCompute = action.allocatedCompute;
          model.releasedQuarter = state.quarter;
          const launchDemand =
            LAUNCH_DEMAND_BASE *
            (1 + state.company.hype / 100) *
            (model.stats.capability / 50);
          model.demandBase = launchDemand;
          _addDemandContribution(
            demandContributions,
            model.id,
            _contribution('launch', `Launch adoption for ${model.name}`, launchDemand),
          );
        });
        break;
      }
      case 'setPrice': {
        const model = _findServingModel(state, action.modelId);
        if (!model) {
          warnings.push(`setPrice rejected: serving model ${action.modelId} not found`);
          break;
        }
        model.price = action.price;
        break;
      }
      case 'setAllocation': {
        const model = _findServingModel(state, action.modelId);
        if (!model) {
          warnings.push(`setAllocation rejected: serving model ${action.modelId} not found`);
          break;
        }
        const previous = model.allocatedCompute;
        model.allocatedCompute = action.allocatedCompute;
        if (!_hasAvailableCompute(state)) {
          model.allocatedCompute = previous;
          warnings.push(`setAllocation rejected: committed compute exceeds capacity`);
        }
        break;
      }
      case 'setResearchFocus':
        {
          const focus = canFocus(action.nodeId, state.research.unlocked);
          if (!focus.ok) {
            warnings.push(focus.reason ?? `setResearchFocus rejected: ${action.nodeId}`);
            break;
          }
          state.research.focusNodeId = action.nodeId;
        }
        break;
      case 'setResearchCompute': {
        const previous = state.research.computePerQuarter;
        state.research.computePerQuarter = action.units;
        if (action.units < 0 || !_hasAvailableCompute(state)) {
          state.research.computePerQuarter = previous;
          warnings.push('setResearchCompute rejected: committed compute exceeds capacity');
        }
        break;
      }
      case 'distill': {
        if (!state.research.unlocked.includes('distillation')) {
          warnings.push('distill rejected: distillation research is not unlocked');
          break;
        }
        const source = _findModel(state, action.sourceModelId);
        if (
          !source ||
          (source.status !== 'serving' && source.status !== 'openWeights' && source.status !== 'ready')
        ) {
          warnings.push(`distill rejected: source model ${action.sourceModelId} is unavailable`);
          break;
        }
        _tryAction(state, warnings, action.type, () => {
          const model = _createTrainingModel(state, action.name);
          model.stats.efficiency = DISTILL_EFFICIENCY;
          model.stats.safety = source.stats.safety;
          const targetCompute = DISTILL_COMPUTE_FRACTION * source.investedPretrainCompute;
          state.models.push(model);
          state.trainingRuns.push({
            id: _nextRunId(state),
            kind: 'distill',
            modelId: model.id,
            computePerQuarter: targetCompute,
            targetCompute,
            investedCompute: 0,
            distillCapability: DISTILL_CAPABILITY_FACTOR * source.stats.capability,
          });
        });
        break;
      }
      case 'acceptFunding': {
        const offer = state.pendingOffer;
        if (!offer) {
          warnings.push('acceptFunding rejected: no funding offer pending');
          break;
        }
        cashContributions.push(_contribution('funding', 'Funding round proceeds', offer.amount));
        state.company.ownershipFraction *= 1 - offer.equityFraction;
        state.lastRoundValuation = offer.valuation;
        state.pendingOffer = undefined;
        break;
      }
      case 'deprecate':
        {
          const model = _findServingModel(state, action.modelId);
          if (!model) {
            warnings.push(`deprecate rejected: serving model ${action.modelId} not found`);
            break;
          }
          const totalServingDemandBase = state.models
            .filter((candidate) => candidate.status === 'serving')
            .reduce((sum, candidate) => sum + candidate.demandBase, 0);
          const outcome = deprecationOutcome(model.demandBase, totalServingDemandBase);
          const remainingServing = state.models.filter(
            (candidate) => candidate.status === 'serving' && candidate.id !== model.id,
          );
          const remainingDemandBase = remainingServing.reduce(
            (sum, candidate) => sum + candidate.demandBase,
            0,
          );

          model.status = 'deprecated';
          model.allocatedCompute = 0;
          model.demandBase = 0;

          if (remainingDemandBase > 0) {
            for (const survivor of remainingServing) {
              const migrated = outcome.migratedDemand * (survivor.demandBase / remainingDemandBase);
              survivor.demandBase += migrated;
              _addDemandContribution(
                demandContributions,
                survivor.id,
                _contribution('deprecation', `Demand migrated to ${survivor.name}`, migrated),
              );
            }
          }
          deprecationTrustPenalty += outcome.trustPenalty;
          break;
        }
      case 'releaseOpenWeights':
        {
          const model = _findServingModel(state, action.modelId);
          if (!model) {
            warnings.push(`releaseOpenWeights rejected: serving model ${action.modelId} not found`);
            break;
          }
          const previousDemandBase = model.demandBase;
          const outcome = openReleaseOutcome(model);
          model.status = 'openWeights';
          model.demandBase = outcome.retainedDemandBase;
          state.company.ecosystem += outcome.ecosystemGain;
          hypeContributions.push(
            _contribution('openRelease', `Open release hype for ${model.name}`, outcome.hypeSpike),
          );
          ecosystemContributions.push(
            _contribution(
              'openRelease',
              `Open release ecosystem for ${model.name}`,
              outcome.ecosystemGain,
            ),
          );
          _addDemandContribution(
            demandContributions,
            model.id,
            _contribution(
              'openRelease',
              `API demand retained for ${model.name}`,
              outcome.retainedDemandBase - previousDemandBase,
            ),
          );
          break;
        }
    }
  }

  return {
    warnings,
    capex,
    hypeContributions,
    cashContributions,
    ecosystemContributions,
    computeCapacityContributions,
    demandContributions,
    deprecationTrustPenalty,
  };
}

function _tryAction(
  state: GameState,
  warnings: string[],
  actionName: string,
  apply: () => void,
): void {
  const modelSnapshot = _cloneModels(state.models);
  const runSnapshot = _cloneTrainingRuns(state.trainingRuns);

  apply();
  if (!_hasAvailableCompute(state)) {
    state.models.splice(0, state.models.length, ...modelSnapshot);
    state.trainingRuns.splice(0, state.trainingRuns.length, ...runSnapshot);
    warnings.push(`${actionName} rejected: committed compute exceeds capacity`);
  }
}

function _advanceTraining(state: GameState): TrainingResult {
  const remainingRuns: TrainingRun[] = [];
  const headlines: string[] = [];
  let hypeSpikes = 0;

  for (const run of state.trainingRuns) {
    const advanced = { ...run, investedCompute: run.investedCompute + run.computePerQuarter };
    if (advanced.investedCompute < advanced.targetCompute) {
      remainingRuns.push(advanced);
      continue;
    }

    const model = _findModel(state, advanced.modelId);
    if (!model) {
      continue;
    }

    if (advanced.kind === 'pretrain') {
      const capability = capabilityFromCompute(
        advanced.investedCompute,
        state.research.multipliers.algoEfficiency,
        state.research.multipliers.dataQuality,
      );
      model.status = 'ready';
      model.baseCapability = capability;
      model.stats.capability = capability;
      model.investedPretrainCompute = advanced.investedCompute;
      hypeSpikes += HYPE_ON_MODEL_COMPLETE;
      headlines.push(`${model.name} completed training`);
    } else if (advanced.kind === 'posttrain') {
      model.stats.capability = posttrainCapability(
        model.baseCapability,
        state.research.multipliers.postTrainHeadroom,
        model.investedPosttrainCompute + advanced.investedCompute,
      );
      model.investedPosttrainCompute += advanced.investedCompute;
      headlines.push(`${model.name} completed post-training`);
    } else {
      const capability = advanced.distillCapability ?? model.stats.capability;
      model.status = 'ready';
      model.baseCapability = capability;
      model.stats.capability = capability;
      model.stats.efficiency = DISTILL_EFFICIENCY;
      model.investedPretrainCompute = advanced.investedCompute;
      headlines.push(`${model.name} completed distillation`);
    }
  }

  state.trainingRuns = remainingRuns;
  return { hypeSpikes, headlines };
}

function _serveModels(
  state: GameState,
  hypeBeforeDecay: number,
  ecosystemBeforeActions: number,
  trustBeforeQuarter: number,
  beforeDemandBases: Map<string, number>,
  actionDemandContributions: Map<string, Contribution[]>,
): ServingResult {
  const revenueContributions: Contribution[] = [];
  const demandTraces: MetricTrace[] = [];
  let weightedUnserved = 0;
  let totalDemand = 0;

  for (const model of _servableModels(state)) {
    const beforeDemandBase = beforeDemandBases.get(model.id) ?? model.demandBase;
    const demandBaseBeforeServing = model.demandBase;
    const outcome = computeServing(
      model,
      hypeBeforeDecay,
      state.research.multipliers.inferenceThroughput,
      ecosystemBeforeActions,
      trustBeforeQuarter,
    );
    const revenue = servingRevenue(outcome.servedTokens, model.price);
    revenueContributions.push(
      _contribution(`serving:${model.id}`, `Revenue from ${model.name}`, revenue),
    );

    model.demandBase = outcome.nextDemandBase;
    model.lifetime.revenue += revenue;
    weightedUnserved += outcome.demandTokens * outcome.unservedRatio;
    totalDemand += outcome.demandTokens;

    demandTraces.push({
      metric: `model:${model.id}:demandBase`,
      before: beforeDemandBase,
      after: model.demandBase,
      contributions: [
        ...(actionDemandContributions.get(model.id) ?? []),
        ..._demandServingContributions(model, demandBaseBeforeServing),
      ],
    });
  }

  const averageUnserved = totalDemand > 0 ? weightedUnserved / totalDemand : 0;
  return {
    revenueContributions,
    trustPenalty: TRUST_PENALTY_UNSERVED * averageUnserved,
    demandTraces,
  };
}

function _buildTraces(
  beforeCash: number,
  beforeHype: number,
  beforeTrust: number,
  state: GameState,
  cashContributions: Contribution[],
  hypeSpikes: number,
  actionResult: ActionResult,
  trustPenalty: number,
  trustRecovery: number,
  demandTraces: MetricTrace[],
  beforeEcosystem: number,
  beforeComputeCapacity: number,
  rankHypeBonus: number,
  beforeValuation: number,
  valuationContributions: Contribution[],
  eventContributions: {
    cash: Contribution[];
    hype: Contribution[];
    trust: Contribution[];
  },
): MetricTrace[] {
  const hypeContributions: Contribution[] = [];
  const hypeDecay = beforeHype * HYPE_DECAY - beforeHype;
  if (hypeDecay !== 0) {
    hypeContributions.push(_contribution('hypeDecay', 'Quarterly hype decay', hypeDecay));
  }
  if (hypeSpikes !== 0) {
    hypeContributions.push(_contribution('modelComplete', 'Model completion hype', hypeSpikes));
  }
  if (rankHypeBonus !== 0) {
    hypeContributions.push(
      _contribution('benchmarkRank', 'Benchmark rank improvement hype', rankHypeBonus),
    );
  }
  hypeContributions.push(...actionResult.hypeContributions);
  hypeContributions.push(...eventContributions.hype);

  const trustContributions: Contribution[] = [];
  if (trustPenalty !== 0) {
    trustContributions.push(
      _contribution('unservedDemand', 'Trust penalty from unmet demand', -trustPenalty),
    );
  }
  if (actionResult.deprecationTrustPenalty !== 0) {
    trustContributions.push(
      _contribution(
        'deprecation',
        'Trust penalty from deprecation',
        -actionResult.deprecationTrustPenalty,
      ),
    );
  }
  if (trustRecovery !== 0) {
    trustContributions.push(
      _contribution('trustRecovery', 'Trust rebuilt by flawless serving', trustRecovery),
    );
  }
  trustContributions.push(...eventContributions.trust);

  const traces: MetricTrace[] = [
    {
      metric: 'cash',
      before: beforeCash,
      after: state.company.cash,
      contributions: [...cashContributions, ...eventContributions.cash],
    },
    {
      metric: 'hype',
      before: beforeHype,
      after: state.company.hype,
      contributions: hypeContributions,
    },
    {
      metric: 'trust',
      before: beforeTrust,
      after: state.company.trust,
      contributions: trustContributions,
    },
  ];

  traces.push({
    metric: 'valuation',
    before: beforeValuation,
    after: state.company.valuation,
    contributions: valuationContributions,
  });

  if (actionResult.ecosystemContributions.length > 0) {
    traces.push({
      metric: 'ecosystem',
      before: beforeEcosystem,
      after: state.company.ecosystem,
      contributions: actionResult.ecosystemContributions,
    });
  }

  if (actionResult.computeCapacityContributions.length > 0) {
    traces.push({
      metric: 'computeCapacity',
      before: beforeComputeCapacity,
      after: state.company.computeCapacity,
      contributions: actionResult.computeCapacityContributions,
    });
  }

  traces.push(...demandTraces);
  return traces;
}

function _createTrainingModel(state: GameState, name: string): ModelEntity {
  return {
    id: _nextModelId(state),
    name,
    status: 'training',
    stats: { capability: 0, efficiency: 50, safety: 50 },
    baseCapability: 0,
    investedPretrainCompute: 0,
    investedPosttrainCompute: 0,
    dataQuality: state.research.multipliers.dataQuality,
    algoEfficiency: state.research.multipliers.algoEfficiency,
    price: 0,
    allocatedCompute: 0,
    demandBase: 0,
    lifetime: { revenue: 0, cost: 0 },
  };
}

function _hasAvailableCompute(state: GameState): boolean {
  return _committedCompute(state) <= state.company.computeCapacity;
}

function _committedCompute(state: GameState): number {
  const servingCompute = state.models
    .filter((model) => model.status === 'serving' || model.status === 'openWeights')
    .reduce((sum, model) => sum + model.allocatedCompute, 0);
  const trainingCompute = state.trainingRuns.reduce((sum, run) => sum + run.computePerQuarter, 0);
  return servingCompute + trainingCompute + state.research.computePerQuarter;
}

function _applyEvent(
  state: GameState,
  rng: Rng,
  headlines: string[],
): {
  cash: Contribution[];
  hype: Contribution[];
  trust: Contribution[];
} {
  const contributions = { cash: [], hype: [], trust: [] } as {
    cash: Contribution[];
    hype: Contribution[];
    trust: Contribution[];
  };
  if (!state.eventsEnabled) {
    return contributions;
  }

  const card = drawEvent(rng);
  const source = `event:${card.id}`;
  headlines.push(card.headline);
  if (card.effects.cash) {
    state.company.cash += card.effects.cash;
    contributions.cash.push(_contribution(source, card.headline, card.effects.cash));
  }
  if (card.effects.hype) {
    state.company.hype += card.effects.hype;
    contributions.hype.push(_contribution(source, card.headline, card.effects.hype));
  }
  if (card.effects.trust) {
    state.company.trust += card.effects.trust;
    contributions.trust.push(_contribution(source, card.headline, card.effects.trust));
  }
  return contributions;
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

function _nextRunId(state: GameState): string {
  let counter = state.trainingRuns.length + 1;
  let id = `run-${state.quarter}-${counter}`;
  while (state.trainingRuns.some((run) => run.id === id)) {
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
    (candidate) => candidate.status === 'serving' || candidate.status === 'openWeights',
  );
}

function _benchmarkEligibleModels(state: GameState): ModelEntity[] {
  return state.models.filter(
    (candidate) =>
      candidate.status === 'serving' ||
      candidate.status === 'openWeights' ||
      candidate.status === 'ready',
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

function _trustRecovery(
  state: GameState,
  servingPenalty: number,
  deprecationPenalty: number,
  beforeTrust: number,
): number {
  if (servingPenalty !== 0 || deprecationPenalty !== 0) {
    return 0;
  }
  if (_servableModels(state).length === 0) {
    return 0;
  }
  return Math.min(TRUST_RECOVERY_NO_OUTAGE, Math.max(0, 100 - beforeTrust));
}

function _rankHypeBonus(startRank: number, endRank: number): number {
  if (endRank >= startRank) {
    return 0;
  }
  return HYPE_RANK_BONUS[endRank - 1] ?? 0;
}

function _demandBaseSnapshot(state: GameState): Map<string, number> {
  return new Map(state.models.map((model) => [model.id, model.demandBase]));
}

function _addDemandContribution(
  contributionsByModel: Map<string, Contribution[]>,
  modelId: string,
  contribution: Contribution,
): void {
  const contributions = contributionsByModel.get(modelId) ?? [];
  contributions.push(contribution);
  contributionsByModel.set(modelId, contributions);
}

function _demandServingContributions(
  model: ModelEntity,
  demandBaseBeforeServing: number,
): Contribution[] {
  const amount = model.demandBase - demandBaseBeforeServing;
  return amount === 0
    ? []
    : [_contribution(`serving:${model.id}`, `Demand update for ${model.name}`, amount)];
}

function _contribution(source: string, label: string, amount: number): Contribution {
  return { source, label, amount };
}

function _sumContributions(contributions: Contribution[]): number {
  return contributions.reduce((sum, contribution) => sum + contribution.amount, 0);
}

function _cloneState(state: GameState): GameState {
  return {
    ...state,
    company: { ...state.company },
    models: _cloneModels(state.models),
    trainingRuns: _cloneTrainingRuns(state.trainingRuns),
    research: {
      ...state.research,
      progress: { ...state.research.progress },
      unlocked: [...state.research.unlocked],
      multipliers: { ...state.research.multipliers },
    },
    rivals: state.rivals.map((rival) => ({ ...rival })),
    market: { ...state.market },
  };
}

function _cloneModels(models: ModelEntity[]): ModelEntity[] {
  return models.map((model) => ({
    ...model,
    stats: { ...model.stats },
    lifetime: { ...model.lifetime },
  }));
}

function _cloneTrainingRuns(trainingRuns: TrainingRun[]): TrainingRun[] {
  return trainingRuns.map((run) => ({ ...run }));
}

import { HYPE_DECAY, HYPE_ON_MODEL_COMPLETE, TRUST_PENALTY_UNSERVED } from './constants';
import { computeServing } from './_demand';
import { computeCapex, quarterlyOpex, servingRevenue } from './_economy';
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

  const beforeCash = state.company.cash;
  const beforeHype = state.company.hype;
  const beforeTrust = state.company.trust;

  const actionResult = _applyActions(next, actions);
  const trainingResult = _advanceTraining(next);
  const servingResult = _serveModels(next, beforeHype);

  next.company.trust = beforeTrust - servingResult.trustPenalty;
  next.company.hype = beforeHype * HYPE_DECAY + trainingResult.hypeSpikes;

  const opex = quarterlyOpex(next.company.computeCapacity);
  const cashContributions = [
    ...servingResult.revenueContributions,
    _contribution('opex', 'Quarterly operating expenses', -opex),
  ];
  if (actionResult.capex > 0) {
    cashContributions.push(_contribution('capex', 'Compute capacity purchase', -actionResult.capex));
  }
  next.company.cash = beforeCash + _sumContributions(cashContributions);

  const traces = _buildTraces(
    beforeCash,
    beforeHype,
    beforeTrust,
    next,
    cashContributions,
    trainingResult.hypeSpikes,
    servingResult.trustPenalty,
    servingResult.demandTraces,
  );

  const report: QuarterReport = {
    quarter: state.quarter,
    traces,
    headlines: trainingResult.headlines,
    warnings: actionResult.warnings,
  };

  next.quarter += 1;
  return { state: next, report };
}

function _applyActions(state: GameState, actions: PlayerAction[]): ActionResult {
  const warnings: string[] = [];
  let capex = 0;

  for (const action of actions) {
    switch (action.type) {
      case 'buyCompute':
        state.company.computeCapacity += action.units;
        capex += computeCapex(action.units);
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
      case 'startPosttrain':
        if (!_findModel(state, action.modelId)) {
          warnings.push(`startPosttrain rejected: unknown model ${action.modelId}`);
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
        state.research.focusNodeId = action.nodeId;
        break;
      case 'deprecate':
        warnings.push('not yet implemented');
        break;
      case 'releaseOpenWeights':
        warnings.push('not yet implemented');
        break;
    }
  }

  return { warnings, capex };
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
    } else {
      model.stats.capability = posttrainCapability(
        model.baseCapability,
        state.research.multipliers.postTrainHeadroom,
        model.investedPosttrainCompute + advanced.investedCompute,
      );
      model.investedPosttrainCompute += advanced.investedCompute;
      headlines.push(`${model.name} completed post-training`);
    }
  }

  state.trainingRuns = remainingRuns;
  return { hypeSpikes, headlines };
}

function _serveModels(state: GameState, hypeBeforeDecay: number): ServingResult {
  const revenueContributions: Contribution[] = [];
  const demandTraces: MetricTrace[] = [];
  let weightedUnserved = 0;
  let totalDemand = 0;

  for (const model of state.models.filter((candidate) => candidate.status === 'serving')) {
    const beforeDemandBase = model.demandBase;
    const outcome = computeServing(
      model,
      hypeBeforeDecay,
      state.research.multipliers.inferenceThroughput,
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
      contributions:
        model.demandBase === beforeDemandBase
          ? []
          : [
              _contribution(
                `serving:${model.id}`,
                `Demand update for ${model.name}`,
                model.demandBase - beforeDemandBase,
              ),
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
  trustPenalty: number,
  demandTraces: MetricTrace[],
): MetricTrace[] {
  const hypeContributions: Contribution[] = [];
  const hypeDecay = beforeHype * HYPE_DECAY - beforeHype;
  if (hypeDecay !== 0) {
    hypeContributions.push(_contribution('hypeDecay', 'Quarterly hype decay', hypeDecay));
  }
  if (hypeSpikes !== 0) {
    hypeContributions.push(_contribution('modelComplete', 'Model completion hype', hypeSpikes));
  }

  const trustContributions =
    trustPenalty === 0
      ? []
      : [_contribution('unservedDemand', 'Trust penalty from unmet demand', -trustPenalty)];

  return [
    {
      metric: 'cash',
      before: beforeCash,
      after: state.company.cash,
      contributions: cashContributions,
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
    ...demandTraces,
  ];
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
    .filter((model) => model.status === 'serving')
    .reduce((sum, model) => sum + model.allocatedCompute, 0);
  const trainingCompute = state.trainingRuns.reduce((sum, run) => sum + run.computePerQuarter, 0);
  return servingCompute + trainingCompute;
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

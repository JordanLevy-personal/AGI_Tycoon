import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  __resetFeatureFlags,
  __setDistillationEnabled,
} from '../../src/engine/featureFlags';
import {
  applyActions,
  applyRivalActions,
} from '../../src/engine/simulation';
import type {
  GameState,
  ModelEntity,
  PlayerAction,
  ResearchState,
  Rival,
  TrainingRun,
} from '../../src/engine/types';
import {
  makeCompany,
  makeModel,
  makeRival,
  makeState,
} from './fixtures';

const LEGACY_RESOURCE_PARITY_ACTION_TYPES = [
  'startPretrain',
  'startPosttrain',
  'setTrainingReservation',
  'setTrainingAutoReserve',
  'deploy',
  'setPrice',
  'deprecate',
  'releaseOpenWeights',
  'buyGpus',
  'setRentedGpus',
  'setResearchFocus',
  'setResearchQueue',
  'acquireDataSource',
  'setResearchBudget',
  'distill',
  'acceptFunding',
] satisfies PlayerAction['type'][];

type ParityOwner =
  | 'rival-action-parity'
  | 'model-laboratory-integration'
  | 'v05-posttrain-identity'
  | 'auto-rent'
  | 'v06-acquired-data-corpus'
  | 'v06-commercial-price-authority'
  | 'v06-user-data-actions'
  | 'v07-canonical-actions'
  | 'v07-incumbent-finance-integration';

type V07ActionType =
  | 'startResearchProgram'
  | 'setResearchProgramBudgets'
  | 'setResearchTalentAllocation'
  | 'setResearchProgramActive'
  | 'hireAggregateTalent'
  | 'startFundingRound'
  | 'requestIncumbentCapitalBudget';

const ACTION_PARITY_OWNERS = {
  startPretrain: 'model-laboratory-integration',
  startPosttrain: 'v05-posttrain-identity',
  setTrainingReservation: 'rival-action-parity',
  setTrainingAutoReserve: 'rival-action-parity',
  setTrainingAllocation: 'model-laboratory-integration',
  deploy: 'rival-action-parity',
  setPrice: 'v06-commercial-price-authority',
  deprecate: 'rival-action-parity',
  releaseOpenWeights: 'rival-action-parity',
  buyGpus: 'rival-action-parity',
  setRentedGpus: 'rival-action-parity',
  setAutoRent: 'auto-rent',
  setResearchFocus: 'rival-action-parity',
  setResearchQueue: 'rival-action-parity',
  acquireDataSource: 'v06-acquired-data-corpus',
  publishSubscriptionOffer: 'v06-user-data-actions',
  repriceSubscriptionOffer: 'v06-user-data-actions',
  setDataPolicy: 'v06-user-data-actions',
  startSyntheticDataProgram: 'v06-user-data-actions',
  adjustSyntheticDataProgram: 'v06-user-data-actions',
  stopSyntheticDataProgram: 'v06-user-data-actions',
  setCorpusSelection: 'v06-user-data-actions',
  setResearchBudget: 'rival-action-parity',
  distill: 'rival-action-parity',
  acceptFunding: 'rival-action-parity',
  startResearchProgram: 'v07-canonical-actions',
  setResearchProgramBudgets: 'v07-canonical-actions',
  setResearchTalentAllocation: 'v07-canonical-actions',
  setResearchProgramActive: 'v07-canonical-actions',
  hireAggregateTalent: 'v07-canonical-actions',
  startFundingRound: 'v07-canonical-actions',
  requestIncumbentCapitalBudget: 'v07-incumbent-finance-integration',
} as const satisfies Record<PlayerAction['type'] | V07ActionType, ParityOwner>;

function declaredPlayerActionTypes(): string[] {
  const source = readFileSync(
    new URL('../../src/engine/types.ts', import.meta.url),
    'utf8',
  );
  const declaration = source.match(
    /export type PlayerAction =([\s\S]*?)export interface ActorActionOutcome/,
  )?.[1];
  if (!declaration) throw new Error('Could not read the PlayerAction union.');
  return [
    ...new Set(
      [...declaration.matchAll(/type:\s*'([^']+)'/g)].map(
        (match) => match[1],
      ),
    ),
  ].sort();
}

const OFFER = {
  amount: 6_000_000,
  equityFraction: 0.15,
  valuation: 40_000_000,
  downRound: false,
};

function copyModels(models: ModelEntity[]): ModelEntity[] {
  return models.map((model) => ({
    ...model,
    stats: { ...model.stats },
    demandMix: { ...model.demandMix },
    demandRamp: model.demandRamp ? { ...model.demandRamp } : undefined,
    segmentBias: model.segmentBias ? { ...model.segmentBias } : undefined,
    lifetime: { ...model.lifetime },
  }));
}

function copyResearch(research: ResearchState): ResearchState {
  return {
    ...research,
    queue: [...research.queue],
    progress: { ...research.progress },
    unlocked: [...research.unlocked],
    multipliers: { ...research.multipliers },
  };
}

function playerShellFor(state: GameState, rival: Rival): GameState {
  return makeState({
    quarter: state.quarter,
    dayOfQuarter: state.dayOfQuarter,
    seed: state.seed,
    company: { ...rival.company },
    models: copyModels(rival.models),
    trainingRuns: rival.trainingRuns.map((run) => ({ ...run })),
    research: copyResearch(rival.research),
    rivals: [],
    market: { ...state.market },
    // Cycle 3: one shared shelf. The player shell starts from the same market
    // the rival's shell will draw, so parity is measured against one market.
    gpuMarket: { ...state.gpuMarket },
    pendingGpuDeliveries: rival.pendingGpuDeliveries.map((delivery) => ({
      ...delivery,
    })),
    dataSources: [...rival.dataSources],
    pendingOffer: rival.pendingOffer ? { ...rival.pendingOffer } : undefined,
    lastRoundValuation: rival.lastRoundValuation,
  });
}

/** Fields owned by either the top-level player lab or an embedded rival lab.
 * Equality here pins one economic/action implementation without coupling the
 * test to rival policy scheduling or compatibility leaderboard projections. */
function playerLab(state: GameState) {
  return {
    company: state.company,
    models: state.models,
    trainingRuns: state.trainingRuns,
    research: state.research,
    pendingGpuDeliveries: state.pendingGpuDeliveries,
    dataSources: state.dataSources,
    pendingOffer: state.pendingOffer,
    lastRoundValuation: state.lastRoundValuation,
  };
}

function rivalLab(rival: Rival) {
  return {
    company: rival.company,
    models: rival.models,
    trainingRuns: rival.trainingRuns,
    research: rival.research,
    pendingGpuDeliveries: rival.pendingGpuDeliveries,
    dataSources: rival.dataSources,
    pendingOffer: rival.pendingOffer,
    lastRoundValuation: rival.lastRoundValuation,
  };
}

describe('Cycle 2: autonomous rival action parity', () => {
  // `distill` is part of this legacy-resource subset.
  // It is parked in this build (constants.ts DISTILLATION_ENABLED), so the flag
  // goes on here — the point of this suite is one executor, not which mechanics
  // happen to be reachable. Parity while it is OFF is pinned separately, in
  // distillation-disabled.spec.ts: both labs are refused with the same reason.
  beforeEach(() => __setDistillationEnabled(true));
  afterEach(() => __resetFeatureFlags());

  it('assigns every declared canonical action type to a focused parity owner', () => {
    expect(Object.keys(ACTION_PARITY_OWNERS).sort()).toEqual(
      declaredPlayerActionTypes(),
    );
  });

  it('executes the legacy-resource action subset for a rival with player-identical effects and actor-aware outcomes', () => {
    const models = [
      makeModel({
        id: 'serving-main',
        name: 'Parity-1',
        status: 'serving',
        price: 14,
        demandBase: 20_000,
      }),
      makeModel({
        id: 'ready-deploy',
        name: 'Parity-2',
        status: 'ready',
        price: 0,
        demandBase: 0,
        stats: {
          capability: 61,
          knowledge: 66,
          alignment: 56,
          efficiency: 50,
          safety: 55,
        },
      }),
      makeModel({
        id: 'posttrain-target',
        name: 'Parity-Tune',
        status: 'serving',
        demandBase: 8_000,
      }),
      makeModel({
        id: 'distill-source',
        name: 'Parity-Teacher',
        status: 'serving',
        investedPretrainCompute: 1_000,
        demandBase: 8_000,
      }),
      makeModel({
        id: 'deprecate-me',
        name: 'Parity-Legacy',
        status: 'serving',
        demandBase: 5_000,
      }),
      makeModel({
        id: 'open-me',
        name: 'Parity-Open',
        status: 'serving',
        demandBase: 5_000,
      }),
      makeModel({
        id: 'training-model',
        name: 'Parity-WIP',
        status: 'training',
        price: 0,
        demandBase: 0,
      }),
    ];
    const existingRun: TrainingRun = {
      id: 'existing-run',
      kind: 'pretrain',
      modelId: 'training-model',
      reservedGpus: 5,
      autoReserve: false,
      targetGpuDays: 500,
      investedGpuDays: 100,
    };
    const research: ResearchState = {
      focusNodeId: undefined,
      queue: [],
      budgetPerQuarter: 0,
      progress: {},
      unlocked: ['distillation'],
      multipliers: {
        algoEfficiency: 1,
        inferenceThroughput: 1,
        dataQuality: 1,
        postTrainHeadroom: 0.25,
      },
    };
    const rival = makeRival({
      id: 'parity-rival',
      modelName: 'Parity-1',
      capability: 50,
      price: 14,
      company: makeCompany({
        cash: 50_000_000,
        gpus: 100,
        rentedGpus: 0,
        ownershipFraction: 1,
      }),
      models,
      trainingRuns: [existingRun],
      research,
      pendingOffer: OFFER,
      lastRoundValuation: 35_000_000,
    });
    const state = makeState({
      rivals: [rival],
    });
    const playerState = playerShellFor(state, rival);
    const actions = [
      { type: 'buyGpus', count: 7 },
      { type: 'setRentedGpus', count: 20 },
      { type: 'setPrice', modelId: 'serving-main', price: 11 },
      { type: 'setResearchBudget', dollarsPerQuarter: 360_000 },
      { type: 'setResearchFocus', nodeId: 'quantization' },
      {
        type: 'setResearchQueue',
        nodeIds: ['scalingRecipes', 'syntheticData'],
      },
      { type: 'acquireDataSource', sourceId: 'refinedCrawl' },
      {
        type: 'startPretrain',
        name: 'Parity-3',
        targetGpuDays: 900,
        reservedGpus: 10,
      },
      {
        type: 'startPosttrain',
        modelId: 'posttrain-target',
        targetGpuDays: 120,
        reservedGpus: 8,
      },
      {
        type: 'setTrainingReservation',
        runId: 'existing-run',
        reservedGpus: 12,
      },
      {
        type: 'setTrainingAutoReserve',
        runId: 'existing-run',
        autoReserve: true,
      },
      {
        type: 'distill',
        sourceModelId: 'distill-source',
        name: 'Parity-Student',
        reservedGpus: 6,
      },
      { type: 'deploy', modelId: 'ready-deploy', price: 19 },
      { type: 'deprecate', modelId: 'deprecate-me' },
      { type: 'releaseOpenWeights', modelId: 'open-me' },
      { type: 'acceptFunding' },
    ] satisfies PlayerAction[];

    expect(new Set(actions.map((action) => action.type))).toEqual(
      new Set(LEGACY_RESOURCE_PARITY_ACTION_TYPES),
    );

    // Desired minimal production seam:
    // applyRivalActions(state, rivalId, actions) clones `state`, adapts that
    // embedded rival to the existing private lab shell, invokes the exact same
    // canonical executor as applyActions, syncs resources/projections back,
    // and returns { state, warnings, actorActions } without advancing a day.
    const rivalResult = applyRivalActions(state, rival.id, actions);
    const playerResult = applyActions(playerState, actions);
    const updatedRival = rivalResult.state.rivals.find(
      (candidate) => candidate.id === rival.id,
    );

    expect(updatedRival).toBeDefined();
    expect(rivalResult.actorActions).toHaveLength(
      LEGACY_RESOURCE_PARITY_ACTION_TYPES.length,
    );
    expect(rivalResult.actorActions.map((entry) => entry.action.type)).toEqual(
      actions.map((action) => action.type),
    );
    for (const entry of rivalResult.actorActions) {
      expect(entry.actorId).toBe(rival.id);
      expect(entry.origin).toBe('rival');
      expect(entry.outcome).toBe('accepted');
      expect(entry.reason).toBeUndefined();
    }
    expect(rivalResult.warnings).toEqual(playerResult.warnings);
    expect(rivalLab(updatedRival!)).toEqual(playerLab(playerResult.state));
    // The shared compute market ends in the same place whoever placed the
    // order — that is what "one executor, one market" has to mean. Compute
    // market v2 retune: the producer's queue now *names* its buyer, so the one
    // thing that legitimately differs is the buyer's id. Everything else about
    // the market — the queue's shape, its prices, its ETAs — must match.
    const anonymised = (state: GameState) => ({
      ...state.gpuMarket,
      producer: {
        ...state.gpuMarket.producer,
        queue: state.gpuMarket.producer.queue.map(({ buyerId, ...rest }) => {
          void buyerId;
          return rest;
        }),
      },
    });
    expect(anonymised(rivalResult.state)).toEqual(anonymised(playerResult.state));
    expect(
      rivalResult.state.gpuMarket.producer.queue.map((order) => order.buyerId),
    ).toEqual([rival.id]);
    expect(
      playerResult.state.gpuMarket.producer.queue.map((order) => order.buyerId),
    ).toEqual(['player']);

    // Compatibility projections must be synchronized from the accepted
    // canonical deploy; rivals cannot gain leaderboard stats out-of-band.
    expect(updatedRival).toMatchObject({
      modelName: 'Parity-2',
      modelVersion: rival.modelVersion + 1,
      capability: 61,
      price: 19,
      lastReleaseQuarter: state.quarter,
    });

    const invalid: PlayerAction = {
      type: 'setPrice',
      modelId: 'not-a-real-model',
      price: 1,
    };
    const rivalRejected = applyRivalActions(
      rivalResult.state,
      rival.id,
      [invalid],
    );
    const playerRejected = applyActions(playerResult.state, [invalid]);
    const rejection = rivalRejected.actorActions[0];
    const rivalAfterRejection = rivalRejected.state.rivals.find(
      (candidate) => candidate.id === rival.id,
    );

    expect(rejection).toMatchObject({
      actorId: rival.id,
      origin: 'rival',
      action: invalid,
      outcome: 'rejected',
    });
    expect(rejection.reason).toMatch(/not-a-real-model/);
    expect(rejection.warnings).toEqual(playerRejected.actorActions[0].warnings);
    expect(rivalLab(rivalAfterRejection!)).toEqual(
      playerLab(playerRejected.state),
    );
  });
});

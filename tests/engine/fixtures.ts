import {
  BASE_POST_TRAIN_HEADROOM,
  BENCHMARK_CEILING_START,
  GPU_MARKET_SUPPLY_BASE,
  GPU_PRICE,
  REFERENCE_PARAMS_B,
  REFERENCE_PRICE,
  TAM_START,
} from '../../src/engine/constants';
import type { Company, GameState, ModelEntity, Rival } from '../../src/engine/types';

// Deliberately "quiet" fixture: capability 50 (zero organic growth), hype 0
// (no demand bonus), trust 50 (neutral growth), price at reference
// (elasticity factor 1), no training reservations (all 100 GPUs auto-serve,
// heavily oversupplied). Every force is neutral so each test can excite
// exactly one.

export function makeModel(overrides: Partial<ModelEntity> = {}): ModelEntity {
  return {
    id: 'm1',
    name: 'Nova-1',
    status: 'serving',
    // Balanced K/A keeps every segment score at exactly 50: appeal 1,
    // price factors 1 — the quiet fixture stays numerically quiet.
    stats: { capability: 50, knowledge: 50, alignment: 50, efficiency: 50, safety: 50 },
    paramsB: REFERENCE_PARAMS_B,
    baseCapability: 50,
    investedPretrainCompute: 316, // GPU-days ~ 10^(50/20)
    investedPosttrainCompute: 0,
    dataQuality: 1,
    algoEfficiency: 1,
    price: REFERENCE_PRICE,
    demandBase: 50_000,
    demandMix: { developers: 0.3, enterprise: 0.3, massMarket: 0.4 },
    releasedQuarter: 0,
    lifetime: { revenue: 0, cost: 0 },
    ...overrides,
  };
}

export function makeCompany(overrides: Partial<Company> = {}): Company {
  return {
    cash: 25_000_000,
    gpus: 100,
    rentedGpus: 0,
    hype: 0,
    trust: 50,
    ownershipFraction: 1,
    valuation: 25_000_000,
    ecosystem: 0,
    sentiment: 50,
    momentum: 0,
    ...overrides,
  };
}

export function makeState(overrides: Partial<GameState> = {}): GameState {
  return {
    quarter: 1,
    dayOfQuarter: 1,
    seed: 42,
    company: makeCompany(),
    models: [makeModel()],
    trainingRuns: [],
    research: {
      focusNodeId: undefined,
      queue: [],
      budgetPerQuarter: 0,
      progress: {},
      unlocked: [],
      multipliers: {
        algoEfficiency: 1,
        inferenceThroughput: 1,
        dataQuality: 1,
        postTrainHeadroom: BASE_POST_TRAIN_HEADROOM,
      },
    },
    rivals: [],
    // tamGrowthPerQuarter 0 keeps the fixture quiet: no adoption tailwind,
    // so every steady-state boundary number stays exact.
    market: {
      benchmarkCeiling: BENCHMARK_CEILING_START,
      benchmarkGeneration: 1,
      tamTokens: TAM_START,
      tamGrowthPerQuarter: 0,
    },
    gpuMarket: { pricePerGpu: GPU_PRICE, availableThisQuarter: GPU_MARKET_SUPPLY_BASE },
    pendingGpuDeliveries: [],
    dataSources: [],
    eventsEnabled: false,
    accrual: { startValues: {}, contributions: {}, headlines: [], warnings: [] },
    ...overrides,
  };
}

export function makeRival(overrides: Partial<Rival> = {}): Rival {
  return {
    id: 'r1',
    name: 'FrontierMax',
    strategy: 'frontier',
    modelName: 'FM-1',
    modelVersion: 1,
    capability: 55,
    price: 25,
    hype: 50,
    momentum: 0,
    lastReleaseQuarter: 0,
    ...overrides,
  };
}

import {
  BASE_POST_TRAIN_HEADROOM,
  BENCHMARK_CEILING_START,
  REFERENCE_PARAMS_B,
  REFERENCE_PRICE,
  SCALING_K,
  TAM_START,
} from '../../src/engine/constants';
import { initialHyperscalers } from '../../src/engine/_hyperscalers';
import { initialGpuMarket } from '../../src/engine/_market';
import {
  DEFAULT_DIFFICULTY_ID,
  LEGACY_V05_RULESET_ID,
} from '../../src/engine/core/rules';
import type {
  Company,
  GameState,
  GpuDelivery,
  ModelEntity,
  ResearchState,
  Rival,
  RivalStrategy,
  TrainingRun,
} from '../../src/engine/types';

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
    rentals: {},
    autoRentedGpus: 0,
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
  // Cold pools, for the same reason tamGrowthPerQuarter is 0 below: a fixture
  // exists so a boundary number can be exact. A real game opens with the pools
  // mid-build-out and an order book they were already standing in (see
  // `createInitialState` and compute-scarcity.spec.ts); a unit test about one
  // player order does not want three hyperscaler orders in front of it.
  const hyperscalers = initialHyperscalers().map((host) => ({
    ...host,
    trailingUtilization: 0,
  }));
  return {
    // Most engine unit tests pin the pre-cohort token-demand law. Keep this
    // deliberately quiet fixture on the last tagged ruleset; v0.6 cohort
    // behavior has its own live-state integration fixtures.
    rulesetId: LEGACY_V05_RULESET_ID,
    difficultyId: DEFAULT_DIFFICULTY_ID,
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
    hyperscalers,
    gpuMarket: initialGpuMarket(hyperscalers),
    pendingGpuDeliveries: [],
    dataSources: [],
    userMarket: {
      segmentPopulations: [],
      cohorts: [],
      nextCohortSequence: 1,
      maximumCohorts: 256,
    },
    dataEconomy: { actors: [] },
    eventsEnabled: false,
    accrual: { startValues: {}, contributions: {}, headlines: [], warnings: [] },
    ...overrides,
  };
}

export interface RivalDecisionFixture {
  policyId: string;
  cadenceDays: number;
  nextDecisionDay: number;
  modelCounter: number;
  activeProgram: RivalStrategy;
  marketMemory: [];
  lastRationale?: string;
}

/** Cycle 1 rival fixture: the compatibility summary remains at the top level,
 * while canonical PlayerAction commands execute against the rival's real
 * company, model portfolio, training queue, research, and compute resources. */
export type AutonomousRivalFixture = Rival & {
  company: Company;
  models: ModelEntity[];
  trainingRuns: TrainingRun[];
  research: ResearchState;
  pendingGpuDeliveries: GpuDelivery[];
  dataSources: string[];
  decision: RivalDecisionFixture;
};

type LegacyRivalScalars = Pick<
  Rival,
  | 'id'
  | 'name'
  | 'strategy'
  | 'modelName'
  | 'modelVersion'
  | 'capability'
  | 'price'
  | 'hype'
  | 'momentum'
  | 'lastReleaseQuarter'
>;

const RIVAL_NAMES: Record<RivalStrategy, { lab: string; model: string }> = {
  frontier: { lab: 'FrontierMax', model: 'FM-1' },
  cheap: { lab: 'CheapMind', model: 'CM-1' },
  open: { lab: 'OpenForge', model: 'OF-1' },
  enterprise: { lab: 'EnterpriseAI', model: 'EA-1' },
};

const RIVAL_DECISIONS: Record<RivalStrategy, { cadenceDays: number; nextDecisionDay: number }> = {
  frontier: { cadenceDays: 7, nextDecisionDay: 1 },
  cheap: { cadenceDays: 5, nextDecisionDay: 3 },
  open: { cadenceDays: 11, nextDecisionDay: 6 },
  enterprise: { cadenceDays: 9, nextDecisionDay: 8 },
};

export function makeRival(
  overrides: Partial<AutonomousRivalFixture> = {},
): AutonomousRivalFixture {
  const strategy = overrides.strategy ?? 'frontier';
  const id = overrides.id ?? 'r1';
  const name = overrides.name ?? RIVAL_NAMES[strategy].lab;
  const modelName = overrides.modelName ?? RIVAL_NAMES[strategy].model;
  const modelVersion = overrides.modelVersion ?? 1;
  const capability = overrides.capability ?? 55;
  const price = overrides.price ?? 25;
  const hype = overrides.hype ?? 50;
  const momentum = overrides.momentum ?? 0;
  const modelId = `${id}-model-${modelVersion}`;

  return {
    id,
    name,
    strategy,
    modelName,
    modelVersion,
    capability,
    price,
    hype,
    momentum,
    lastReleaseQuarter: overrides.lastReleaseQuarter ?? 0,
    company:
      overrides.company ??
      makeCompany({
        cash: 40_000_000,
        gpus: 120,
        hype,
        momentum,
      }),
    models:
      overrides.models ??
      [
        makeModel({
          id: modelId,
          name: modelName,
          status: 'serving',
          stats: {
            capability,
            knowledge: capability * 1.1,
            alignment: capability * 0.9,
            efficiency: 50,
            safety: 55,
          },
          baseCapability: capability,
          investedPretrainCompute: 10 ** (capability / SCALING_K),
          price,
          demandBase: 0,
          releasedQuarter: 0,
        }),
      ],
    trainingRuns: overrides.trainingRuns ?? [],
    research:
      overrides.research ?? {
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
    pendingGpuDeliveries: overrides.pendingGpuDeliveries ?? [],
    dataSources: overrides.dataSources ?? [],
    pendingOffer: overrides.pendingOffer
      ? { ...overrides.pendingOffer }
      : undefined,
    lastRoundValuation: overrides.lastRoundValuation,
    solvency:
      overrides.solvency ?? { status: 'active', distressedRaises: 0 },
    finance:
      overrides.finance ?? {
        current: {
          quarter: 1,
          complete: true,
          revenue: 0,
          opex: 0,
          research: 0,
          rent: 0,
          dataLicenses: 0,
        },
      },
    // Operating-response tests supply settled causal evidence through this
    // field. The fixture must not silently discard a valid Rival override.
    lastDayStats: overrides.lastDayStats,
    decision:
      overrides.decision ?? {
        policyId: `${strategy}-policy-v1`,
        cadenceDays: RIVAL_DECISIONS[strategy].cadenceDays,
        nextDecisionDay: RIVAL_DECISIONS[strategy].nextDecisionDay,
        modelCounter: modelVersion,
        activeProgram: strategy,
        marketMemory: [],
      },
  };
}

/** Pre-Cycle-1 save shape. `runDay` must normalize this once at the engine
 * boundary so old saves acquire autonomous resources without free stat bumps. */
export function makeLegacyRival(
  overrides: Partial<LegacyRivalScalars> = {},
): Rival {
  return {
    id: 'legacy-rival',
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
  } as Rival;
}

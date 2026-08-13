import {
  BASE_POST_TRAIN_HEADROOM,
  BENCHMARK_CEILING_START,
  DAYS_PER_QUARTER,
  REFERENCE_PARAMS_B,
  REFERENCE_PRICE,
  RIVAL_ALIGNMENT_RATIO,
  RIVAL_KNOWLEDGE_RATIO,
  SCALING_K,
  TAM_GROWTH_PER_QUARTER,
  TAM_START,
} from './constants';
import {
  CURRENT_RULESET_ID,
  DEFAULT_DIFFICULTY_ID,
  resolveRuleset,
  type ComputeRules,
  type DifficultyId,
  type Ruleset,
  type RulesetId,
} from './core/rules';
import { modelSegmentProductQuality } from './_demand';
import { emptyQuarterFinanceLedger } from './_funding';
import {
  hyperscalerExpansionOrder,
  hyperscalerQuote,
  hyperscalerUtilization,
  initialHyperscalers,
} from './_hyperscalers';
import { initialGpuMarket } from './_market';
import { createIncumbentFinanceState } from './company/IncumbentFinanceSystem.js';
import { initializeUserEconomy } from './users/UserEconomySystem.js';
import {
  gpuSpotPriceTarget,
  initialGpuProducer,
  placeGpuOrder,
  producerBacklogQuarters,
  quotedEtaDays,
} from './_producer';
import type {
  Company,
  GameState,
  GpuMarketState,
  Hyperscaler,
  ModelEntity,
  ResearchState,
  Rival,
  RivalStrategy,
} from './types';

interface RivalSetup {
  name: string;
  modelPrefix: string;
  capability: number;
  price: number;
  hype: number;
  trust: number;
  cash: number;
  gpus: number;
  cadenceDays: number;
  firstDecisionDay: number;
}

const RIVAL_SETUPS: Record<RivalStrategy, RivalSetup> = {
  frontier: {
    name: 'FrontierMax',
    modelPrefix: 'FM',
    capability: 45,
    price: 25,
    hype: 60,
    trust: 55,
    cash: 80_000_000,
    gpus: 220,
    cadenceDays: 7,
    firstDecisionDay: 1,
  },
  cheap: {
    name: 'CheapMind',
    modelPrefix: 'CM',
    capability: 28,
    price: 4,
    hype: 30,
    trust: 55,
    cash: 45_000_000,
    gpus: 110,
    cadenceDays: 5,
    firstDecisionDay: 3,
  },
  open: {
    name: 'OpenForge',
    modelPrefix: 'OF',
    capability: 35,
    price: 8,
    hype: 45,
    trust: 55,
    cash: 55_000_000,
    gpus: 140,
    cadenceDays: 11,
    firstDecisionDay: 6,
  },
  enterprise: {
    name: 'EnterpriseAI',
    modelPrefix: 'EA',
    capability: 38,
    price: 18,
    hype: 35,
    // An incumbent reputation makes licensed provenance an immediately
    // meaningful commercial threshold rather than decorative AI spending.
    trust: 68,
    cash: 70_000_000,
    gpus: 160,
    cadenceDays: 9,
    firstDecisionDay: 8,
  },
};

function blankResearch(
  mode: Ruleset['research']['mode'] = 'legacy-nodes',
): ResearchState {
  return {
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
    ...(mode === 'funded-programs'
      ? {
          portfolio: {
            programs: [],
            effectFacts: [],
            nextProgramSequence: 1,
          },
        }
      : {}),
  };
}

function freshActorCompanyResources(
  rules: Pick<Ruleset, 'finance' | 'talent'>,
  actorKind: 'startup' | 'public-incumbent' = 'startup',
): Pick<Company, 'talent' | 'capital' | 'incumbentFinance'> {
  return {
    ...(rules.talent.mode === 'aggregate'
      ? {
          talent: {
            providerId: 'aggregate-v1' as const,
            domains: rules.talent.openingDomains.map((domain) => ({
              ...domain,
            })),
            pendingHires: [],
            nextHireSequence: 1,
          },
        }
      : {}),
    ...(rules.finance.mode === 'startup-rounds' && actorKind === 'startup'
      ? {
          capital: {
            stage: 'founder' as const,
            capTable: {
              securityClasses: [{ id: 'common', kind: 'common' as const }],
              holdings: [
                {
                  holderId: 'founder',
                  securityClassId: 'common',
                  shares: 10_000_000,
                },
              ],
            },
            governance: {
              founderSeats: 1,
              investorSeats: 0,
              independentSeats: 0,
              protectedDecisions: [],
            },
            rounds: [],
            acceptedAgreements: [],
            nextRoundSequence: 1,
          },
        }
      : {}),
    ...(rules.finance.mode === 'startup-rounds' && actorKind === 'public-incumbent'
      ? {
          incumbentFinance: createIncumbentFinanceState({
            rules: (() => {
              if (!rules.finance.publicIncumbent) {
                throw new Error(
                  'Startup-round rules require public-incumbent finance rules.',
                );
              }
              return rules.finance.publicIncumbent;
            })(),
          }),
        }
      : {}),
  };
}

function rivalCompany(
  setup: RivalSetup,
  resourceRules?: Pick<Ruleset, 'finance' | 'talent'>,
  overrides: Partial<Company> = {},
  actorKind: 'startup' | 'public-incumbent' = 'startup',
): Company {
  return {
    cash: setup.cash,
    gpus: setup.gpus,
    rentedGpus: 0,
    rentals: {},
    autoRentedGpus: 0,
    hype: setup.hype,
    trust: setup.trust,
    ownershipFraction: 1,
    valuation: setup.cash,
    ecosystem: 0,
    sentiment: 50,
    momentum: 0,
    ...(resourceRules
      ? freshActorCompanyResources(
          resourceRules,
          actorKind,
        )
      : {}),
    ...overrides,
  };
}

function rivalModel(
  rivalId: string,
  modelName: string,
  modelVersion: number,
  capability: number,
  price: number,
): ModelEntity {
  return {
    id: `${rivalId}-model-${modelVersion}`,
    name: modelName,
    status: 'serving',
    stats: {
      capability,
      knowledge: capability * RIVAL_KNOWLEDGE_RATIO,
      alignment: capability * RIVAL_ALIGNMENT_RATIO,
      efficiency: 50,
      safety: 55,
    },
    paramsB: REFERENCE_PARAMS_B,
    baseCapability: capability,
    investedPretrainCompute: 10 ** (capability / SCALING_K),
    investedPosttrainCompute: 0,
    dataQuality: 1,
    algoEfficiency: 1,
    price,
    demandBase: 0,
    demandMix: { developers: 0.3, enterprise: 0.3, massMarket: 0.4 },
    releasedQuarter: 0,
    // Day 0: already on sale when the run opened, which is a fact worth
    // stating in the catalogue rather than a gap for the reader to interpret.
    releasedDay: 0,
    launchPrice: price,
    lifetime: { revenue: 0, cost: 0 },
  };
}

function createRival(
  id: string,
  strategy: RivalStrategy,
  rules: Pick<Ruleset, 'finance' | 'research' | 'rivals' | 'talent'>,
): Rival {
  const setup = RIVAL_SETUPS[strategy];
  const modelVersion = 1;
  const modelName = `${setup.modelPrefix}-${modelVersion}`;
  return {
    id,
    name: setup.name,
    strategy,
    modelName,
    modelVersion,
    capability: setup.capability,
    price: setup.price,
    hype: setup.hype,
    momentum: 0,
    lastReleaseQuarter: 0,
    company: rivalCompany(
      setup,
      rules,
      {},
      strategy === 'enterprise' ? 'public-incumbent' : 'startup',
    ),
    models: [rivalModel(id, modelName, modelVersion, setup.capability, setup.price)],
    trainingRuns: [],
    nextTrainingRunSequence: 1,
    research: blankResearch(rules.research.mode),
    pendingGpuDeliveries: [],
    dataSources: [],
    finance: {
      current: emptyQuarterFinanceLedger(1),
    },
    solvency: { status: 'active', distressedRaises: 0 },
    decision: {
      policyId: `${strategy}-policy-v2`,
      cadenceDays: Math.max(
        1,
        Math.round(
          setup.cadenceDays * rules.rivals.decisionCadenceMultiplier,
        ),
      ),
      nextDecisionDay: setup.firstDecisionDay,
      modelCounter: modelVersion,
      activeProgram: strategy,
      marketMemory: [],
    },
  };
}

/** Upgrade the pre-agency scalar rival shape at the pure engine boundary.
 * Published values are preserved exactly; migration never grants progress. */
export function normalizeRival(
  rival: Rival,
  quarter = 1,
  dayOfQuarter = 1,
): Rival {
  const setup = RIVAL_SETUPS[rival.strategy];
  const company = rival.company
    ? {
        ...rival.company,
        rentedGpus: rival.company.rentedGpus ?? 0,
        rentals: rival.company.rentals ? { ...rival.company.rentals } : undefined,
        autoRent: rival.company.autoRent ? { ...rival.company.autoRent } : undefined,
        hype: rival.company.hype ?? rival.hype,
        momentum: rival.company.momentum ?? rival.momentum,
        ecosystem: rival.company.ecosystem ?? 0,
        sentiment: rival.company.sentiment ?? 50,
        ...(rival.company.talent
          ? { talent: structuredClone(rival.company.talent) }
          : {}),
        ...(rival.company.capital
          ? { capital: structuredClone(rival.company.capital) }
          : {}),
        ...(rival.company.incumbentFinance
          ? {
              incumbentFinance: structuredClone(
                rival.company.incumbentFinance,
              ),
            }
          : {}),
      }
    : rivalCompany(setup, undefined, {
        hype: rival.hype,
        momentum: rival.momentum,
      });
  const models =
    rival.models?.length > 0
      ? rival.models.map((model) => ({
          ...model,
          stats: { ...model.stats },
          demandMix: { ...model.demandMix },
          demandRamp: model.demandRamp ? { ...model.demandRamp } : undefined,
          segmentBias: model.segmentBias ? { ...model.segmentBias } : undefined,
          identity: model.identity ? structuredClone(model.identity) : undefined,
          demandExplanation: model.demandExplanation
            ? structuredClone(model.demandExplanation)
            : undefined,
          trainingRealization: model.trainingRealization
            ? structuredClone(model.trainingRealization)
            : undefined,
          lifetime: { ...model.lifetime },
        }))
      : [
          rivalModel(
            rival.id,
            rival.modelName,
            rival.modelVersion,
            rival.capability,
            rival.price,
          ),
        ];
  const research = rival.research
    ? {
        ...rival.research,
        queue: [...(rival.research.queue ?? [])],
        progress: { ...rival.research.progress },
        unlocked: [...rival.research.unlocked],
        multipliers: { ...rival.research.multipliers },
        ...(rival.research.portfolio
          ? { portfolio: structuredClone(rival.research.portfolio) }
          : {}),
      }
    : blankResearch();
  const decision = rival.decision
    ? { ...rival.decision }
    : {
        policyId: `${rival.strategy}-policy-v2`,
        cadenceDays: setup.cadenceDays,
        // Give an old save one complete tick to surface the migrated state
        // before its newly introduced controller makes the first decision.
        nextDecisionDay: Math.max(2, setup.firstDecisionDay),
        modelCounter: Math.max(1, rival.modelVersion),
        activeProgram: rival.strategy,
        marketMemory: [],
      };
  const finance = rival.finance
    ? {
        current:
          rival.finance.current?.quarter === quarter
            ? {
                ...rival.finance.current,
                complete:
                  rival.finance.current.complete ?? true,
              }
            : emptyQuarterFinanceLedger(
                quarter,
                dayOfQuarter === 1,
              ),
        lastClosed: rival.finance.lastClosed
          ? {
              ...rival.finance.lastClosed,
              offer: rival.finance.lastClosed.offer
                ? { ...rival.finance.lastClosed.offer }
                : undefined,
            }
          : undefined,
      }
    : {
        current: emptyQuarterFinanceLedger(
          quarter,
          dayOfQuarter === 1,
        ),
      };

  return {
    ...rival,
    company,
    models,
    trainingRuns: (rival.trainingRuns ?? []).map((run) => structuredClone(run)),
    nextTrainingRunSequence:
      rival.nextTrainingRunSequence ?? Math.max(1, models.length),
    research,
    pendingGpuDeliveries: (rival.pendingGpuDeliveries ?? []).map((delivery) => ({
      ...delivery,
    })),
    dataSources: [...(rival.dataSources ?? [])],
    pendingOffer: rival.pendingOffer ? { ...rival.pendingOffer } : undefined,
    finance,
    // A save written before Cycle 2 describes a lab that has never been told
    // it can die: active, with every investor still on side.
    solvency: rival.solvency
      ? { ...rival.solvency }
      : { status: 'active', distressedRaises: 0 },
    lastDayStats: rival.lastDayStats
      ? {
          ...rival.lastDayStats,
          segmentDemand: { ...rival.lastDayStats.segmentDemand },
          segmentServed: { ...rival.lastDayStats.segmentServed },
          models: rival.lastDayStats.models?.map((model) => ({ ...model })),
        }
      : undefined,
    decision: {
      ...decision,
      modelCounter: Math.max(decision.modelCounter, rival.modelVersion),
      activeProgram: decision.activeProgram ?? rival.strategy,
      marketMemory: (decision.marketMemory ?? []).map((entry) => ({
        ...entry,
        segmentShares: entry.segmentShares
          ? { ...entry.segmentShares }
          : undefined,
      })),
      marketResponse: decision.marketResponse
        ? { ...decision.marketResponse }
        : undefined,
      operatingResponse: decision.operatingResponse
        ? { ...decision.operatingResponse }
        : undefined,
      capitalResponse: decision.capitalResponse
        ? { ...decision.capitalResponse }
        : undefined,
    },
  };
}

/**
 * A fresh compute market v2: three rental pools and the book they were already
 * standing in.
 *
 * The order book is *not* empty on day one. Hyperscalers build ahead of demand
 * continuously, so on the morning the player's lab opens there is a build-out
 * in the queue that they had nothing to do with — and their first order goes
 * behind it. Without this the fabs opened idle and every quote a player ever
 * saw was their own build time, which is what made compute feel abundant.
 */
function _freshComputeMarket(
  rules: ComputeRules = {
    openingOwnedGpus: 100,
    producerCapacityMultiplier: 1,
    hyperscalerFleetMultiplier: 1,
  },
): Pick<GameState, 'hyperscalers' | 'gpuMarket'> {
  const hyperscalers = initialHyperscalers(rules.hyperscalerFleetMultiplier);
  const gpuMarket = initialGpuMarket(hyperscalers);
  gpuMarket.producer = initialGpuProducer(rules.producerCapacityMultiplier);
  _seedOpeningOrderBook(gpuMarket, hyperscalers);
  return { hyperscalers, gpuMarket };
}

/** Put each pool's opening build-out in the queue, through the same rule that
 * governs every later one, and re-read the headline quote off the result. */
function _seedOpeningOrderBook(
  gpuMarket: GpuMarketState,
  hyperscalers: Hyperscaler[],
): void {
  for (const host of hyperscalers) {
    const units = hyperscalerExpansionOrder(host);
    if (units <= 0) continue;
    placeGpuOrder(gpuMarket.producer, {
      buyerId: host.id,
      buyerKind: 'hyperscaler',
      units,
      orderedOnDay: 1,
      pricePerUnit: gpuMarket.pricePerGpu,
      quarter: 1,
    });
    host.standingOrders += units;
  }
  // The headline numbers are read off the book like every other day's, so the
  // opening screen is not quietly quoting a market that does not exist.
  gpuMarket.leadTimeDays = quotedEtaDays(gpuMarket.producer, 0);
  gpuMarket.pricePerGpu = gpuSpotPriceTarget(
    producerBacklogQuarters(gpuMarket.producer),
    1,
  );
}

/**
 * Bring a save written before compute market v2 up to the v2 shape.
 *
 * Two things are genuinely missing from such a save: the producer's order book
 * and the hyperscaler pools. Neither can be reconstructed, so both start
 * empty/idle — a migration must never grant or destroy progress, and a Cycle 3
 * save's in-transit `pendingGpuDeliveries` are honoured exactly as written
 * (they were paid for; they still land on the day they said they would).
 *
 * The one thing that *is* reconstructed is where each lab's existing rentals
 * came from: v2 rent draws down a specific pool, so a save's `rentedGpus` is
 * booked back onto the pools cheapest-first, which is where a lab renting
 * today would have got them.
 */
export function normalizeComputeMarket(state: GameState): void {
  if (!state.hyperscalers || state.hyperscalers.length === 0) {
    state.hyperscalers = initialHyperscalers();
  }
  const legacy = state.gpuMarket as Partial<GpuMarketState> | undefined;
  if (!legacy) {
    Object.assign(state, _freshComputeMarket());
  } else if (!legacy.producer) {
    legacy.producer = initialGpuProducer();
  }
  _rebookRentalsOntoPools(state);
}

function _rebookRentalsOntoPools(state: GameState): void {
  for (const host of state.hyperscalers) {
    host.rentedOut = 0;
    host.pendingDeliveries = host.pendingDeliveries ?? [];
  }
  const companies = [state.company, ...state.rivals.map((rival) => rival.company)];
  const pools = [...state.hyperscalers].sort(
    (left, right) => left.baseRatePerQuarter - right.baseRatePerQuarter,
  );
  for (const company of companies) {
    if (!company) continue;
    const existing = company.rentals;
    if (existing) {
      for (const host of state.hyperscalers) {
        host.rentedOut += existing[host.id] ?? 0;
      }
      continue;
    }
    let remaining = Math.max(0, Math.round(company.rentedGpus ?? 0));
    const rentals: Record<string, number> = {};
    for (const host of pools) {
      if (remaining <= 0) break;
      const free = Math.max(0, host.fleet - host.rentedOut);
      const taken = Math.min(free, remaining);
      if (taken <= 0) continue;
      host.rentedOut += taken;
      rentals[host.id] = taken;
      remaining -= taken;
    }
    // A save whose rentals outrun today's pools keeps its fleet — the racks
    // exist, the lab is holding them — and the excess lands on the deepest pool.
    if (remaining > 0 && pools.length > 0) {
      const deepest = pools.reduce((best, host) =>
        host.fleet > best.fleet ? host : best,
      );
      deepest.fleet += remaining;
      deepest.rentedOut += remaining;
      rentals[deepest.id] = (rentals[deepest.id] ?? 0) + remaining;
    }
    company.rentals = rentals;
    company.autoRentedGpus = company.autoRentedGpus ?? 0;
  }
  for (const host of state.hyperscalers) {
    host.trailingUtilization = host.trailingUtilization ?? hyperscalerUtilization(host);
    host.standingOrders = host.standingOrders ?? 0;
    host.quotePerQuarter = hyperscalerQuote(
      host.baseRatePerQuarter,
      hyperscalerUtilization(host),
    );
  }
}

export interface InitialGameOptions {
  /** Quarterly event cards are experimental and opt-in for the whole run. */
  experimentalEvents?: boolean;
  /** Player-chosen lab name; trimmed, falls back to "You" when empty. */
  labName?: string;
  /** Difficulty is a durable engine identity, not a presentation preference. */
  difficultyId?: DifficultyId;
  /** Tests and save-replay adapters can explicitly request a registered law. */
  rulesetId?: RulesetId;
}

export const DEFAULT_LAB_NAME = 'You';

/**
 * The absolute day index of the day this state is *about to* run — the same
 * numbering `DayStats.day` reports. Computed in half a dozen places before it
 * had a name; anything that stamps a day on a record should say it once, here.
 */
export function currentDay(
  state: Pick<GameState, 'quarter' | 'dayOfQuarter'>,
): number {
  return (state.quarter - 1) * DAYS_PER_QUARTER + state.dayOfQuarter;
}

/** The player's lab name, tolerating legacy saves that predate the field. */
export function playerLabName(state: Pick<GameState, 'company'>): string {
  return _normalizeLabName(state.company.name);
}

function _normalizeLabName(raw: string | undefined): string {
  const trimmed = raw?.trim();
  return trimmed ? trimmed : DEFAULT_LAB_NAME;
}

export function createInitialState(
  seed: number,
  options: InitialGameOptions = {},
): GameState {
  const rulesetId = options.rulesetId ?? CURRENT_RULESET_ID;
  const difficultyId = options.difficultyId ?? DEFAULT_DIFFICULTY_ID;
  const rules = resolveRuleset(rulesetId, difficultyId);
  const state: GameState = {
    rulesetId,
    difficultyId,
    quarter: 1,
    dayOfQuarter: 1,
    seed,
    company: {
      name: _normalizeLabName(options.labName),
      cash: rules.finance.openingCash,
      gpus: rules.compute.openingOwnedGpus,
      rentedGpus: 0,
      rentals: {},
      autoRentedGpus: 0,
      hype: 20,
      trust: 50,
      ownershipFraction: 1,
      valuation: 25_000_000,
      ecosystem: 0,
      sentiment: 50,
      momentum: 0,
      ...freshActorCompanyResources(rules),
    },
    models: [
      {
        id: 'nova-1',
        name: 'Nova-1',
        status: 'serving',
        stats: { capability: 30, knowledge: 36, alignment: 24, efficiency: 50, safety: 50 },
        paramsB: REFERENCE_PARAMS_B,
        baseCapability: 30,
        investedPretrainCompute: 10 ** (30 / SCALING_K),
        investedPosttrainCompute: 0,
        dataQuality: 1,
        algoEfficiency: 1,
        price: REFERENCE_PRICE,
        demandBase: 100_000,
        demandMix: { developers: 0.3, enterprise: 0.3, massMarket: 0.4 },
        releasedQuarter: 0,
        releasedDay: 0,
        launchPrice: REFERENCE_PRICE,
        lifetime: { revenue: 0, cost: 0 },
      },
    ],
    trainingRuns: [],
    nextTrainingRunSequence: 1,
    research: blankResearch(rules.research.mode),
    rivals: [
      createRival('frontiermax', 'frontier', rules),
      createRival('cheapmind', 'cheap', rules),
      createRival('openforge', 'open', rules),
      createRival('enterpriseai', 'enterprise', rules),
    ],
    market: {
      benchmarkCeiling: BENCHMARK_CEILING_START,
      benchmarkGeneration: 1,
      tamTokens: TAM_START,
      tamGrowthPerQuarter: TAM_GROWTH_PER_QUARTER,
    },
    ..._freshComputeMarket(rules.compute),
    pendingGpuDeliveries: [],
    dataSources: [],
    userMarket: {
      segmentPopulations: [],
      cohorts: [],
      nextCohortSequence: 1,
      maximumCohorts: rules.users.population.maximumCohorts,
    },
    dataEconomy: { actors: [] },
    eventsEnabled: options.experimentalEvents ?? false,
    accrual: { startValues: {}, contributions: {}, headlines: [], warnings: [] },
  };
  const userEconomy = initializeUserEconomy({
    seed,
    day: 1,
    rules: rules.users,
    commercialLimits: {
      maximumSubscriptionPlans:
        rules.dataEconomy.limits.maximumSubscriptionPlans,
    },
    actors: [
      {
        actorId: 'player',
        awareness: state.company.hype,
        trust: state.company.trust,
        models: state.models
          .filter((model) => model.status === 'serving' || model.status === 'openWeights')
          .map((model) => ({
            modelId: model.id,
            releasedDay: model.releasedDay,
            pricePerMillionTokens: model.price,
            qualityBySegment: {
              developers: modelSegmentProductQuality(model, 'developers'),
              enterprise: modelSegmentProductQuality(model, 'enterprise'),
              massMarket: modelSegmentProductQuality(model, 'massMarket'),
            },
          })),
      },
      ...state.rivals.map((rival) => ({
        actorId: rival.id,
        awareness: rival.company.hype,
        trust: rival.company.trust,
        models: rival.models
          .filter((model) => model.status === 'serving' || model.status === 'openWeights')
          .map((model) => ({
            modelId: model.id,
            releasedDay: model.releasedDay,
            pricePerMillionTokens: model.price,
            qualityBySegment: {
              developers: modelSegmentProductQuality(model, 'developers'),
              enterprise: modelSegmentProductQuality(model, 'enterprise'),
              massMarket: modelSegmentProductQuality(model, 'massMarket'),
            },
          })),
      })),
    ],
  });
  state.userMarket = structuredClone(userEconomy.userMarket);
  state.dataEconomy = structuredClone(userEconomy.dataEconomy);
  return state;
}

// Domain model for the AGI Tycoon simulation engine.
// The engine is pure TypeScript with zero React imports: `runQuarter` is a pure
// function of (state, actions, rng) and returns a new state plus a QuarterReport
// whose attribution traces must exactly account for every metric change.

import type {
  ModelDemandExplanation,
  ModelIdentity,
} from './models/contracts.js';
import type {
  CapabilityRange,
  TrainingPlan,
} from './training/contracts.js';
import type {
  ResearchEffectReadResult,
  ResearchUnlockReadResult,
} from './research/contracts.js';
import type { DatasetIdentityEvidence } from './models/contracts.js';
import type {
  TrainingAllocation,
} from './training/TrainingAllocator.js';
import type { TrainingCheckpointRecord } from './training/TrainingCheckpointRecorder.js';
import type { TrainingRealization } from './training/TrainingRealizer.js';
import type { ModelLabDomainEvent } from './modelLab/events.js';
import type { EarnedPerceptionUpdate } from './models/EarnedPerceptionUpdater.js';
import type {
  CorpusQualityOutcome,
  DataCorpus,
  SyntheticDataProgram,
} from './data/contracts.js';
import type {
  SubscriptionPlan,
  SubscriptionPriceChangeFact,
} from './users/SubscriptionPlanValidator.js';
import type { UserPopulationState } from './users/contracts.js';
import type { UserEconomyDay } from './users/UserEconomySystem.js';
import type { DataEconomyDay } from './data/DataEconomySystem.js';
import type {
  CompanyCapitalState,
  IncumbentCapitalBudgetRequest,
  IncumbentFinanceMetricTrace,
  IncumbentFinanceState,
} from './company/contracts.js';
import type { IncumbentProgramSpendRejection } from './company/IncumbentFinanceSystem.js';
import type { ActorFundingDayResult } from './company/ActorFundingDay.js';
import type { ResearchPortfolioState } from './research/contracts.js';
import type { ActorResearchTalentDayResult } from './research/ActorResearchTalentDay.js';
import type { AggregateTalentState } from './talent/contracts.js';

export type Rng = () => number;

export type Segment = 'developers' | 'enterprise' | 'massMarket';

export type ModelStatus = 'training' | 'ready' | 'serving' | 'openWeights' | 'deprecated';

export interface ModelStats {
  /** Overall benchmark capability, ~0-100 scale, driven by the scaling law.
   * ALWAYS the aggregate of the split benches: (knowledge + alignment) / 2. */
  capability: number;
  /** Knowledge bench, ~0-100. Pretraining drives it; raw base models are
   * knowledge-heavy (1.2x the aggregate at pretrain completion). */
  knowledge: number;
  /** Alignment bench, ~0-100. RL post-training drives it; base models start
   * alignment-light (0.8x the aggregate) and posttrains mostly buy this. */
  alignment: number;
  /** Serving efficiency, ~0-100. Determines tokens served per compute unit. */
  efficiency: number;
  /** Safety/reliability, ~0-100. Gates enterprise demand, scales incident risk. */
  safety: number;
}

export interface ModelEntity {
  id: string;
  name: string;
  status: ModelStatus;
  stats: ModelStats;
  /** Parameter count in billions. Bigger models squeeze more capability from
   * the same compute but serve fewer tokens per GPU — the margin tradeoff. */
  paramsB: number;
  /** Capability achieved by pretraining alone — anchors the post-train ceiling. */
  baseCapability: number;
  /** GPU-days invested; the scaling law's tangible unit. */
  investedPretrainCompute: number;
  investedPosttrainCompute: number;
  /** Data quality (D) and algorithmic efficiency (A) captured at train time. */
  dataQuality: number;
  algoEfficiency: number;
  /** API price in $ per 1M tokens. */
  price: number;
  /** Accumulated adoption: M tokens/quarter demanded at the reference price,
   * TOTAL across segments. Serving capacity is automatic. */
  demandBase: number;
  /** How demandBase splits across segments (fractions summing to 1).
   * Drifts daily toward the segments this model appeals to. */
  demandMix: Record<Segment, number>;
  /** Per-segment appeal multipliers captured at train time from owned data
   * sources (codeArchive -> developers, publisherDeal -> enterprise, ...). */
  segmentBias?: Partial<Record<Segment, number>>;
  /** v0.5 multi-benchmark identity. Undefined on legacy models. */
  identity?: ModelIdentity;
  /** Named factors whose product is the rich segment strength. */
  demandExplanation?: ModelDemandExplanation;
  /** Seeded completion evidence, including the fixed checkpoint curve. */
  trainingRealization?: TrainingRealization;
  releasedQuarter?: number;
  /** Absolute day index (same numbering as `DayStats.day`) the model was first
   * deployed. Undefined on anything that predates the record — including every
   * lab's opening model, which was already on sale when the run began. */
  releasedDay?: number;
  /** The price the model launched at, kept frozen while `price` moves. What a
   * lab charged on day one is the only baseline a repricing can be read against. */
  launchPrice?: number;
  /** Absolute day index the weights were opened; distinct from `releasedDay`,
   * because opening a model that has been selling for a quarter is its own event. */
  openWeightsDay?: number;
  /** In-flight gradual demand change (launch ramp-in / open-weights ramp-out):
   * `remaining` (can be negative) transfers into demandBase over `days` with
   * a slow-fast-slow schedule; `day` counts days elapsed. */
  demandRamp?: { remaining: number; day: number; days: number };
  lifetime: { revenue: number; cost: number };
}

export interface TrainingRun {
  id: string;
  kind: 'pretrain' | 'posttrain' | 'distill';
  /** The model being created (pretrain/distill) or improved (posttrain). */
  modelId: string;
  /** GPUs reserved for this run — adjustable mid-run to speed up/slow down.
   * When autoReserve is on, this is the fallback for switching back to manual. */
  reservedGpus: number;
  /** Auto mode: each day the run soaks up idle GPUs — whatever serving demand
   * does not need — split evenly among all auto runs. Serving is protected. */
  autoReserve?: boolean;
  /** GPUs rented specifically for this run (rentGpusForRun); the engine
   * releases them automatically the day the run completes. */
  rentedForRun?: number;
  /** Runs complete when investedGpuDays >= targetGpuDays. */
  targetGpuDays: number;
  investedGpuDays: number;
  /** GPUs the run actually absorbed on the most recently settled day.
   * `reservedGpus` is a request — and for an auto run not even that — so this
   * is the only honest basis for an estimated finish date. */
  lastInvestedGpus?: number;
  /** Distill runs: capability the student inherits, fixed at distill time. */
  distillCapability?: number;
  /** Distill runs: the split benches the student inherits, fixed alongside
   * distillCapability so the aggregate invariant survives teacher changes. */
  distillKnowledge?: number;
  distillAlignment?: number;
  /** Pretrain runs: when set (> 0), completion auto-starts a posttrain run
   * on the new model with this GPU-day budget and the same reservation. */
  chainedPosttrainGpuDays?: number;
  /** Durable per-actor sequence used by seeded v0.5 realization. */
  runSequence?: number;
  /** Rich v0.5 plan. Undefined keeps a legacy run on its original law. */
  plan?: TrainingPlan;
  projection?: CapabilityRange;
  datasetEvidence?: DatasetIdentityEvidence;
  allocation?: TrainingAllocation;
  checkpointRecord?: TrainingCheckpointRecord;
  /** Action-time funded-research evidence. It stays fixed for this run. */
  researchEffectTraces?: ResearchEffectReadResult[];
  researchUnlockTraces?: ResearchUnlockReadResult[];
}

/** Daily multiplicative demand forces on one model; 1 = neutral. The UI
 * renders these as qualitative "market pulse" signals, not raw numbers. */
export interface DemandFactors {
  /** < 1 when unserved demand churned customers away today. */
  churn: number;
  /** > 1 when capability above 50 attracts organic adoption. */
  capability: number;
  /** > 1 when trust above 50 compounds adoption. Uses LIVE trust, not the
   * quarter-start snapshot — reliability pays off the same day. */
  trust: number;
  /** > 1 while the TAM grows: the AI-adoption tailwind every lab rides. */
  adoption: number;
  /** > 1 when public sentiment is above 50. */
  sentiment: number;
  /** > 1 when the lab has positive momentum. */
  momentum: number;
}

/** The realized serving economics for one model on one settled actor-day. */
export interface ActorModelDayStats {
  modelId: string;
  revenue: number;
  /** GPU opex attributable to the compute that served this model. */
  cost: number;
}

/** Per-model slice of a player's day, including live demand diagnostics. */
export interface DayModelStats extends ActorModelDayStats {
  demandTokens: number;
  servedTokens: number;
  /** GPUs consumed serving this model today (at its params/efficiency). */
  gpusUsed: number;
  demandFactors: DemandFactors;
  /** Today's demand tokens split by segment. */
  demandBySegment: Record<Segment, number>;
}

/**
 * One lab's realized operating result for a simulation day. Player and rival
 * rows deliberately share this shape so telemetry and UI can compare the same
 * capacity, service-quality, and cash consequences without strategy-specific
 * scoring.
 */
export interface ActorDayStats {
  day: number;
  actorId: string;
  actorKind: 'player' | 'rival';
  labName: string;
  strategyId?: RivalStrategy;
  /** Cash after today's books closed. */
  cash: number;
  /** Requested and actually fulfilled competitive demand, in M tokens/day. */
  demandTokens: number;
  servedTokens: number;
  /** Requested demand split by customer segment; sums to demandTokens. */
  segmentDemand: Record<Segment, number>;
  /** Delivered tokens split by customer segment; sums to servedTokens. */
  segmentServed: Record<Segment, number>;
  revenueToday: number;
  costToday: number;
  netToday: number;
  /** Realized contribution economics by serving model. Optional for saves and
   * telemetry written before model-level actor books existed. */
  models?: ActorModelDayStats[];
  /** 0 = all requested demand served; 1 = none served. */
  degradation: number;
  ownedGpus: number;
  rentedGpus: number;
  reservedGpus: number;
  freeGpus: number;
  gpusServing: number;
  /** GPUs the day's REQUESTED book would have needed at full service.
   *
   * `gpusServing / (1 - degradation)` is the same number only while a lab
   * served something; on a day it served nothing that arithmetic reads zero,
   * which is how a rival's whole cluster ended up on a training run with a
   * paying book going unserved. Optional so a save written before it exists
   * still loads. */
  gpusRequested?: number;
  trust: number;
  trustDelta: number;
  sentiment: number;
  momentum: number;
}

/**
 * Today's operating expense, itemized. Every stream is named — including the
 * ones a lab is not using, which report 0 rather than going missing — and the
 * Legacy streams plus optional v0.7 talent sum exactly to `DayStats.costToday`.
 */
export interface DayCostBreakdown {
  /** Base opex plus GPU opex on the OWNED fleet (rented GPUs carry rent, not opex). */
  opex: number;
  /** Hyperscaler rent on the rented fleet, at today's quoted rate. */
  rent: number;
  /** R&D budget actually spent today (an idle budget spends nothing). */
  research: number;
  /** Aggregate-talent salary under v0.7 rules; absent from legacy day shapes. */
  talent?: number;
  /** Ongoing licence fees on acquired data sources. */
  dataLicenses: number;
}

/** Live per-day serving snapshot for the real-time UI. */
export interface DayStats {
  /** Absolute day index since game start (1-based). */
  day: number;
  demandTokens: number;
  servedTokens: number;
  /** 0 = healthy, up to 1 = fully degraded (all demand unserved). */
  degradation: number;
  freeGpus: number;
  reservedGpus: number;
  /** Cash on hand after this day's books closed. */
  cash: number;
  /** Serving revenue booked today. */
  revenueToday: number;
  /** Operating cost booked today: base+GPU opex plus research spend. */
  costToday: number;
  /** revenueToday - costToday (capex and funding excluded). */
  netToday: number;
  /** What `costToday` was spent on; the parts sum to the whole exactly. */
  costBreakdown: DayCostBreakdown;
  /** Serving revenue booked since the quarter opened — the valuation basis. */
  revenueQuarterToDate: number;
  /** Live mark to market: `markValuationDaily` over the quarter's revenue run
   * rate and today's hype. `company.valuation` stays the last realized close;
   * this is what the company would be marked at right now. */
  valuation: number;
  /** GPUs actually busy serving demand today (sum of per-model gpusUsed). */
  gpusServing: number;
  /** GPUs rented from hyperscalers at end of day. */
  rentedGpus: number;
  /** End-of-day company vitals, so daily charts have something to chart. */
  hype: number;
  trust: number;
  ecosystem: number;
  sentiment: number;
  momentum: number;
  /** TAM in M tokens/quarter after today's growth. */
  tam: number;
  /** Canonical market share: player served tokens over all served tokens,
   * 0..1. Standings, endings, telemetry and the UI all read this one number. */
  marketShare: number;
  /** Full share-of-market breakdown across labs (sums to 1). */
  shares: MarketShareEntry[];
  /** Today's total player demand tokens per segment (sums to demandTokens). */
  segmentDemand: Record<Segment, number>;
  models: DayModelStats[];
  /** Comparable realized operating books for the player and every rival. */
  actorStats: ActorDayStats[];
}

export interface MarketShareEntry {
  /** Stable telemetry/controller identity (`player` or rival id). */
  actorId: string;
  lab: string;
  strategy?: RivalStrategy;
  /** Canonical market share: this lab's served tokens over every lab's. */
  share: number;
  /** Tokens this lab actually delivered today — what `share` is measured on. */
  servedTokens: number;
  /** Tokens this lab was *asked* for today. Diagnostic only: demand a lab
   * cannot serve is not market share. */
  demandTokens: number;
  /** Share of served tokens captured within each customer segment; each
   * segment sums to one across all entries in the same DayStats snapshot. */
  segmentShares: Record<Segment, number>;
  isPlayer: boolean;
}

/** Something noteworthy that happened during a day — the notification feed.
 * Distinct from warnings (validation failures) and headlines (quarter wire). */
export type GameEventKind =
  | 'modelReady'
  | 'gpusOnline'
  | 'researchComplete'
  | 'posttrainComplete'
  | 'offerReceived'
  | 'rivalRelease'
  | 'rivalWindDown'
  | 'rivalExit';

export interface GameEvent {
  kind: GameEventKind;
  message: string;
  modelId?: string;
  /**
   * The lab the event is ABOUT: `player` or a rival id.
   *
   * Load-bearing rather than decorative. Model ids are numbered per lab, so a
   * rival's `model-2` and the player's `model-2` are different models with the
   * same name, and anything that resolves an event to a lab through its model
   * id will get it wrong. The engine knows whose event it is at the moment it
   * pushes one; this is that knowledge, written down. Optional only because a
   * save from before it exists must still load.
   */
  actorId?: string;
}

export interface EconomyMultipliers {
  /** A in the scaling law; research raises it. */
  algoEfficiency: number;
  /** Multiplies tokens served per inference compute unit. */
  inferenceThroughput: number;
  /** D in the scaling law; data research raises it. */
  dataQuality: number;
  /** Raises the post-train ceiling above baseCapability. */
  postTrainHeadroom: number;
}

export type TechEffect =
  | { kind: 'multiply'; target: keyof EconomyMultipliers; factor: number }
  | { kind: 'add'; target: keyof EconomyMultipliers; amount: number }
  | { kind: 'unlock'; feature: 'distillation' };

export interface TechNode {
  id: string;
  name: string;
  /** Research points required to complete the node. */
  cost: number;
  requires: string[];
  effects: TechEffect[];
  /** Realistic impact summary surfaced in the UI and headlines. */
  description: string;
}

/** An acquirable training-data asset. Raises data quality (D in the scaling
 * law) for every FUTURE pretrain; licensed ones bill every quarter.
 * Forward hook: sources will bias capability toward market segments. */
export interface DataSource {
  id: string;
  name: string;
  /** One-time acquisition cost in $. */
  cost: number;
  /** Ongoing license fee in $ per quarter (0 = owned outright). */
  feePerQuarter: number;
  /** Multiplies research.multipliers.dataQuality on acquisition. */
  dataQualityFactor: number;
  /** Appeal multipliers for models trained AFTER acquisition. */
  segmentBias?: Partial<Record<Segment, number>>;
  /** Immediate trust delta booked through the canonical acquisition trace. */
  trustOnAcquire?: number;
  description: string;
}

export interface ResearchState {
  focusNodeId?: string;
  /** Nodes to focus next, in order. When the focus completes (or is empty),
   * the first eligible queued node becomes the focus automatically. */
  queue: string[];
  /** R&D budget in $ per quarter — buys research points, not GPUs.
   * Spends NOTHING while there is no focus: idle budgets never burn cash. */
  budgetPerQuarter: number;
  /** Research points accumulated per node id. */
  progress: Record<string, number>;
  unlocked: string[];
  multipliers: EconomyMultipliers;
  /** v0.7 funded-program authority. Absent under legacy research modes. */
  portfolio?: ResearchPortfolioState;
}

export interface FundingOffer {
  /** Cash injected on acceptance. */
  amount: number;
  /** Ownership fraction surrendered. */
  equityFraction: number;
  /** Valuation the offer was priced at. */
  valuation: number;
  /** True when priced below the previous round's valuation. */
  downRound: boolean;
}

export interface Company {
  /** Player-chosen lab name; absent on legacy saves (read via playerLabName). */
  name?: string;
  cash: number;
  /** GPUs owned (H100-equivalents). Training reserves them; the rest auto-serve. */
  gpus: number;
  /** GPUs rented from hyperscalers: zero capex, online instantly, billed at
   * each lending pool's live quote. They join owned GPUs in one fleet for
   * training and serving; only capex/opex/deliveries stay owned-only.
   * Always equal to the sum of `rentals`. */
  rentedGpus: number;
  /** Which hyperscaler each rented unit came from, `hyperscalerId -> units`.
   * Compute market v2: rent draws down a *specific* pool at that pool's quote,
   * so releasing has to know where to put the racks back. Absent on saves
   * written before v2; the normalize path rebuilds it from `rentedGpus`. */
  rentals?: Record<string, number>;
  /** Of `rentedGpus`, how many the auto-renter added and may release again.
   * Rentals a player or policy took deliberately are never auto-released. */
  autoRentedGpus?: number;
  /** Compute market v2: rent automatically to meet the serving book, bounded
   * by a rate cap the controller sets. Player toggle and rival service-recovery
   * rule are the same mechanism. */
  autoRent?: AutoRentSettings;
  /** Public interest, 0-100, decays each quarter without wins. */
  hype: number;
  /** 0-100. Outages and incidents burn it; safety work rebuilds it. */
  trust: number;
  /** Fraction of the company still owned by the player (dilution tracking). */
  ownershipFraction: number;
  valuation: number;
  /** Ecosystem adoption (0+): grown by open-weights releases, boosts all demand. */
  ecosystem: number;
  /** Public sentiment 0-100 (50 neutral). Actions move it: price hikes hurt,
   * cuts help, degradation sours it, open releases charm it. Feeds demand. */
  sentiment: number;
  /** Momentum -1..1: the velocity of the lab's story. Kicks on releases and
   * rank gains, decays daily, drifts with sentiment. Feeds demand growth. */
  momentum: number;
  /** v0.7 aggregate talent authority. Absent under inert legacy rules. */
  talent?: AggregateTalentState;
  /** v0.7 share-based startup finance authority. */
  capital?: CompanyCapitalState;
  /** v0.7 public-incumbent authority. Mutually exclusive with `capital`. */
  incumbentFinance?: IncumbentFinanceState;
}

export type RivalStrategy = 'frontier' | 'cheap' | 'open' | 'enterprise';

/** One post-decision market observation retained by an autonomous rival. */
export interface RivalMarketEvidence {
  day: number;
  quarter: number;
  marketShare: number;
  rank?: number;
  segmentShares?: Record<Segment, number>;
  playerShare?: number;
  leaderActorId?: string;
  leaderShare?: number;
}

export type RivalMarketMemory = readonly RivalMarketEvidence[];

export interface RivalMarketResponse {
  summary: string;
  evidence: string;
  evidenceDay: number;
}

/** Most recent effectful response to the rival's own settled service book. */
export interface RivalOperatingResponse {
  ruleId: string;
  summary: string;
  evidence: string;
  evidenceDay: number;
}

/** Latest visible financing judgment made by an autonomous rival. Capital is
 * an operating resource, not a strategy grade or an ending requirement. */
export interface RivalCapitalResponse {
  ruleId: string;
  outcome: 'accepted' | 'held';
  summary: string;
  evidence: string;
  evidenceDay?: number;
  evidenceQuarter?: number;
  /** `null` means the settled quarter was non-burning. */
  runwayQuarters: number | null;
}

/** Exact recurring operating books for one quarter. Capex, acquisitions, and
 * funding are deliberately excluded because they are not runway burn. */
export interface QuarterFinanceBook {
  quarter: number;
  revenue: number;
  opex: number;
  research: number;
  /** Aggregate-talent salary; absent from legacy quarter shapes. */
  talent?: number;
  rent: number;
  dataLicenses: number;
}

/** In-progress rival book. A legacy save loaded after D1 is intentionally
 * incomplete and cannot become causal funding evidence at its first close. */
export interface QuarterFinanceLedger extends QuarterFinanceBook {
  complete: boolean;
}

/** Persisted, replay-safe evidence available only after the quarter closes. */
export interface QuarterFinanceSummary extends QuarterFinanceBook {
  closedDay: number;
  recurringCostsTotal: number;
  realizedNet: number;
  netBurn: number;
  /** `null` is the JSON-safe representation of unbounded runway. */
  runwayQuarters: number | null;
  valuation: number;
  cash: number;
  ownershipFraction: number;
  lastRoundValuation?: number;
  offer?: FundingOffer;
}

export interface RivalFinanceState {
  current: QuarterFinanceLedger;
  lastClosed?: QuarterFinanceSummary;
}

/** Where a lab is in its life. `windingDown` is a going concern that has
 * already announced the end; `exited` no longer acts, serves, or competes. */
export type RivalLifecycleStatus = 'active' | 'windingDown' | 'exited';

/** What an exiting lab does with the only asset it has left. */
export type RivalExitLegacy = 'openWeights' | 'shelved';

/** Solvency is a state a lab is in, not a number on its balance sheet: it
 * records how much investor patience has burned and, once that runs out, the
 * announced path off the board. */
export interface RivalSolvencyState {
  status: RivalLifecycleStatus;
  /** Distressed rounds accepted so far. Investor patience burns down. */
  distressedRaises: number;
  windDownStartedDay?: number;
  /** Day the lab stops trading. Set when the wind-down is announced. */
  exitDay?: number;
  legacy?: RivalExitLegacy;
}

/** One normalized quarter-finance telemetry row for either the human or an
 * autonomous rival. */
export interface ActorQuarterFinanceStats extends QuarterFinanceSummary {
  actorId: string;
  actorKind: 'player' | 'rival';
  labName: string;
  strategyId?: RivalStrategy;
}

/** Persisted scheduler state for an autonomous rival controller. The policy is
 * pure; this small record is the only memory it needs between daily ticks. */
export interface RivalDecisionState {
  policyId: string;
  cadenceDays: number;
  nextDecisionDay: number;
  modelCounter: number;
  /** Temporary strategic program selected from causal market evidence. */
  activeProgram: RivalStrategy;
  lastPivotDay?: number;
  lastResponseRuleId?: string;
  lastResponseEvidenceDay?: number;
  marketMemory: RivalMarketMemory;
  /** Consecutive settled days served without a material outage. The evidence
   * a lab needs before it walks an emergency price repair back. */
  healthyServiceDays?: number;
  marketResponse?: RivalMarketResponse;
  operatingResponse?: RivalOperatingResponse;
  capitalResponse?: RivalCapitalResponse;
  /** Player-facing explanation of the most recent decision opportunity. */
  lastRationale?: string;
}

/** Factual controller output, separate from the canonical actions it caused. */
export interface RivalDecisionTelemetry {
  day: number;
  actorId: string;
  coreStrategy: RivalStrategy;
  previousProgram: RivalStrategy;
  activeProgram: RivalStrategy;
  responseRuleId: string;
  evidenceDay?: number;
  operatingRuleId?: string;
  operatingEvidenceDay?: number;
  operatingRationale?: string;
  fundingRuleId?: string;
  fundingEvidenceDay?: number;
  fundingEvidenceQuarter?: number;
  fundingRunwayQuarters?: number;
  fundingRationale?: string;
  /** The rent-versus-own decision: which rule answered it, and what it
   * committed. Rivals buying compute is a market event, so it is on the record
   * beside the financing and service decisions rather than inferred from the
   * producer's queue. */
  computeRuleId?: string;
  computeOrderedUnits?: number;
  computeRationale?: string;
  rationale: string;
}

export interface Rival {
  id: string;
  name: string;
  strategy: RivalStrategy;
  /** Compatibility summary used by leaderboards and existing UI. These values
   * are projections of the rival's real portfolio and change only through
   * accepted model actions. */
  modelName: string;
  /** Version number encoded in the served model name, bumped on accepted deploys. */
  modelVersion: number;
  capability: number;
  price: number;
  hype: number;
  momentum: number;
  lastReleaseQuarter: number;
  /** The same operating resources the human lab acts against. */
  company: Company;
  models: ModelEntity[];
  trainingRuns: TrainingRun[];
  /** Next durable sequence for any new pretraining run. */
  nextTrainingRunSequence?: number;
  research: ResearchState;
  // No `gpuMarket`: since Cycle 3 there is one shared compute market on
  // GameState, and a rival buys and rents off the same shelf as the player.
  pendingGpuDeliveries: GpuDelivery[];
  dataSources: string[];
  pendingOffer?: FundingOffer;
  lastRoundValuation?: number;
  finance: RivalFinanceState;
  solvency: RivalSolvencyState;
  decision: RivalDecisionState;
  /** Most recently settled daily operating result, for policy and save/load. */
  lastDayStats?: ActorDayStats;
}

export interface MarketState {
  /** Current benchmark saturates when any lab's capability reaches it. */
  benchmarkCeiling: number;
  /** Incremented each time a saturated benchmark is replaced by a harder one. */
  benchmarkGeneration: number;
  /** Total addressable market in M tokens/quarter — grows daily as AI adoption
   * spreads, lifting every lab's demand (the tailwind everyone rides). */
  tamTokens: number;
  /** Quarterly TAM growth rate (0.08 = +8%/quarter), compounded daily. */
  tamGrowthPerQuarter: number;
  /** Fraction of each segment's TAM the market has actually adopted. Rises
   * with the best product anyone ships and ratchets down only slowly.
   * Optional so pre-Cycle-1 saves and fixtures start from a cold market and
   * pick up today's frontier on their first tick. */
  segmentAdoption?: Record<Segment, number>;
}

/**
 * The compute market. Exactly ONE of these, on `GameState`, contested by the
 * player, every rival and every hyperscaler.
 *
 * Compute market v2 moved the substance into `producer` (the order queue that
 * decides purchase price and every ETA) and `GameState.hyperscalers` (the
 * pools that decide rent). The three scalar fields survive as the *headline*
 * quotes — the numbers a Compute tab puts at the top — re-derived once a day.
 */
export interface GpuMarketState {
  /** Live spot $ per GPU. Eases toward a backlog-depth target day over day. */
  pricePerGpu: number;
  /** Units the market could rent you today: free capacity across every
   * hyperscaler pool. (Before v2 this was a shelf of *purchasable* stock; there
   * is no such thing now — you order against future production instead.) */
  availableSupply: number;
  /** Queue wait a new order would be quoted right now, in whole days:
   * backlog ÷ production rate + the shipping floor. Derived, never dialled;
   * a *specific* order's live ETA is on the order itself. */
  leadTimeDays: number;
  /** Cheapest live hyperscaler quote, $ per rented GPU per quarter. */
  rentPerQuarter: number;
  /** The order book. Optional so a Cycle 3 save normalizes rather than throws. */
  producer: GpuProducerState;
}

/**
 * One committed purchase standing in the producer's FIFO queue.
 *
 * The cash left the buyer the day this was created — that is what "committed
 * to purchase" means, and cancellation/deposits/resale are explicitly out of
 * scope for v2. `etaDays` is re-derived every day from the order's position,
 * so it moves after you sign: production ramping pulls it in, an order placed
 * behind you never touches it.
 */
export interface GpuOrder {
  id: string;
  /** `player`, a rival id, or a hyperscaler id. */
  buyerId: string;
  buyerKind: 'lab' | 'hyperscaler';
  units: number;
  orderedOnDay: number;
  /** Spot price paid per unit, at order time. */
  pricePerUnit: number;
  /** Today's derived estimate: (units ahead + own units) ÷ rate + floor. */
  etaDays: number;
  estimatedArrivalDay: number;
}

/** The producer: one manufacturer, one shared FIFO order book, no stock. */
export interface GpuProducerState {
  /** Units the fabs make per quarter. Chases trailing ordered demand with a
   * two-quarter lag; never a dial the player can see, let alone touch. */
  productionPerQuarter: number;
  /** Units built toward the *head* order. Orders ship atomically, so this
   * accumulates until it covers the whole head order and then resets. */
  buildProgress: number;
  /** FIFO. Position in here is the only thing that decides a lead time. */
  queue: GpuOrder[];
  /** Units ordered in each quarter, keyed by quarter — the demand signal the
   * lagged production chase reads. */
  orderedByQuarter: Record<number, number>;
  nextOrderId: number;
}

/**
 * A hyperscaler: a compute pool that owns racks and rents them out.
 *
 * Deliberately a state machine, not an agent. It quotes off its own
 * utilization, and when it runs hot it places producer orders — in the same
 * queue as the labs, which is how a datacentre build-out lengthens your ETA.
 * Unkillable in v2: a pool with no customers just gets cheap.
 */
export interface Hyperscaler {
  id: string;
  name: string;
  /** One line of posture, for a card that has room for it. */
  flavor: string;
  /** Racks owned, rented-out ones included. */
  fleet: number;
  /** Racks currently out on rent to labs. */
  rentedOut: number;
  /** List rate before the utilization curve, $/GPU/quarter. */
  baseRatePerQuarter: number;
  /** Smoothed utilization the expansion rule reads (~a month of memory). */
  trailingUtilization: number;
  /** Units this pool has in the producer's queue right now. */
  standingOrders: number;
  /** Shipped producer orders still in transit to this pool. */
  pendingDeliveries: GpuDelivery[];
  /** Today's quote, re-derived daily from utilization. */
  quotePerQuarter: number;
}

/** Compute market v2: rent to meet the book, never above a rate you named. */
export interface AutoRentSettings {
  enabled: boolean;
  /** Never rent from a pool quoting above this, $/GPU/quarter. */
  maxRatePerQuarter: number;
  /** Never hold more than this many auto-rented GPUs. */
  maxGpus: number;
}

/** A paid GPU order in transit; lands at the start of `arrivesOnDay`. */
export interface GpuDelivery {
  count: number;
  /** Absolute day index (same numbering as DayStats.day). */
  arrivesOnDay: number;
  /** Absolute day the order was placed. Undefined on orders placed before the
   * record existed, which is why an ETA renders from `arrivesOnDay` alone. */
  orderedOnDay?: number;
}

export interface GameState {
  /** Economic-law identity. Saves keep this so a release cannot change a run. */
  rulesetId: import('./core/rules.js').RulesetId;
  /** Selected difficulty overlay. */
  difficultyId: import('./core/rules.js').DifficultyId;
  quarter: number;
  /** Day within the current quarter, 1..DAYS_PER_QUARTER. */
  dayOfQuarter: number;
  seed: number;
  company: Company;
  models: ModelEntity[];
  trainingRuns: TrainingRun[];
  /** Next durable sequence for any new player pretraining run. */
  nextTrainingRunSequence?: number;
  research: ResearchState;
  rivals: Rival[];
  market: MarketState;
  gpuMarket: GpuMarketState;
  /** Compute market v2: the rental pools, shared by every lab. */
  hyperscalers: Hyperscaler[];
  pendingGpuDeliveries: GpuDelivery[];
  /** Ids of acquired data sources. */
  dataSources: string[];
  /** One finite global user ledger. Cohorts can switch across lab boundaries. */
  userMarket: UserPopulationState;
  /** Durable commercial terms and provenance-aware data owned by each actor. */
  dataEconomy: DataEconomyState;
  /** Standing offer generated by the engine; accepted via the acceptFunding action. */
  pendingOffer?: FundingOffer;
  /** Valuation of the last accepted round, for down-round detection. */
  lastRoundValuation?: number;
  /** The player's most recently settled quarter book — the same evidence a
   * rival's `finance.lastClosed` gives its controller. Undefined before the
   * first quarter closes. */
  lastClosedFinance?: QuarterFinanceSummary;
  /** Random event cards fire only when enabled (on in real games, off in most tests). */
  eventsEnabled: boolean;
  /** Bookkeeping for the quarter in progress. */
  accrual: QuarterAccrual;
}

export interface LeaderboardEntry {
  lab: string;
  model: string;
  score: number;
  isPlayer: boolean;
}

// ---------------------------------------------------------------------------
// Player actions: a quarter is a free multi-action phase constrained only by
// cash and compute. Validation failures are reported, never silently ignored.
// ---------------------------------------------------------------------------

export type PlayerAction =
  | {
      type: 'startPretrain';
      name: string;
      /** GPU-days the run needs to complete. */
      targetGpuDays: number;
      /** GPUs reserved for the run (clamped to free GPUs; adjustable later). */
      reservedGpus: number;
      /** Parameter count in billions; defaults to REFERENCE_PARAMS_B. */
      paramsB?: number;
      autoReserve?: boolean;
      /** Pre-allocated post-train compute: when > 0, a posttrain run with
       * this GPU-day budget auto-chains as soon as the pretrain completes. */
      posttrainGpuDays?: number;
      /** Rent this many GPUs for the run: added to rentedGpus at action time,
       * auto-released when the run completes. */
      rentGpusForRun?: number;
    }
  | {
      type: 'startPretrain';
      name: string;
      /** UI adapter alias. The engine normalizes this to one stored share. */
      plan: TrainingPlan;
      initialAllocationSharePercent: number;
      posttrainGpuDays?: number;
      rentGpusForRun?: number;
    }
  | {
      type: 'startPretrain';
      name: string;
      /** Complete v0.5 model-laboratory plan. */
      plan: TrainingPlan;
      /** Percentage of idle, serving-protected compute assigned to this run. */
      allocationSharePercent: number;
      posttrainGpuDays?: number;
      rentGpusForRun?: number;
    }
  | {
      type: 'startPosttrain';
      modelId: string;
      reservedGpus: number;
      targetGpuDays: number;
      autoReserve?: boolean;
      /** Rent this many GPUs for the run: added to rentedGpus at action time,
       * auto-released when the run completes. */
      rentGpusForRun?: number;
    }
  | { type: 'setTrainingReservation'; runId: string; reservedGpus: number }
  | { type: 'setTrainingAutoReserve'; runId: string; autoReserve: boolean }
  | { type: 'setTrainingAllocation'; runId: string; sharePercent: number }
  | { type: 'deploy'; modelId: string; price: number }
  | { type: 'setPrice'; modelId: string; price: number }
  | { type: 'deprecate'; modelId: string }
  | { type: 'releaseOpenWeights'; modelId: string }
  | { type: 'buyGpus'; count: number }
  | { type: 'setRentedGpus'; count: number }
  | {
      /** Compute market v2: hand the daily rental decision to the engine.
       * The same action the player's toggle emits and a rival's
       * service-recovery rule emits — parity is the point. */
      type: 'setAutoRent';
      enabled: boolean;
      /** Never rent above this quote; defaults to AUTO_RENT_DEFAULT_MAX_RATE. */
      maxRatePerQuarter?: number;
      /** Never hold more than this many auto-rented GPUs. */
      maxGpus?: number;
    }
  | { type: 'setResearchFocus'; nodeId: string }
  | { type: 'setResearchQueue'; nodeIds: string[] }
  | { type: 'acquireDataSource'; sourceId: string }
  | {
      type: 'publishSubscriptionOffer';
      modelId: string;
      segmentId: Segment;
      kind: import('./users/SubscriptionPlanValidator.js').SubscriptionPlanKind;
      pricePerMonth: number;
      includedTokens: number;
      overagePrice: number;
      durationDays: number;
      dataPolicyId: string;
    }
  | {
      type: 'repriceSubscriptionOffer';
      subscriptionPlanId: string;
      pricePerMonth: number;
      includedTokens: number;
      overagePrice: number;
      durationDays: number;
      /** Optional immutable policy-version change. Existing cohorts keep the
       * predecessor terms; new cohorts see this successor plan. */
      dataPolicyId?: string;
    }
  | {
      type: 'setDataPolicy';
      retention: import('./data/contracts.js').DataRetention;
    }
  | {
      type: 'startSyntheticDataProgram';
      generatorModelId: string;
      computePerDay: number;
      cashPerDay: number;
      curationProgramId?: string;
    }
  | {
      type: 'adjustSyntheticDataProgram';
      programId: string;
      generatorModelId: string;
      computePerDay: number;
      cashPerDay: number;
      curationProgramId?: string;
    }
  | { type: 'stopSyntheticDataProgram'; programId: string }
  | {
      type: 'setCorpusSelection';
      selectedSourceIds: string[];
      curationStrength: number;
    }
  | {
      type: 'startResearchProgram';
      definitionId: string;
      cashBudgetPerDay: number;
      computeBudgetPerDay: number;
      requestedTalentCapacity: number;
    }
  | {
      type: 'setResearchProgramBudgets';
      programId: string;
      cashBudgetPerDay: number;
      computeBudgetPerDay: number;
    }
  | {
      type: 'setResearchTalentAllocation';
      programId: string;
      requestedTalentCapacity: number;
    }
  | {
      type: 'setResearchProgramActive';
      programId: string;
      active: boolean;
    }
  | {
      type: 'hireAggregateTalent';
      domain: import('./talent/contracts.js').TalentDomain;
      headcount: number;
    }
  | {
      type: 'startFundingRound';
      stage: 'series-a' | 'series-b' | 'growth';
    }
  | { type: 'requestIncumbentCapitalBudget'; amount: number }
  | { type: 'setResearchBudget'; dollarsPerQuarter: number }
  | { type: 'distill'; sourceModelId: string; name: string; reservedGpus?: number; autoReserve?: boolean }
  | { type: 'acceptFunding'; offerId?: string };

/** One attempt through the canonical action executor. Player and autonomous
 * rivals deliberately share this vocabulary and outcome shape. */
export interface ActorActionOutcome {
  actorId: string;
  origin: 'player' | 'rival';
  action: PlayerAction;
  outcome: 'accepted' | 'rejected';
  warnings: string[];
  reason?: string;
}

// ---------------------------------------------------------------------------
// Attribution traces: the legibility contract. For every traced metric,
// before + sum(contributions) === after. The UI's "why?" breakdowns render
// these directly; nothing in the report is decorative.
// ---------------------------------------------------------------------------

export interface Contribution {
  /** Machine-readable source, e.g. 'serving:model-1', 'opex', 'hypeDecay'. */
  source: string;
  /** Human-readable explanation shown in the UI breakdown. */
  label: string;
  amount: number;
}

export interface MetricTrace {
  /** e.g. 'cash', 'hype', 'trust', 'model:model-1:demandBase'. */
  metric: string;
  before: number;
  after: number;
  contributions: Contribution[];
}

export interface QuarterReport {
  quarter: number;
  traces: MetricTrace[];
  headlines: string[];
  /** Rejected/invalid actions land here — no silent failures, ever. */
  warnings: string[];
  /** 1-based rank of the player's best model on the raw benchmark. */
  benchmarkRank: number;
  /** 1-based rank of the player's best model on capability-per-dollar. */
  pricePerfRank: number;
  /** Exact shared quarter books for the player and every rival. */
  actorFinance: ActorQuarterFinanceStats[];
}

export interface QuarterResult {
  state: GameState;
  report: QuarterReport;
}

export interface ActionResult {
  state: GameState;
  warnings: string[];
  actorActions: ActorActionOutcome[];
  /** Transient accepted model-laboratory outcomes for external adapters. */
  modelLabEvents: ModelLabDomainEvent[];
  /** Accepted current-rules capital transitions from this instant action batch.
   * Legacy action results omit the field to preserve their exact shape. */
  researchTalentFinance?: ActorResearchTalentFinanceDay[];
}

/**
 * Exact current-rules evidence from one settled actor-day. This adapter record
 * is transient: it is detached from both the input and returned state, and it
 * is never part of the durable save model. External telemetry can therefore
 * use the domain results without reconstructing resource grants or cap-table
 * changes from an actor's final state.
 */
export interface ActorResearchTalentFinanceDay {
  readonly day: number;
  readonly actorId: string;
  readonly actorKind: 'player' | 'rival';
  /** Compatibility company facts after every book for the day is closed. */
  readonly cash: number;
  readonly valuation: number;
  readonly ownershipFraction: number;
  /** Exact funded-program and aggregate-talent settlement for this actor. */
  readonly research?: ActorResearchTalentDayResult;
  /** Portfolio at the start of research settlement, for exact effect traces. */
  readonly researchBefore?: ResearchPortfolioState;
  /** Included only when the daily funding lifecycle emitted a transition. */
  readonly funding?: ActorFundingDayResult;
  /** Opening or changed capital, not a repeated daily durable-state mirror. */
  readonly capital?: CompanyCapitalState;
  /** Public-incumbent authority transitions emitted for this actor-day. */
  readonly incumbentFinance?: ActorIncumbentFinanceDay;
}

interface ActorIncumbentFinanceEventBase {
  readonly actorId: string;
  readonly day: number;
}

export type ActorIncumbentFinanceEvent =
  | (ActorIncumbentFinanceEventBase & {
      readonly kind: 'budget-requested';
      readonly request: IncumbentCapitalBudgetRequest;
      readonly amount: number;
    })
  | (ActorIncumbentFinanceEventBase & {
      readonly kind: 'budget-approved';
      readonly requestId: string;
      readonly amount: number;
      readonly capitalBudgetTrace: IncumbentFinanceMetricTrace;
    })
  | (ActorIncumbentFinanceEventBase & {
      readonly kind: 'obligations-settled';
      readonly amount: number;
      readonly operatingCashTrace: IncumbentFinanceMetricTrace;
    })
  | (ActorIncumbentFinanceEventBase & {
      readonly kind: 'program-commitment-accepted';
      readonly programId: string;
      readonly amount: number;
      /** Authorization evidence only. Research settlement owns the cash debit. */
      readonly committedCapitalTrace: IncumbentFinanceMetricTrace;
    })
  | (ActorIncumbentFinanceEventBase & {
      readonly kind: 'program-commitment-rejected';
      readonly programId: string;
      readonly amount: number;
      readonly reason: IncumbentProgramSpendRejection;
    });

export interface ActorIncumbentFinanceDay {
  readonly state: IncumbentFinanceState;
  readonly events: readonly ActorIncumbentFinanceEvent[];
}

export interface DayResult {
  state: GameState;
  dayStats: DayStats;
  /** Notable happenings this day, for the real-time notification feed. */
  events: GameEvent[];
  /** Every player and rival command attempted during this tick. */
  actorActions: ActorActionOutcome[];
  /** Every autonomous program decision made during this tick. */
  rivalDecisions: RivalDecisionTelemetry[];
  /** New model-laboratory outcomes from this day only. */
  modelLabEvents: ModelLabDomainEvent[];
  /** Settled rich-model perception changes from this day only. */
  modelPerceptionUpdates: EarnedPerceptionUpdate[];
  /** Current-ruleset cohort, usage, retention, and billing settlement. */
  userEconomy?: UserEconomyDay;
  /** Current-ruleset consent, corpus-quality, and synthetic-data settlement. */
  dataEconomy?: DataEconomyDay;
  /** Current-rules research, talent, and finance settlement evidence only. */
  researchTalentFinance?: ActorResearchTalentFinanceDay[];
  /** Present only when this day closed a quarter. */
  quarterReport?: QuarterReport;
}

/** Durable commercial and data assets for one lab. */
export interface ActorDataEconomyState {
  actorId: string;
  /** Immutable published terms. Cohorts keep the exact plan ID they accepted. */
  subscriptionPlans: SubscriptionPlan[];
  /** Public reprice history consumed by loyalty and telemetry. */
  subscriptionPriceChanges: SubscriptionPriceChangeFact[];
  corpus: DataCorpus;
  /** The durable, actor-selected corpus view used by later training runs. */
  corpusSelection: {
    selectedSourceIds: string[];
    curationStrength: number;
  };
  syntheticPrograms: SyntheticDataProgram[];
  nextSubscriptionPlanSequence: number;
  nextSyntheticProgramSequence: number;
  latestCorpusQuality?: CorpusQualityOutcome;
}

/** Global data-economy registry keyed by actor ID. */
export interface DataEconomyState {
  actors: ActorDataEconomyState[];
}

/** In-progress quarter bookkeeping so daily ticks can build an exact
 * quarter-end attribution report (trace invariant holds over the quarter). */
export interface QuarterAccrual {
  /** Metric name -> value at the start of the quarter. */
  startValues: Record<string, number>;
  /** Metric name -> contributions accumulated so far this quarter. */
  contributions: Record<string, Contribution[]>;
  headlines: string[];
  warnings: string[];
}

export type CrownEndingId =
  | 'frontierLab'
  | 'efficientUtility'
  | 'openEcosystem'
  | 'trustedEnterprise';

export type FailureEndingId =
  | 'bankrupt'
  | 'operatingCollapse'
  | 'marketIrrelevance';

export type EndingId =
  | FailureEndingId
  | CrownEndingId
  | 'alsoRan';

export interface EndingContext {
  /** Player share of the active market, 0..1, at evaluation time. */
  marketShare: number;
}

export interface EndingEvaluation {
  /** The headline ending (hard failures beat wins; among wins, the strongest claim). */
  primary: EndingId;
  /** Every victory condition met — a run can earn several crowns. */
  achieved: CrownEndingId[];
}

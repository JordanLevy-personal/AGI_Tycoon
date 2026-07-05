// Domain model for the AGI Tycoon simulation engine.
// The engine is pure TypeScript with zero React imports: `runQuarter` is a pure
// function of (state, actions, rng) and returns a new state plus a QuarterReport
// whose attribution traces must exactly account for every metric change.

export type Rng = () => number;

export type Segment = 'developers' | 'enterprise' | 'massMarket';

export type ModelStatus = 'training' | 'ready' | 'serving' | 'openWeights' | 'deprecated';

export interface ModelStats {
  /** Benchmark capability, ~0-100 scale, driven by the scaling law. */
  capability: number;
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
  /** Capability achieved by pretraining alone — anchors the post-train ceiling. */
  baseCapability: number;
  investedPretrainCompute: number;
  investedPosttrainCompute: number;
  /** Data quality (D) and algorithmic efficiency (A) captured at train time. */
  dataQuality: number;
  algoEfficiency: number;
  /** API price in $ per 1M tokens. */
  price: number;
  /** Inference compute units allocated this quarter. */
  allocatedCompute: number;
  /** Accumulated adoption: M tokens/quarter demanded at the reference price. */
  demandBase: number;
  releasedQuarter?: number;
  lifetime: { revenue: number; cost: number };
}

export interface TrainingRun {
  id: string;
  kind: 'pretrain' | 'posttrain';
  /** The model being created (pretrain) or improved (posttrain). */
  modelId: string;
  /** Dev-compute units allocated to this run per quarter. */
  computePerQuarter: number;
  /** Pretrain runs complete when investedCompute >= targetCompute. */
  targetCompute: number;
  investedCompute: number;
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

export interface ResearchState {
  focusNodeId?: string;
  /** Research points accumulated per node id. */
  progress: Record<string, number>;
  unlocked: string[];
  multipliers: EconomyMultipliers;
}

export interface Company {
  cash: number;
  /** Total compute units owned; allocatable across training/inference/research. */
  computeCapacity: number;
  /** Public interest, 0-100, decays each quarter without wins. */
  hype: number;
  /** 0-100. Outages and incidents burn it; safety work rebuilds it. */
  trust: number;
  /** Fraction of the company still owned by the player (dilution tracking). */
  ownershipFraction: number;
  valuation: number;
  /** Ecosystem adoption (0+): grown by open-weights releases, boosts all demand. */
  ecosystem: number;
}

export type RivalStrategy = 'frontier' | 'cheap' | 'open' | 'enterprise';

export interface Rival {
  id: string;
  name: string;
  strategy: RivalStrategy;
  modelName: string;
  /** Version number encoded in the served model name, bumped on releases. */
  modelVersion: number;
  capability: number;
  price: number;
  hype: number;
  lastReleaseQuarter: number;
}

export interface MarketState {
  /** Current benchmark saturates when any lab's capability reaches it. */
  benchmarkCeiling: number;
  /** Incremented each time a saturated benchmark is replaced by a harder one. */
  benchmarkGeneration: number;
}

export interface GameState {
  quarter: number;
  seed: number;
  company: Company;
  models: ModelEntity[];
  trainingRuns: TrainingRun[];
  research: ResearchState;
  rivals: Rival[];
  market: MarketState;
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
      /** Total effective-compute budget the run needs to complete. */
      targetCompute: number;
      /** Dev-compute units per quarter dedicated to the run. */
      computePerQuarter: number;
    }
  | { type: 'startPosttrain'; modelId: string; computePerQuarter: number; targetCompute: number }
  | { type: 'deploy'; modelId: string; price: number; allocatedCompute: number }
  | { type: 'setPrice'; modelId: string; price: number }
  | { type: 'setAllocation'; modelId: string; allocatedCompute: number }
  | { type: 'deprecate'; modelId: string }
  | { type: 'releaseOpenWeights'; modelId: string }
  | { type: 'buyCompute'; units: number }
  | { type: 'setResearchFocus'; nodeId: string };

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
}

export interface QuarterResult {
  state: GameState;
  report: QuarterReport;
}

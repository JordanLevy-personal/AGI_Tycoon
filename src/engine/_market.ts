import {
  BENCHMARK_CEILING_STEP,
  CHEAP_RIVAL_PRICE_CUT,
  DAYS_PER_QUARTER,
  GPU_LEAD_TIME_DAYS,
  GPU_LEAD_TIME_MAX_DAYS,
  GPU_MARKET_SUPPLY_BASE,
  GPU_PRICE,
  GPU_PRICE_ADJUST_PER_DAY,
  GPU_RENT_BAND_MAX,
  GPU_RENT_BAND_MIN,
  GPU_RENT_PER_QUARTER,
  GPU_SCARCITY_CURVE,
  GPU_SUPPLY_GROWTH,
  RIVAL_ALIGNMENT_RATIO,
  RIVAL_CATCHUP_WEIGHT,
  RIVAL_GROWTH,
  RIVAL_KNOWLEDGE_RATIO,
  RIVAL_RELEASE_INTERVAL,
  MOMENTUM_DECAY_DAILY,
  MOMENTUM_ON_RELEASE,
} from './constants';
import { bestRentQuote, rentableCapacity } from './_hyperscalers';
import {
  gpuSpotPriceTarget,
  initialGpuProducer,
  producerBacklogQuarters,
  quotedEtaDays,
} from './_producer';
import { playerLabName } from './state';
import type {
  GameState,
  GpuMarketState,
  Hyperscaler,
  LeaderboardEntry,
  MarketState,
  ModelEntity,
  Rival,
} from './types';

/**
 * A model is on the public boards once customers can actually buy it.
 *
 * A finished pretrain sitting in `ready` is an announcement, not a product:
 * it earns completion hype, and nothing else. It used to count here, which
 * meant finishing a frontier run seized benchmark rank #1 and switched on the
 * leader halo — real contested demand, landing on whatever the lab happened to
 * be *serving* that day, for a model nobody could reach. Rivals have always
 * been measured this way (a rival's published `capability` only moves when it
 * deploys); this is the player held to the same rule.
 */
const _BOARD_STATUSES = new Set<ModelEntity['status']>(['serving', 'openWeights']);

/** Is this model on the public boards — capability, knowledge, alignment,
 * capability-per-dollar? One predicate, so the boards can never disagree. */
export function isBoardEligible(model: ModelEntity): boolean {
  return _BOARD_STATUSES.has(model.status);
}

/**
 * Which rivals still count on the capability board.
 *
 * A lab that exits shelving its weights takes its model off the board with
 * it — that frontier is gone, and whoever is left moves up. A lab that opens
 * its weights on the way out leaves them behind: the bar it set is public and
 * permanent, so beating it is still work even though nobody is selling it.
 */
export function benchmarkEligibleRivals(rivals: readonly Rival[]): Rival[] {
  return rivals.filter(
    (rival) =>
      rival.solvency?.status !== 'exited' ||
      rival.solvency.legacy === 'openWeights',
  );
}

/** Nothing an exited lab shipped is for sale, so nothing it shipped has a
 * capability-per-dollar. */
export function pricePerfEligibleRivals(rivals: readonly Rival[]): Rival[] {
  return rivals.filter((rival) => rival.solvency?.status !== 'exited');
}

export function benchmarkLeaderboard(state: GameState): LeaderboardEntry[] {
  const rivalEntries = benchmarkEligibleRivals(state.rivals).map((rival) =>
    _rivalBenchmarkEntry(rival),
  );
  return _sortLeaderboard([...rivalEntries, ..._playerBenchmarkEntries(state.models, playerLabName(state))]);
}

export function pricePerfLeaderboard(state: GameState): LeaderboardEntry[] {
  const rivalEntries = pricePerfEligibleRivals(state.rivals).map((rival) =>
    _rivalPricePerfEntry(rival),
  );
  return _sortLeaderboard([...rivalEntries, ..._playerPricePerfEntries(state.models, playerLabName(state))]);
}

export function knowledgeLeaderboard(state: GameState): LeaderboardEntry[] {
  return _benchLeaderboard(state, (model) => model.stats.knowledge, rivalKnowledge);
}

export function alignmentLeaderboard(state: GameState): LeaderboardEntry[] {
  return _benchLeaderboard(state, (model) => model.stats.alignment, rivalAlignment);
}

/** Rivals publish a single capability number; their split-bench scores are
 * derived, never stored: knowledge-tilted above, alignment-tilted below. */
export function rivalKnowledge(rival: Rival): number {
  return rival.capability * RIVAL_KNOWLEDGE_RATIO;
}

export function rivalAlignment(rival: Rival): number {
  return rival.capability * RIVAL_ALIGNMENT_RATIO;
}

export function playerBenchmarkRank(state: GameState): number {
  const rivals = benchmarkEligibleRivals(state.rivals);
  const playerBest = _bestPlayerBenchmarkEntry(state.models);
  if (!playerBest) {
    return rivals.length + 1;
  }
  return 1 + rivals.filter((rival) => rival.capability > playerBest.score).length;
}

export function playerPricePerfRank(state: GameState): number {
  const rivals = pricePerfEligibleRivals(state.rivals);
  const playerBest = _bestPlayerPricePerfEntry(state.models);
  if (!playerBest) {
    return rivals.length + 1;
  }
  return 1 + rivals.filter((rival) => _pricePerfScore(rival.capability, rival.price) > playerBest.score).length;
}

export function advanceRivals(rivals: Rival[], quarter: number): { rivals: Rival[]; headlines: string[] } {
  return applyRivalReleases(advanceRivalsDaily(rivals), quarter);
}

export function advanceRivalsDaily(
  rivals: Rival[],
  playerBestCapability?: number,
  elapsedDaysInQuarter = 0,
): Rival[] {
  return rivals.map((rival) => ({
    ...rival,
    capability:
      rival.capability +
      (RIVAL_GROWTH[rival.strategy] / DAYS_PER_QUARTER) *
        _catchupMultiplier(rival, playerBestCapability, elapsedDaysInQuarter),
    price: rival.strategy === 'cheap' ? rival.price * CHEAP_RIVAL_PRICE_CUT ** (1 / DAYS_PER_QUARTER) : rival.price,
    momentum: rival.momentum * MOMENTUM_DECAY_DAILY,
  }));
}

export function applyRivalReleases(rivals: Rival[], quarter: number): { rivals: Rival[]; headlines: string[] } {
  const headlines: string[] = [];
  const advanced = rivals.map((rival) => {
    const modelVersion =
      quarter - rival.lastReleaseQuarter >= RIVAL_RELEASE_INTERVAL ? rival.modelVersion + 1 : rival.modelVersion;
    const released = modelVersion !== rival.modelVersion;
    const next: Rival = {
      ...rival,
      modelVersion,
      modelName: released ? _versionedModelName(rival.modelName, modelVersion) : rival.modelName,
      lastReleaseQuarter: released ? quarter : rival.lastReleaseQuarter,
      momentum: released ? rival.momentum + MOMENTUM_ON_RELEASE : rival.momentum,
    };

    if (released) {
      headlines.push(`${rival.name} released ${next.modelName}.`);
    }

    return next;
  });

  return { rivals: advanced, headlines };
}

// --- The compute market's headline quotes (v2) -------------------------------
//
// The substance moved out of this file in compute market v2: the order book
// lives in `_producer.ts` and the rental pools in `_hyperscalers.ts`. What is
// left here is the once-a-day re-quote that stitches the two together into the
// numbers a Compute tab puts at the top — plus the Cycle 3 scarcity curves,
// kept alive purely so a Cycle 3 save can be normalized on load.
//
// `simulation.ts` owns *when* the re-quote runs (once a day, last thing in the
// tick, so no lab gets better terms for acting earlier in the day).

/** Legacy: the Cycle 3 shelf capacity for a quarter. Save-normalize only. */
export function gpuStockReference(quarter: number): number {
  return GPU_MARKET_SUPPLY_BASE * GPU_SUPPLY_GROWTH ** Math.max(0, quarter - 1);
}

/** Legacy: 0 on a full Cycle 3 shelf, 1 when it was sold out. Save-normalize
 * only — v2 has no shelf of purchasable stock to be scarce. */
export function gpuMarketScarcity(availableSupply: number, quarter: number): number {
  const reference = gpuStockReference(quarter);
  if (reference <= 0) {
    return 1;
  }
  return Math.min(1, Math.max(0, 1 - availableSupply / reference));
}

/** Legacy: the Cycle 3 lead-time curve, superseded by a lead time DERIVED from
 * queue position (`orderEtaDays`). Retained for the save-normalize path. */
export function gpuLeadTimeDays(scarcity: number): number {
  return Math.round(
    _band(GPU_LEAD_TIME_DAYS, GPU_LEAD_TIME_MAX_DAYS, scarcity),
  );
}

/** Legacy: the Cycle 3 market-wide rental band, superseded by per-hyperscaler
 * utilization quotes. Retained for the save-normalize path. */
export function gpuRentPerQuarter(scarcity: number): number {
  return GPU_RENT_PER_QUARTER * _band(GPU_RENT_BAND_MIN, GPU_RENT_BAND_MAX, scarcity);
}

/**
 * One day of headline quotes.
 *
 * Price *eases* toward the backlog-depth target so the Compute tab shows a
 * trend a player can plan against; the queue wait and the rental rate are
 * quoted fresh, because those are terms, not a traded price.
 */
export function advanceGpuMarketDaily(
  market: GpuMarketState,
  hyperscalers: readonly Hyperscaler[],
  quarter: number,
): void {
  const target = gpuSpotPriceTarget(
    producerBacklogQuarters(market.producer),
    quarter,
  );
  market.pricePerGpu += (target - market.pricePerGpu) * GPU_PRICE_ADJUST_PER_DAY;
  market.leadTimeDays = quotedEtaDays(market.producer, 0);
  market.availableSupply = rentableCapacity(hyperscalers);
  market.rentPerQuarter = bestRentQuote(hyperscalers);
}

/** A fresh market: empty order book, base price, an idle rental market. */
export function initialGpuMarket(hyperscalers: readonly Hyperscaler[]): GpuMarketState {
  const producer = initialGpuProducer();
  return {
    pricePerGpu: GPU_PRICE,
    availableSupply: rentableCapacity(hyperscalers),
    leadTimeDays: quotedEtaDays(producer, 0),
    rentPerQuarter: bestRentQuote(hyperscalers),
    producer,
  };
}

/** Lerp across a band on a *curved* pressure. */
function _band(min: number, max: number, pressure: number): number {
  const bounded = Math.min(1, Math.max(0, pressure));
  return min + (max - min) * bounded ** GPU_SCARCITY_CURVE;
}

export function checkSaturation(market: MarketState, maxCapability: number): { market: MarketState; headline?: string } {
  if (maxCapability >= market.benchmarkCeiling) {
    return {
      market: {
        ...market,
        benchmarkCeiling: market.benchmarkCeiling + BENCHMARK_CEILING_STEP,
        benchmarkGeneration: market.benchmarkGeneration + 1,
      },
      headline: `A new benchmark generation replaces the saturated benchmark.`,
    };
  }

  return { market: { ...market } };
}

function _benchLeaderboard(
  state: GameState,
  playerScore: (model: ModelEntity) => number,
  rivalScore: (rival: Rival) => number,
): LeaderboardEntry[] {
  const rivalEntries = benchmarkEligibleRivals(state.rivals).map((rival) => ({
    lab: rival.name,
    model: rival.modelName,
    score: rivalScore(rival),
    isPlayer: false,
  }));
  const playerEntries = state.models
    .filter(isBoardEligible)
    .map((model) => ({
      lab: playerLabName(state),
      model: model.name,
      score: playerScore(model),
      isPlayer: true,
    }));
  return _sortLeaderboard([...rivalEntries, ...playerEntries]);
}

function _bestPlayerBenchmarkEntry(models: ModelEntity[]): LeaderboardEntry | undefined {
  return _playerBenchmarkEntries(models).reduce<LeaderboardEntry | undefined>(
    (current, entry) => (!current || entry.score > current.score ? entry : current),
    undefined,
  );
}

function _bestPlayerPricePerfEntry(models: ModelEntity[]): LeaderboardEntry | undefined {
  return _playerPricePerfEntries(models).reduce<LeaderboardEntry | undefined>(
    (current, entry) => (!current || entry.score > current.score ? entry : current),
    undefined,
  );
}

function _playerBenchmarkEntries(models: ModelEntity[], lab = 'You'): LeaderboardEntry[] {
  return models
    .filter(isBoardEligible)
    .map((model) => ({
      lab,
      model: model.name,
      score: model.stats.capability,
      isPlayer: true,
    }));
}

function _playerPricePerfEntries(models: ModelEntity[], lab = 'You'): LeaderboardEntry[] {
  return models
    .filter((model) => isBoardEligible(model) && model.price > 0)
    .map((model) => ({
      lab,
      model: model.name,
      score: _pricePerfScore(model.stats.capability, model.price),
      isPlayer: true,
    }));
}

function _rivalBenchmarkEntry(rival: Rival): LeaderboardEntry {
  return {
    lab: rival.name,
    model: rival.modelName,
    score: rival.capability,
    isPlayer: false,
  };
}

function _rivalPricePerfEntry(rival: Rival): LeaderboardEntry {
  return {
    lab: rival.name,
    model: rival.modelName,
    score: _pricePerfScore(rival.capability, rival.price),
    isPlayer: false,
  };
}

function _pricePerfScore(capability: number, price: number): number {
  return capability / price;
}

function _sortLeaderboard(entries: LeaderboardEntry[]): LeaderboardEntry[] {
  return [...entries].sort((a, b) => b.score - a.score);
}

function _catchupMultiplier(
  rival: Rival,
  playerBestCapability: number | undefined,
  elapsedDaysInQuarter: number,
): number {
  if (playerBestCapability === undefined) {
    return 1;
  }
  const baseDailyGrowth = RIVAL_GROWTH[rival.strategy] / DAYS_PER_QUARTER;
  const elapsedPlainGrowth = Math.max(0, elapsedDaysInQuarter) * baseDailyGrowth;
  const catchupPerPoint = RIVAL_CATCHUP_WEIGHT / 50;
  const denominator = 1 - elapsedPlainGrowth * catchupPerPoint;
  const quarterStartCapability =
    denominator > 0
      ? (rival.capability - elapsedPlainGrowth - elapsedPlainGrowth * catchupPerPoint * playerBestCapability) /
        denominator
      : rival.capability;
  return 1 + RIVAL_CATCHUP_WEIGHT * Math.max(0, playerBestCapability - quarterStartCapability) / 50;
}

function _versionedModelName(modelName: string, version: number): string {
  return /\d+$/.test(modelName) ? modelName.replace(/\d+$/, String(version)) : `${modelName}-${version}`;
}

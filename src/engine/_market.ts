import {
  BENCHMARK_CEILING_STEP,
  CHEAP_RIVAL_PRICE_CUT,
  DAYS_PER_QUARTER,
  GPU_LEAD_TIME_DAYS,
  GPU_LEAD_TIME_MAX_DAYS,
  GPU_MARKET_SUPPLY_BASE,
  GPU_PRICE,
  GPU_PRICE_ADJUST_PER_DAY,
  GPU_PRICE_BAND_MAX,
  GPU_PRICE_BAND_MIN,
  GPU_PRICE_DRIFT,
  GPU_RENT_BAND_MAX,
  GPU_RENT_BAND_MIN,
  GPU_RENT_PER_QUARTER,
  GPU_SCARCITY_CURVE,
  GPU_SUPPLY_GROWTH,
  GPU_SUPPLY_PRODUCTION_SHARE,
  GPU_SUPPLY_TRICKLE_SHARE,
  RIVAL_ALIGNMENT_RATIO,
  RIVAL_CATCHUP_WEIGHT,
  RIVAL_GROWTH,
  RIVAL_KNOWLEDGE_RATIO,
  RIVAL_RELEASE_INTERVAL,
  MOMENTUM_DECAY_DAILY,
  MOMENTUM_ON_RELEASE,
} from './constants';
import { gpuRestockVariance } from './rng';
import { playerLabName } from './state';
import type {
  GameState,
  GpuMarketState,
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

// --- The shared compute market (Cycle 3) ------------------------------------
//
// One shelf, five labs. Purchases take units off it permanently; rentals hold
// units off it until they are handed back. What is left is the only state the
// market has, and `gpuMarketScarcity` turns it into the one signal that the
// spot price, the delivery lead time, and the rental rate all read.
//
// The curves live here, pure and separately testable; `simulation.ts` owns
// *when* they are applied (once a day, after every actor has placed its
// orders, so no lab gets a better price for acting earlier in the tick).

/** The shelf capacity the market is sized against in a given quarter. */
export function gpuStockReference(quarter: number): number {
  return GPU_MARKET_SUPPLY_BASE * GPU_SUPPLY_GROWTH ** Math.max(0, quarter - 1);
}

/** 0 on a full shelf, 1 when it is sold out. Linear in what is left, so the
 * number itself stays readable; the bite comes from `_scarcityResponse`. */
export function gpuMarketScarcity(availableSupply: number, quarter: number): number {
  const reference = gpuStockReference(quarter);
  if (reference <= 0) {
    return 1;
  }
  return Math.min(1, Math.max(0, 1 - availableSupply / reference));
}

/** Where the spot price wants to be today, before the daily easing. */
export function gpuSpotPriceTarget(scarcity: number, quarter: number): number {
  const base = GPU_PRICE * GPU_PRICE_DRIFT ** Math.max(0, quarter - 1);
  return base * _band(GPU_PRICE_BAND_MIN, GPU_PRICE_BAND_MAX, scarcity);
}

/** Delivery lead time in whole days. A tight market queues you, it does not
 * turn you away — which is why this is the number that hurts, not a refusal. */
export function gpuLeadTimeDays(scarcity: number): number {
  return Math.round(
    _band(GPU_LEAD_TIME_DAYS, GPU_LEAD_TIME_MAX_DAYS, scarcity),
  );
}

/** The live hyperscaler rate, inside its band. */
export function gpuRentPerQuarter(scarcity: number): number {
  return GPU_RENT_PER_QUARTER * _band(GPU_RENT_BAND_MIN, GPU_RENT_BAND_MAX, scarcity);
}

/** Take units off the shelf. Returns what the shelf could actually fill, which
 * is the whole point of a contested market. */
export function drawGpuSupply(market: GpuMarketState, requested: number): number {
  const filled = Math.max(0, Math.min(requested, market.availableSupply));
  market.availableSupply = Math.max(0, market.availableSupply - filled);
  return filled;
}

/** Hand units back: a rental released, a fleet fire-sold out of a dead lab.
 * Uncapped, because these are real machines that already exist — only *new*
 * production is throttled by what the shelf can hold. */
export function returnGpuSupply(market: GpuMarketState, count: number): void {
  if (count > 0) {
    market.availableSupply += count;
  }
}

/** New units off the line. Capped at the reference shelf: a market that
 * already has a quarter of stock sitting idle does not keep making more. */
function _produceGpuSupply(
  market: GpuMarketState,
  count: number,
  quarter: number,
): void {
  const room = gpuStockReference(quarter) - market.availableSupply;
  if (room > 0) {
    market.availableSupply += Math.min(count, room);
  }
}

/**
 * One day of the compute market: the day's production lands, then price, lead
 * time, and rent ease toward today's scarcity. Price eases rather than jumping
 * so the Compute tab shows a trend a player can plan against; lead time and
 * rent are quoted fresh, because those are terms, not a traded price.
 */
export function advanceGpuMarketDaily(market: GpuMarketState, quarter: number): void {
  _produceGpuSupply(
    market,
    (_quarterlyProduction(quarter) * GPU_SUPPLY_TRICKLE_SHARE) / DAYS_PER_QUARTER,
    quarter,
  );

  const scarcity = gpuMarketScarcity(market.availableSupply, quarter);
  const target = gpuSpotPriceTarget(scarcity, quarter);
  market.pricePerGpu += (target - market.pricePerGpu) * GPU_PRICE_ADJUST_PER_DAY;
  market.leadTimeDays = gpuLeadTimeDays(scarcity);
  market.rentPerQuarter = gpuRentPerQuarter(scarcity);
}

/** The quarterly production batch, with its seeded quantity variance. */
export function restockGpuMarketQuarterly(
  market: GpuMarketState,
  nextQuarter: number,
  seed: number,
): void {
  _produceGpuSupply(
    market,
    _quarterlyProduction(nextQuarter) *
      (1 - GPU_SUPPLY_TRICKLE_SHARE) *
      gpuRestockVariance(seed, nextQuarter),
    nextQuarter,
  );
}

/** New units the fabs make in one quarter. */
function _quarterlyProduction(quarter: number): number {
  return gpuStockReference(quarter) * GPU_SUPPLY_PRODUCTION_SHARE;
}

/** A fresh market: full shelf, base price, best-case terms. */
export function initialGpuMarket(): GpuMarketState {
  return {
    pricePerGpu: GPU_PRICE,
    availableSupply: GPU_MARKET_SUPPLY_BASE,
    leadTimeDays: gpuLeadTimeDays(0),
    rentPerQuarter: gpuRentPerQuarter(0),
  };
}

/** Lerp across a band on the *curved* scarcity, so a half-empty shelf is a
 * mild inconvenience and a nearly sold-out one is the story of the quarter. */
function _band(min: number, max: number, scarcity: number): number {
  const bounded = Math.min(1, Math.max(0, scarcity));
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

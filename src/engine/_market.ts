import {
  BENCHMARK_CEILING_STEP,
  CHEAP_RIVAL_PRICE_CUT,
  DAYS_PER_QUARTER,
  RIVAL_ALIGNMENT_RATIO,
  RIVAL_CATCHUP_WEIGHT,
  RIVAL_GROWTH,
  RIVAL_KNOWLEDGE_RATIO,
  RIVAL_RELEASE_INTERVAL,
  MOMENTUM_DECAY_DAILY,
  MOMENTUM_ON_RELEASE,
} from './constants';
import type { GameState, LeaderboardEntry, MarketState, ModelEntity, Rival } from './types';

const _BENCHMARK_STATUSES = new Set<ModelEntity['status']>(['serving', 'openWeights', 'ready']);
const _PRICE_PERF_STATUSES = new Set<ModelEntity['status']>(['serving', 'openWeights']);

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
  return _sortLeaderboard([...rivalEntries, ..._playerBenchmarkEntries(state.models)]);
}

export function pricePerfLeaderboard(state: GameState): LeaderboardEntry[] {
  const rivalEntries = pricePerfEligibleRivals(state.rivals).map((rival) =>
    _rivalPricePerfEntry(rival),
  );
  return _sortLeaderboard([...rivalEntries, ..._playerPricePerfEntries(state.models)]);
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
    .filter((model) => _BENCHMARK_STATUSES.has(model.status))
    .map((model) => ({
      lab: 'You',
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

function _playerBenchmarkEntries(models: ModelEntity[]): LeaderboardEntry[] {
  return models
    .filter((model) => _BENCHMARK_STATUSES.has(model.status))
    .map((model) => ({
      lab: 'You',
      model: model.name,
      score: model.stats.capability,
      isPlayer: true,
    }));
}

function _playerPricePerfEntries(models: ModelEntity[]): LeaderboardEntry[] {
  return models
    .filter((model) => _PRICE_PERF_STATUSES.has(model.status) && model.price > 0)
    .map((model) => ({
      lab: 'You',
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

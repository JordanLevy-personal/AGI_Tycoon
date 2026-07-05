import {
  BENCHMARK_CEILING_STEP,
  CHEAP_RIVAL_PRICE_CUT,
  RIVAL_GROWTH,
  RIVAL_RELEASE_INTERVAL,
} from './constants';
import type { GameState, LeaderboardEntry, MarketState, ModelEntity, Rival } from './types';

const _BENCHMARK_STATUSES = new Set<ModelEntity['status']>(['serving', 'openWeights', 'ready']);
const _PRICE_PERF_STATUSES = new Set<ModelEntity['status']>(['serving', 'openWeights']);

export function benchmarkLeaderboard(state: GameState): LeaderboardEntry[] {
  const rivalEntries = state.rivals.map((rival) => _rivalBenchmarkEntry(rival));
  const playerEntry = _bestPlayerBenchmarkEntry(state.models);
  return _sortLeaderboard(playerEntry ? [...rivalEntries, playerEntry] : rivalEntries);
}

export function pricePerfLeaderboard(state: GameState): LeaderboardEntry[] {
  const rivalEntries = state.rivals.map((rival) => _rivalPricePerfEntry(rival));
  const playerEntry = _bestPlayerPricePerfEntry(state.models);
  return _sortLeaderboard(playerEntry ? [...rivalEntries, playerEntry] : rivalEntries);
}

export function playerBenchmarkRank(state: GameState): number {
  const playerBest = _bestPlayerBenchmarkEntry(state.models);
  if (!playerBest) {
    return state.rivals.length + 1;
  }
  return 1 + state.rivals.filter((rival) => rival.capability > playerBest.score).length;
}

export function playerPricePerfRank(state: GameState): number {
  const playerBest = _bestPlayerPricePerfEntry(state.models);
  if (!playerBest) {
    return state.rivals.length + 1;
  }
  return 1 + state.rivals.filter((rival) => _pricePerfScore(rival.capability, rival.price) > playerBest.score).length;
}

export function advanceRivals(rivals: Rival[], quarter: number): { rivals: Rival[]; headlines: string[] } {
  const headlines: string[] = [];
  const advanced = rivals.map((rival) => {
    const modelVersion =
      quarter - rival.lastReleaseQuarter >= RIVAL_RELEASE_INTERVAL ? rival.modelVersion + 1 : rival.modelVersion;
    const released = modelVersion !== rival.modelVersion;
    const next: Rival = {
      ...rival,
      capability: rival.capability + RIVAL_GROWTH[rival.strategy],
      price: rival.strategy === 'cheap' ? rival.price * CHEAP_RIVAL_PRICE_CUT : rival.price,
      modelVersion,
      modelName: released ? _versionedModelName(rival.modelName, modelVersion) : rival.modelName,
      lastReleaseQuarter: released ? quarter : rival.lastReleaseQuarter,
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
        benchmarkCeiling: market.benchmarkCeiling + BENCHMARK_CEILING_STEP,
        benchmarkGeneration: market.benchmarkGeneration + 1,
      },
      headline: `A new benchmark generation replaces the saturated benchmark.`,
    };
  }

  return { market: { ...market } };
}

function _bestPlayerBenchmarkEntry(models: ModelEntity[]): LeaderboardEntry | undefined {
  const best = models
    .filter((model) => _BENCHMARK_STATUSES.has(model.status))
    .reduce<ModelEntity | undefined>(
      (current, model) => (!current || model.stats.capability > current.stats.capability ? model : current),
      undefined,
    );

  return best
    ? {
        lab: 'You',
        model: best.name,
        score: best.stats.capability,
        isPlayer: true,
      }
    : undefined;
}

function _bestPlayerPricePerfEntry(models: ModelEntity[]): LeaderboardEntry | undefined {
  const best = models
    .filter((model) => _PRICE_PERF_STATUSES.has(model.status) && model.price > 0)
    .reduce<{ model: ModelEntity; score: number } | undefined>((current, model) => {
      const score = _pricePerfScore(model.stats.capability, model.price);
      return !current || score > current.score ? { model, score } : current;
    }, undefined);

  return best
    ? {
        lab: 'You',
        model: best.model.name,
        score: best.score,
        isPlayer: true,
      }
    : undefined;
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

function _versionedModelName(modelName: string, version: number): string {
  return /\d+$/.test(modelName) ? modelName.replace(/\d+$/, String(version)) : `${modelName}-${version}`;
}

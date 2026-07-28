import type { DayStats, GameState } from '../engine/types';
import { sampleGpuMarket, type GpuMarketSample } from './computeMarketSeries';
import { samplePricePerf, type PricePerfSample } from './pricePerfSeries';

/**
 * Two histories the engine does not keep, because it has no reason to: the
 * price/perf board and the GPU shelf are both derived views of a day's state,
 * and the engine only ever holds today's. The store samples them as the tick
 * batch goes past, capped exactly like `dailySeries`.
 */
export interface DailyMarketSeries {
  pricePerf: PricePerfSample[];
  gpuMarket: GpuMarketSample[];
}

/** One simulated day, as the tick batch reports it. */
export interface DailyMarketTick {
  state: GameState;
  dayStats: DayStats;
}

export function emptyDailyMarketSeries(): DailyMarketSeries {
  return { pricePerf: [], gpuMarket: [] };
}

export function appendDailyMarketSeries(
  previous: DailyMarketSeries,
  days: readonly DailyMarketTick[],
  cap: number,
): DailyMarketSeries {
  return {
    pricePerf: [
      ...previous.pricePerf,
      ...days.map((day) => samplePricePerf(day.state, day.dayStats.day)),
    ].slice(-cap),
    gpuMarket: [
      ...previous.gpuMarket,
      ...days.map((day) => sampleGpuMarket(day.state, day.dayStats.day)),
    ].slice(-cap),
  };
}

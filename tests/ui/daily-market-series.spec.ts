import { describe, expect, it } from 'vitest';
import {
  appendDailyMarketSeries,
  emptyDailyMarketSeries,
} from '../../src/ui/dailyMarketSeries';
import { makeRival, makeState } from '../engine/fixtures';
import { makeDayStats } from './fixtures';

function tick(day: number, gpus: number) {
  const state = makeState({ rivals: [makeRival({ id: 'r1' })] });
  state.company.gpus = gpus;
  return { state, dayStats: makeDayStats({ day }) };
}

describe('daily market series', () => {
  it('samples one price/perf and one shelf point per simulated day', () => {
    const next = appendDailyMarketSeries(
      emptyDailyMarketSeries(),
      [tick(1, 100), tick(2, 120)],
      180,
    );

    expect(next.pricePerf.map((point) => point.day)).toEqual([1, 2]);
    expect(next.gpuMarket.map((point) => point.day)).toEqual([1, 2]);
    expect(next.gpuMarket[1].unitsHeld - next.gpuMarket[0].unitsHeld).toBe(20);
  });

  it('appends onto what is already there', () => {
    const first = appendDailyMarketSeries(emptyDailyMarketSeries(), [tick(1, 100)], 180);
    const second = appendDailyMarketSeries(first, [tick(2, 100)], 180);
    expect(second.gpuMarket.map((point) => point.day)).toEqual([1, 2]);
  });

  it('caps both series like the daily stats series', () => {
    const days = Array.from({ length: 12 }, (_, index) => tick(index + 1, 100));
    const capped = appendDailyMarketSeries(emptyDailyMarketSeries(), days, 5);

    expect(capped.pricePerf.map((point) => point.day)).toEqual([8, 9, 10, 11, 12]);
    expect(capped.gpuMarket.map((point) => point.day)).toEqual([8, 9, 10, 11, 12]);
  });

  it('starts empty', () => {
    expect(emptyDailyMarketSeries()).toEqual({ pricePerf: [], gpuMarket: [] });
  });
});

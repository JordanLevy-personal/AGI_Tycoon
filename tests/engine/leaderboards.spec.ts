import { describe, expect, it } from 'vitest';
import {
  benchmarkLeaderboard,
  playerBenchmarkRank,
  pricePerfLeaderboard,
} from '../../src/engine/_market';
import { makeModel, makeRival, makeState } from './fixtures';

// V2.1: the leaderboard is the whole portfolio, not just the flagship.
// Every benchmark-eligible player model gets its own row; rank math still
// keys off the best one.

function portfolioState() {
  return makeState({
    models: [
      makeModel({ id: 'm1', name: 'Nova-1', stats: { capability: 50, knowledge: 60, alignment: 40, efficiency: 50, safety: 50 } }),
      makeModel({ id: 'm2', name: 'Nova-2', stats: { capability: 60, knowledge: 72, alignment: 48, efficiency: 50, safety: 50 }, price: 5 }),
    ],
    rivals: [makeRival({ capability: 55 })],
  });
}

describe('benchmark leaderboard', () => {
  it('lists every eligible player model, sorted with rivals by score', () => {
    const entries = benchmarkLeaderboard(portfolioState());
    const players = entries.filter((e) => e.isPlayer);
    expect(players.map((e) => e.model)).toEqual(expect.arrayContaining(['Nova-1', 'Nova-2']));
    expect(players).toHaveLength(2);
    expect(entries.map((e) => e.model)).toEqual(['Nova-2', 'FM-1', 'Nova-1']);
  });

  it('keeps rank keyed to the best player model', () => {
    expect(playerBenchmarkRank(portfolioState())).toBe(1);
  });
});

describe('price-performance leaderboard', () => {
  it('lists every priced serving player model', () => {
    const entries = pricePerfLeaderboard(portfolioState());
    const players = entries.filter((e) => e.isPlayer);
    expect(players).toHaveLength(2);
    // Nova-2: 60/5 = 12 beats Nova-1: 50/10 = 5 and FM-1: 55/25 = 2.2
    expect(entries[0].model).toBe('Nova-2');
  });
});

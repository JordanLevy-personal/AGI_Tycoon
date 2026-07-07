import { describe, expect, it } from 'vitest';
import {
  benchmarkLeaderboard,
  playerBenchmarkRank,
  pricePerfLeaderboard,
} from '../../src/engine/_market';
import {
  BENCHMARK_CEILING_START,
  BENCHMARK_CEILING_STEP,
  CHEAP_RIVAL_PRICE_CUT,
  HYPE_DECAY,
  HYPE_ON_MODEL_COMPLETE,
  HYPE_RANK_BONUS,
  RIVAL_GROWTH,
  RIVAL_RELEASE_INTERVAL,
} from '../../src/engine/constants';
import { runQuarter } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import { makeModel, makeRival, makeState } from './fixtures';

// Phase 3: the treadmill. Rivals compound every quarter, rank (not raw score)
// is what feeds hype, and benchmarks that saturate get replaced by harder ones.

describe('initial state market', () => {
  it('starts with three rival archetypes and the first benchmark generation', () => {
    const state = createInitialState(1);
    expect(state.rivals).toHaveLength(3);
    const strategies = state.rivals.map((r) => r.strategy).sort();
    expect(strategies).toEqual(['cheap', 'frontier', 'open']);
    expect(state.market.benchmarkCeiling).toBe(BENCHMARK_CEILING_START);
    expect(state.market.benchmarkGeneration).toBe(1);
  });
});

describe('rival progression', () => {
  it('grows each rival by its archetype rate every quarter', () => {
    // No player models: rubber-banding (v2.7) is inert, so the raw
    // archetype rates are observable. Catch-up math is pinned in
    // switching.spec.ts.
    const state = makeState({
      models: [],
      rivals: [
        makeRival({ id: 'r1', strategy: 'frontier', capability: 50 }),
        makeRival({ id: 'r2', name: 'CheapMind', strategy: 'cheap', capability: 30 }),
      ],
    });
    const { state: next } = runQuarter(state, []);
    expect(next.rivals[0].capability).toBeCloseTo(50 + RIVAL_GROWTH.frontier, 6);
    expect(next.rivals[1].capability).toBeCloseTo(30 + RIVAL_GROWTH.cheap, 6);
  });

  it('cheap rivals cut prices multiplicatively each quarter', () => {
    const state = makeState({
      rivals: [makeRival({ strategy: 'cheap', price: 10 })],
    });
    const { state: next } = runQuarter(state, []);
    expect(next.rivals[0].price).toBeCloseTo(10 * CHEAP_RIVAL_PRICE_CUT, 6);
  });

  it('rivals release a new model version on their release cadence, with a headline', () => {
    const state = makeState({
      quarter: RIVAL_RELEASE_INTERVAL + 1,
      rivals: [makeRival({ name: 'FrontierMax', modelVersion: 1, lastReleaseQuarter: 1 })],
    });
    const { state: next, report } = runQuarter(state, []);
    expect(next.rivals[0].modelVersion).toBe(2);
    expect(next.rivals[0].lastReleaseQuarter).toBe(RIVAL_RELEASE_INTERVAL + 1);
    expect(report.headlines.some((h) => h.includes('FrontierMax'))).toBe(true);
  });

  it('never double-releases within the same quarter', () => {
    // Interval 1 (v2.7): rivals ship every quarter, but a lab that already
    // released this quarter does not release again at its close.
    const state = makeState({
      quarter: 2,
      rivals: [makeRival({ modelVersion: 2, lastReleaseQuarter: 2 })],
    });
    const { state: next } = runQuarter(state, []);
    expect(next.rivals[0].modelVersion).toBe(2);
  });
});

describe('leaderboards', () => {
  it('ranks all labs by capability, descending, including the player best model', () => {
    const state = makeState({
      models: [makeModel({ stats: { capability: 40, knowledge: 48, alignment: 32, efficiency: 50, safety: 50 } })],
      rivals: [
        makeRival({ id: 'r1', capability: 60 }),
        makeRival({ id: 'r2', name: 'CheapMind', capability: 30, strategy: 'cheap' }),
      ],
    });
    const board = benchmarkLeaderboard(state);
    expect(board.map((e) => e.score)).toEqual([60, 40, 30]);
    expect(board[1].isPlayer).toBe(true);
    expect(playerBenchmarkRank(state)).toBe(2);
  });

  it('price/performance ranks capability per dollar, letting cheap models beat frontier ones', () => {
    const state = makeState({
      models: [makeModel({ stats: { capability: 40, knowledge: 48, alignment: 32, efficiency: 50, safety: 50 }, price: 2 })],
      rivals: [makeRival({ capability: 60, price: 20 })],
    });
    const board = pricePerfLeaderboard(state);
    expect(board[0].isPlayer).toBe(true); // 40/2 = 20 beats 60/20 = 3
    expect(board[0].score).toBeCloseTo(20, 6);
  });
});

describe('rank-driven hype', () => {
  it('grants the rank bonus only when the player rank improves', () => {
    // Start: player best 30 vs cheap rival 32 => rank 2. The pretrain completes
    // this quarter at ~35.6 while the rival only reaches 33.5 => rank 1.
    const state = makeState({
      models: [
        makeModel({
          stats: { capability: 30, knowledge: 36, alignment: 24, efficiency: 50, safety: 50 },
          baseCapability: 30,
        }),
      ],
      rivals: [makeRival({ strategy: 'cheap', capability: 32 })],
    });
    const { state: next, report } = runQuarter(state, [
      { type: 'startPretrain', name: 'Nova-2', targetGpuDays: 60, reservedGpus: 60 },
    ]);
    expect(report.benchmarkRank).toBe(1);
    expect(next.company.hype).toBeGreaterThan(
      (HYPE_ON_MODEL_COMPLETE + HYPE_RANK_BONUS[0]) * 0.75,
    );
    expect(next.company.hype).toBeLessThanOrEqual(
      HYPE_ON_MODEL_COMPLETE + HYPE_RANK_BONUS[0],
    );
  });

  it('grants no rank bonus when rank is unchanged', () => {
    const state = makeState({
      rivals: [makeRival({ capability: 70 })],
    });
    state.company.hype = 20;
    const { state: next, report } = runQuarter(state, []);
    expect(report.benchmarkRank).toBe(2);
    expect(next.company.hype).toBeCloseTo(20 * HYPE_DECAY, 6);
  });
});

describe('benchmark saturation', () => {
  it('replaces a saturated benchmark with a harder generation and a headline', () => {
    const state = makeState({
      rivals: [makeRival({ strategy: 'frontier', capability: BENCHMARK_CEILING_START - 1 })],
    });
    const { state: next, report } = runQuarter(state, []);
    // frontier growth pushes the leader past the ceiling
    expect(next.market.benchmarkGeneration).toBe(2);
    expect(next.market.benchmarkCeiling).toBe(BENCHMARK_CEILING_START + BENCHMARK_CEILING_STEP);
    expect(report.headlines.some((h) => h.toLowerCase().includes('benchmark'))).toBe(true);
  });

  it('leaves the benchmark alone while unsaturated', () => {
    const { state: next } = runQuarter(makeState(), []);
    expect(next.market.benchmarkGeneration).toBe(1);
    expect(next.market.benchmarkCeiling).toBe(BENCHMARK_CEILING_START);
  });
});

describe('trace invariant holds across portfolio and market quarters', () => {
  it('reconciles every trace in a quarter with deprecation, open release, and rivals', () => {
    const state = makeState({
      models: [
        makeModel({ id: 'm1', demandBase: 50_000 }),
        makeModel({ id: 'm2', name: 'Nova-2', demandBase: 30_000 }),
        makeModel({ id: 'm3', name: 'Nova-3', demandBase: 10_000 }),
      ],
      rivals: [makeRival()],
    });
    state.company.hype = 25;
    const { report } = runQuarter(state, [
      { type: 'deprecate', modelId: 'm3' },
      { type: 'releaseOpenWeights', modelId: 'm2' },
      { type: 'buyGpus', count: 7 },
    ]);
    for (const trace of report.traces) {
      const sum = trace.contributions.reduce((acc, c) => acc + c.amount, 0);
      expect(trace.before + sum, `trace ${trace.metric}`).toBeCloseTo(trace.after, 4);
    }
    expect(report.warnings).toEqual([]);
  });
});

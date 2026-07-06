import { describe, expect, it } from 'vitest';
import {
  CHEAP_RIVAL_PRICE_CUT,
  DAYS_PER_QUARTER,
  DEMAND_GROWTH_PER_TRUST,
  HYPE_DEMAND_WEIGHT,
  PRICE_ELASTICITY,
  REFERENCE_PRICE,
  RIVAL_DEMAND_SCALE,
  RIVAL_GROWTH,
  TAM_GROWTH_PER_QUARTER,
  TAM_START,
} from '../../src/engine/constants';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import { makeRival, makeState } from './fixtures';

// V2.4: the market moves every single day. TAM compounds daily as AI
// adoption spreads, rivals improve daily (releases stay quarterly events),
// trust feeds demand live instead of from a quarter-start snapshot, and
// DayStats carries everything a daily chart needs — vitals, TAM, and a
// share-of-market breakdown across labs.

describe('TAM: the growing market', () => {
  it('starts at TAM_START with the default growth rate', () => {
    const state = createInitialState(7);
    expect(state.market.tamTokens).toBe(TAM_START);
    expect(state.market.tamGrowthPerQuarter).toBe(TAM_GROWTH_PER_QUARTER);
  });

  it('compounds daily to exactly the quarterly rate', () => {
    const state = makeState();
    state.market.tamGrowthPerQuarter = 0.08;
    const { state: next, dayStats } = runDay(state, []);
    const dailyFactor = 1.08 ** (1 / DAYS_PER_QUARTER);
    expect(next.market.tamTokens).toBeCloseTo(TAM_START * dailyFactor, 4);
    expect(dayStats.tam).toBeCloseTo(next.market.tamTokens, 6);
  });

  it('stays flat at growth 0 (the quiet fixture stays quiet)', () => {
    const { state: next, dayStats } = runDay(makeState(), []);
    expect(next.market.tamTokens).toBe(TAM_START);
    expect(dayStats.models[0].demandFactors.adoption).toBeCloseTo(1, 10);
  });

  it('feeds demand as an adoption tailwind', () => {
    const state = makeState();
    state.market.tamGrowthPerQuarter = 0.08;
    const { state: next, dayStats } = runDay(state, []);
    const dailyFactor = 1.08 ** (1 / DAYS_PER_QUARTER);
    expect(dayStats.models[0].demandFactors.adoption).toBeCloseTo(dailyFactor, 8);
    expect(next.models[0].demandBase).toBeCloseTo(50_000 * dailyFactor, 4);
  });
});

describe('rivals move daily', () => {
  it('grows capability by the daily share of the quarterly rate', () => {
    const state = makeState({ rivals: [makeRival({ strategy: 'frontier', capability: 50 })] });
    const { state: next } = runDay(state, []);
    expect(next.rivals[0].capability).toBeCloseTo(50 + RIVAL_GROWTH.frontier / DAYS_PER_QUARTER, 8);
    expect(next.rivals[0].modelVersion).toBe(1); // releases stay quarterly
  });

  it('cheap rivals cut price a little every day', () => {
    const state = makeState({ rivals: [makeRival({ strategy: 'cheap', price: 10 })] });
    const { state: next } = runDay(state, []);
    expect(next.rivals[0].price).toBeCloseTo(10 * CHEAP_RIVAL_PRICE_CUT ** (1 / DAYS_PER_QUARTER), 8);
  });
});

describe('live trust feeds demand', () => {
  it('uses today\'s trust, not the quarter-start snapshot', () => {
    const state = makeState({ dayOfQuarter: 5 });
    state.company.trust = 60;
    state.accrual.startValues = { trust: 50 }; // stale snapshot must be ignored
    const { dayStats } = runDay(state, []);
    const expected = (1 + DEMAND_GROWTH_PER_TRUST * 10) ** (1 / DAYS_PER_QUARTER);
    expect(dayStats.models[0].demandFactors.trust).toBeCloseTo(expected, 8);
  });
});

describe('DayStats: daily vitals and market share', () => {
  it('mirrors end-of-day hype, trust, and ecosystem', () => {
    const state = makeState();
    state.company.hype = 30;
    state.company.ecosystem = 12;
    const { state: next, dayStats } = runDay(state, []);
    expect(dayStats.hype).toBeCloseTo(next.company.hype, 8);
    expect(dayStats.trust).toBeCloseTo(next.company.trust, 8);
    expect(dayStats.ecosystem).toBeCloseTo(next.company.ecosystem, 8);
  });

  it('is the whole market when there are no rivals', () => {
    const { dayStats } = runDay(makeState(), []);
    expect(dayStats.marketShare).toBeCloseTo(1, 8);
    expect(dayStats.shares).toHaveLength(1);
    expect(dayStats.shares[0].isPlayer).toBe(true);
  });

  it('splits share against rival demand estimated from capability, price, and hype', () => {
    const rival = makeRival({ capability: 55, price: 25, hype: 50 });
    const state = makeState({ rivals: [rival] });
    const { dayStats } = runDay(state, []);
    // Rival weight uses the pinned formula at END-OF-DAY rival stats.
    const cap = 55 + RIVAL_GROWTH.frontier / DAYS_PER_QUARTER;
    const rivalTokens =
      RIVAL_DEMAND_SCALE *
      (cap / 50) *
      (REFERENCE_PRICE / 25) ** PRICE_ELASTICITY *
      (1 + (50 / 100) * HYPE_DEMAND_WEIGHT);
    const playerTokens = dayStats.demandTokens;
    const expectedShare = playerTokens / (playerTokens + rivalTokens);
    expect(dayStats.marketShare).toBeCloseTo(expectedShare, 6);
    const sum = dayStats.shares.reduce((acc, s) => acc + s.share, 0);
    expect(sum).toBeCloseTo(1, 8);
    expect(dayStats.shares.some((s) => s.isPlayer)).toBe(true);
    expect(dayStats.shares.some((s) => s.lab === 'FrontierMax')).toBe(true);
  });
});

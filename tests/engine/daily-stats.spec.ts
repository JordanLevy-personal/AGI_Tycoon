import { describe, expect, it } from 'vitest';
import {
  BASE_OPEX,
  DAYS_PER_QUARTER,
  GPU_OPEX_PER_QUARTER,
  REFERENCE_PRICE,
  TOKENS_PER_GPU_QUARTER,
} from '../../src/engine/constants';
import { runDay } from '../../src/engine/simulation';
import { makeState } from './fixtures';

// V2.1: every number the player watches updates daily. DayStats carries the
// full daily P&L plus a per-model breakdown with honest inference cost —
// revenue is no longer shown without the GPUs it burned.

const DAILY_DEMAND = 50_000 / DAYS_PER_QUARTER;
const DAILY_OPEX = (BASE_OPEX + 100 * GPU_OPEX_PER_QUARTER) / DAYS_PER_QUARTER;
const PER_GPU_DAILY_TOKENS = TOKENS_PER_GPU_QUARTER / DAYS_PER_QUARTER;

describe('DayStats: daily P&L', () => {
  it('reports revenue, cost, net, and end-of-day cash', () => {
    const { state: next, dayStats } = runDay(makeState(), []);
    expect(dayStats.revenueToday).toBeCloseTo(DAILY_DEMAND * REFERENCE_PRICE, 2);
    expect(dayStats.costToday).toBeCloseTo(DAILY_OPEX, 2);
    expect(dayStats.netToday).toBeCloseTo(dayStats.revenueToday - dayStats.costToday, 6);
    expect(dayStats.cash).toBeCloseTo(next.company.cash, 6);
  });

  it('includes research spend in costToday when a focus is set', () => {
    const state = makeState();
    state.research.budgetPerQuarter = 90_000;
    state.research.focusNodeId = 'quantization';
    const { dayStats } = runDay(state, []);
    expect(dayStats.costToday).toBeCloseTo(DAILY_OPEX + 90_000 / DAYS_PER_QUARTER, 2);
  });
});

describe('DayStats: per-model serving economics', () => {
  it('breaks out demand, served, revenue, GPUs used, and cost per model', () => {
    const { dayStats } = runDay(makeState(), []);
    expect(dayStats.models).toHaveLength(1);
    const m1 = dayStats.models[0];
    expect(m1.modelId).toBe('m1');
    expect(m1.servedTokens).toBeCloseTo(DAILY_DEMAND, 2);
    expect(m1.revenue).toBeCloseTo(DAILY_DEMAND * REFERENCE_PRICE, 2);
    // 555.56 M tokens at 27.78 M tokens/GPU-day => 20 GPUs
    expect(m1.gpusUsed).toBeCloseTo(DAILY_DEMAND / PER_GPU_DAILY_TOKENS, 3);
    expect(m1.cost).toBeCloseTo((m1.gpusUsed * GPU_OPEX_PER_QUARTER) / DAYS_PER_QUARTER, 2);
  });

  it('accrues attributed serving cost into model.lifetime.cost', () => {
    const { state: next, dayStats } = runDay(makeState(), []);
    const model = next.models.find((m) => m.id === 'm1');
    expect(model?.lifetime.cost).toBeCloseTo(dayStats.models[0].cost, 6);
    expect(model?.lifetime.revenue).toBeCloseTo(dayStats.models[0].revenue, 6);
  });
});

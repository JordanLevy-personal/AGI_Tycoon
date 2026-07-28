import { describe, expect, it } from 'vitest';
import {
  BASE_OPEX,
  DAYS_PER_QUARTER,
  GPU_OPEX_PER_QUARTER,
  MIN_VALUATION,
  REFERENCE_PRICE,
} from '../../src/engine/constants';
import { computeValuation, markValuationDaily } from '../../src/engine/_funding';
import { runDay } from '../../src/engine/simulation';
import { findDataSource } from '../../src/engine/data/dataSources';
import { makeState } from './fixtures';

// The UI drill-down pass needs two things the engine already knows but never
// said out loud: what today's cost was actually spent ON, and what the company
// is worth TODAY rather than at the last quarter close.

const DAILY_DEMAND = 50_000 / DAYS_PER_QUARTER;
const DAILY_REVENUE = DAILY_DEMAND * REFERENCE_PRICE;

describe('DayStats.costBreakdown', () => {
  it('names every expense item and sums exactly to costToday', () => {
    const state = makeState();
    state.company.rentedGpus = 20;
    state.research.budgetPerQuarter = 90_000;
    state.research.focusNodeId = 'quantization';
    state.dataSources = ['publisherDeal'];

    const { dayStats } = runDay(state, []);
    const { costBreakdown } = dayStats;

    expect(costBreakdown.opex).toBeCloseTo(
      (BASE_OPEX + 100 * GPU_OPEX_PER_QUARTER) / DAYS_PER_QUARTER,
      6,
    );
    expect(costBreakdown.rent).toBeCloseTo(
      (20 * state.gpuMarket.rentPerQuarter) / DAYS_PER_QUARTER,
      6,
    );
    expect(costBreakdown.research).toBeCloseTo(90_000 / DAYS_PER_QUARTER, 6);
    expect(costBreakdown.dataLicenses).toBeCloseTo(
      (findDataSource('publisherDeal')?.feePerQuarter ?? 0) / DAYS_PER_QUARTER,
      6,
    );
    expect(
      costBreakdown.opex +
        costBreakdown.rent +
        costBreakdown.research +
        costBreakdown.dataLicenses,
    ).toBeCloseTo(dayStats.costToday, 9);
  });

  it('reports zeroes rather than omissions for streams a lab does not use', () => {
    const { dayStats } = runDay(makeState(), []);
    expect(dayStats.costBreakdown.rent).toBe(0);
    expect(dayStats.costBreakdown.research).toBe(0);
    expect(dayStats.costBreakdown.dataLicenses).toBe(0);
  });
});

describe('markValuationDaily', () => {
  it('annualizes the quarter-to-date book into the canonical valuation formula', () => {
    // Ten days into the quarter at $1M booked: the quarter is running at $9M.
    expect(
      markValuationDaily({ revenueToDate: 1_000_000, daysElapsed: 10, hype: 40 }),
    ).toBeCloseTo(computeValuation(9_000_000, 40), 6);
  });

  it('converges exactly on the quarter-close mark on the last day', () => {
    expect(
      markValuationDaily({
        revenueToDate: 4_000_000,
        daysElapsed: DAYS_PER_QUARTER,
        hype: 55,
      }),
    ).toBe(computeValuation(4_000_000, 55));
  });

  it('holds the valuation floor on an empty book', () => {
    expect(
      markValuationDaily({ revenueToDate: 0, daysElapsed: 1, hype: 0 }),
    ).toBe(MIN_VALUATION);
  });
});

describe('DayStats live valuation', () => {
  it('marks the company every day off the quarter book, not the last close', () => {
    const state = makeState();
    state.company.hype = 40;
    state.company.valuation = 25_000_000;

    const first = runDay(state, []);
    // Day one of a quarter: the book to date IS today's book.
    expect(first.dayStats.revenueQuarterToDate).toBeCloseTo(
      first.dayStats.revenueToday,
      6,
    );
    expect(first.dayStats.revenueToday).toBeGreaterThan(DAILY_REVENUE);
    expect(first.dayStats.valuation).toBeCloseTo(
      markValuationDaily({
        revenueToDate: first.dayStats.revenueQuarterToDate,
        daysElapsed: 1,
        hype: first.dayStats.hype,
      }),
      4,
    );
    // The frozen quarter-close number is untouched by a daily mark.
    expect(first.state.company.valuation).toBe(25_000_000);

    const second = runDay(first.state, []);
    expect(second.dayStats.revenueQuarterToDate).toBeGreaterThan(
      first.dayStats.revenueQuarterToDate,
    );
  });

  it('agrees with the quarter settlement on the day the quarter closes', () => {
    let state = makeState();
    state.company.hype = 30;
    let last = runDay(state, []);
    for (let day = 2; day <= DAYS_PER_QUARTER; day += 1) {
      last = runDay(last.state, []);
    }

    expect(last.quarterReport).toBeDefined();
    // Hype only decays during the run, and the quiet fixture never changes
    // benchmark rank, so the close re-marks to exactly today's live number.
    expect(last.dayStats.valuation).toBeCloseTo(last.state.company.valuation, 4);
  });
});

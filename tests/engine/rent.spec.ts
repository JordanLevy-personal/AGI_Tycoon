import { describe, expect, it } from 'vitest';
import {
  BASE_OPEX,
  DAYS_PER_QUARTER,
  GPU_OPEX_PER_QUARTER,
  HYPERSCALER_RATE_CEILING,
  HYPERSCALER_RATE_FLOOR,
} from '../../src/engine/constants';
import { applyActions, runDay, runQuarter } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import { makeCompany, makeState } from './fixtures';
import type { PlayerAction } from '../../src/engine/types';

// Rent vs own: hyperscaler rentals cost nothing up front and come online the
// moment you click — the counterweight to owned GPUs' $60K capex + $6K/qtr
// opex + 15-day lead. Around $15K/GPU/qtr, owning wins past ~7 quarters;
// renting wins for bursts, especially a single training run that self-releases.
//
// Cycle 3 retune: the rental rate is no longer the constant
// `GPU_RENT_PER_QUARTER` — it is a live quote, so these tests read the rate
// off the state under test instead of pinning a constant.
//
// Compute market v2 retune: nor is there one rate. Each hyperscaler pool
// quotes off its own utilization and a lab's rent is the sum over the pools it
// actually rented from; the curve is pinned in `hyperscalers.spec.ts`.

// Quiet fixture: demand needs exactly 20 GPUs of the 100 owned.
const DAILY_OWNED_OPEX = (BASE_OPEX + 100 * GPU_OPEX_PER_QUARTER) / DAYS_PER_QUARTER;

describe('setRentedGpus: instant capacity, billed like opex', () => {
  it('starts every company with zero rented GPUs', () => {
    expect(createInitialState(7).company.rentedGpus).toBe(0);
    expect(makeState().company.rentedGpus).toBe(0);
  });

  it('brings rented GPUs online the same day and bills daily rent into costToday', () => {
    const start = makeState();
    const dailyRentPerGpu = start.gpuMarket.rentPerQuarter / DAYS_PER_QUARTER;
    const { state: next, dayStats } = runDay(start, [{ type: 'setRentedGpus', count: 50 }]);

    expect(next.company.rentedGpus).toBe(50);
    expect(dayStats.rentedGpus).toBe(50);
    // No reservations: the whole 150-GPU fleet is free.
    expect(dayStats.freeGpus).toBeCloseTo(150, 6);

    const rent = next.accrual.contributions.cash?.find((c) => c.source === 'rent');
    expect(rent?.amount).toBeCloseTo(-50 * dailyRentPerGpu, 2);
    // Owned-GPU opex stays owned-only (100 GPUs), rent is billed on top.
    expect(dayStats.costToday).toBeCloseTo(DAILY_OWNED_OPEX + 50 * dailyRentPerGpu, 2);
    expect(dayStats.netToday).toBeCloseTo(dayStats.revenueToday - dayStats.costToday, 6);
  });

  it('bills nothing when nothing is rented', () => {
    const { state: next, dayStats } = runDay(makeState(), []);
    expect(next.accrual.contributions.cash?.some((c) => c.source === 'rent')).toBeFalsy();
    expect(dayStats.rentedGpus).toBe(0);
    expect(dayStats.costToday).toBeCloseTo(DAILY_OWNED_OPEX, 2);
  });

  it('rejects negative counts with a warning and no change', () => {
    const { state: next, warnings } = applyActions(makeState(), [
      { type: 'setRentedGpus', count: -5 },
    ]);
    expect(warnings).toEqual(['setRentedGpus rejected: count must be non-negative']);
    expect(next.company.rentedGpus).toBe(0);
  });
});

describe('rented GPUs join the fleet for serving and training', () => {
  it('serves demand with rented GPUs: an undersupplied fleet heals the same day', () => {
    const undersupplied = makeState({ company: makeCompany({ gpus: 10 }) });
    const baseline = runDay(undersupplied, []);
    expect(baseline.dayStats.degradation).toBeGreaterThan(0);

    const rescued = runDay(undersupplied, [{ type: 'setRentedGpus', count: 100 }]);
    expect(rescued.dayStats.degradation).toBe(0);
  });

  it('lets training reservations exceed owned GPUs up to the full fleet', () => {
    const { state: next, dayStats } = runDay(makeState(), [
      { type: 'setRentedGpus', count: 50 },
      { type: 'startPretrain', name: 'Big', targetGpuDays: 1_000_000, reservedGpus: 120 },
    ]);
    expect(next.trainingRuns[0].reservedGpus).toBe(120);
    expect(dayStats.reservedGpus).toBeCloseTo(120, 6);
    expect(dayStats.freeGpus).toBeCloseTo(30, 6);
  });
});

describe('rent-for-a-run: rent at start, auto-release on completion', () => {
  it('rents at action time, records rentedForRun, and releases when the run completes', () => {
    const day1 = runDay(makeState(), [
      {
        type: 'startPretrain',
        name: 'Burst',
        targetGpuDays: 100,
        reservedGpus: 50,
        rentGpusForRun: 50,
      },
    ]);
    expect(day1.state.company.rentedGpus).toBe(50);
    expect(day1.state.trainingRuns[0].rentedForRun).toBe(50);

    // 100 GPU-days at 50 GPUs: completes on day 2, releasing the rentals.
    const day2 = runDay(day1.state, []);
    expect(day2.state.trainingRuns).toHaveLength(0);
    expect(day2.state.company.rentedGpus).toBe(0);
    expect(
      day2.state.accrual.headlines.some((headline) =>
        headline.includes('Released 50 rented GPUs'),
      ),
    ).toBe(true);
  });

  it('counts the just-rented GPUs when clamping the run reservation', () => {
    const tiny = makeState({ company: makeCompany({ gpus: 10 }) });
    const { state: next, warnings } = applyActions(tiny, [
      {
        type: 'startPretrain',
        name: 'Burst',
        targetGpuDays: 100,
        reservedGpus: 60,
        rentGpusForRun: 50,
      },
    ]);
    // Fleet at clamp time is 10 owned + 50 just rented = 60: no clamp.
    expect(warnings).toEqual([]);
    expect(next.trainingRuns[0].reservedGpus).toBe(60);
  });

  it('rents for a post-train run and releases on completion too', () => {
    const day1 = runDay(makeState(), [
      {
        type: 'startPosttrain',
        modelId: 'm1',
        reservedGpus: 40,
        targetGpuDays: 80,
        rentGpusForRun: 40,
      },
    ]);
    expect(day1.state.company.rentedGpus).toBe(40);
    const day2 = runDay(day1.state, []);
    expect(day2.state.company.rentedGpus).toBe(0);
    expect(
      day2.state.accrual.headlines.some((headline) =>
        headline.includes('Released 40 rented GPUs'),
      ),
    ).toBe(true);
  });
});

describe('rentals and the legibility contract', () => {
  it('keeps the gpus trace owned-only while renting, and the cash trace exact', () => {
    const { state: next, report } = runQuarter(makeState(), [{ type: 'setRentedGpus', count: 50 }]);
    expect(next.company.rentedGpus).toBe(50);

    const gpus = report.traces.find((trace) => trace.metric === 'gpus');
    expect(gpus?.before).toBe(100);
    expect(gpus?.after).toBe(100);
    expect(gpus?.contributions ?? []).toEqual([]);

    const cash = report.traces.find((trace) => trace.metric === 'cash');
    const sum = cash!.contributions.reduce((acc, c) => acc + c.amount, 0);
    expect(cash!.before + sum).toBeCloseTo(cash!.after, 4);
    const rent = cash!.contributions.find((c) => c.source === 'rent');
    // A quarter of rent for 50 GPUs, billed at whatever the pool it rented
    // from quoted each day. Compute market v2 retune: the bound is the
    // *pool's* utilization curve, not the old market-wide band — a lightly
    // booked pool discounts below what the Cycle 3 band could reach, which is
    // the point of having pools that compete.
    const rates = next.hyperscalers.map((host) => host.baseRatePerQuarter);
    expect(-rent!.amount).toBeGreaterThanOrEqual(
      50 * Math.min(...rates) * HYPERSCALER_RATE_FLOOR - 1e-6,
    );
    expect(-rent!.amount).toBeLessThanOrEqual(
      50 * Math.max(...rates) * HYPERSCALER_RATE_CEILING + 1e-6,
    );
  });

  it('does not mutate the input state', () => {
    const state = makeState();
    const snapshot = JSON.parse(JSON.stringify(state));
    applyActions(state, [{ type: 'setRentedGpus', count: 50 }]);
    runDay(state, [{ type: 'setRentedGpus', count: 50 }]);
    expect(state).toEqual(snapshot);
  });

  it('runDay(s, a) === runDay(applyActions(s, a).state, []) with rentals in play', () => {
    const actions: PlayerAction[] = [
      { type: 'setRentedGpus', count: 30 },
      {
        type: 'startPretrain',
        name: 'Burst',
        targetGpuDays: 900,
        reservedGpus: 40,
        rentGpusForRun: 20,
      },
    ];
    const combined = runDay(makeState(), actions);
    const instant = applyActions(makeState(), actions);
    const thenTicked = runDay(instant.state, []);
    expect(thenTicked.state).toEqual(combined.state);
    expect(thenTicked.dayStats).toEqual(combined.dayStats);
  });
});

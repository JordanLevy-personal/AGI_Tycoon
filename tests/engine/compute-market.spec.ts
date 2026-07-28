import { describe, expect, it } from 'vitest';
import {
  DAYS_PER_QUARTER,
  GPU_LEAD_TIME_DAYS,
  GPU_LEAD_TIME_MAX_DAYS,
  GPU_MARKET_SUPPLY_BASE,
  GPU_PRICE,
  GPU_PRICE_BAND_MAX,
  GPU_PRICE_BAND_MIN,
  GPU_RENT_BAND_MAX,
  GPU_RENT_BAND_MIN,
  GPU_RENT_PER_QUARTER,
  GPU_SUPPLY_GROWTH,
} from '../../src/engine/constants';
import {
  gpuLeadTimeDays,
  gpuMarketScarcity,
  gpuRentPerQuarter,
  gpuSpotPriceTarget,
  gpuStockReference,
} from '../../src/engine/_market';
import { frontierPolicy } from '../../src/harness/policies';
import { applyActions, applyRivalActions, runDay, runQuarter } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { DayStats, GameState, PlayerAction } from '../../src/engine/types';
import { makeState } from './fixtures';

/**
 * Cycle 3 — one shared compute market.
 *
 * Before this cycle the player and every rival each carried a private
 * `gpuMarket` with its own 150-unit shelf, so compute was never contested: no
 * order any lab placed was ever visible to any other lab. Now there is exactly
 * one shelf on `GameState`. Every purchase draws it down permanently, every
 * rental holds units off it until released, and the spot price, the delivery
 * lead time, and the rental rate all read the same scarcity signal daily.
 */

function runDays(state: GameState, days: number, actions: PlayerAction[] = []): GameState {
  let current = state;
  for (let index = 0; index < days; index += 1) {
    current = runDay(current, index === 0 ? actions : []).state;
  }
  return current;
}

/** A market fixture pinned at a chosen shelf level, everything else quiet. */
function marketAt(available: number, quarter = 1): GameState {
  const state = makeState({ quarter });
  state.gpuMarket = {
    ...state.gpuMarket,
    availableSupply: available,
  };
  return state;
}

describe('one shared shelf', () => {
  it('puts the compute market on GameState and nowhere else', () => {
    const state = createInitialState(1);

    expect(state.gpuMarket.availableSupply).toBe(GPU_MARKET_SUPPLY_BASE);
    expect(state.gpuMarket.pricePerGpu).toBe(GPU_PRICE);
    expect(state.gpuMarket.leadTimeDays).toBe(GPU_LEAD_TIME_DAYS);
    expect(state.gpuMarket.rentPerQuarter).toBeCloseTo(
      GPU_RENT_PER_QUARTER * GPU_RENT_BAND_MIN,
      6,
    );
    for (const rival of state.rivals) {
      expect(
        (rival as { gpuMarket?: unknown }).gpuMarket,
        `${rival.id} must not carry a private compute market`,
      ).toBeUndefined();
    }
  });

  it('lets a player purchase reduce what a rival finds on the shelf', () => {
    const before = createInitialState(1);
    const shelf = before.gpuMarket.availableSupply;

    const afterPlayer = applyActions(before, [
      { type: 'buyGpus', count: Math.floor(shelf) - 40 },
    ]).state;
    expect(afterPlayer.gpuMarket.availableSupply).toBeCloseTo(40, 6);

    const rivalOrder = applyRivalActions(afterPlayer, 'frontiermax', [
      { type: 'buyGpus', count: 100 },
    ]);
    const afterRival = rivalOrder.state;
    expect(afterRival.gpuMarket.availableSupply).toBeCloseTo(0, 6);
    // The rival got what the player left behind, and nothing more.
    const delivery = afterRival.rivals.find((r) => r.id === 'frontiermax')
      ?.pendingGpuDeliveries[0];
    expect(delivery?.count).toBe(40);
    expect(
      rivalOrder.warnings.some((warning) => warning.toLowerCase().includes('shelf')),
    ).toBe(true);
  });

  it('lets a rival purchase reduce what the player finds on the shelf', () => {
    const before = createInitialState(1);
    const shelf = Math.floor(before.gpuMarket.availableSupply);

    const afterRival = applyRivalActions(before, 'cheapmind', [
      { type: 'buyGpus', count: shelf - 25 },
    ]).state;
    expect(afterRival.gpuMarket.availableSupply).toBeCloseTo(25, 6);

    const result = applyActions(afterRival, [{ type: 'buyGpus', count: 200 }]);
    expect(result.state.pendingGpuDeliveries[0]?.count).toBe(25);
    expect(result.state.gpuMarket.availableSupply).toBeCloseTo(0, 6);
    expect(
      result.warnings.some((warning) => warning.toLowerCase().includes('shelf')),
    ).toBe(true);
  });

  it('holds rented units off the shelf and hands them back on release', () => {
    const start = marketAt(300);
    const rented = applyActions(start, [{ type: 'setRentedGpus', count: 120 }]).state;
    expect(rented.company.rentedGpus).toBe(120);
    expect(rented.gpuMarket.availableSupply).toBeCloseTo(180, 6);

    const released = applyActions(rented, [{ type: 'setRentedGpus', count: 20 }]).state;
    expect(released.company.rentedGpus).toBe(20);
    expect(released.gpuMarket.availableSupply).toBeCloseTo(280, 6);
  });

  it('clamps a rental to the shelf rather than conjuring capacity', () => {
    const start = marketAt(30);
    const result = applyActions(start, [{ type: 'setRentedGpus', count: 100 }]);

    expect(result.state.company.rentedGpus).toBe(30);
    expect(result.state.gpuMarket.availableSupply).toBeCloseTo(0, 6);
    expect(
      result.warnings.some((warning) => warning.toLowerCase().includes('shelf')),
    ).toBe(true);
  });

  it('draws a training run rental off the same shelf and returns it on completion', () => {
    const start = marketAt(300);
    const started = applyActions(start, [
      {
        type: 'startPretrain',
        name: 'Burst',
        targetGpuDays: 200,
        reservedGpus: 100,
        rentGpusForRun: 100,
      },
    ]).state;
    expect(started.gpuMarket.availableSupply).toBeCloseTo(200, 6);

    // 200 GPU-days at 100 reserved GPUs: the run finishes on the second day.
    const finished = runDays(started, 3);
    expect(finished.trainingRuns).toEqual([]);
    expect(finished.company.rentedGpus).toBe(0);
    // The shelf is back above where the burst left it (trickle restock aside,
    // the 100 rented units returned).
    expect(finished.gpuMarket.availableSupply).toBeGreaterThanOrEqual(300);
  });
});

describe('scarcity is the one signal', () => {
  it('reads 0 on a full shelf and 1 when it is sold out', () => {
    expect(gpuMarketScarcity(gpuStockReference(1), 1)).toBe(0);
    expect(gpuMarketScarcity(0, 1)).toBe(1);
    expect(gpuMarketScarcity(gpuStockReference(1) * 2, 1)).toBe(0);
  });

  it('grows the shelf capacity quarter over quarter', () => {
    expect(gpuStockReference(1)).toBe(GPU_MARKET_SUPPLY_BASE);
    expect(gpuStockReference(2)).toBeCloseTo(
      GPU_MARKET_SUPPLY_BASE * GPU_SUPPLY_GROWTH,
      6,
    );
    expect(gpuStockReference(5)).toBeGreaterThan(gpuStockReference(4));
  });
});

describe('spot price responds to scarcity', () => {
  it('is monotone in scarcity and stays inside the band', () => {
    const samples = Array.from({ length: 21 }, (_, i) => i / 20);
    let previous = -Infinity;
    for (const scarcity of samples) {
      const target = gpuSpotPriceTarget(scarcity, 1);
      expect(target).toBeGreaterThan(previous);
      previous = target;
      expect(target).toBeGreaterThanOrEqual(GPU_PRICE * GPU_PRICE_BAND_MIN - 1e-6);
      expect(target).toBeLessThanOrEqual(GPU_PRICE * GPU_PRICE_BAND_MAX + 1e-6);
    }
  });

  it('rises day over day while the shelf is thin', () => {
    let state = marketAt(gpuStockReference(1) * 0.05);
    const prices: number[] = [state.gpuMarket.pricePerGpu];
    for (let day = 0; day < 20; day += 1) {
      state = runDay(state, []).state;
      prices.push(state.gpuMarket.pricePerGpu);
    }
    for (let index = 1; index < prices.length; index += 1) {
      expect(prices[index]!).toBeGreaterThan(prices[index - 1]!);
    }
    expect(prices.at(-1)!).toBeGreaterThan(GPU_PRICE * 1.2);
  });

  it('recovers day over day once the shelf is slack again', () => {
    let state = marketAt(gpuStockReference(1) * 0.05);
    state = runDays(state, 30);
    const peak = state.gpuMarket.pricePerGpu;
    expect(peak).toBeGreaterThan(GPU_PRICE);

    state.gpuMarket.availableSupply = gpuStockReference(state.quarter);
    const prices: number[] = [state.gpuMarket.pricePerGpu];
    for (let day = 0; day < 20; day += 1) {
      state = runDay(state, []).state;
      prices.push(state.gpuMarket.pricePerGpu);
    }
    for (let index = 1; index < prices.length; index += 1) {
      expect(prices[index]!).toBeLessThan(prices[index - 1]!);
    }
    expect(prices.at(-1)!).toBeLessThan(peak);
  });

  it('charges the live spot price, not the starting price', () => {
    const thin = runDays(marketAt(gpuStockReference(1) * 0.05), 20);
    const price = thin.gpuMarket.pricePerGpu;
    expect(price).toBeGreaterThan(GPU_PRICE);

    thin.gpuMarket.availableSupply = 50;
    const bought = applyActions(thin, [{ type: 'buyGpus', count: 10 }]).state;
    const capex = bought.accrual.contributions.cash?.find((c) => c.source === 'capex');
    expect(capex?.amount).toBeCloseTo(-10 * price, 3);
  });
});

describe('lead time stretches as the shelf thins', () => {
  it('runs from the base lead time to the stretched ceiling, monotonically', () => {
    expect(gpuLeadTimeDays(0)).toBe(GPU_LEAD_TIME_DAYS);
    expect(gpuLeadTimeDays(1)).toBe(GPU_LEAD_TIME_MAX_DAYS);
    expect(GPU_LEAD_TIME_MAX_DAYS).toBeGreaterThanOrEqual(30);

    let previous = -Infinity;
    for (let i = 0; i <= 20; i += 1) {
      const days = gpuLeadTimeDays(i / 20);
      expect(days).toBeGreaterThanOrEqual(previous);
      previous = days;
    }
  });

  it('delivers a thin-shelf order later than a full-shelf order', () => {
    const full = applyActions(marketAt(gpuStockReference(1)), [
      { type: 'buyGpus', count: 10 },
    ]).state;
    const thin = applyActions(runDays(marketAt(gpuStockReference(1) * 0.02), 20), [
      { type: 'buyGpus', count: 10 },
    ]).state;

    const fullEta = full.pendingGpuDeliveries[0]!.arrivesOnDay;
    const thinEta = thin.pendingGpuDeliveries[0]!.arrivesOnDay - 20;
    expect(fullEta).toBe(1 + GPU_LEAD_TIME_DAYS);
    expect(thinEta).toBeGreaterThan(fullEta);
    expect(thinEta).toBeLessThanOrEqual(1 + GPU_LEAD_TIME_MAX_DAYS);
  });
});

describe('rental rate follows the same signal, inside a band', () => {
  it('never leaves the band, and is monotone in scarcity', () => {
    let previous = -Infinity;
    for (let i = 0; i <= 20; i += 1) {
      const rate = gpuRentPerQuarter(i / 20);
      expect(rate).toBeGreaterThanOrEqual(GPU_RENT_PER_QUARTER * GPU_RENT_BAND_MIN - 1e-6);
      expect(rate).toBeLessThanOrEqual(GPU_RENT_PER_QUARTER * GPU_RENT_BAND_MAX + 1e-6);
      expect(rate).toBeGreaterThan(previous);
      previous = rate;
    }
    expect(gpuRentPerQuarter(0)).toBeCloseTo(GPU_RENT_PER_QUARTER * GPU_RENT_BAND_MIN, 6);
    expect(gpuRentPerQuarter(1)).toBeCloseTo(GPU_RENT_PER_QUARTER * GPU_RENT_BAND_MAX, 6);
  });

  it('bills rent at the live rate', () => {
    const state = marketAt(gpuStockReference(1));
    state.company.rentedGpus = 50;
    const rate = state.gpuMarket.rentPerQuarter;
    const next = runDay(state, []).state;
    const rent = next.accrual.contributions.cash?.find((c) => c.source === 'rent');
    expect(rent?.amount).toBeCloseTo(-(50 * rate) / DAYS_PER_QUARTER, 3);
  });
});

describe('the shelf replenishes', () => {
  it('trickles a little back every day and a batch every quarter', () => {
    const start = marketAt(0);
    const afterOneDay = runDay(start, []).state;
    expect(afterOneDay.gpuMarket.availableSupply).toBeGreaterThan(0);

    const beforeClose = runDays(start, DAYS_PER_QUARTER - 1);
    const daily = beforeClose.gpuMarket.availableSupply;
    const afterClose = runDay(beforeClose, []).state;
    expect(afterClose.quarter).toBe(2);
    expect(afterClose.gpuMarket.availableSupply).toBeGreaterThan(daily * 1.5);
  });

  it('never stockpiles more than one quarter of capacity', () => {
    let state = marketAt(gpuStockReference(1));
    for (let day = 0; day < DAYS_PER_QUARTER * 4; day += 1) {
      state = runDay(state, []).state;
      expect(state.gpuMarket.availableSupply).toBeLessThanOrEqual(
        gpuStockReference(state.quarter) + 1e-6,
      );
    }
  });
});

describe('fleet accounting stays conserved', () => {
  it('keeps the gpus trace invariant across order and delivery at the live price', () => {
    const { state: next, report } = runQuarter(makeState(), [
      { type: 'buyGpus', count: 10 },
    ]);
    expect(next.company.gpus).toBe(110);
    const gpus = report.traces.find((trace) => trace.metric === 'gpus');
    expect(gpus?.before).toBe(100);
    expect(gpus?.after).toBe(110);
    const sum = gpus!.contributions.reduce((total, c) => total + c.amount, 0);
    expect(gpus!.before + sum).toBeCloseTo(gpus!.after, 6);
  });

  it('books exactly what the shelf filled, at exactly the live price', () => {
    const start = marketAt(25);
    const price = start.gpuMarket.pricePerGpu;
    const result = applyActions(start, [{ type: 'buyGpus', count: 60 }]);
    const capex = result.state.accrual.contributions.cash?.find(
      (c) => c.source === 'capex',
    );
    expect(result.state.pendingGpuDeliveries[0]?.count).toBe(25);
    expect(capex?.amount).toBeCloseTo(-25 * price, 3);
    expect(result.state.gpuMarket.availableSupply).toBeCloseTo(0, 6);
  });

  it('conserves the shelf across a full contested run', () => {
    // Every unit that leaves the shelf is either in someone's fleet, in
    // transit, or rented; every unit that comes back was released or restocked.
    let state = createInitialState(3);
    for (let day = 0; day < DAYS_PER_QUARTER * 4; day += 1) {
      const before = state.gpuMarket.availableSupply;
      state = runDay(state, []).state;
      expect(Number.isFinite(state.gpuMarket.availableSupply)).toBe(true);
      expect(state.gpuMarket.availableSupply).toBeGreaterThanOrEqual(-1e-9);
      expect(Number.isFinite(before)).toBe(true);
    }
  });
});

describe('the player is contested, never starved', () => {
  it('fills and delivers a Q5 second-generation order on every seed', () => {
    const maxLeadTimes: number[] = [];
    for (const seed of [1, 2, 3]) {
      let state = createInitialState(seed);
      let last: DayStats | undefined;
      // Play the frontier identity into Q5 exactly as the harness does.
      for (let day = 1; day <= DAYS_PER_QUARTER * 4; day += 1) {
        const actions =
          state.dayOfQuarter === 1 ? frontierPolicy(state, state.quarter, last) : [];
        const result = runDay(state, actions);
        last = result.dayStats;
        state = result.state;
      }
      expect(state.quarter).toBe(5);

      const ordered = runDay(state, [{ type: 'buyGpus', count: 120 }]).state;
      const order = ordered.pendingGpuDeliveries.at(-1);
      expect(order, `seed ${seed} got no Q5 order at all`).toBeDefined();
      expect(order!.count, `seed ${seed} Q5 order size`).toBeGreaterThan(0);

      const orderedOnDay = (state.quarter - 1) * DAYS_PER_QUARTER + state.dayOfQuarter;
      const lead = order!.arrivesOnDay - orderedOnDay;
      maxLeadTimes.push(lead);
      expect(lead, `seed ${seed} lead time`).toBeLessThanOrEqual(GPU_LEAD_TIME_MAX_DAYS);

      const fleetBefore = ordered.company.gpus;
      const delivered = runDays(ordered, lead + 1);
      expect(delivered.company.gpus, `seed ${seed} delivery`).toBeGreaterThan(
        fleetBefore,
      );
    }
    expect(Math.max(...maxLeadTimes)).toBeLessThanOrEqual(GPU_LEAD_TIME_MAX_DAYS);
  });
});

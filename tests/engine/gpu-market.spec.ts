import { describe, expect, it } from 'vitest';
import {
  GPU_LEAD_TIME_DAYS,
  GPU_MARKET_SUPPLY_BASE,
  GPU_PRICE,
} from '../../src/engine/constants';
import { runDay, runQuarter } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import { makeState } from './fixtures';
import type { GameState } from '../../src/engine/types';

// V2.1: compute has its own economy. GPUs are bought at a moving market
// price, supply is finite, and paid orders take real days to come online —
// capacity is planned, not conjured.
//
// Cycle 3 retune: the "quarterly market evolution" section this file used to
// carry described a market that reset once every ninety days, per lab. That
// market no longer exists — there is one shared shelf, re-quoted daily, and
// its contracts live in `compute-market.spec.ts`. What survives here is the
// part Cycle 3 did not touch: pay now, wait, receive.

function runDays(state: GameState, days: number): GameState {
  let current = state;
  for (let i = 0; i < days; i++) {
    current = runDay(current, []).state;
  }
  return current;
}

describe('initial GPU market', () => {
  it('starts at the base price with a full shelf and no deliveries in transit', () => {
    const state = createInitialState(7);
    expect(state.gpuMarket.pricePerGpu).toBe(GPU_PRICE);
    expect(state.gpuMarket.availableSupply).toBe(GPU_MARKET_SUPPLY_BASE);
    expect(state.gpuMarket.leadTimeDays).toBe(GPU_LEAD_TIME_DAYS);
    expect(state.pendingGpuDeliveries).toEqual([]);
  });
});

describe('buyGpus: pay now, receive after the lead time', () => {
  it('charges cash at the market price immediately but keeps GPUs offline until delivery', () => {
    const { state: next } = runDay(makeState(), [{ type: 'buyGpus', count: 10 }]);
    expect(next.company.gpus).toBe(100);
    expect(next.pendingGpuDeliveries).toEqual([
      { count: 10, orderedOnDay: 1, arrivesOnDay: 1 + GPU_LEAD_TIME_DAYS },
    ]);
    expect(next.gpuMarket.availableSupply).toBeLessThan(GPU_MARKET_SUPPLY_BASE);
    const capex = next.accrual.contributions.cash?.find((c) => c.source === 'capex');
    expect(capex?.amount).toBeCloseTo(-10 * GPU_PRICE, 3);
  });

  it('brings the GPUs online at the start of the arrival day', () => {
    const ordered = runDay(makeState(), [{ type: 'buyGpus', count: 10 }]).state;
    const dayBefore = runDays(ordered, GPU_LEAD_TIME_DAYS - 1);
    expect(dayBefore.company.gpus).toBe(100);
    const arrival = runDay(dayBefore, []).state;
    expect(arrival.company.gpus).toBe(110);
    expect(arrival.pendingGpuDeliveries).toEqual([]);
  });

  it('keeps the gpus trace invariant across order and delivery', () => {
    const { state: next, report } = runQuarter(makeState(), [{ type: 'buyGpus', count: 10 }]);
    expect(next.company.gpus).toBe(110);
    const gpus = report.traces.find((t) => t.metric === 'gpus');
    expect(gpus?.before).toBe(100);
    expect(gpus?.after).toBe(110);
    const sum = gpus!.contributions.reduce((a, c) => a + c.amount, 0);
    expect(gpus!.before + sum).toBeCloseTo(gpus!.after, 6);
  });

  it('clamps orders to what is left on the shared shelf, with a warning', () => {
    const state = makeState();
    const shelf = Math.floor(state.gpuMarket.availableSupply);
    const { state: next } = runDay(state, [{ type: 'buyGpus', count: shelf + 500 }]);
    expect(next.pendingGpuDeliveries[0]?.count).toBe(shelf);
    // Empty but for the day's trickle restock.
    expect(next.gpuMarket.availableSupply).toBeLessThan(GPU_MARKET_SUPPLY_BASE * 0.01);
    const capex = next.accrual.contributions.cash?.find((c) => c.source === 'capex');
    expect(capex?.amount).toBeCloseTo(-shelf * GPU_PRICE, 3);
    expect(next.accrual.warnings.some((w) => w.toLowerCase().includes('shelf'))).toBe(true);
  });
});

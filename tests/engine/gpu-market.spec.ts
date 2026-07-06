import { describe, expect, it } from 'vitest';
import {
  GPU_LEAD_TIME_DAYS,
  GPU_MARKET_SUPPLY_BASE,
  GPU_PRICE,
  GPU_PRICE_DRIFT,
  GPU_PRICE_SCARCITY,
  GPU_SUPPLY_GROWTH,
} from '../../src/engine/constants';
import { runDay, runQuarter } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import { makeState } from './fixtures';
import type { GameState } from '../../src/engine/types';

// V2.1: compute has its own economy. GPUs are bought at a moving market
// price, supply is finite each quarter, and paid orders take real days to
// come online — capacity is planned, not conjured.

function runDays(state: GameState, days: number): GameState {
  let current = state;
  for (let i = 0; i < days; i++) {
    current = runDay(current, []).state;
  }
  return current;
}

describe('initial GPU market', () => {
  it('starts at the base price with the base supply and no deliveries in transit', () => {
    const state = createInitialState(7);
    expect(state.gpuMarket.pricePerGpu).toBe(GPU_PRICE);
    expect(state.gpuMarket.availableThisQuarter).toBe(GPU_MARKET_SUPPLY_BASE);
    expect(state.pendingGpuDeliveries).toEqual([]);
  });
});

describe('buyGpus: pay now, receive after the lead time', () => {
  it('charges cash at the market price immediately but keeps GPUs offline until delivery', () => {
    const { state: next } = runDay(makeState(), [{ type: 'buyGpus', count: 10 }]);
    expect(next.company.gpus).toBe(100);
    expect(next.pendingGpuDeliveries).toEqual([
      { count: 10, arrivesOnDay: 1 + GPU_LEAD_TIME_DAYS },
    ]);
    expect(next.gpuMarket.availableThisQuarter).toBe(GPU_MARKET_SUPPLY_BASE - 10);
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

  it('clamps orders to the remaining quarterly supply, with a warning', () => {
    const { state: next } = runDay(makeState(), [{ type: 'buyGpus', count: 500 }]);
    expect(next.pendingGpuDeliveries[0]?.count).toBe(GPU_MARKET_SUPPLY_BASE);
    expect(next.gpuMarket.availableThisQuarter).toBe(0);
    const capex = next.accrual.contributions.cash?.find((c) => c.source === 'capex');
    expect(capex?.amount).toBeCloseTo(-GPU_MARKET_SUPPLY_BASE * GPU_PRICE, 3);
    expect(next.accrual.warnings.some((w) => w.toLowerCase().includes('supply'))).toBe(true);
  });
});

describe('quarterly market evolution', () => {
  it('drifts the price up and raises it further under scarcity', () => {
    const bought = GPU_MARKET_SUPPLY_BASE / 2;
    const { state: next } = runQuarter(makeState(), [{ type: 'buyGpus', count: bought }]);
    const expected = GPU_PRICE * GPU_PRICE_DRIFT * (1 + GPU_PRICE_SCARCITY * 0.5);
    expect(next.gpuMarket.pricePerGpu).toBeCloseTo(expected, 2);
  });

  it('only drifts when nobody bought, and grows the supply', () => {
    const { state: next } = runQuarter(makeState(), []);
    expect(next.gpuMarket.pricePerGpu).toBeCloseTo(GPU_PRICE * GPU_PRICE_DRIFT, 2);
    expect(next.gpuMarket.availableThisQuarter).toBe(
      Math.round(GPU_MARKET_SUPPLY_BASE * GPU_SUPPLY_GROWTH),
    );
  });
});

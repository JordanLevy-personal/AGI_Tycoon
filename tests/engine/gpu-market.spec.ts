import { describe, expect, it } from 'vitest';
import {
  GPU_PRICE,
  GPU_SHIPPING_FLOOR_DAYS,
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
// market no longer exists.
//
// Compute market v2 retune: nor does the shelf that replaced it. There is no
// stock to be short of — you place a committed backorder in the producer's
// FIFO queue and wait your turn, and the queue's contracts live in
// `gpu-backorders.spec.ts`. What survives here is the part neither cycle
// touched, and the reason this file exists: pay now, wait, receive.

function runDays(state: GameState, days: number): GameState {
  let current = state;
  for (let i = 0; i < days; i++) {
    current = runDay(current, []).state;
  }
  return current;
}

describe('initial GPU market', () => {
  // Restated 2026-07-28: there is no empty book. The pools were building
  // before the player's lab existed, so the opening price and the opening wait
  // are read off the queue they are standing in.
  it('starts on the market’s own book, with nothing in transit', () => {
    const state = createInitialState(7);
    expect(state.gpuMarket.pricePerGpu).toBeLessThan(GPU_PRICE);
    expect(state.gpuMarket.producer.queue.length).toBeGreaterThan(0);
    expect(
      state.gpuMarket.producer.queue.every((order) => order.buyerKind === 'hyperscaler'),
    ).toBe(true);
    expect(state.gpuMarket.leadTimeDays).toBeGreaterThan(GPU_SHIPPING_FLOOR_DAYS);
    // What the market could rent you today: the pools' free racks.
    expect(state.gpuMarket.availableSupply).toBe(
      state.hyperscalers.reduce((sum, host) => sum + host.fleet, 0),
    );
    expect(state.pendingGpuDeliveries).toEqual([]);
  });
});

describe('buyGpus: pay now, receive after the lead time', () => {
  it('charges cash at the market price immediately but keeps GPUs offline until delivery', () => {
    const { state: next } = runDay(makeState(), [{ type: 'buyGpus', count: 10 }]);
    expect(next.company.gpus).toBe(100);
    expect(next.pendingGpuDeliveries).toEqual([]);
    expect(next.gpuMarket.producer.queue).toMatchObject([
      { units: 10, orderedOnDay: 1, buyerId: 'player' },
    ]);
    const capex = next.accrual.contributions.cash?.find((c) => c.source === 'capex');
    expect(capex?.amount).toBeCloseTo(-10 * GPU_PRICE, 3);
  });

  it('brings the GPUs online at the start of the arrival day', () => {
    const ordered = runDay(makeState(), [{ type: 'buyGpus', count: 10 }]).state;
    const due = ordered.gpuMarket.producer.queue[0]!.estimatedArrivalDay;

    const dayBefore = runDays(ordered, due - 2);
    expect(dayBefore.company.gpus).toBe(100);
    const arrival = runDay(dayBefore, []).state;
    expect(arrival.company.gpus).toBe(110);
    expect(arrival.pendingGpuDeliveries).toEqual([]);
    expect(arrival.gpuMarket.producer.queue).toEqual([]);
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

  // The Cycle 3 contract this replaces was "clamps orders to what is left on
  // the shared shelf, with a warning". Compute market v2 deletes that idea on
  // purpose: there is no shelf, an order against production that does not
  // exist yet is exactly what a backorder is, and the cost of ordering big is
  // the wait, not a refusal.
  it('never clamps: an order the market cannot fill is an order, and it waits', () => {
    const state = makeState();
    const enormous = 10_000;
    const { state: next } = runDay(state, [{ type: 'buyGpus', count: enormous }]);

    expect(next.gpuMarket.producer.queue[0]?.units).toBe(enormous);
    const capex = next.accrual.contributions.cash?.find((c) => c.source === 'capex');
    expect(capex?.amount).toBeCloseTo(-enormous * GPU_PRICE, 3);
    expect(next.accrual.warnings).toEqual([]);
    expect(next.gpuMarket.producer.queue[0]!.etaDays).toBeGreaterThan(365);
  });
});

import { describe, expect, it } from 'vitest';
import {
  DAYS_PER_QUARTER,
  GPU_SHIPPING_FLOOR_DAYS,
  HYPERSCALER_BUILD_FLOOR_UTILIZATION,
  HYPERSCALER_OPENING_UTILIZATION,
} from '../../src/engine/constants';
import { hyperscalerExpansionOrder } from '../../src/engine/_hyperscalers';
import {
  producerBacklogUnits,
  quotedEtaDays,
} from '../../src/engine/_producer';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { GameState, Hyperscaler } from '../../src/engine/types';

/**
 * Compute is constrained EARLY (Jordan, 2026-07-28: "compute seems very
 * abundant... there never got to be a waitlist based on the amount
 * available").
 *
 * The v2 queue was real and empty. Nobody stood in it but the player, because
 * rivals rent rather than buy and the pools only built after most of a year of
 * running hot — so the wait a player was quoted was purely their own build
 * time, and the "how many do I order" decision had no market in it.
 *
 * The fix is the one real life already made: the hyperscalers are always
 * building, they are in the queue before you are, and the fabs are small
 * against their appetite. Your order goes behind theirs.
 */

const MID_SIZE_ORDER = 100;

function pool(overrides: Partial<Hyperscaler> = {}): Hyperscaler {
  return {
    id: 'test',
    name: 'Test Pool',
    flavor: '',
    fleet: 300,
    rentedOut: 0,
    baseRatePerQuarter: 10_000,
    trailingUtilization: 0,
    standingOrders: 0,
    pendingDeliveries: [],
    quotePerQuarter: 10_000,
    ...overrides,
  };
}

describe('the pools are always building, and they were building before you arrived', () => {
  it('opens the game with every pool already standing in the queue', () => {
    const state = createInitialState(1);
    const queue = state.gpuMarket.producer.queue;

    expect(queue.length).toBe(state.hyperscalers.length);
    expect(queue.every((order) => order.buyerKind === 'hyperscaler')).toBe(true);
    expect(new Set(queue.map((order) => order.buyerId))).toEqual(
      new Set(state.hyperscalers.map((host) => host.id)),
    );
    // Each pool's books agree with the queue it is standing in.
    for (const host of state.hyperscalers) {
      const order = queue.find((candidate) => candidate.buyerId === host.id)!;
      expect(host.standingOrders).toBe(order.units);
    }
    expect(producerBacklogUnits(state.gpuMarket.producer)).toBeGreaterThan(0);
  });

  it('opens with a trailing utilization that says the market has a history', () => {
    const state = createInitialState(1);
    for (const host of state.hyperscalers) {
      expect(host.trailingUtilization).toBeCloseTo(HYPERSCALER_OPENING_UTILIZATION, 6);
    }
  });

  it('builds more the hotter it runs, and stops when nobody wants the racks', () => {
    const cold = hyperscalerExpansionOrder(
      pool({ trailingUtilization: HYPERSCALER_BUILD_FLOOR_UTILIZATION - 0.05 }),
    );
    const warm = hyperscalerExpansionOrder(pool({ trailingUtilization: 0.6 }));
    const hot = hyperscalerExpansionOrder(pool({ trailingUtilization: 0.95 }));

    expect(cold).toBe(0);
    expect(warm).toBeGreaterThan(0);
    expect(hot).toBeGreaterThan(warm);
    // Still one place in the line, however hot it gets.
    expect(hyperscalerExpansionOrder(pool({ trailingUtilization: 0.95, standingOrders: 1 })))
      .toBe(0);
  });
});

describe('a mid-size order is quoted a real wait, from day one', () => {
  it('quotes a hundred units far more than the shipping floor on the opening day', () => {
    const state = createInitialState(1);
    const quote = quotedEtaDays(state.gpuMarket.producer, MID_SIZE_ORDER);

    expect(quote).toBeGreaterThan(GPU_SHIPPING_FLOOR_DAYS * 6);
    // ...and still inside a horizon a player can plan around.
    expect(quote).toBeLessThan(2 * DAYS_PER_QUARTER);
  });

  it('quotes you longer than it would have with nobody ahead of you', () => {
    const state = createInitialState(1);
    const withMarket = quotedEtaDays(state.gpuMarket.producer, MID_SIZE_ORDER);

    const alone = { ...state.gpuMarket.producer, queue: [], buildProgress: 0 };
    expect(withMarket).toBeGreaterThan(quotedEtaDays(alone, MID_SIZE_ORDER) + 20);
  });
});

describe('the queue stays a presence through the opening year', () => {
  it('has somebody standing in it on most days of the first four quarters', () => {
    let state: GameState = createInitialState(1);
    // The player rents rather than buys, so nothing here is the player's own
    // order propping the number up: this is the market's own book.
    let nonempty = 0;
    const days = 4 * DAYS_PER_QUARTER;
    for (let day = 0; day < days; day += 1) {
      state = runDay(state, []).state;
      if (state.gpuMarket.producer.queue.length > 0) {
        nonempty += 1;
      }
    }

    expect(nonempty / days).toBeGreaterThan(0.8);
  });

  it('keeps the pools growing at a rate a market could actually absorb', () => {
    let state: GameState = createInitialState(1);
    const fleetAt = (candidate: GameState) =>
      candidate.hyperscalers.reduce((sum, host) => sum + host.fleet, 0);
    const opening = fleetAt(state);

    for (let day = 0; day < 4 * DAYS_PER_QUARTER; day += 1) {
      state = runDay(state, []).state;
    }

    // Building, but not a runaway: an idle market must not double the world's
    // rentable capacity inside a year.
    expect(fleetAt(state)).toBeGreaterThan(opening);
    expect(fleetAt(state)).toBeLessThan(opening * 1.8);
  });
});

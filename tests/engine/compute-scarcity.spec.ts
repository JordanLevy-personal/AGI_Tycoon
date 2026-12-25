import { beforeAll, describe, expect, it } from 'vitest';
import {
  DAYS_PER_QUARTER,
  GPU_SHIPPING_FLOOR_DAYS,
  HYPERSCALER_BUILD_MAX_FRACTION,
  HYPERSCALER_OPENING_UTILIZATION,
  HYPERSCALER_TARGET_UTILIZATION,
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

  it('builds toward the utilization it wants to run at, and stops there', () => {
    const cold = hyperscalerExpansionOrder(
      pool({ trailingUtilization: HYPERSCALER_TARGET_UTILIZATION - 0.05 }),
    );
    const warm = hyperscalerExpansionOrder(
      pool({ trailingUtilization: HYPERSCALER_TARGET_UTILIZATION + 0.05 }),
    );
    const hot = hyperscalerExpansionOrder(pool({ trailingUtilization: 0.98 }));

    expect(cold).toBe(0);
    expect(warm).toBeGreaterThan(0);
    expect(hot).toBeGreaterThan(warm);
    // Still one place in the line, however hot it gets...
    expect(
      hyperscalerExpansionOrder(pool({ trailingUtilization: 0.98, standingOrders: 1 })),
    ).toBe(0);
    // ...and it does not order the same datacentre twice while the first one
    // is on a lorry.
    expect(
      hyperscalerExpansionOrder(
        pool({
          trailingUtilization: 0.98,
          pendingDeliveries: [{ count: 300, arrivesOnDay: 40 }],
        }),
      ),
    ).toBe(0);
  });

  it('never commits more than a slice of itself to one order', () => {
    const sold = pool({ trailingUtilization: 1 });
    expect(hyperscalerExpansionOrder(sold)).toBeLessThanOrEqual(
      Math.round(sold.fleet * HYPERSCALER_BUILD_MAX_FRACTION),
    );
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

/** Four quarters of a market where the player rents a training fleet and never
 * buys a GPU, so everything the queue does is the market's own doing. */
function _openingYear(): {
  nonemptyShare: number;
  bestQuote: number;
  worstQuote: number;
} {
  let state: GameState = runDay(createInitialState(1), [
    { type: 'setRentedGpus', count: 150 },
  ]).state;
  const days = 4 * DAYS_PER_QUARTER;
  let nonempty = 0;
  let bestQuote = Number.POSITIVE_INFINITY;
  let worstQuote = 0;
  for (let day = 0; day < days; day += 1) {
    state = runDay(state, []).state;
    if (state.gpuMarket.producer.queue.length > 0) {
      nonempty += 1;
    }
    const quote = quotedEtaDays(state.gpuMarket.producer, MID_SIZE_ORDER);
    bestQuote = Math.min(bestQuote, quote);
    worstQuote = Math.max(worstQuote, quote);
  }
  return { nonemptyShare: nonempty / days, bestQuote, worstQuote };
}

describe('the queue stays a presence through the opening year', () => {
  let openingYear: ReturnType<typeof _openingYear>;

  beforeAll(() => {
    openingYear = _openingYear();
  });

  it('has somebody standing in it on most days of the first four quarters', () => {
    // The frontier opening: rent a training fleet on day one and get on with
    // it. The player never buys a GPU here, so nothing in this count is the
    // player's own order propping the number up — this is the market's book.
    // (Measured 2026-07-28: 71% here, 82% on the scripted frontier identity
    // whose own orders join the queue too.)
    const { nonemptyShare } = openingYear;

    expect(nonemptyShare).toBeGreaterThan(0.65);
  });

  it('never once quotes a mid-size order down to the shipping floor', () => {
    // The stronger claim, and the one Jordan's complaint was really about: not
    // "there is sometimes a queue" but "you are never at the front of it".
    const { worstQuote, bestQuote } = openingYear;

    expect(bestQuote).toBeGreaterThan(GPU_SHIPPING_FLOOR_DAYS * 6);
    expect(worstQuote).toBeGreaterThan(bestQuote);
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

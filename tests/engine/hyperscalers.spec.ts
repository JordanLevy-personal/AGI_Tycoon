import { describe, expect, it } from 'vitest';
import {
  DAYS_PER_QUARTER,
  HYPERSCALER_TARGET_UTILIZATION,
  HYPERSCALER_RATE_CEILING,
  HYPERSCALER_RATE_FLOOR,
  HYPERSCALER_RATE_KNEE,
  HYPERSCALER_UTILIZATION_KNEE,
} from '../../src/engine/constants';
import {
  bestRentQuote,
  hyperscalerExpansionOrder,
  hyperscalerQuote,
  hyperscalerUtilization,
  initialHyperscalers,
  releaseToPools,
  rentFromPools,
} from '../../src/engine/_hyperscalers';
import { applyActions, runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { GameState } from '../../src/engine/types';

/**
 * Compute market v2 — hyperscalers.
 *
 * Cycle 3 quoted one market-wide rental rate off a shelf's scarcity. v2 has
 * three pools that each own racks, each quote off their *own* utilization, and
 * each place producer orders when they run hot — in the same queue the labs
 * are standing in, which is how a datacentre build-out lengthens your ETA.
 */

function runDays(state: GameState, days: number): GameState {
  let current = state;
  for (let index = 0; index < days; index += 1) {
    current = runDay(current, []).state;
  }
  return current;
}

function totalRentedOut(state: GameState): number {
  return state.hyperscalers.reduce((sum, host) => sum + host.rentedOut, 0);
}

function totalLabRentals(state: GameState): number {
  return [state.company, ...state.rivals.map((rival) => rival.company)].reduce(
    (sum, company) => sum + company.rentedGpus,
    0,
  );
}

describe('the pools exist and quote independently', () => {
  it('puts two or three differentiated pools on GameState', () => {
    const state = createInitialState(1);

    expect(state.hyperscalers.length).toBeGreaterThanOrEqual(2);
    expect(state.hyperscalers.length).toBeLessThanOrEqual(3);
    const rates = state.hyperscalers.map((host) => host.baseRatePerQuarter);
    expect(new Set(rates).size).toBe(rates.length);
    for (const host of state.hyperscalers) {
      expect(host.fleet).toBeGreaterThan(0);
      expect(host.rentedOut).toBe(0);
      expect(host.flavor.length).toBeGreaterThan(0);
    }
    expect(state.gpuMarket.rentPerQuarter).toBe(bestRentQuote(state.hyperscalers));
  });
});

describe('the quote is convex in utilization', () => {
  it('is monotone, bounded, and cheap below the knee', () => {
    const base = 10_000;
    let previous = -Infinity;
    for (let step = 0; step <= 20; step += 1) {
      const quote = hyperscalerQuote(base, step / 20);
      expect(quote).toBeGreaterThan(previous);
      previous = quote;
      expect(quote).toBeGreaterThanOrEqual(base * HYPERSCALER_RATE_FLOOR - 1e-6);
      expect(quote).toBeLessThanOrEqual(base * HYPERSCALER_RATE_CEILING + 1e-6);
    }
    expect(hyperscalerQuote(base, 0)).toBeCloseTo(base * HYPERSCALER_RATE_FLOOR, 6);
    expect(hyperscalerQuote(base, HYPERSCALER_UTILIZATION_KNEE)).toBeCloseTo(
      base * HYPERSCALER_RATE_KNEE,
      6,
    );
    expect(hyperscalerQuote(base, 1)).toBeCloseTo(base * HYPERSCALER_RATE_CEILING, 6);
  });

  it('charges far more for the last tenth of a pool than the first', () => {
    const base = 10_000;
    const firstTenth = hyperscalerQuote(base, 0.1) - hyperscalerQuote(base, 0);
    const lastTenth = hyperscalerQuote(base, 1) - hyperscalerQuote(base, 0.9);
    expect(lastTenth).toBeGreaterThan(firstTenth * 2);
  });

  it('re-derives every quote daily from where utilization actually sits', () => {
    const start = createInitialState(1);
    const quotesBefore = start.hyperscalers.map((host) => host.quotePerQuarter);

    const rented = runDay(
      applyActions(start, [{ type: 'setRentedGpus', count: 400 }]).state,
      [],
    ).state;

    const cheapest = [...rented.hyperscalers].sort(
      (left, right) => left.baseRatePerQuarter - right.baseRatePerQuarter,
    )[0]!;
    expect(hyperscalerUtilization(cheapest)).toBeGreaterThan(0.5);
    const quotesAfter = rented.hyperscalers.map((host) => host.quotePerQuarter);
    expect(quotesAfter).not.toEqual(quotesBefore);
    for (const host of rented.hyperscalers) {
      expect(host.quotePerQuarter).toBeCloseTo(
        hyperscalerQuote(host.baseRatePerQuarter, hyperscalerUtilization(host)),
        6,
      );
    }
  });
});

describe('rent draws down a specific pool', () => {
  it('fills cheapest-first and marks that pool, not the market', () => {
    const state = createInitialState(1);
    const cheapest = [...state.hyperscalers].sort(
      (left, right) => left.quotePerQuarter - right.quotePerQuarter,
    )[0]!;

    const rented = applyActions(state, [{ type: 'setRentedGpus', count: 50 }]).state;

    expect(rented.company.rentedGpus).toBe(50);
    expect(rented.company.rentals?.[cheapest.id]).toBe(50);
    expect(
      rented.hyperscalers.find((host) => host.id === cheapest.id)?.rentedOut,
    ).toBe(50);
    for (const host of rented.hyperscalers) {
      if (host.id !== cheapest.id) {
        expect(host.rentedOut).toBe(0);
      }
    }
  });

  it('spills into the next pool once the cheapest is out of racks', () => {
    const state = createInitialState(1);
    const cheapest = [...state.hyperscalers].sort(
      (left, right) => left.quotePerQuarter - right.quotePerQuarter,
    )[0]!;

    const rented = applyActions(state, [
      { type: 'setRentedGpus', count: cheapest.fleet + 30 },
    ]).state;

    expect(
      rented.hyperscalers.find((host) => host.id === cheapest.id)?.rentedOut,
    ).toBe(cheapest.fleet);
    expect(totalRentedOut(rented)).toBe(cheapest.fleet + 30);
  });

  it('hands racks back to the pool they came from, priciest first', () => {
    const state = createInitialState(1);
    // Deep enough to reach every pool, but sized off the market rather than
    // hardcoded: the pools were resized on 2026-07-28 and a magic 600 quietly
    // became "more racks than exist", which is a different test.
    const most = Math.floor(
      state.hyperscalers.reduce((sum, host) => sum + host.fleet, 0) * 0.9,
    );
    const rented = applyActions(state, [{ type: 'setRentedGpus', count: most }]).state;
    const priciest = [...rented.hyperscalers]
      .filter((host) => (rented.company.rentals?.[host.id] ?? 0) > 0)
      .sort((left, right) => right.quotePerQuarter - left.quotePerQuarter)[0]!;
    const heldOnPriciest = rented.company.rentals![priciest.id]!;

    const released = applyActions(rented, [{ type: 'setRentedGpus', count: most - 20 }])
      .state;

    expect(released.company.rentals?.[priciest.id]).toBe(heldOnPriciest - 20);
    expect(totalRentedOut(released)).toBe(most - 20);
    expect(totalLabRentals(released)).toBe(most - 20);
  });

  it('clamps a rental to the racks that exist rather than conjuring capacity', () => {
    const state = createInitialState(1);
    const everything = state.hyperscalers.reduce((sum, host) => sum + host.fleet, 0);
    const result = applyActions(state, [
      { type: 'setRentedGpus', count: everything + 500 },
    ]);

    expect(result.state.company.rentedGpus).toBe(everything);
    expect(
      result.warnings.some((warning) => warning.includes('hyperscalers')),
    ).toBe(true);
  });

  it('bills every pool at its own live quote', () => {
    const state = createInitialState(1);
    const cheapest = [...state.hyperscalers].sort(
      (left, right) => left.quotePerQuarter - right.quotePerQuarter,
    )[0]!;
    const rented = applyActions(state, [
      { type: 'setRentedGpus', count: cheapest.fleet + 40 },
    ]).state;

    const settled = runDay(rented, []);
    const expected = settled.state.hyperscalers.reduce(
      (sum, host) =>
        // The quote billed is the one standing when rent was booked — before
        // the end-of-tick re-quote — which is why this reads the pre-tick state.
        sum +
        (rented.company.rentals?.[host.id] ?? 0) *
          rented.hyperscalers.find((candidate) => candidate.id === host.id)!
            .quotePerQuarter,
      0,
    );
    expect(settled.dayStats.costBreakdown.rent).toBeCloseTo(
      expected / DAYS_PER_QUARTER,
      3,
    );
  });

  it('never lets the pools and the labs disagree about who holds what', () => {
    let state = createInitialState(2);
    for (let day = 0; day < DAYS_PER_QUARTER * 3; day += 1) {
      state = runDay(state, []).state;
      expect(totalRentedOut(state)).toBeCloseTo(totalLabRentals(state), 6);
      for (const host of state.hyperscalers) {
        const claimed = [state.company, ...state.rivals.map((r) => r.company)].reduce(
          (sum, company) => sum + (company.rentals?.[host.id] ?? 0),
          0,
        );
        expect(claimed).toBeCloseTo(host.rentedOut, 6);
        expect(host.rentedOut).toBeLessThanOrEqual(host.fleet + 1e-9);
      }
    }
  });
});

describe('pools expand, and compete with labs for the same queue', () => {
  // Restated 2026-07-28: a pool builds toward a target utilization rather than
  // waiting to be nearly sold out. See compute-scarcity.spec.ts for why.
  it('orders only when it is booked past its target and the book is thin', () => {
    const [host] = initialHyperscalers();
    host!.trailingUtilization = HYPERSCALER_TARGET_UTILIZATION - 0.05;
    expect(hyperscalerExpansionOrder(host!)).toBe(0);

    host!.trailingUtilization = HYPERSCALER_TARGET_UTILIZATION + 0.05;
    expect(hyperscalerExpansionOrder(host!)).toBeGreaterThan(0);

    host!.standingOrders = host!.fleet;
    expect(hyperscalerExpansionOrder(host!)).toBe(0);
  });

  it('joins the producer queue, so a lab that bought nothing still waits longer', () => {
    // A market where everybody rents hard: the pools run hot, and the only
    // orders in the producer's queue are theirs.
    let state = createInitialState(1);
    state = applyActions(state, [{ type: 'setRentedGpus', count: 400 }]).state;
    state = runDays(state, 120);

    const hyperscalerOrders = state.gpuMarket.producer.queue.filter(
      (order) => order.buyerKind === 'hyperscaler',
    );
    expect(hyperscalerOrders.length).toBeGreaterThan(0);
    expect(state.gpuMarket.leadTimeDays).toBeGreaterThan(
      createInitialState(1).gpuMarket.leadTimeDays,
    );
    expect(state.gpuMarket.pricePerGpu).toBeGreaterThan(
      createInitialState(1).gpuMarket.pricePerGpu,
    );
  });

  it('grows a pool only when its own order actually ships', () => {
    let state = createInitialState(1);
    state = applyActions(state, [{ type: 'setRentedGpus', count: 400 }]).state;
    const fleetsBefore = state.hyperscalers.map((host) => host.fleet);

    state = runDays(state, 400);

    const grew = state.hyperscalers.some(
      (host, index) => host.fleet > fleetsBefore[index]!,
    );
    expect(grew).toBe(true);
  });
});

describe('the pure pool operations', () => {
  it('respects a rate cap by skipping pools that quote above it', () => {
    const hyperscalers = initialHyperscalers();
    const cheapest = [...hyperscalers].sort(
      (left, right) => left.quotePerQuarter - right.quotePerQuarter,
    )[0]!;

    const moves = rentFromPools(hyperscalers, 5_000, cheapest.quotePerQuarter);

    expect(moves).toEqual([{ hostId: cheapest.id, units: cheapest.fleet }]);
  });

  it('returns exactly what was held, never more', () => {
    const hyperscalers = initialHyperscalers();
    const held: Record<string, number> = {};
    for (const move of rentFromPools(hyperscalers, 100)) {
      held[move.hostId] = move.units;
    }

    const back = releaseToPools(hyperscalers, held, 500);

    expect(back.reduce((sum, move) => sum - move.units, 0)).toBe(100);
    expect(hyperscalers.every((host) => host.rentedOut === 0)).toBe(true);
  });
});

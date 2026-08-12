import { describe, expect, it } from 'vitest';
import { GPU_SHIPPING_FLOOR_DAYS } from '../../src/engine/constants';
import { applyActions, applyRivalActions, runDay } from '../../src/engine/simulation';
import { createInitialState, currentDay } from '../../src/engine/state';
import {
  buildGpuOrderControl,
  buildOrderQueue,
} from '../../src/ui/orderQueue';
import { buildHyperscalerCards } from '../../src/ui/hyperscalerCards';
import { buildAutoRentPanel } from '../../src/ui/autoRentPanel';
import type { GameState } from '../../src/engine/types';

/**
 * The three things Jordan could not see.
 *
 * "i don't see the hyperscalers in my new save?" and "there never got to be a
 * waitlist" were, between them, one bug and one missing window. The engine has
 * had a FIFO order book with hyperscaler build-outs and lab orders in it since
 * compute market v2; the Compute tab showed a strip of the player's own racks
 * in transit and nothing about the line they had queued in. These are the view
 * models behind the panels that fix that.
 */

function market(): GameState {
  return createInitialState(1);
}

describe('the order queue is the market, in order', () => {
  it('lists the producer’s whole FIFO with positions and live ETAs', () => {
    const state = market();
    const queue = buildOrderQueue(state, currentDay(state));

    expect(queue.rows.length).toBe(state.gpuMarket.producer.queue.length);
    expect(queue.rows.map((row) => row.position)).toEqual(
      queue.rows.map((_, index) => index + 1),
    );
    for (const row of queue.rows) {
      expect(row.units).toBeGreaterThan(0);
      expect(row.etaDays).toBeGreaterThanOrEqual(GPU_SHIPPING_FLOOR_DAYS);
      expect(row.pricePerUnit).toBeGreaterThan(0);
      // Every ETA counts strictly up as you go down the queue.
      expect(row.orderedOnDay).toBeGreaterThan(0);
    }
    const etas = queue.rows.map((row) => row.etaDays);
    expect([...etas].sort((left, right) => left - right)).toEqual(etas);
  });

  it('names the pools as pools and the labs as labs', () => {
    const state = applyRivalActions(market(), 'frontiermax', [
      { type: 'buyGpus', count: 80 },
    ]).state;
    const queue = buildOrderQueue(state, currentDay(state));

    const pool = queue.rows.find((row) => row.kind === 'hyperscaler')!;
    expect(pool.buyerName).toBe(
      state.hyperscalers.find((host) => host.id === pool.buyerId)!.name,
    );
    // A pool has no profile to open, so nothing pretends it is a door.
    expect(pool.hasProfile).toBe(false);

    const lab = queue.rows.find((row) => row.buyerId === 'frontiermax')!;
    expect(lab.kind).toBe('lab');
    expect(lab.hasProfile).toBe(true);
    expect(lab.buyerName).toBe(
      state.rivals.find((rival) => rival.id === 'frontiermax')!.name,
    );
  });

  it('calls the player’s lab by its name, and marks it as theirs', () => {
    const named = {
      ...market(),
      company: { ...market().company, name: 'Aurora Labs' },
    };
    const state = applyActions(named, [{ type: 'buyGpus', count: 60 }]).state;
    const queue = buildOrderQueue(state, currentDay(state));

    const mine = queue.rows.find((row) => row.isPlayer)!;
    expect(mine.buyerName).toBe('Aurora Labs');
    expect(mine.units).toBe(60);
    expect(queue.playerOrder?.orderId).toBe(mine.orderId);
    expect(queue.playerOrder?.position).toBe(mine.position);
    expect(queue.playerOrder?.unitsAhead).toBe(
      queue.rows
        .slice(0, mine.position - 1)
        .reduce((sum, row) => sum + row.units, 0),
    );
  });

  it('says the queue is empty rather than pretending there is nothing to see', () => {
    const state = market();
    state.gpuMarket.producer.queue = [];
    const queue = buildOrderQueue(state, currentDay(state));

    expect(queue.rows).toEqual([]);
    expect(queue.playerOrder).toBeUndefined();
    expect(queue.totalUnits).toBe(0);
  });

  it('keeps racks already shipped in their own list, with the day they land', () => {
    let state = applyActions(market(), [{ type: 'buyGpus', count: 40 }]).state;
    for (let day = 0; day < 400; day += 1) {
      state = runDay(state, []).state;
      if (state.pendingGpuDeliveries.length > 0) break;
    }

    const queue = buildOrderQueue(state, currentDay(state));
    const mine = queue.inTransit.find((row) => row.isPlayer)!;
    expect(mine.units).toBe(40);
    expect(mine.arrivesOnDay).toBeGreaterThanOrEqual(currentDay(state));
    expect(mine.daysRemaining).toBeGreaterThanOrEqual(0);
    // The shipped order is out of the queue proper.
    expect(queue.rows.some((row) => row.isPlayer)).toBe(false);
  });
});

describe('the buy control knows why it is closed', () => {
  it('is open, and quotes the wait, when the player has nothing on order', () => {
    const state = market();
    const control = buildGpuOrderControl(state, 100);

    expect(control.canOrder).toBe(true);
    expect(control.reason).toBeUndefined();
    expect(control.quotedEtaDays).toBeGreaterThan(GPU_SHIPPING_FLOOR_DAYS);
    expect(control.costForUnits).toBeCloseTo(100 * state.gpuMarket.pricePerGpu, 6);
  });

  it('closes while an order is open, and says which one and for how long', () => {
    const state = applyActions(market(), [{ type: 'buyGpus', count: 120 }]).state;
    const control = buildGpuOrderControl(state, 50);

    expect(control.canOrder).toBe(false);
    const open = control.openOrder!;
    expect(open.units).toBe(120);
    expect(open.etaDays).toBeGreaterThan(0);
    expect(control.reason).toContain('120');
    expect(control.reason).toContain(String(open.etaDays));
  });

  it('quotes the wait a bigger order would be given', () => {
    const state = market();
    expect(buildGpuOrderControl(state, 400).quotedEtaDays).toBeGreaterThan(
      buildGpuOrderControl(state, 40).quotedEtaDays,
    );
  });
});

describe('the hyperscaler cards', () => {
  it('gives one card per pool with fleet, utilization, quote and posture', () => {
    const state = applyActions(market(), [{ type: 'setRentedGpus', count: 90 }]).state;
    const cards = buildHyperscalerCards(state);

    expect(cards.map((card) => card.id)).toEqual(
      state.hyperscalers.map((host) => host.id),
    );
    for (const card of cards) {
      const host = state.hyperscalers.find((candidate) => candidate.id === card.id)!;
      expect(card.name).toBe(host.name);
      expect(card.flavor).toBe(host.flavor);
      expect(card.fleet).toBe(host.fleet);
      expect(card.rentedOut).toBe(host.rentedOut);
      expect(card.utilization).toBeCloseTo(host.rentedOut / host.fleet, 6);
      expect(card.quotePerQuarter).toBe(host.quotePerQuarter);
      expect(card.freeRacks).toBe(host.fleet - host.rentedOut);
    }
    // Ninety racks had to come from somewhere.
    expect(cards.reduce((sum, card) => sum + card.rentedOut, 0)).toBe(90);
  });

  it('says how many of your racks are that pool’s, and what it has on order', () => {
    const state = applyActions(market(), [{ type: 'setRentedGpus', count: 60 }]).state;
    const cards = buildHyperscalerCards(state);

    const yours = cards.reduce((sum, card) => sum + card.yourRentals, 0);
    expect(yours).toBe(60);
    // Every pool opened the game with a build-out in the producer's queue.
    expect(cards.every((card) => card.standingOrders > 0)).toBe(true);
  });

  it('marks the cheapest pool that still has racks', () => {
    const cards = buildHyperscalerCards(market());
    const cheapest = cards.filter((card) => card.isCheapestAvailable);

    expect(cheapest).toHaveLength(1);
    expect(cheapest[0]!.quotePerQuarter).toBe(
      Math.min(...cards.filter((card) => card.freeRacks > 0).map((c) => c.quotePerQuarter)),
    );
  });
});

describe('the auto-rent panel', () => {
  it('offers the engine defaults before the player has ever touched it', () => {
    const panel = buildAutoRentPanel(market());

    expect(panel.enabled).toBe(false);
    expect(panel.maxRatePerQuarter).toBeGreaterThan(0);
    expect(panel.maxGpus).toBeGreaterThan(0);
    expect(panel.autoRentedGpus).toBe(0);
  });

  it('reads back what the player set, and what auto-rent is holding', () => {
    let state = applyActions(market(), [
      { type: 'setAutoRent', enabled: true, maxRatePerQuarter: 18_000, maxGpus: 120 },
    ]).state;
    state = runDay(state, []).state;

    const panel = buildAutoRentPanel(state);
    expect(panel.enabled).toBe(true);
    expect(panel.maxRatePerQuarter).toBe(18_000);
    expect(panel.maxGpus).toBe(120);
    expect(panel.autoRentedGpus).toBe(state.company.autoRentedGpus ?? 0);
  });

  it('names the pools it is allowed to rent from at that cap', () => {
    const state = market();
    const cheapestQuote = Math.min(
      ...state.hyperscalers.map((host) => host.quotePerQuarter),
    );
    const panel = buildAutoRentPanel({
      ...state,
      company: {
        ...state.company,
        autoRent: { enabled: true, maxRatePerQuarter: cheapestQuote, maxGpus: 50 },
      },
    });

    expect(panel.poolsInReach).toBe(1);
    expect(panel.poolsTotal).toBe(state.hyperscalers.length);
  });
});

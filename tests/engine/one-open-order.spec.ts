import { describe, expect, it } from 'vitest';
import {
  GPU_PRODUCTION_BASE_PER_QUARTER,
  DAYS_PER_QUARTER,
} from '../../src/engine/constants';
import { applyActions, applyRivalActions, runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { GameState } from '../../src/engine/types';

/**
 * One open order per lab (Jordan, 2026-07-28).
 *
 * v2 let a lab hold as many queue positions as it could pay for, which turned
 * "how many do I order" into "order little and often, forever" — the sizing
 * decision the atomic-fulfilment rule exists to create was free to opt out of.
 * The rule now: while your order is unfulfilled you are OUT of the market, and
 * everybody else keeps ordering into the queue you are standing in. You commit
 * to a number, and the price you pay for the next batch is whatever the market
 * has done to itself by the time your racks ship.
 *
 * Canonical, so it binds the player and every rival identically, and the
 * hyperscaler pools stand in the same single-file line.
 */

const DAILY_OUTPUT = GPU_PRODUCTION_BASE_PER_QUARTER / DAYS_PER_QUARTER;

function runDays(state: GameState, days: number): GameState {
  let current = state;
  for (let index = 0; index < days; index += 1) {
    current = runDay(current, []).state;
  }
  return current;
}

function playerQueue(state: GameState) {
  return state.gpuMarket.producer.queue.filter((order) => order.buyerId === 'player');
}

function capexOf(state: GameState): number {
  return (
    state.accrual.contributions.cash?.find(
      (contribution) => contribution.source === 'capex',
    )?.amount ?? 0
  );
}

describe('a lab may hold exactly one place in the producer’s queue', () => {
  it('refuses a second order while the first is unfulfilled', () => {
    const first = applyActions(createInitialState(1), [
      { type: 'buyGpus', count: 100 },
    ]).state;
    const cashAfterFirst = first.company.cash;

    const second = applyActions(first, [{ type: 'buyGpus', count: 50 }]);

    expect(playerQueue(second.state)).toHaveLength(1);
    expect(playerQueue(second.state)[0]!.units).toBe(100);
    expect(second.state.company.cash).toBe(cashAfterFirst);
    expect(capexOf(second.state)).toBe(capexOf(first));
  });

  it('names the order that is in the way and how long it has to run', () => {
    const first = applyActions(createInitialState(1), [
      { type: 'buyGpus', count: 100 },
    ]).state;
    const pending = playerQueue(first)[0]!;

    const { warnings } = applyActions(first, [{ type: 'buyGpus', count: 50 }]);

    expect(warnings).toHaveLength(1);
    const warning = warnings[0]!;
    expect(warning).toContain('buyGpus rejected');
    expect(warning).toContain(pending.id);
    expect(warning).toContain('100');
    expect(warning).toContain(String(pending.etaDays));
  });

  it('lets you back in the queue the day after your racks ship', () => {
    // 100 units at the opening line is well inside a quarter, so the order
    // ships long before the run ends.
    let state = applyActions(createInitialState(1), [
      { type: 'buyGpus', count: 100 },
    ]).state;

    let shippedOn: number | undefined;
    for (let day = 0; day < 200 && shippedOn === undefined; day += 1) {
      const result = runDay(state, []);
      state = result.state;
      if (playerQueue(state).length === 0) {
        shippedOn = result.dayStats.day;
      }
    }

    expect(shippedOn).toBeDefined();
    const again = applyActions(state, [{ type: 'buyGpus', count: 50 }]);
    expect(again.warnings).toEqual([]);
    expect(playerQueue(again.state)).toHaveLength(1);
    expect(playerQueue(again.state)[0]!.units).toBe(50);
  });

  it('does not count racks already on the road against you', () => {
    // Shipped is fulfilled: the queue position is the scarce thing, not the
    // lorry. A lab whose order shipped yesterday may commit to the next one
    // while the first is still in transit.
    let state = applyActions(createInitialState(1), [
      { type: 'buyGpus', count: 100 },
    ]).state;
    for (let day = 0; day < 200 && playerQueue(state).length > 0; day += 1) {
      state = runDay(state, []).state;
    }

    expect(state.pendingGpuDeliveries.length).toBeGreaterThan(0);
    expect(applyActions(state, [{ type: 'buyGpus', count: 25 }]).warnings).toEqual([]);
  });
});

describe('the rule is canonical, not a player-side courtesy', () => {
  it('binds a rival exactly as it binds the player', () => {
    const first = applyRivalActions(createInitialState(1), 'frontiermax', [
      { type: 'buyGpus', count: 120 },
    ]).state;
    const rivalOrders = (state: GameState) =>
      state.gpuMarket.producer.queue.filter((order) => order.buyerId === 'frontiermax');
    expect(rivalOrders(first)).toHaveLength(1);

    const second = applyRivalActions(first, 'frontiermax', [
      { type: 'buyGpus', count: 60 },
    ]);

    expect(rivalOrders(second.state)).toHaveLength(1);
    expect(second.warnings.join(' ')).toContain('buyGpus rejected');
  });

  it('blocks a lab only on its own order, never on somebody else’s', () => {
    const player = applyActions(createInitialState(1), [
      { type: 'buyGpus', count: 400 },
    ]).state;
    const rival = applyRivalActions(player, 'frontiermax', [
      { type: 'buyGpus', count: 60 },
    ]);

    expect(rival.warnings).toEqual([]);
    expect(
      rival.state.gpuMarket.producer.queue
        .filter((order) => order.buyerKind === 'lab')
        .map((order) => order.buyerId),
    ).toEqual(['player', 'frontiermax']);
  });

  it('keeps every hyperscaler pool to one standing order at a time', () => {
    // Six quarters of a market that rents hard: whatever the pools order, no
    // pool is ever in the queue twice.
    let state: GameState = createInitialState(1);
    state = applyActions(state, [{ type: 'setRentedGpus', count: 400 }]).state;

    for (let day = 0; day < 6 * DAYS_PER_QUARTER; day += 1) {
      state = runDay(state, []).state;
      const perHost = new Map<string, number>();
      for (const order of state.gpuMarket.producer.queue) {
        if (order.buyerKind !== 'hyperscaler') continue;
        perHost.set(order.buyerId, (perHost.get(order.buyerId) ?? 0) + 1);
      }
      for (const [hostId, count] of perHost) {
        expect(count, `${hostId} on day ${day} held ${count} queue positions`).toBe(1);
      }
    }
  });
});

describe('staging is now a decision you have to wait for', () => {
  it('makes 3x100 a sequence, not a burst', () => {
    const state = applyActions(createInitialState(1), [
      { type: 'buyGpus', count: 100 },
      { type: 'buyGpus', count: 100 },
      { type: 'buyGpus', count: 100 },
    ]);

    expect(playerQueue(state.state)).toHaveLength(1);
    expect(state.warnings).toHaveLength(2);
  });

  it('still lands the first hundred long before a single three hundred would', () => {
    const lump = applyActions(createInitialState(1), [
      { type: 'buyGpus', count: 300 },
    ]).state;
    const staged = applyActions(createInitialState(1), [
      { type: 'buyGpus', count: 100 },
    ]).state;

    expect(playerQueue(staged)[0]!.etaDays).toBeLessThan(playerQueue(lump)[0]!.etaDays);
    // Roughly two hundred units of production earlier, at the opening line.
    expect(playerQueue(lump)[0]!.etaDays - playerQueue(staged)[0]!.etaDays).toBeGreaterThan(
      (200 / DAILY_OUTPUT) * 0.8,
    );
  });

  it('exposes the stager to whatever the price did while they waited', () => {
    // A lab that stages pays the spot price on the day each order is placed,
    // and the market moves in between — that is the cost of the earlier racks.
    let state = applyActions(createInitialState(1), [
      { type: 'buyGpus', count: 100 },
    ]).state;
    const firstPrice = playerQueue(state)[0]!.pricePerUnit;

    // Somebody big joins the queue behind us while we wait.
    state = applyRivalActions(state, 'frontiermax', [
      { type: 'buyGpus', count: 1_500 },
    ]).state;
    for (let day = 0; day < 200 && playerQueue(state).length > 0; day += 1) {
      state = runDay(state, []).state;
    }

    const next = applyActions(state, [{ type: 'buyGpus', count: 100 }]);
    expect(next.warnings).toEqual([]);
    expect(playerQueue(next.state)[0]!.pricePerUnit).toBeGreaterThan(firstPrice);
  });
});

describe('the market still tells you what it would quote you', () => {
  it('keeps quoting a new order even while yours is open', () => {
    const state = runDays(
      applyActions(createInitialState(1), [{ type: 'buyGpus', count: 300 }]).state,
      1,
    );
    // The headline quote is what the queue would say to a fresh order; it must
    // not go blank just because this particular lab cannot take it up today.
    expect(state.gpuMarket.leadTimeDays).toBeGreaterThan(0);
  });
});

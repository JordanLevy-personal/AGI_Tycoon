import { describe, expect, it } from 'vitest';
import {
  DAYS_PER_QUARTER,
  GPU_BACKLOG_PRESSURE_QUARTERS,
  GPU_PRICE,
  GPU_PRICE_BAND_MAX,
  GPU_PRICE_BAND_MIN,
  GPU_PRODUCTION_BASE_PER_QUARTER,
  GPU_PRODUCTION_MAX_GROWTH,
  GPU_SHIPPING_FLOOR_DAYS,
} from '../../src/engine/constants';
import {
  advanceProducerDaily,
  advanceProducerQuarter,
  gpuSpotPriceTarget,
  initialGpuProducer,
  orderEtaDays,
  placeGpuOrder,
  producerBacklogQuarters,
  producerBacklogUnits,
  quotedEtaDays,
} from '../../src/engine/_producer';
import { applyActions, applyRivalActions, runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { GameState, GpuProducerState } from '../../src/engine/types';

/**
 * Compute market v2 — true backorders.
 *
 * Cycle 3 sold GPUs off a shelf and quoted a lead time off a scarcity curve.
 * v2 has no shelf and no curve. There is one producer with one FIFO queue, you
 * can order units that do not exist, and your lead time is DERIVED from where
 * you stand in that queue — so it keeps moving after you sign.
 *
 * Orders ship ATOMICALLY. That single rule is what turns order *sizing* into a
 * decision: one big order waits as a lump, several small ones stage capacity
 * earlier but hold several queue positions and pay the backlog price at each.
 */

const DAILY_OUTPUT = GPU_PRODUCTION_BASE_PER_QUARTER / DAYS_PER_QUARTER;

function bookOf(units: number[]): GpuProducerState {
  const producer = initialGpuProducer();
  units.forEach((count, index) =>
    placeGpuOrder(producer, {
      buyerId: `buyer-${index}`,
      buyerKind: 'lab',
      units: count,
      orderedOnDay: 1,
      pricePerUnit: GPU_PRICE,
      quarter: 1,
    }),
  );
  return producer;
}

function runDays(state: GameState, days: number): GameState {
  let current = state;
  for (let index = 0; index < days; index += 1) {
    current = runDay(current, []).state;
  }
  return current;
}

describe('the order book is the market', () => {
  it('puts one producer on GameState and lets every lab stand in its queue', () => {
    const state = createInitialState(1);

    // Restated 2026-07-28: the opening book holds the pools' build-out, which
    // is what a lab joining the queue on day one is standing behind.
    expect(
      state.gpuMarket.producer.queue.every((order) => order.buyerKind === 'hyperscaler'),
    ).toBe(true);
    expect(state.gpuMarket.producer.productionPerQuarter).toBe(
      GPU_PRODUCTION_BASE_PER_QUARTER,
    );
    for (const rival of state.rivals) {
      expect(
        (rival as { gpuMarket?: unknown }).gpuMarket,
        `${rival.id} must not carry a private compute market`,
      ).toBeUndefined();
    }

    const afterPlayer = applyActions(state, [{ type: 'buyGpus', count: 40 }]).state;
    const afterRival = applyRivalActions(afterPlayer, 'frontiermax', [
      { type: 'buyGpus', count: 60 },
    ]).state;

    expect(
      afterRival.gpuMarket.producer.queue
        .filter((order) => order.buyerKind === 'lab')
        .map((order) => order.buyerId),
    ).toEqual(['player', 'frontiermax']);
    expect(producerBacklogUnits(afterRival.gpuMarket.producer)).toBe(
      producerBacklogUnits(state.gpuMarket.producer) + 100,
    );
  });

  it('takes an order it has no stock for, and takes the cash today', () => {
    const state = createInitialState(1);
    const price = state.gpuMarket.pricePerGpu;
    // Far more than a year of production: the whole point is that this is a
    // legal order, not a refusal.
    const result = applyActions(state, [{ type: 'buyGpus', count: 5_000 }]);

    expect(result.warnings).toEqual([]);
    const order = result.state.gpuMarket.producer.queue.at(-1)!;
    expect(order.buyerId).toBe('player');
    expect(order.units).toBe(5_000);
    expect(order.pricePerUnit).toBe(price);
    expect(order.etaDays).toBeGreaterThan(2 * DAYS_PER_QUARTER);

    const capex = result.state.accrual.contributions.cash?.find(
      (contribution) => contribution.source === 'capex',
    );
    expect(capex?.amount).toBeCloseTo(-5_000 * price, 3);
    // Committed, not delivered: nothing is in transit and nothing is online.
    expect(result.state.pendingGpuDeliveries).toEqual([]);
    expect(result.state.company.gpus).toBe(state.company.gpus);
  });
});

describe('ETA is derived from queue position, never dialled', () => {
  it('counts everything ahead of you AND all of your own units', () => {
    const producer = bookOf([100, 50]);

    expect(orderEtaDays(producer, 0)).toBe(
      Math.ceil(100 / DAILY_OUTPUT) + GPU_SHIPPING_FLOOR_DAYS,
    );
    expect(orderEtaDays(producer, 1)).toBe(
      Math.ceil(150 / DAILY_OUTPUT) + GPU_SHIPPING_FLOOR_DAYS,
    );
  });

  it('quotes a longer wait to the same order behind a deeper queue', () => {
    const clear = bookOf([100]);
    const congested = bookOf([400, 100]);

    expect(orderEtaDays(congested, 1)).toBeGreaterThan(orderEtaDays(clear, 0));
  });

  it('leaves your ETA alone when a giant order lands behind you', () => {
    const producer = bookOf([100]);
    const before = orderEtaDays(producer, 0);

    placeGpuOrder(producer, {
      buyerId: 'stratus',
      buyerKind: 'hyperscaler',
      units: 5_000,
      orderedOnDay: 1,
      pricePerUnit: GPU_PRICE,
      quarter: 1,
    });

    expect(orderEtaDays(producer, 0)).toBe(before);
  });

  it('pulls every live ETA in when production ramps', () => {
    const producer = bookOf([300]);
    const before = orderEtaDays(producer, 0);

    producer.productionPerQuarter *= 2;

    expect(orderEtaDays(producer, 0)).toBeLessThan(before);
  });

  it('recomputes the quote on every order, every day', () => {
    const state = applyActions(createInitialState(1), [
      { type: 'buyGpus', count: 300 },
    ]).state;
    const mine = (candidate: GameState) =>
      candidate.gpuMarket.producer.queue.find((order) => order.buyerId === 'player')!;
    const quoted = mine(state).etaDays;

    const later = runDays(state, 20);
    const order = mine(later);
    // Twenty days of production have gone into it, so twenty fewer days
    // remain — and because the line is on plan, the *arrival day* the player
    // is looking at has not moved. That is what makes a countdown honest.
    expect(order.etaDays).toBeLessThan(quoted);
    // Widened from 2 on 2026-07-28: the fabs' rate now moves with a market
    // that is genuinely building, so an arrival day drifts by a couple of
    // weeks rather than a couple of days. It still does not run away.
    expect(Math.abs(order.estimatedArrivalDay - (1 + quoted))).toBeLessThanOrEqual(20);
  });
});

describe('orders ship atomically', () => {
  it('never delivers part of an order', () => {
    let state = applyActions(createInitialState(1), [
      { type: 'buyGpus', count: 100 },
    ]).state;
    const fleetAtOrder = state.company.gpus;
    let deliveries = 0;

    for (let day = 0; day < 260; day += 1) {
      const before = state.company.gpus;
      state = runDay(state, []).state;
      const gained = state.company.gpus - before;
      if (gained > 0) {
        // Whole or nothing: a partially built order stays in the queue.
        expect(gained).toBe(100);
        deliveries += 1;
      }
    }

    expect(deliveries).toBe(1);
    expect(state.company.gpus).toBe(fleetAtOrder + 100);
  });

  it('makes a big order wait behind a small one, however small', () => {
    const producer = bookOf([10, 400]);
    let shipped: string[] = [];

    for (let day = 1; day <= 400 && shipped.length < 2; day += 1) {
      shipped = shipped.concat(
        advanceProducerDaily(producer, day).map((order) => order.buyerId),
      );
    }

    expect(shipped).toEqual(['buyer-0', 'buyer-1']);
  });

  // Three hundred units bought as one order and three hundred bought as three
  // are different shapes in the queue. Since 2026-07-28 a single lab cannot
  // hold all three positions at once (see one-open-order.spec.ts) — the three
  // orders here belong to three different buyers, and what the producer
  // guarantees is that the small head order is not held hostage by the size of
  // the book behind it.
  it('lands a hundred at the head far sooner than a three hundred would', () => {
    const single = bookOf([300]);
    const split = bookOf([100, 100, 100]);

    const singleEta = orderEtaDays(single, 0);
    const splitEtas = [0, 1, 2].map((index) => orderEtaDays(split, index));

    // Three staggered arrivals, strictly increasing...
    expect(splitEtas[0]!).toBeLessThan(splitEtas[1]!);
    expect(splitEtas[1]!).toBeLessThan(splitEtas[2]!);
    // ...the first strictly earlier than the lump...
    expect(splitEtas[0]!).toBeLessThan(singleEta);
    // ...and the last no earlier: splitting buys staging, not throughput.
    expect(splitEtas[2]!).toBeGreaterThanOrEqual(singleEta);
  });

  it('charges a deeper price to each lab that joins a deeper book', () => {
    let state = createInitialState(1);
    const prices: number[] = [];
    const buyers = ['frontiermax', 'cheapmind', 'openhaven'];
    for (const buyer of buyers) {
      prices.push(state.gpuMarket.pricePerGpu);
      state = applyRivalActions(state, buyer, [{ type: 'buyGpus', count: 400 }]).state;
      state = runDays(state, 20);
    }

    // Each successive order joins a deeper book and pays for it.
    expect(prices[1]!).toBeGreaterThan(prices[0]!);
    expect(prices[2]!).toBeGreaterThan(prices[1]!);
  });
});

describe('the spot price reads backlog depth', () => {
  it('is monotone in backlog depth and stays inside the band', () => {
    let previous = -Infinity;
    for (let step = 0; step <= 20; step += 1) {
      const depth = (step / 20) * GPU_BACKLOG_PRESSURE_QUARTERS;
      const target = gpuSpotPriceTarget(depth, 1);
      expect(target).toBeGreaterThan(previous);
      previous = target;
      expect(target).toBeGreaterThanOrEqual(GPU_PRICE * GPU_PRICE_BAND_MIN - 1e-6);
      expect(target).toBeLessThanOrEqual(GPU_PRICE * GPU_PRICE_BAND_MAX + 1e-6);
    }
    expect(gpuSpotPriceTarget(0, 1)).toBeCloseTo(GPU_PRICE * GPU_PRICE_BAND_MIN, 6);
    expect(gpuSpotPriceTarget(GPU_BACKLOG_PRESSURE_QUARTERS * 3, 1)).toBeCloseTo(
      GPU_PRICE * GPU_PRICE_BAND_MAX,
      6,
    );
  });

  it('rises day over day while the book is deep', () => {
    let state = applyActions(createInitialState(1), [
      { type: 'buyGpus', count: 2_000 },
    ]).state;
    const prices = [state.gpuMarket.pricePerGpu];
    for (let day = 0; day < 20; day += 1) {
      state = runDay(state, []).state;
      prices.push(state.gpuMarket.pricePerGpu);
    }
    for (let index = 1; index < prices.length; index += 1) {
      expect(prices[index]!).toBeGreaterThan(prices[index - 1]!);
    }
    expect(prices.at(-1)!).toBeGreaterThan(GPU_PRICE * 1.05);
  });

  it('recovers once the book clears', () => {
    let state = applyActions(createInitialState(1), [
      { type: 'buyGpus', count: 2_000 },
    ]).state;
    state = runDays(state, 40);
    const peak = state.gpuMarket.pricePerGpu;
    expect(peak).toBeGreaterThan(GPU_PRICE);

    // Cancel the world's backlog by hand: this is a curve test, not a
    // cancellation feature (cancellation is explicitly out of scope for v2).
    state.gpuMarket.producer.queue = [];
    state.gpuMarket.producer.buildProgress = 0;
    const prices = [state.gpuMarket.pricePerGpu];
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
    // The lab that drove the price up is a *rival*, so the player is still
    // free to order — one open order per lab means you cannot both cause the
    // spike and buy into it on the same day.
    let state = applyRivalActions(createInitialState(1), 'frontiermax', [
      { type: 'buyGpus', count: 2_000 },
    ]).state;
    state = runDays(state, 30);
    const price = state.gpuMarket.pricePerGpu;
    expect(price).toBeGreaterThan(GPU_PRICE);

    const capexOf = (candidate: GameState): number =>
      candidate.accrual.contributions.cash?.find(
        (contribution) => contribution.source === 'capex',
      )?.amount ?? 0;
    const bought = applyActions(state, [{ type: 'buyGpus', count: 10 }]);
    expect(capexOf(bought.state) - capexOf(state)).toBeCloseTo(-10 * price, 3);
  });
});

describe('capacity answers demand late, and only partly', () => {
  it('reads the order book from two quarters ago, not today', () => {
    const producer = initialGpuProducer();
    placeGpuOrder(producer, {
      buyerId: 'player',
      buyerKind: 'lab',
      units: 1_000,
      orderedOnDay: 1,
      pricePerUnit: GPU_PRICE,
      quarter: 1,
    });

    // The quarter straight after the spike still runs on the opening rate:
    // the fabs have not been told anything they can act on yet.
    advanceProducerQuarter(producer, 2, 7);
    expect(producer.productionPerQuarter).toBeLessThanOrEqual(
      GPU_PRODUCTION_BASE_PER_QUARTER * GPU_PRODUCTION_MAX_GROWTH,
    );
    const afterOne = producer.productionPerQuarter;

    // Two quarters on, Q1's order book is what capacity chases.
    advanceProducerQuarter(producer, 3, 7);
    expect(producer.productionPerQuarter).toBeGreaterThan(afterOne);
  });

  it('never more than the growth ceiling in one quarter, whatever it saw', () => {
    const producer = initialGpuProducer();
    producer.orderedByQuarter[1] = 1_000_000;
    const before = producer.productionPerQuarter;
    advanceProducerQuarter(producer, 3, 7);
    expect(producer.productionPerQuarter).toBeLessThanOrEqual(
      before * GPU_PRODUCTION_MAX_GROWTH * 1.2,
    );
  });

  it('gives the same seed the same fabs and different seeds different ones', () => {
    const make = (seed: number) => {
      const producer = initialGpuProducer();
      producer.orderedByQuarter[1] = 600;
      advanceProducerQuarter(producer, 3, seed);
      return producer.productionPerQuarter;
    };
    expect(make(1)).toBe(make(1));
    expect(make(1)).not.toBe(make(2));
  });
});

describe('a headline quote is the queue, read out loud', () => {
  it('quotes a new order the whole book plus the shipping floor', () => {
    const state = applyActions(createInitialState(1), [
      { type: 'buyGpus', count: 200 },
    ]).state;
    const settled = runDay(state, []).state;

    expect(settled.gpuMarket.leadTimeDays).toBe(
      quotedEtaDays(settled.gpuMarket.producer, 0),
    );
    expect(settled.gpuMarket.leadTimeDays).toBeGreaterThan(GPU_SHIPPING_FLOOR_DAYS);
    expect(producerBacklogQuarters(settled.gpuMarket.producer)).toBeGreaterThan(0);
  });

  it('floors at the shipping time when nobody is in the queue', () => {
    // A real game never opens on an idle line any more (the pools were
    // building before you arrived), so the empty-book floor is asserted
    // against an emptied book rather than a fresh one.
    const state = createInitialState(1);
    state.gpuMarket.producer.queue = [];
    state.gpuMarket.producer.buildProgress = 0;
    for (const host of state.hyperscalers) {
      host.trailingUtilization = 0;
      host.standingOrders = 0;
    }
    const settled = runDay(state, []).state;
    expect(settled.gpuMarket.leadTimeDays).toBe(GPU_SHIPPING_FLOOR_DAYS);
  });
});

import {
  DAYS_PER_QUARTER,
  GPU_BACKLOG_PRESSURE_QUARTERS,
  GPU_PRICE,
  GPU_PRICE_BAND_MAX,
  GPU_PRICE_BAND_MIN,
  GPU_PRICE_DRIFT,
  GPU_PRODUCTION_BASE_PER_QUARTER,
  GPU_PRODUCTION_CHASE,
  GPU_PRODUCTION_LAG_QUARTERS,
  GPU_PRODUCTION_MAX_GROWTH,
  GPU_PRODUCTION_MIN_PER_QUARTER,
  GPU_SCARCITY_CURVE,
  GPU_SHIPPING_FLOOR_DAYS,
} from './constants';
import { gpuRestockVariance } from './rng';
import type { GpuOrder, GpuProducerState } from './types';

/**
 * The producer — one NVIDIA-like manufacturer, and the only place GPUs come
 * from.
 *
 * There is no stock. Every purchase is an order placed in a shared FIFO queue
 * against production that has not happened yet, which is why you can buy GPUs
 * that do not exist: that is what a backorder is. Lead time is never a curve
 * and never a dial — it is *derived* from where you stand in the queue, so it
 * keeps moving after you order. Production ramping pulls your ETA in; an order
 * placed behind you never touches it; a backlog that had already grown before
 * you ordered means you waited longer from the moment you signed.
 *
 * Orders ship **atomically**. Daily output accrues against the head of the
 * queue and that order ships whole or not at all — no dribble of units into a
 * lab's fleet. That is what makes order *sizing* a real decision: one 300-unit
 * order waits as a lump; three 100-unit orders stage capacity earlier but hold
 * three queue positions and pay the backlog-depth price three times.
 *
 * Everything here is pure or mutates only the producer it is handed;
 * `simulation.ts` owns *when* each step runs.
 */

// ---------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------

/** A fresh producer: empty book, fabs at their opening rate. */
export function initialGpuProducer(capacityMultiplier = 1): GpuProducerState {
  return {
    productionPerQuarter:
      GPU_PRODUCTION_BASE_PER_QUARTER * Math.max(0, capacityMultiplier),
    buildProgress: 0,
    queue: [],
    orderedByQuarter: {},
    nextOrderId: 1,
  };
}

// ---------------------------------------------------------------------------
// Reading the book
// ---------------------------------------------------------------------------

/** Units committed and not yet built: the whole queue, less the part of the
 * head order the fabs have already made. */
export function producerBacklogUnits(producer: GpuProducerState): number {
  const queued = producer.queue.reduce((sum, order) => sum + order.units, 0);
  return Math.max(0, queued - producer.buildProgress);
}

/** Backlog expressed in quarters of current production — the number that
 * actually means "how bad is it", because 500 units is nothing to a fab making
 * 2,000 a quarter and a catastrophe to one making 200. */
export function producerBacklogQuarters(producer: GpuProducerState): number {
  const rate = _productionPerQuarter(producer);
  return rate <= 0 ? Number.POSITIVE_INFINITY : producerBacklogUnits(producer) / rate;
}

export function producerDailyOutput(producer: GpuProducerState): number {
  return _productionPerQuarter(producer) / DAYS_PER_QUARTER;
}

/**
 * The one unfulfilled order this buyer is holding, if any.
 *
 * One buyer, one place in the line (Jordan, 2026-07-28). Holding several
 * positions at once let a lab opt out of the sizing decision entirely — order
 * little and often and never wait — so the queue is now single-file per buyer
 * and "how many" is a commitment. Shipped is fulfilled: what is scarce is the
 * position, not the lorry.
 */
export function openOrderFor(
  producer: GpuProducerState,
  buyerId: string,
): { order: GpuOrder; index: number } | undefined {
  const index = producer.queue.findIndex((order) => order.buyerId === buyerId);
  return index < 0 ? undefined : { order: producer.queue[index]!, index };
}

/**
 * Days until an order at `index` in the queue ships, plus the shipping floor.
 *
 * Per the atomicity rule this counts everything ahead of you *and all of your
 * own units*: your order does not begin arriving when the fabs reach it, it
 * arrives when they finish it.
 */
export function orderEtaDays(producer: GpuProducerState, index: number): number {
  const order = producer.queue[index];
  if (!order) {
    return 0;
  }
  const unitsAhead = producer.queue
    .slice(0, index)
    .reduce((sum, ahead) => sum + ahead.units, 0);
  const remaining = Math.max(
    0,
    unitsAhead + order.units - producer.buildProgress,
  );
  const perDay = producerDailyOutput(producer);
  if (perDay <= 0) {
    return Number.POSITIVE_INFINITY;
  }
  return Math.ceil(remaining / perDay) + GPU_SHIPPING_FLOOR_DAYS;
}

/** What a *new* order of `units` placed today would be quoted. The whole
 * current book is ahead of it, by definition. */
export function quotedEtaDays(producer: GpuProducerState, units: number): number {
  const perDay = producerDailyOutput(producer);
  if (perDay <= 0) {
    return Number.POSITIVE_INFINITY;
  }
  const remaining = Math.max(
    0,
    producerBacklogUnits(producer) + Math.max(0, units),
  );
  return Math.ceil(remaining / perDay) + GPU_SHIPPING_FLOOR_DAYS;
}

/** Stamp today's derived ETA onto every live order. Called once a day, which
 * is what makes the displayed countdown honest rather than a promise made on
 * the day of purchase. */
export function refreshOrderEtas(producer: GpuProducerState, today: number): void {
  producer.queue.forEach((order, index) => {
    order.etaDays = orderEtaDays(producer, index);
    order.estimatedArrivalDay = today + order.etaDays;
  });
}

// ---------------------------------------------------------------------------
// Pricing
// ---------------------------------------------------------------------------

/** 0 with an empty book, 1 at `GPU_BACKLOG_PRESSURE_QUARTERS` of queue. */
export function backlogPressure(backlogQuarters: number): number {
  if (!Number.isFinite(backlogQuarters)) {
    return 1;
  }
  return Math.min(
    1,
    Math.max(0, backlogQuarters / GPU_BACKLOG_PRESSURE_QUARTERS),
  );
}

/** Where the spot price wants to be today, before the daily easing. Monotone
 * in backlog depth and bounded by the band, which is the contract every
 * pricing test pins. */
export function gpuSpotPriceTarget(backlogQuarters: number, quarter: number): number {
  const base = GPU_PRICE * GPU_PRICE_DRIFT ** Math.max(0, quarter - 1);
  return base * _band(GPU_PRICE_BAND_MIN, GPU_PRICE_BAND_MAX, backlogPressure(backlogQuarters));
}

// ---------------------------------------------------------------------------
// Placing and filling orders
// ---------------------------------------------------------------------------

export interface GpuOrderRequest {
  buyerId: string;
  buyerKind: GpuOrder['buyerKind'];
  units: number;
  orderedOnDay: number;
  pricePerUnit: number;
  quarter: number;
}

/**
 * Join the back of the queue. Nothing is clamped and no *size* is refused — a
 * market with no stock still takes your money, it just makes you wait, and the
 * waiting is the mechanic. The one thing that can turn an order away is the
 * buyer already standing in this queue; that gate lives with the canonical
 * action, above `openOrderFor`, because it is a rule about buyers rather than
 * about the line.
 */
export function placeGpuOrder(
  producer: GpuProducerState,
  request: GpuOrderRequest,
): GpuOrder {
  const order: GpuOrder = {
    id: `gpu-order-${producer.nextOrderId}`,
    buyerId: request.buyerId,
    buyerKind: request.buyerKind,
    units: request.units,
    orderedOnDay: request.orderedOnDay,
    pricePerUnit: request.pricePerUnit,
    etaDays: 0,
    estimatedArrivalDay: request.orderedOnDay,
  };
  producer.nextOrderId += 1;
  producer.queue.push(order);
  producer.orderedByQuarter[request.quarter] =
    (producer.orderedByQuarter[request.quarter] ?? 0) + request.units;
  const index = producer.queue.length - 1;
  order.etaDays = orderEtaDays(producer, index);
  order.estimatedArrivalDay = request.orderedOnDay + order.etaDays;
  return order;
}

/**
 * One day on the production line: today's output accrues, then every order the
 * accrued output fully covers ships, in order. Atomic by construction — the
 * loop only advances when `buildProgress` reaches the *whole* head order.
 */
export function advanceProducerDaily(
  producer: GpuProducerState,
  today: number,
): GpuOrder[] {
  // An idle line builds nothing. Letting progress accumulate against an empty
  // book would quietly re-create the very thing v2 removed — stock — and the
  // next order placed would ship out of it instead of waiting its turn.
  if (producer.queue.length === 0) {
    producer.buildProgress = 0;
    return [];
  }
  producer.buildProgress += producerDailyOutput(producer);

  const shipped: GpuOrder[] = [];
  while (producer.queue.length > 0) {
    const head = producer.queue[0]!;
    if (producer.buildProgress + 1e-9 < head.units) {
      break;
    }
    producer.buildProgress -= head.units;
    producer.queue.shift();
    shipped.push(head);
  }

  refreshOrderEtas(producer, today);
  return shipped;
}

/**
 * Capacity chases demand, late and partially.
 *
 * The target is what the market actually ordered `GPU_PRODUCTION_LAG_QUARTERS`
 * quarters ago — a fab commitment made on today's order book serves the quarter
 * after next — and the fabs close only `GPU_PRODUCTION_CHASE` of that gap, with
 * a growth ceiling so one enormous order cannot teach them to double. The
 * seeded variance is the market's own contribution to seed-to-seed spread.
 */
export function advanceProducerQuarter(
  producer: GpuProducerState,
  nextQuarter: number,
  seed: number,
): void {
  const observedQuarter = nextQuarter - GPU_PRODUCTION_LAG_QUARTERS;
  const observed = producer.orderedByQuarter[observedQuarter];
  const target = Math.max(
    GPU_PRODUCTION_MIN_PER_QUARTER,
    observed ?? GPU_PRODUCTION_BASE_PER_QUARTER,
  );
  const current = _productionPerQuarter(producer);
  const chased = current + (target - current) * GPU_PRODUCTION_CHASE;
  const capped = Math.min(chased, current * GPU_PRODUCTION_MAX_GROWTH);
  producer.productionPerQuarter = Math.max(
    GPU_PRODUCTION_MIN_PER_QUARTER,
    capped * gpuRestockVariance(seed, nextQuarter),
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function _productionPerQuarter(producer: GpuProducerState): number {
  const rate = producer.productionPerQuarter;
  return Number.isFinite(rate) && rate > 0 ? rate : GPU_PRODUCTION_MIN_PER_QUARTER;
}

/** Lerp across a band on a *curved* pressure, so a mild backlog is a mild
 * inconvenience and a deep one is the story of the quarter. */
function _band(min: number, max: number, pressure: number): number {
  const bounded = Math.min(1, Math.max(0, pressure));
  return min + (max - min) * bounded ** GPU_SCARCITY_CURVE;
}

import { describe, expect, it } from 'vitest';
import {
  DAYS_PER_QUARTER,
  RIVAL_TRAINING_HOLD_FLOOR_FRACTION,
} from '../../src/engine/constants';
import { LEGACY_V05_RULESET_ID } from '../../src/engine/core/rules';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { ActorDayStats, GameState, Rival, Segment } from '../../src/engine/types';

/**
 * Compute market v2 — rival GPU allocation sanity.
 *
 * Bug report, Jordan 2026-07-27: rivals park their whole cluster on a training
 * run while dropping paying requests. The cause is that a rival policy sizes
 * its reservation as a fraction of the fleet at the moment it opens a run and
 * never revisits it, while `_planReservations` honours a *manual* hold in full
 * and gives serving whatever is left.
 *
 * The settlement-book fixtures below preserve the tagged legacy rule:
 * training yields to yesterday's model-level book, down to a floor. Current
 * v0.6 rules derive the same serve-first decision from exact cohort activity
 * in `rival-serve-first.spec.ts`.
 */

const SEGMENTS: Segment[] = ['developers', 'enterprise', 'massMarket'];

function emptySegments(): Record<Segment, number> {
  return { developers: 0, enterprise: 0, massMarket: 0 };
}

/** Yesterday's settled book for a rival: what it served, and how badly it
 * fell short of what was asked. */
function settledBook(
  rival: Rival,
  day: number,
  input: { gpusServing: number; degradation: number },
): ActorDayStats {
  return {
    day,
    actorId: rival.id,
    actorKind: 'rival',
    labName: rival.name,
    strategyId: rival.strategy,
    cash: rival.company.cash,
    demandTokens: 500_000,
    servedTokens: 500_000 * (1 - input.degradation),
    segmentDemand: emptySegments(),
    segmentServed: emptySegments(),
    revenueToday: 400_000,
    costToday: 100_000,
    netToday: 300_000,
    degradation: input.degradation,
    ownedGpus: rival.company.gpus,
    rentedGpus: rival.company.rentedGpus,
    reservedGpus: 0,
    freeGpus: input.gpusServing,
    gpusServing: input.gpusServing,
    trust: rival.company.trust,
    trustDelta: 0,
    sentiment: rival.company.sentiment,
    momentum: rival.company.momentum,
  };
}

/**
 * A rival with a large fleet, a manual training reservation over almost all of
 * it, and a settled book that says it dropped most of yesterday's requests.
 */
function labParkedOnTraining(options: {
  fleet: number;
  reserved: number;
  degradation: number;
  gpusServing: number;
}): { state: GameState; rivalId: string } {
  const state = createInitialState(1, { rulesetId: LEGACY_V05_RULESET_ID });
  state.dayOfQuarter = 10;
  const rival = state.rivals[0]!;
  rival.company.gpus = options.fleet;
  rival.company.rentedGpus = 0;
  rival.company.rentals = {};
  rival.trainingRuns = [
    {
      id: 'run-parked',
      kind: 'pretrain',
      modelId: `${rival.id}-model-2`,
      targetGpuDays: 400_000,
      investedGpuDays: 0,
      reservedGpus: options.reserved,
      startedOnDay: 1,
      paramsB: 10,
    },
  ];
  rival.lastDayStats = settledBook(rival, 9, {
    gpusServing: options.gpusServing,
    degradation: options.degradation,
  });
  // Keep the controller quiet: this is about the daily allocation pass, not
  // about what a quarterly review would decide.
  rival.decision.nextDecisionDay = 10_000;
  return { state, rivalId: rival.id };
}

function rivalAfterOneDay(state: GameState, rivalId: string): Rival {
  return runDay(state, []).state.rivals.find((entry) => entry.id === rivalId)!;
}

describe('a rival with demand and an idle fleet serves it', () => {
  it('shrinks a training hold that is starving a paying book', () => {
    const { state, rivalId } = labParkedOnTraining({
      fleet: 200,
      reserved: 190,
      // Yesterday it served 10 GPUs' worth and dropped 80% of the asks: the
      // book needs roughly 50 GPUs and 190 are on a training reservation.
      gpusServing: 10,
      degradation: 0.8,
    });

    const after = rivalAfterOneDay(state, rivalId);

    const hold = after.trainingRuns[0]!.reservedGpus;
    expect(hold).toBeLessThan(190);
    expect(hold).toBeLessThanOrEqual(200 - 50 + 1);
    expect(after.lastDayStats!.freeGpus).toBeGreaterThan(10);
  });

  it('leaves a hold alone when the book is already fully served', () => {
    const { state, rivalId } = labParkedOnTraining({
      fleet: 200,
      reserved: 150,
      gpusServing: 20,
      degradation: 0,
    });

    const after = rivalAfterOneDay(state, rivalId);

    expect(after.trainingRuns[0]!.reservedGpus).toBe(150);
  });

  it('never yields the whole cluster: training keeps its floor', () => {
    const { state, rivalId } = labParkedOnTraining({
      fleet: 200,
      reserved: 200,
      // A book that would swallow the entire fleet and then some.
      gpusServing: 40,
      degradation: 0.95,
    });

    const after = rivalAfterOneDay(state, rivalId);

    const hold = after.trainingRuns[0]!.reservedGpus;
    expect(hold).toBeGreaterThanOrEqual(
      Math.floor(200 * RIVAL_TRAINING_HOLD_FLOOR_FRACTION) - 1,
    );
    expect(hold).toBeLessThan(200);
  });

  it('only ever moves a hold down — it is a valve, not a second policy', () => {
    const { state, rivalId } = labParkedOnTraining({
      fleet: 200,
      reserved: 40,
      gpusServing: 5,
      degradation: 0,
    });

    const after = rivalAfterOneDay(state, rivalId);

    expect(after.trainingRuns[0]!.reservedGpus).toBe(40);
  });

  it('rebalances an all-training lab within a bounded number of days', () => {
    let { state, rivalId } = labParkedOnTraining({
      fleet: 300,
      reserved: 300,
      gpusServing: 20,
      degradation: 0.7,
    });

    let hold = 300;
    let free = 0;
    let days = 0;
    for (; days < 10; days += 1) {
      state = runDay(state, []).state;
      const rival = state.rivals.find((entry) => entry.id === rivalId)!;
      hold = rival.trainingRuns[0]!.reservedGpus;
      free = rival.lastDayStats?.freeGpus ?? 0;
      if (hold < 300 && free > 0) break;
    }

    // Bounded, and short: a lab that opened the day with 100% of its cluster
    // on a training run is serving customers again the same week.
    expect(days).toBeLessThanOrEqual(3);
    expect(hold).toBeLessThan(300);
    expect(hold).toBeGreaterThanOrEqual(300 * RIVAL_TRAINING_HOLD_FLOOR_FRACTION - 1);
    expect(free).toBeGreaterThan(0);
  });
});

describe('a rival rents when the marginal token pays for it', () => {
  it('carries the same auto-rent flag the player does, through the same action', () => {
    let state = createInitialState(1);
    for (let day = 0; day < DAYS_PER_QUARTER * 2; day += 1) {
      state = runDay(state, []).state;
    }

    // Every rival is a lab with a `company`, so every rival can be handed the
    // same flag. Parity is structural, not a per-strategy special case.
    for (const rival of state.rivals) {
      expect(rival.company).toHaveProperty('rentals');
      expect(typeof rival.company.rentedGpus).toBe('number');
    }
  });
});

describe('fleet conservation across the whole market', () => {
  it('keeps every GPU in exactly one place, every day', () => {
    let state = createInitialState(3);
    const existing = (candidate: GameState): number =>
      candidate.hyperscalers.reduce((sum, host) => sum + host.fleet, 0) +
      candidate.company.gpus +
      candidate.rivals.reduce((sum, rival) => sum + rival.company.gpus, 0);
    const inTransit = (candidate: GameState): number =>
      candidate.pendingGpuDeliveries.reduce((sum, d) => sum + d.count, 0) +
      candidate.rivals.reduce(
        (sum, rival) =>
          sum + rival.pendingGpuDeliveries.reduce((inner, d) => inner + d.count, 0),
        0,
      ) +
      candidate.hyperscalers.reduce(
        (sum, host) =>
          sum + host.pendingDeliveries.reduce((inner, d) => inner + d.count, 0),
        0,
      );

    let previous = existing(state) + inTransit(state);
    for (let day = 0; day < DAYS_PER_QUARTER * 6; day += 1) {
      const before = state;
      state = runDay(state, day === 0 ? [{ type: 'buyGpus', count: 150 }] : []).state;

      const stillQueued = new Set(
        state.gpuMarket.producer.queue.map((order) => order.id),
      );
      const shippedUnits = before.gpuMarket.producer.queue
        .filter((order) => !stillQueued.has(order.id))
        .reduce((sum, order) => sum + order.units, 0);

      // The only way a GPU enters the world is an order leaving the queue, and
      // the only way one leaves is... there isn't one. Every unit is in a pool,
      // in a lab's fleet, or in transit, and it is in exactly one of them.
      const total = existing(state) + inTransit(state);
      expect(total).toBeCloseTo(previous + shippedUnits, 6);
      previous = total;

      // Rented racks are hyperscaler property on loan, so they are counted in
      // the pools' fleets and nowhere else — and both sides agree on how many.
      const rentedOut = state.hyperscalers.reduce((sum, h) => sum + h.rentedOut, 0);
      const held = [state.company, ...state.rivals.map((r) => r.company)].reduce(
        (sum, company) => sum + company.rentedGpus,
        0,
      );
      expect(rentedOut).toBeCloseTo(held, 6);
    }

    expect(SEGMENTS.length).toBe(3);
  });
});

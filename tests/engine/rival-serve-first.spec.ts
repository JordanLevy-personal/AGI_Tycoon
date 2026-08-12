import { describe, expect, it } from 'vitest';
import {
  DAYS_PER_QUARTER,
  RIVAL_SERVE_FLOOR_SHARE,
  RIVAL_TRAINING_HOLD_FLOOR_FRACTION,
} from '../../src/engine/constants';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import { runwayQuartersFromDailyNet } from '../../src/engine/_funding';
import { DISTRESSED_RUNWAY_QUARTERS } from '../../src/engine/ai/RivalFundingResponse';
import type {
  ActorDayStats,
  GameState,
  Rival,
  Segment,
} from '../../src/engine/types';

/**
 * The serve-first contract.
 *
 * Jordan, 2026-07-28: "far too often in my playtests cheapmind will spend all
 * their compute on training and just not serve anyone, this shouldn't happen
 * that often, unless they are truly cash strapped and need to cut back on
 * inference."
 *
 * The pre-batch-3 cycle answered the *manual*-hold half of this
 * (`_rebalanceRivalTrainingHolds`) and the report kept coming. The half it
 * could not see is the one these tests pin: a rival's serving forecast is
 * structurally zero, because rival models carry no `demandBase` — a rival's
 * book is estimated by `estimateRivalDemand` and settled by the contest, never
 * written back onto the model. So `_planReservations` reads "the whole fleet is
 * idle" for every rival, every day, and an AUTO-reserved run therefore eats the
 * entire cluster. The service response turns runs auto-reserved precisely when
 * serving is unprofitable — which is the cheap doctrine's normal weather — so
 * the *protective* action was the destructive one.
 */

const SEGMENTS: Segment[] = ['developers', 'enterprise', 'massMarket'];

function emptySegments(): Record<Segment, number> {
  return { developers: 0, enterprise: 0, massMarket: 0 };
}

function settledBook(
  rival: Rival,
  day: number,
  input: {
    gpusServing: number;
    degradation: number;
    gpusRequested: number;
    netToday?: number;
  },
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
    netToday: input.netToday ?? 300_000,
    degradation: input.degradation,
    ownedGpus: rival.company.gpus,
    rentedGpus: rival.company.rentedGpus,
    reservedGpus: 0,
    freeGpus: input.gpusServing,
    gpusServing: input.gpusServing,
    gpusRequested: input.gpusRequested,
    trust: rival.company.trust,
    trustDelta: 0,
    sentiment: rival.company.sentiment,
    momentum: rival.company.momentum,
  };
}

/**
 * A rival that served NOTHING yesterday and has its whole cluster on an
 * auto-reserved run. The state the old valve is blind to twice over: it skips
 * auto runs, and its `gpusServing / (1 - degradation)` estimate of the book
 * collapses to zero precisely when serving collapsed to zero.
 */
function labBlackedOut(options: {
  fleet: number;
  reserved: number;
  autoReserve: boolean;
  gpusServing: number;
  degradation: number;
  gpusRequested: number;
  cash?: number;
  netToday?: number;
}): { state: GameState; rivalId: string } {
  const state = createInitialState(1);
  state.dayOfQuarter = 10;
  const rival = state.rivals[0]!;
  rival.company.gpus = options.fleet;
  rival.company.rentedGpus = 0;
  rival.company.rentals = {};
  if (options.cash !== undefined) {
    rival.company.cash = options.cash;
  }
  rival.trainingRuns = [
    {
      id: 'run-blackout',
      kind: 'pretrain',
      modelId: `${rival.id}-model-2`,
      targetGpuDays: 400_000,
      investedGpuDays: 0,
      reservedGpus: options.reserved,
      startedOnDay: 1,
      paramsB: 10,
      ...(options.autoReserve ? { autoReserve: true } : {}),
    },
  ];
  rival.lastDayStats = settledBook(rival, 9, {
    gpusServing: options.gpusServing,
    degradation: options.degradation,
    gpusRequested: options.gpusRequested,
    ...(options.netToday !== undefined ? { netToday: options.netToday } : {}),
  });
  // This is about the daily allocation pass, not about a board meeting.
  rival.decision.nextDecisionDay = 10_000;
  return { state, rivalId: rival.id };
}

function rivalAfterOneDay(state: GameState, rivalId: string): Rival {
  return runDay(state, []).state.rivals.find((entry) => entry.id === rivalId)!;
}

describe("a rival's serving forecast is the book it was actually asked for", () => {
  it('reports the GPUs the day’s requested book needed, even when it served none', () => {
    let state = createInitialState(1);
    for (let day = 0; day < DAYS_PER_QUARTER; day += 1) {
      state = runDay(state, []).state;
    }

    for (const rival of state.rivals) {
      const book = rival.lastDayStats!;
      expect(book.gpusRequested).toBeGreaterThan(0);
      // It is the fleet the book needed, so it is never smaller than the fleet
      // the book actually got.
      expect(book.gpusRequested).toBeGreaterThanOrEqual(book.gpusServing - 1e-6);
    }
  });

  it('is not zero merely because the lab happened to serve nothing', () => {
    const { state, rivalId } = labBlackedOut({
      fleet: 150,
      reserved: 150,
      autoReserve: true,
      gpusServing: 0,
      degradation: 1,
      gpusRequested: 120,
    });

    const after = rivalAfterOneDay(state, rivalId);

    expect(after.lastDayStats!.gpusServing).toBeGreaterThan(0);
  });
});

describe('serve-first: training yields to a paying book', () => {
  it('an auto-reserved run leaves the serving book its GPUs', () => {
    const { state, rivalId } = labBlackedOut({
      fleet: 150,
      reserved: 150,
      autoReserve: true,
      gpusServing: 0,
      degradation: 1,
      gpusRequested: 120,
    });

    const after = rivalAfterOneDay(state, rivalId);

    // An auto run takes idle capacity. With an honest forecast, 120 of the 150
    // racks are not idle.
    expect(after.lastDayStats!.freeGpus).toBeGreaterThanOrEqual(100);
    expect(after.lastDayStats!.degradation).toBeLessThan(0.5);
  });

  it('a manual hold yields too, on the same forecast', () => {
    const { state, rivalId } = labBlackedOut({
      fleet: 150,
      reserved: 150,
      autoReserve: false,
      gpusServing: 0,
      degradation: 1,
      gpusRequested: 120,
    });

    const after = rivalAfterOneDay(state, rivalId);

    expect(after.trainingRuns[0]!.reservedGpus).toBeLessThan(150);
    expect(after.lastDayStats!.freeGpus).toBeGreaterThan(0);
  });

  it('never yields the whole cluster: training keeps its floor', () => {
    const { state, rivalId } = labBlackedOut({
      fleet: 150,
      reserved: 150,
      autoReserve: false,
      gpusServing: 0,
      degradation: 1,
      // A book that would swallow the fleet twice over.
      gpusRequested: 400,
    });

    const after = rivalAfterOneDay(state, rivalId);

    expect(after.trainingRuns[0]!.reservedGpus).toBeGreaterThanOrEqual(
      Math.floor(150 * RIVAL_TRAINING_HOLD_FLOOR_FRACTION) - 1,
    );
    expect(after.lastDayStats!.reservedGpus).toBeGreaterThan(0);
  });
});

describe('every solvent rival with demand clears the serve floor, every day', () => {
  it('holds for a month after a blackout, not just on the day after it', () => {
    let { state, rivalId } = labBlackedOut({
      fleet: 150,
      reserved: 150,
      autoReserve: true,
      gpusServing: 0,
      degradation: 1,
      gpusRequested: 120,
    });
    const breaches: string[] = [];

    for (let day = 0; day < 30; day += 1) {
      const result = runDay(state, []);
      state = result.state;
      const row = result.dayStats.actorStats.find(
        (entry) => entry.actorId === rivalId,
      );
      if (!row || row.demandTokens <= 1) continue;
      const share = row.servedTokens / row.demandTokens;
      if (share >= RIVAL_SERVE_FLOOR_SHARE) continue;
      const runway = runwayQuartersFromDailyNet(row.cash, row.netToday);
      if (runway !== null && runway < DISTRESSED_RUNWAY_QUARTERS) continue;
      breaches.push(
        `D${row.day}: ${(share * 100).toFixed(0)}% of its book on ` +
          `$${(row.cash / 1e6).toFixed(1)}M cash`,
      );
    }

    expect(breaches).toEqual([]);
  });

  it('leaves the segment vocabulary alone', () => {
    expect(SEGMENTS.length).toBe(3);
  });
});

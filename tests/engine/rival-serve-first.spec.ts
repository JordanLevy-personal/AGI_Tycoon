import { describe, expect, it } from 'vitest';
import {
  DAYS_PER_QUARTER,
  RIVAL_SERVE_FLOOR_SHARE,
  RIVAL_TRAINING_HOLD_FLOOR_FRACTION,
} from '../../src/engine/constants';
import {
  CURRENT_RULESET_ID,
  LEGACY_V05_RULESET_ID,
  resolveRuleset,
  type RulesetId,
} from '../../src/engine/core/rules';
import { perGpuDailyThroughput } from '../../src/engine/_demand';
import { runDay } from '../../src/engine/simulation';
import { createInitialState, currentDay } from '../../src/engine/state';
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
 * could not see is the one these tests pin: the serving forecast once ignored
 * the rival's real book. Current rules now derive it from bounded cohort
 * activity; the `demandBase` written for compatibility reports is not demand
 * authority. Legacy rules retain their model-level forecast. An AUTO-reserved
 * run must yield to either authoritative book instead of treating the whole
 * cluster as idle.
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

function setExactCohortRequest(
  state: GameState,
  rival: Rival,
  gpusRequested: number,
): void {
  const model = rival.models[0]!;
  const cohort = state.userMarket.cohorts.find(
    (candidate) =>
      candidate.labId === rival.id && candidate.modelId === model.id,
  )!;
  expect(cohort).toBeDefined();
  const completedDay = currentDay(state) - 1;
  const humanTokensPerActiveUser =
    Math.max(0, gpusRequested) *
    perGpuDailyThroughput(
      model,
      rival.research.multipliers.inferenceThroughput,
    ) *
    resolveRuleset(state).users.demand.tokensPerEngineUnit;
  state.userMarket = {
    ...state.userMarket,
    cohorts: state.userMarket.cohorts.map((candidate) => {
      if (candidate.labId !== rival.id) return candidate;
      const selected = candidate.id === cohort.id;
      return {
        ...candidate,
        users: Math.max(1, candidate.users),
        active7d: selected ? 1 : 0,
        active30d: selected ? 1 : 0,
        usage: {
          medianTokensPerActiveUser: selected
            ? humanTokensPerActiveUser
            : 0,
          tailShape: 0,
          maximumTokensPerUser: selected
            ? humanTokensPerActiveUser
            : 0,
        },
        activityBuckets: [{ day: completedDay, users: selected ? 1 : 0 }],
      };
    }),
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
  constructCohortBook?: boolean;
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
  if (options.constructCohortBook) {
    setExactCohortRequest(state, rival, options.gpusRequested);
  }
  // This is about the daily allocation pass, not about a board meeting.
  rival.decision.nextDecisionDay = 10_000;
  return { state, rivalId: rival.id };
}

function rivalAfterOneDay(state: GameState, rivalId: string): Rival {
  return runDay(state, []).state.rivals.find((entry) => entry.id === rivalId)!;
}

function forecastAuthorityLab(rulesetId: RulesetId): {
  state: GameState;
  rivalId: string;
} {
  const state = createInitialState(606_011, { rulesetId });
  state.dayOfQuarter = 10;
  const rival = state.rivals[0]!;
  rival.company.gpus = 200;
  rival.company.rentedGpus = 0;
  rival.company.rentals = {};
  rival.company.autoRentedGpus = 0;
  rival.company.autoRent = {
    enabled: true,
    maxRatePerQuarter: 1_000_000,
    maxGpus: 500,
  };
  // Current rules project the prior cohort request into this legacy field for
  // reports. It must not become demand authority again in a rival shell.
  rival.models[0]!.demandBase = 1_000_000_000;
  rival.lastDayStats = settledBook(rival, 9, {
    gpusServing: 20,
    degradation: 0,
    gpusRequested: 20,
  });
  rival.decision.nextDecisionDay = 10_000;
  return { state, rivalId: rival.id };
}

function alternatingActivitySpikeLab(): {
  state: GameState;
  rivalId: string;
} {
  const result = forecastAuthorityLab(CURRENT_RULESET_ID);
  const rival = result.state.rivals.find(
    (candidate) => candidate.id === result.rivalId,
  )!;
  for (const model of rival.models) {
    model.demandBase = 0;
  }
  const cohort = result.state.userMarket.cohorts.find(
    (candidate) =>
      candidate.labId === rival.id &&
      candidate.modelId === rival.models[0]!.id,
  )!;
  expect(cohort.users).toBeGreaterThan(0);
  result.state.userMarket = {
    ...result.state.userMarket,
    cohorts: result.state.userMarket.cohorts.map((candidate) =>
      candidate.id === cohort.id
        ? {
            ...candidate,
            active7d: candidate.users,
            active30d: candidate.users,
            usage: {
              medianTokensPerActiveUser: 1_000_000_000_000_000,
              tailShape: 0,
              maximumTokensPerUser: 1_000_000_000_000_000,
            },
            // Day 10 is planned from completed Day 9 activity. This high
            // bucket after a quiet Day 8 is known at tick start.
            activityBuckets: [
              { day: 8, users: 1 },
              { day: 9, users: candidate.users },
            ],
          }
        : candidate,
    ),
  };
  return result;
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
      constructCohortBook: true,
    });

    const after = rivalAfterOneDay(state, rivalId);

    expect(after.lastDayStats!.gpusServing).toBeGreaterThan(0);
  });

  it('ignores the compatibility demand curve under current rules', () => {
    const { state, rivalId } = forecastAuthorityLab(CURRENT_RULESET_ID);

    const after = rivalAfterOneDay(state, rivalId);

    // The current cohort book fits inside the 200-GPU fleet. The large
    // compatibility projection and injected settled history must not be
    // re-run through the legacy curve.
    expect(after.company.autoRentedGpus).toBe(0);
  });

  it('retains the model demand curve as authority under tagged v0.5 rules', () => {
    const { state, rivalId } = forecastAuthorityLab(LEGACY_V05_RULESET_ID);

    const after = rivalAfterOneDay(state, rivalId);

    expect(after.company.autoRentedGpus).toBeGreaterThan(0);
  });

  it('forecasts a deterministic current-day spike from assigned cohort activity', () => {
    const { state, rivalId } = alternatingActivitySpikeLab();

    const after = rivalAfterOneDay(state, rivalId);

    expect(after.company.autoRentedGpus).toBeGreaterThan(0);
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
      constructCohortBook: true,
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
      constructCohortBook: true,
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

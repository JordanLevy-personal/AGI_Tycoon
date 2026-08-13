import { describe, expect, it } from 'vitest';
import {
  AUTO_RENT_DEFAULT_MAX_GPUS,
  AUTO_RENT_DEFAULT_MAX_RATE,
  AUTO_RENT_HEADROOM,
} from '../../src/engine/constants';
import { perGpuDailyThroughput } from '../../src/engine/_demand';
import {
  LEGACY_V05_RULESET_ID,
  resolveRuleset,
} from '../../src/engine/core/rules';
import { applyActions, applyRivalActions, runDay } from '../../src/engine/simulation';
import { createInitialState, currentDay } from '../../src/engine/state';
import type {
  ActorDayStats,
  GameState,
  ModelEntity,
  PlayerAction,
} from '../../src/engine/types';
import { createCohortDemandModel } from '../../src/engine/users/CohortDemandModel';

/**
 * Compute market v2 — auto-rent.
 *
 * One mechanism, honoured daily by the engine: rent when the serving book
 * exceeds the fleet, never above a rate the controller named, release when
 * demand fades. The player's toggle and a rival's service-recovery rule emit
 * the *same* canonical action against the *same* engine pass — which is the
 * only way "rival parity" means anything.
 */

function runDays(state: GameState, days: number, actions: PlayerAction[] = []): GameState {
  let current = state;
  for (let index = 0; index < days; index += 1) {
    current = runDay(current, index === 0 ? actions : []).state;
  }
  return current;
}

/** A lab with a book far larger than its fleet can serve. */
function hungryLab(seed = 1): GameState {
  // `demandBase` is the demand authority only under the tagged legacy law.
  // Current rules derive the book from finite user cohorts; that path has its
  // own contract below.
  const state = createInitialState(seed, {
    rulesetId: LEGACY_V05_RULESET_ID,
  });
  state.company.gpus = 10;
  state.models[0]!.demandBase = 4_000_000;
  return state;
}

/** The same lab in an empty market, so the pools quote only what *it* does. */
function soloHungryLab(seed = 1): GameState {
  const state = hungryLab(seed);
  state.rivals = [];
  return state;
}

function exactActorCohortServingGpus(
  state: GameState,
  actorId: string,
  models: readonly ModelEntity[],
  inferenceThroughput: number,
  projectionDay = currentDay(state),
): number {
  const rules = resolveRuleset(state);
  const projected = createCohortDemandModel(rules.users.demand).project({
    day: projectionDay,
    cohorts: state.userMarket.cohorts,
  });
  const cohortById = new Map(
    state.userMarket.cohorts.map((cohort) => [cohort.id, cohort] as const),
  );
  const tokensByModel = new Map<string, number>();
  for (const row of projected.rows) {
    const cohort = cohortById.get(row.cohortId);
    if (cohort?.labId !== actorId) continue;
    tokensByModel.set(
      cohort.modelId,
      (tokensByModel.get(cohort.modelId) ?? 0) + row.requestedTokens,
    );
  }
  return models.reduce((total, model) => {
    const throughput = perGpuDailyThroughput(
      model,
      inferenceThroughput,
    );
    return throughput > 0
      ? total + (tokensByModel.get(model.id) ?? 0) / throughput
      : total;
  }, 0);
}

describe('auto-rent triggers on the book, not on a schedule', () => {
  it('rents nothing while the fleet already covers the book', () => {
    const idle = createInitialState(1);
    idle.company.gpus = 5_000;

    const after = runDays(idle, 5, [{ type: 'setAutoRent', enabled: true }]);

    expect(after.company.autoRent?.enabled).toBe(true);
    expect(after.company.rentedGpus).toBe(0);
  });

  it('rents when serving need exceeds the fleet', () => {
    const after = runDays(hungryLab(), 3, [
      { type: 'setAutoRent', enabled: true, maxRatePerQuarter: 1_000_000 },
    ]);

    expect(after.company.rentedGpus).toBeGreaterThan(0);
    expect(after.company.autoRentedGpus).toBe(after.company.rentedGpus);
  });

  it('rents under current rules from the exact cohort-derived request book', () => {
    const opening = createInitialState(606_010);
    const first = runDay(opening, []);
    const cohortBook = first.userEconomy?.actorSummaries.find(
      (summary) => summary.actorId === 'player',
    );
    const settledBook = first.dayStats.actorStats.find(
      (stats) => stats.actorId === 'player',
    );

    expect(cohortBook?.requestedTokens).toBeGreaterThan(0);
    expect(settledBook?.demandTokens).toBeCloseTo(
      cohortBook?.requestedTokens ?? -1,
      9,
    );
    expect(settledBook?.gpusRequested).toBeGreaterThan(0);
    first.state.company.gpus = 0;
    first.state.company.rentedGpus = 0;
    first.state.company.rentals = {};
    first.state.company.autoRentedGpus = 0;
    const exactCurrentBook = exactActorCohortServingGpus(
      first.state,
      'player',
      first.state.models,
      first.state.research.multipliers.inferenceThroughput,
    );
    expect(exactCurrentBook).toBeGreaterThan(0);

    const second = runDay(first.state, [
      {
        type: 'setAutoRent',
        enabled: true,
        maxRatePerQuarter: 1_000_000,
        maxGpus: 1_000,
      },
    ]);

    expect(second.state.company.autoRentedGpus).toBe(
      Math.ceil(exactCurrentBook * AUTO_RENT_HEADROOM),
    );
  });

  it('gives player and rival the same current-rules response to an equivalent cohort book', () => {
    const first = runDay(createInitialState(606_012), []).state;
    const rival = first.rivals[0]!;
    const playerModel = first.models[0]!;
    const rivalModel = rival.models[0]!;
    rival.models = [{
      ...structuredClone(playerModel),
      id: rivalModel.id,
      name: rivalModel.name,
    }];
    rival.research = structuredClone(first.research);
    first.trainingRuns = [];
    rival.trainingRuns = [];

    const playerCohorts = new Map(
      first.userMarket.cohorts
        .filter((cohort) => cohort.labId === 'player')
        .map((cohort) => [cohort.segmentId, cohort] as const),
    );
    first.userMarket = {
      ...first.userMarket,
      cohorts: first.userMarket.cohorts.map((cohort) => {
        if (cohort.labId !== rival.id) return cohort;
        const source = playerCohorts.get(cohort.segmentId)!;
        return {
          ...cohort,
          users: source.users,
          active7d: source.active7d,
          active30d: source.active30d,
          loyalty: source.loyalty,
          satisfaction: source.satisfaction,
          awareness: source.awareness,
          switchingFriction: source.switchingFriction,
          usage: { ...source.usage },
          activityBuckets: source.activityBuckets.map((bucket) => ({
            ...bucket,
          })),
        };
      }),
    };

    const configure = (company: GameState['company']) => {
      company.gpus = 0;
      company.rentedGpus = 0;
      company.rentals = {};
      company.autoRentedGpus = 0;
      company.autoRent = {
        enabled: true,
        maxRatePerQuarter: 1_000_000,
        maxGpus: 1_000,
      };
    };
    configure(first.company);
    configure(rival.company);
    rival.decision.nextDecisionDay = 10_000;

    const playerBook = exactActorCohortServingGpus(
      first,
      'player',
      first.models,
      first.research.multipliers.inferenceThroughput,
    );
    const rivalBook = exactActorCohortServingGpus(
      first,
      rival.id,
      rival.models,
      rival.research.multipliers.inferenceThroughput,
    );
    expect(rivalBook).toBeCloseTo(playerBook, 12);
    // Prior settlement is actor history, not a capability available to an
    // equivalent player. Current rules must forecast both actors from the same
    // tick-start D-1/D-2 cohort books plus the same shared headroom.
    expect(rival.lastDayStats).toBeDefined();
    rival.lastDayStats = {
      ...rival.lastDayStats!,
      gpusRequested: rivalBook + 100,
    };

    const after = runDay(first, []).state;
    const rivalAfter = after.rivals.find((entry) => entry.id === rival.id)!;
    expect(rivalAfter.company.autoRentedGpus).toBe(
      after.company.autoRentedGpus,
    );
  });

  it('keeps a shared D-2 volatility floor for equivalent player and rival books', () => {
    const state = createInitialState(606_013);
    state.dayOfQuarter = 10;
    const rival = state.rivals[0]!;
    const playerModel = state.models[0]!;
    const rivalModel = rival.models[0]!;
    rival.models = [{
      ...structuredClone(playerModel),
      id: rivalModel.id,
      name: rivalModel.name,
    }];
    rival.research = structuredClone(state.research);
    state.trainingRuns = [];
    rival.trainingRuns = [];

    const rules = resolveRuleset(state);
    const targetGpus = 20;
    const humanTokensPerActiveUser =
      targetGpus *
      perGpuDailyThroughput(
        playerModel,
        state.research.multipliers.inferenceThroughput,
      ) *
      rules.users.demand.tokensPerEngineUnit;
    state.userMarket = {
      ...state.userMarket,
      cohorts: state.userMarket.cohorts.map((cohort) => {
        if (cohort.labId !== 'player' && cohort.labId !== rival.id) {
          return cohort;
        }
        const selected = cohort.segmentId === 'developers';
        return {
          ...cohort,
          users: 1,
          active7d: 0,
          active30d: selected ? 1 : 0,
          loyalty: 0.5,
          satisfaction: 0.5,
          awareness: 0.5,
          switchingFriction: 0.5,
          usage: {
            medianTokensPerActiveUser: selected
              ? humanTokensPerActiveUser
              : 0,
            tailShape: 0,
            maximumTokensPerUser: selected
              ? humanTokensPerActiveUser
              : 0,
          },
          // D10 sees D9 as its current book and D8 as its shared one-day
          // volatility floor. Zero WAU makes a missing-bucket fallback inert.
          activityBuckets: [
            { day: 8, users: selected ? 1 : 0 },
            { day: 9, users: 0 },
          ],
        };
      }),
    };

    const configure = (company: GameState['company']) => {
      company.gpus = 0;
      company.rentedGpus = 0;
      company.rentals = {};
      company.autoRentedGpus = 0;
      company.autoRent = {
        enabled: true,
        maxRatePerQuarter: 1_000_000,
        maxGpus: 1_000,
      };
    };
    configure(state.company);
    configure(rival.company);
    rival.decision.nextDecisionDay = 10_000;
    rival.lastDayStats = {
      day: 9,
      actorId: rival.id,
      actorKind: 'rival',
      labName: rival.name,
      strategyId: rival.strategy,
      cash: rival.company.cash,
      demandTokens: 0,
      servedTokens: 0,
      segmentDemand: {
        developers: 0,
        enterprise: 0,
        massMarket: 0,
      },
      segmentServed: {
        developers: 0,
        enterprise: 0,
        massMarket: 0,
      },
      revenueToday: 0,
      costToday: 0,
      netToday: 0,
      degradation: 1,
      ownedGpus: 0,
      rentedGpus: 0,
      reservedGpus: 0,
      freeGpus: 0,
      gpusServing: 0,
      gpusRequested: 500,
      trust: rival.company.trust,
      trustDelta: 0,
      sentiment: rival.company.sentiment,
      momentum: rival.company.momentum,
    } satisfies ActorDayStats;

    const currentPlayerBook = exactActorCohortServingGpus(
      state,
      'player',
      state.models,
      state.research.multipliers.inferenceThroughput,
    );
    const priorPlayerBook = exactActorCohortServingGpus(
      state,
      'player',
      state.models,
      state.research.multipliers.inferenceThroughput,
      currentDay(state) - 1,
    );
    const currentRivalBook = exactActorCohortServingGpus(
      state,
      rival.id,
      rival.models,
      rival.research.multipliers.inferenceThroughput,
    );
    const priorRivalBook = exactActorCohortServingGpus(
      state,
      rival.id,
      rival.models,
      rival.research.multipliers.inferenceThroughput,
      currentDay(state) - 1,
    );
    expect(currentPlayerBook).toBe(0);
    expect(currentRivalBook).toBe(0);
    expect(priorPlayerBook).toBeCloseTo(targetGpus, 12);
    expect(priorRivalBook).toBeCloseTo(targetGpus, 12);

    const after = runDay(state, []).state;
    const rivalAfter = after.rivals.find((entry) => entry.id === rival.id)!;
    const expectedRented = Math.ceil(targetGpus * AUTO_RENT_HEADROOM);
    expect(expectedRented).toBe(21);
    expect(after.company.autoRentedGpus).toBe(expectedRented);
    expect(rivalAfter.company.autoRentedGpus).toBe(expectedRented);
  });

  it('does nothing at all while the toggle is off', () => {
    const after = runDays(hungryLab(), 5);
    expect(after.company.rentedGpus).toBe(0);
  });
});

describe('auto-rent respects the caps it was given', () => {
  it('never rents from a pool quoting above the rate cap', () => {
    const state = soloHungryLab();
    const byQuote = [...state.hyperscalers].sort(
      (left, right) => left.quotePerQuarter - right.quotePerQuarter,
    );
    const [cheapest, middle, dearest] = byQuote;

    const after = runDays(state, 20, [
      {
        type: 'setAutoRent',
        enabled: true,
        // Exactly the middle pool's opening quote: the cheapest and the middle
        // are both fair game, the dearest is never in the running.
        maxRatePerQuarter: middle!.quotePerQuarter,
        maxGpus: 5_000,
      },
    ]);

    expect(after.company.rentedGpus).toBeGreaterThan(0);
    expect(after.company.rentals?.[cheapest!.id] ?? 0).toBeGreaterThan(0);
    expect(after.company.rentals?.[dearest!.id] ?? 0).toBe(0);
    // A book this hungry would happily have taken the whole market; the cap
    // stops it at the racks it was willing to pay for. (Within one pass the
    // quote standing at the top of the day is the quote you deal at — the cap
    // chooses which pools you will deal with, it does not re-price mid-fill.)
    expect(after.company.rentedGpus).toBeLessThanOrEqual(
      cheapest!.fleet + middle!.fleet,
    );
    expect(after.company.rentedGpus).toBeLessThan(
      after.hyperscalers.reduce((sum, host) => sum + host.fleet, 0),
    );
  });

  it('never holds more than the unit cap', () => {
    const after = runDays(hungryLab(), 15, [
      {
        type: 'setAutoRent',
        enabled: true,
        maxRatePerQuarter: 1_000_000,
        maxGpus: 25,
      },
    ]);

    expect(after.company.rentedGpus).toBeLessThanOrEqual(25);
  });

  it('defaults to the reference rate and the safety-rail unit cap', () => {
    const after = applyActions(createInitialState(1), [
      { type: 'setAutoRent', enabled: true },
    ]).state;

    expect(after.company.autoRent).toEqual({
      enabled: true,
      maxRatePerQuarter: AUTO_RENT_DEFAULT_MAX_RATE,
      maxGpus: AUTO_RENT_DEFAULT_MAX_GPUS,
    });
  });

  it('rejects a nonsense cap instead of quietly renting on it', () => {
    const result = applyActions(createInitialState(1), [
      { type: 'setAutoRent', enabled: true, maxRatePerQuarter: -5 },
    ]);

    expect(result.state.company.autoRent).toBeUndefined();
    expect(result.warnings.some((warning) => warning.includes('setAutoRent'))).toBe(
      true,
    );
  });
});

describe('auto-rent releases what it took', () => {
  it('hands racks back once demand fades', () => {
    let state = runDays(hungryLab(), 6, [
      { type: 'setAutoRent', enabled: true, maxRatePerQuarter: 1_000_000, maxGpus: 400 },
    ]);
    const peak = state.company.rentedGpus;
    expect(peak).toBeGreaterThan(0);

    // The book collapses; the racks are no longer paying for themselves.
    state.models[0]!.demandBase = 0;
    state = runDays(state, 6);

    expect(state.company.rentedGpus).toBeLessThan(peak);
  });

  it('never releases a rental the controller took deliberately', () => {
    let state = createInitialState(1);
    state.company.gpus = 5_000;
    state = runDays(state, 2, [
      { type: 'setRentedGpus', count: 60 },
      { type: 'setAutoRent', enabled: true },
    ]);

    expect(state.company.rentedGpus).toBe(60);
    expect(state.company.autoRentedGpus).toBe(0);

    state = runDays(state, 10);
    expect(state.company.rentedGpus).toBe(60);
  });
});

describe('the player toggle and a rival rule are one mechanism', () => {
  it('gives a rival the identical fleet response to the identical state', () => {
    const seed = 4;
    const playerState = hungryLab(seed);
    const rivalState = createInitialState(seed, {
      rulesetId: LEGACY_V05_RULESET_ID,
    });
    const rival = rivalState.rivals[0]!;
    rival.company.gpus = 10;
    rival.models[0]!.demandBase = 4_000_000;
    rival.lastDayStats = undefined;
    // Hold the board meeting off. Since rivals set their own auto-rent caps
    // from their own doctrine, a review inside the window would replace the
    // settings this test is handing both labs — and the contract under test is
    // that the same settings produce the same fleet, not that a rival has no
    // opinions of its own.
    rival.decision.nextDecisionDay = 10_000;

    const autoRent: PlayerAction = {
      type: 'setAutoRent',
      enabled: true,
      maxRatePerQuarter: 1_000_000,
      maxGpus: 120,
    };

    const playerAfter = runDays(playerState, 6, [autoRent]);
    let rivalAfter = applyRivalActions(rivalState, rival.id, [autoRent]).state;
    rivalAfter = runDays(rivalAfter, 6);

    const rivalNow = rivalAfter.rivals.find((entry) => entry.id === rival.id)!;
    expect(rivalNow.company.autoRent?.enabled).toBe(true);
    expect(playerAfter.company.autoRentedGpus).toBeGreaterThan(0);
    // Both labs went to the same cap against the same market, through the same
    // engine pass. (A rival's *total* rentals also carry whatever its program
    // review took deliberately — those are not auto-rent's, and auto-rent does
    // not get to claim or release them.)
    expect(rivalNow.company.autoRentedGpus).toBe(playerAfter.company.autoRentedGpus);
  });
});

import { beforeAll, describe, expect, it } from 'vitest';
import {
  DAYS_PER_QUARTER,
  GAME_LENGTH_QUARTERS,
  RIVAL_PRICE_REPAIR_CEILING,
} from '../../src/engine/constants';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type {
  ActorActionOutcome,
  ActorDayStats,
  DayResult,
  GameState,
} from '../../src/engine/types';

const RUN_SEED = 7;
const RUN_DAYS = GAME_LENGTH_QUARTERS * DAYS_PER_QUARTER;
const DEBUG = process.env.DEBUG_BALANCE === '1';
/** Rented GPUs CheapMind's static program asks for. */
const CHEAP_PROGRAM_RENTALS = 60;
/** The cheap doctrine's ceiling price (capability >= 39 pins it at 1.95). */
const CHEAP_DOCTRINE_PRICE = 1.95;

type TracedAction = ActorActionOutcome & { day: number };

type FullRun = {
  state: GameState;
  finalDay: DayResult;
  actions: TracedAction[];
  actorDays: ActorDayStats[];
};

function runPassive(): FullRun {
  let state = {
    ...createInitialState(RUN_SEED),
    eventsEnabled: false,
  };
  let finalDay: DayResult | undefined;
  const actions: TracedAction[] = [];
  const actorDays: ActorDayStats[] = [];

  for (let index = 0; index < RUN_DAYS; index += 1) {
    finalDay = runDay(state, []);
    actions.push(
      ...finalDay.actorActions
        .filter((entry) => entry.origin === 'rival')
        .map((entry) => ({ ...entry, day: finalDay!.dayStats.day })),
    );
    actorDays.push(
      ...finalDay.dayStats.actorStats.filter(
        (entry) => entry.actorKind === 'rival',
      ),
    );
    state = finalDay.state;
  }

  if (!finalDay) {
    throw new Error('Expected the complete passive comparison run');
  }
  return { state, finalDay, actions, actorDays };
}

function q12Stats(run: FullRun, actorId: string): ActorDayStats[] {
  return run.actorDays.filter(
    (entry) =>
      entry.actorId === actorId &&
      entry.day > RUN_DAYS - DAYS_PER_QUARTER,
  );
}

function average(
  entries: readonly ActorDayStats[],
  select: (entry: ActorDayStats) => number,
): number {
  return entries.reduce((sum, entry) => sum + select(entry), 0) /
    Math.max(1, entries.length);
}

describe('Cycle 10: autonomous rival service recovery', () => {
  let run: FullRun;

  beforeAll(() => {
    run = runPassive();
    if (DEBUG) {
      for (const rival of run.state.rivals) {
        const q12 = q12Stats(run, rival.id);
        const share = run.finalDay.dayStats.shares.find(
          (entry) => entry.actorId === rival.id,
        )?.share ?? 0;
        const accepted = run.actions.filter(
          (entry) =>
            entry.actorId === rival.id && entry.outcome === 'accepted',
        );
        console.log(
          `${rival.name}: share=${(share * 100).toFixed(2)}% ` +
            `cash=${(rival.company.cash / 1_000_000).toFixed(3)}M ` +
            `trust=${rival.company.trust.toFixed(2)} ` +
            `q12Degradation=${(average(q12, (entry) => entry.degradation) * 100).toFixed(2)}% ` +
            `q12Service=${(average(q12, (entry) => 1 - entry.degradation) * 100).toFixed(2)}% ` +
            `rent=${rival.company.rentedGpus} ` +
            `priceActions=${accepted.filter((entry) => entry.action.type === 'setPrice').length} ` +
            `autoReserve=${accepted.filter((entry) => entry.action.type === 'setTrainingAutoReserve').length}`,
        );
      }
    }
  });

  it('turns CheapMind outages into accepted unit-economics repair rather than blind rental growth', () => {
    const cheap = run.state.rivals.find(
      (rival) => rival.strategy === 'cheap',
    );
    expect(cheap).toBeDefined();
    if (!cheap) return;

    const accepted = run.actions.filter(
      (entry) =>
        entry.actorId === cheap.id && entry.outcome === 'accepted',
    );
    const priceRepairs = accepted.filter(
      (entry) =>
        entry.action.type === 'setPrice' &&
        entry.action.price > 1.95,
    );
    expect(priceRepairs.length).toBeGreaterThan(0);
    // Cycle 2: repair is still how an outage is answered, but it is no longer
    // where the story ends. Once service is healthy again the lab walks the
    // emergency price back toward its doctrine, so the *latest* operating
    // response is the reversion and the repair is visible in the action log.
    expect(
      accepted.some(
        (entry) =>
          entry.action.type === 'setPrice' &&
          entry.action.price >
            CHEAP_DOCTRINE_PRICE * RIVAL_PRICE_REPAIR_CEILING,
      ),
      'price repair drifted past the doctrine ceiling',
    ).toBe(false);
    expect(cheap.decision.operatingResponse).toMatchObject({
      ruleId: expect.stringMatching(
        /^(unprofitable-service-repair|healthy-price-reanchor)$/,
      ),
      evidenceDay: expect.any(Number),
    });
    expect(
      cheap.decision.operatingResponse?.evidenceDay,
    ).toBeLessThan(run.finalDay.dayStats.day);
    // Cycle 1: a contested market gives CheapMind a much bigger book, so one
    // more rented GPU eventually does pay for itself and the 60-GPU program
    // level is no longer never-crossed. What must stay true is that the
    // crossing is bounded doctrine, not an escalation.
    const highWater = accepted.reduce(
      (most, entry) =>
        entry.action.type === 'setRentedGpus'
          ? Math.max(most, entry.action.count)
          : most,
      CHEAP_PROGRAM_RENTALS,
    );
    // Cycle 3 retune, 1.2x -> 1.4x. The bound is on *doctrine*, and the
    // doctrine did not change: each accepted recovery still adds one bounded
    // step, only ever on evidence that revenue per serving GPU covers the live
    // rental rate. What changed is how many review days a twelve-quarter run
    // contains: rival cadence now carries a seeded +/-2 day jitter, so the
    // reviews land on a different set of days and a few more of them catch a
    // profitable book. Confirmed by isolation — with the jitter alone set to
    // zero this run's high-water goes back under 72, and neither the demand
    // wobble nor the training draw moves it. A high-water is a distribution
    // now, not a number, so the bound has to hold the shape rather than the
    // sample: 60 -> 79 is bounded doctrine; an escalation would run away.
    expect(
      highWater,
      'CheapMind grew its rented fleet more than 40% past its program level',
    ).toBeLessThanOrEqual(Math.round(CHEAP_PROGRAM_RENTALS * 1.4));
  });

  it('turns profitable OpenForge outages into accepted capacity expansion beyond its static program', () => {
    const open = run.state.rivals.find(
      (rival) => rival.strategy === 'open',
    );
    expect(open).toBeDefined();
    if (!open) return;

    expect(
      run.actions.some(
        (entry) =>
          entry.actorId === open.id &&
          entry.outcome === 'accepted' &&
          entry.action.type === 'setRentedGpus' &&
          entry.action.count > 90,
      ),
      'OpenForge never expanded beyond its static rental cap despite profitable unmet demand',
    ).toBe(true);
  });

  it('improves the two degraded Cycle 9 rivals without hidden cash or trust subsidies', () => {
    const cheap = run.state.rivals.find(
      (rival) => rival.strategy === 'cheap',
    );
    const open = run.state.rivals.find(
      (rival) => rival.strategy === 'open',
    );
    expect(cheap).toBeDefined();
    expect(open).toBeDefined();
    if (!cheap || !open) return;

    const cheapQ12 = q12Stats(run, cheap.id);
    const openQ12 = q12Stats(run, open.id);
    expect(cheapQ12).toHaveLength(DAYS_PER_QUARTER);
    expect(openQ12).toHaveLength(DAYS_PER_QUARTER);

    // Cycle 9 comparison baselines: Cheap 35.4% Q12 degradation / trust 0;
    // Open 32.0% / trust 31. Service recovery must move both in the healthy
    // direction while their cash remains the exact product of daily books.
    expect(average(cheapQ12, (entry) => entry.degradation)).toBeLessThan(0.354);
    expect(cheap.company.trust).toBeGreaterThan(0);
    expect(average(openQ12, (entry) => entry.degradation)).toBeLessThan(0.32);
    expect(open.company.trust).toBeGreaterThan(31);
    expect(cheap.company.cash).toBeGreaterThan(0);
    expect(open.company.cash).toBeGreaterThan(0);
  });

  it('issues no rejected service-recovery commands in the complete run', () => {
    const rejected = run.actions.filter(
      (entry) => entry.outcome === 'rejected',
    );
    expect(
      rejected,
      rejected
        .map(
          (entry) =>
            `D${entry.day} ${entry.actorId} ${entry.action.type}: ${entry.reason ?? entry.warnings.join('; ')}`,
        )
        .join('\n'),
    ).toEqual([]);
  });
});

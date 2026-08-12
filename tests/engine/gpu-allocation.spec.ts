import { describe, expect, it } from 'vitest';
import { runDay } from '../../src/engine/simulation';
import type { GameState, PlayerAction } from '../../src/engine/types';
import { makeCompany, makeModel, makeRival, makeState } from './fixtures';

/**
 * GPU allocation contracts.
 *
 * `_planReservations` decides, once a day, how the fleet splits between
 * training reservations and the headroom serving runs on. Four separate
 * defects lived in that one decision; each `describe` below pins one of them.
 *
 * The shared thread: the plan has to be sized against the day the lab is
 * actually going to have — the *contested* demand it will be asked to serve,
 * the compute a run can still absorb, and the fleet that will still be on the
 * floor once rentals are handed back.
 */

/**
 * A lab that wins the contest. The quiet fixture is uncontested (`rivals: []`),
 * which is exactly why the phantom-degradation defect survived every earlier
 * test: with nobody to take share from, contested demand equals the
 * uncontested estimate and the two sizings agree by accident.
 *
 * Here the player clears TRUST_WIN_THRESHOLD (75 >= 70) and leads the
 * benchmark at capability 90, so it carries the full competitive halo
 * (1.75 x 1.35). Against one capability-70 rival the halo hands it ~1.24x the
 * tokens its own uncontested demand curve would have asked for.
 */
/** Racks this fixture's lab owns.
 *
 * 100 (the shared default) -> 160 in balance pass 2. Enterprise and developer
 * appeal now scale as capability^2.8 and ^2.6, so a capability-90 model wins a
 * visibly larger contested book than it did — 100 racks stopped covering it and
 * the fixture's own precondition ("the fleet is big enough to serve the whole
 * contested book") stopped holding. The contract under test is about how idle
 * capacity is split, so the fleet is a fixture parameter, not a claim. */
const CONTESTED_FLEET = 160;

function contestedState(overrides: Partial<GameState> = {}): GameState {
  return makeState({
    company: makeCompany({ trust: 75, gpus: CONTESTED_FLEET }),
    models: [
      makeModel({
        stats: { capability: 90, knowledge: 90, alignment: 90, efficiency: 50, safety: 50 },
        baseCapability: 90,
      }),
    ],
    rivals: [makeRival({ id: 'r1', capability: 70 })],
    ...overrides,
  });
}

const AUTO_RUN: PlayerAction = {
  type: 'startPretrain',
  name: 'Auto',
  targetGpuDays: 1_000_000,
  reservedGpus: 0,
  autoReserve: true,
};

describe('auto-reserve sizes idle GPUs from contested demand', () => {
  it('never degrades serving in a contested market', () => {
    const state = contestedState();
    const baseline = runDay(state, []);
    // Precondition: the fleet is big enough to serve the whole contested book.
    expect(baseline.dayStats.degradation).toBe(0);
    expect(baseline.dayStats.gpusServing).toBeLessThan(CONTESTED_FLEET);

    const withAuto = runDay(state, [AUTO_RUN]);

    // The v2.3 contract, restated where it actually bites: an auto run soaks
    // idle GPUs, and a GPU the contested market is about to ask for is not idle.
    expect(withAuto.dayStats.degradation).toBe(0);
    expect(withAuto.dayStats.servedTokens).toBeCloseTo(
      withAuto.dayStats.demandTokens,
      6,
    );
  });

  it('still soaks the GPUs contested demand genuinely leaves idle', () => {
    const state = contestedState();
    const baseline = runDay(state, []);
    const withAuto = runDay(state, [AUTO_RUN]);

    // "Protect serving" must not collapse into "never train": the auto run
    // gets the fleet minus what the contested book actually needs.
    const genuinelyIdle = CONTESTED_FLEET - baseline.dayStats.gpusServing;
    expect(withAuto.state.trainingRuns[0].investedGpuDays).toBeCloseTo(
      genuinelyIdle,
      3,
    );
    expect(withAuto.state.trainingRuns[0].investedGpuDays).toBeGreaterThan(0);
  });

  it('splits the contested-safe idle pool evenly between auto runs', () => {
    const state = contestedState();
    const baseline = runDay(state, []);
    const result = runDay(state, [
      { ...AUTO_RUN, name: 'A' } as PlayerAction,
      { ...AUTO_RUN, name: 'B' } as PlayerAction,
    ]);

    const share = (CONTESTED_FLEET - baseline.dayStats.gpusServing) / 2;
    expect(result.state.trainingRuns[0].investedGpuDays).toBeCloseTo(share, 3);
    expect(result.state.trainingRuns[1].investedGpuDays).toBeCloseTo(share, 3);
    expect(result.dayStats.degradation).toBe(0);
  });

  /**
   * The tripwire this replaces (2026-07-28) said: rivals never open an
   * auto-reserve run, so sizing their serving headroom from the uncontested
   * demand curve costs nothing. Both halves were false, and the test could not
   * see it because it only ran thirty days.
   *
   * Rivals *do* gain auto runs — `selectRivalServiceResponse` sets
   * `setTrainingAutoReserve` on every manual run when serving is unprofitable,
   * which is the cheap doctrine's ordinary weather from about Q5. And the
   * uncontested curve is not merely imprecise for a rival, it is *zero*: rival
   * models carry no `demandBase`. So "take only the idle capacity" meant "take
   * the whole cluster", and a lab with a full order book served nobody for a
   * week at a time (measured: CheapMind, 127 days of a 1080-day frontier run,
   * seed 1, holding $30M in cash).
   *
   * The successor invariant is the one that made it safe rather than the one
   * that assumed it away: a rival plans against the fleet its own settled book
   * asked for, so an auto run can only ever take what serving is not using.
   */
  it('never lets a rival auto run take the GPUs its own book needs', () => {
    let state: GameState = contestedState();
    for (let day = 1; day <= 400; day += 1) {
      const result = runDay(state, []);
      for (const rival of result.state.rivals) {
        const book = rival.lastDayStats;
        const hasAutoRun = (rival.trainingRuns ?? []).some(
          (run) => run.autoReserve,
        );
        if (!hasAutoRun || !book || book.demandTokens <= 1) continue;
        // Whatever the run is holding, the fleet the book asked for is either
        // free or was never there to begin with.
        expect(
          book.freeGpus,
          `rival ${rival.id} on day ${book.day}`,
        ).toBeGreaterThan(0);
      }
      state = result.state;
    }
  });
});

describe('a reservation is capped at the compute its run can still absorb', () => {
  // 271 GPU-days at 90 GPUs/day: days 1-3 invest 90 each, day 4 needs 1.
  const SQUATTER: PlayerAction = {
    type: 'startPretrain',
    name: 'Blip',
    targetGpuDays: 271,
    reservedGpus: 90,
  };

  function runFor(days: number, extra: PlayerAction[] = []) {
    let state: GameState = makeState();
    const results = [];
    for (let day = 1; day <= days; day += 1) {
      const result = runDay(state, day === 1 ? [SQUATTER, ...extra] : []);
      results.push(result);
      state = result.state;
    }
    return results;
  }

  it('holds only the GPU-days the final day actually invests', () => {
    const [, , , finalDay] = runFor(4);

    // The run needs 1 GPU-day to finish. Holding 90 all day and spending 1 is
    // a squat: the other 89 sat idle while serving went short.
    expect(finalDay.dayStats.reservedGpus).toBeCloseTo(1, 6);
    expect(finalDay.dayStats.freeGpus).toBeCloseTo(99, 6);
    expect(finalDay.state.trainingRuns).toHaveLength(0);
  });

  it('serves cleanly on the day the freed remainder comes back', () => {
    const [day1, , , finalDay] = runFor(4);

    // Days 1-3 the lab genuinely reserved 90 of 100 GPUs and paid for it.
    expect(day1.dayStats.degradation).toBeGreaterThan(0);
    // Day 4 it did not, so it should not pay for it.
    expect(finalDay.dayStats.degradation).toBe(0);
  });

  it('hands the freed remainder to an auto run the same day', () => {
    const results = runFor(4, [AUTO_RUN]);
    const auto = (index: number) =>
      results[index].state.trainingRuns.find((run) => run.autoReserve)
        ?.investedGpuDays ?? 0;

    // Days 1-3: 90 manual + ~20 serving leaves nothing idle.
    expect(auto(2)).toBeCloseTo(0, 6);
    // Day 4: the manual run needs 1, serving needs ~20, so ~79 fall to auto.
    expect(auto(3) - auto(2)).toBeGreaterThan(70);
    expect(results[3].dayStats.degradation).toBe(0);
  });
});

describe('an auto run starved to zero says so', () => {
  it('warns when manual reservations and serving leave nothing idle', () => {
    const result = runDay(makeState(), [
      { type: 'startPretrain', name: 'Manual', targetGpuDays: 1_000_000, reservedGpus: 90 },
      AUTO_RUN,
    ]);

    const auto = result.state.trainingRuns.find((run) => run.autoReserve);
    expect(auto?.investedGpuDays).toBeCloseTo(0, 6);
    // Silence here is the bug: a run that makes no progress, for days, with
    // nothing in the log, reads as a broken simulation rather than a full one.
    const warning = result.state.accrual.warnings.find((entry) =>
      entry.includes('auto-reserve'),
    );
    expect(warning).toBeDefined();
    expect(warning).toContain('manual reservations');
    expect(warning).toContain('serving');
  });

  it('stays quiet when the auto run is actually getting GPUs', () => {
    const result = runDay(makeState(), [AUTO_RUN]);

    expect(result.state.trainingRuns[0].investedGpuDays).toBeGreaterThan(0);
    expect(
      result.state.accrual.warnings.some((entry) => entry.includes('auto-reserve')),
    ).toBe(false);
  });
});

describe('rentals are handed back before serving is sized', () => {
  // 200 rentals on a 100-GPU fleet, but only 50 of the 300 reserved: serving is
  // planned 250 GPUs of headroom. The run finishes on day 3 and hands the 200
  // rentals back inside `_advanceTraining` — after the plan was fixed.
  const RENTER: PlayerAction = {
    type: 'startPretrain',
    name: 'Burst',
    targetGpuDays: 150,
    reservedGpus: 50,
    rentGpusForRun: 200,
  };

  function hungryState(): GameState {
    return makeState({
      models: [makeModel({ demandBase: 5_000_000 })],
    });
  }

  function runFor(days: number, extra: Partial<PlayerAction> = {}) {
    let state: GameState = hungryState();
    const results = [];
    for (let day = 1; day <= days; day += 1) {
      const result = runDay(
        state,
        day === 1 ? [{ ...RENTER, ...extra } as PlayerAction] : [],
      );
      results.push(result);
      state = result.state;
    }
    return results;
  }

  it('never serves on GPUs the lab has already returned', () => {
    for (const result of runFor(4)) {
      const fleetAfter =
        result.state.company.gpus + result.state.company.rentedGpus;
      expect(
        result.dayStats.gpusServing,
        `day ${result.dayStats.day} served on ${result.dayStats.gpusServing} of ${fleetAfter} GPUs`,
      ).toBeLessThanOrEqual(fleetAfter + 1e-8);
    }
  });

  it('reports serving headroom the lab could actually have used', () => {
    for (const result of runFor(4)) {
      const fleetAfter =
        result.state.company.gpus + result.state.company.rentedGpus;
      expect(
        result.dayStats.freeGpus,
        `day ${result.dayStats.day}`,
      ).toBeLessThanOrEqual(fleetAfter + 1e-8);
    }
  });

  it('clamps a chained post-train to the fleet left after the handback', () => {
    // 250 GPU-days at 250 GPUs/day: finishes on day 1, returns all 200 rentals,
    // and would chain a post-train reserving 250 GPUs onto a fleet of 100.
    const result = runDay(hungryState(), [
      {
        type: 'startPretrain',
        name: 'Burst',
        targetGpuDays: 250,
        reservedGpus: 250,
        rentGpusForRun: 200,
        posttrainGpuDays: 5_000,
      },
    ]);
    const fleetAfter =
      result.state.company.gpus + result.state.company.rentedGpus;
    const chained = result.state.trainingRuns.find(
      (run) => run.kind === 'posttrain',
    );

    // `startPosttrain` clamps an explicit reservation to the fleet; a chained
    // one bypassed that seam and could claim compute that no longer exists.
    expect(chained).toBeDefined();
    expect(chained!.reservedGpus).toBeLessThanOrEqual(fleetAfter);
    expect(chained!.reservedGpus).toBeCloseTo(fleetAfter, 6);
  });
});

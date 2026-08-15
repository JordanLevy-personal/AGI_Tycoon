import { beforeAll, describe, expect, it } from 'vitest';
import {
  DAYS_PER_QUARTER,
  GAME_LENGTH_QUARTERS,
  RIVAL_PRICE_REPAIR_CEILING,
} from '../../src/engine/constants';
import { LEGACY_V06_RULESET_ID } from '../../src/engine/core/rules';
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
type TracedActorDay = ActorDayStats & {
  /** Isolate service trust from the explicit data-policy consequence. */
  dataPolicyAppliedTrustDelta: number;
};

type FullRun = {
  state: GameState;
  finalDay: DayResult;
  actions: TracedAction[];
  actorDays: TracedActorDay[];
};

function runPassive(): FullRun {
  let state = {
    ...createInitialState(RUN_SEED, {
      rulesetId: LEGACY_V06_RULESET_ID,
    }),
    eventsEnabled: false,
  };
  let finalDay: DayResult | undefined;
  const actions: TracedAction[] = [];
  const actorDays: TracedActorDay[] = [];

  for (let index = 0; index < RUN_DAYS; index += 1) {
    finalDay = runDay(state, []);
    actions.push(
      ...finalDay.actorActions
        .filter((entry) => entry.origin === 'rival')
        .map((entry) => ({ ...entry, day: finalDay!.dayStats.day })),
    );
    actorDays.push(
      ...finalDay.dayStats.actorStats
        .filter((entry) => entry.actorKind === 'rival')
        .map((entry) => ({
          ...entry,
          dataPolicyAppliedTrustDelta:
            finalDay!.dataEconomy?.dataPolicyOutcomes
              .filter((outcome) => outcome.actorId === entry.actorId)
              .reduce(
                (sum, outcome) => sum + outcome.appliedTrustDelta,
                0,
              ) ?? 0,
        })),
    );
    state = finalDay.state;
  }

  if (!finalDay) {
    throw new Error('Expected the complete passive comparison run');
  }
  return { state, finalDay, actions, actorDays };
}

function q12Stats(run: FullRun, actorId: string): TracedActorDay[] {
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

  beforeAll(
    () => {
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
    },
    30_000,
  );

  /**
   * Re-pointed 2026-07-28, and the reason is the point.
   *
   * This test used to assert that CheapMind makes *upward* price repairs — the
   * `unprofitable-service-repair` rule — during a passive run. It did, and the
   * reason it did was a defect: a rival's serving forecast read zero, an
   * auto-reserved run took the whole cluster, and a lab serving nothing has a
   * revenue-per-serving-GPU of exactly nothing, which is unprofitable by
   * construction. The repair was an answer to a bug, not to a market. With the
   * forecast fixed CheapMind serves its book, so the rule it lives under is the
   * healthy one, and the contract worth keeping is the one that was always the
   * real content of this test: bounded doctrine, never escalation.
   *
   * The unprofitable-outage rule itself is unchanged and stays fully covered by
   * the constructed states in cycle10-rival-service-response.spec.ts.
   */
  it('answers pressure with bounded doctrine, never an escalation', () => {
    const cheap = run.state.rivals.find(
      (rival) => rival.strategy === 'cheap',
    );
    expect(cheap).toBeDefined();
    if (!cheap) return;

    const accepted = run.actions.filter(
      (entry) =>
        entry.actorId === cheap.id && entry.outcome === 'accepted',
    );
    expect(
      accepted.some((entry) => entry.action.type === 'setPrice'),
      'CheapMind never moved a price in twelve quarters',
    ).toBe(true);
    // Restated 2026-07-29 (balance pass 2) from "no accepted price is above
    // the ceiling" to "no accepted price RAISES a price above the ceiling",
    // which is what the ceiling has always meant. CheapMind inherits CM-1 at
    // its $4 launch price, well over 1.6x doctrine; since this cycle its own
    // trained models are sub-reference-size and cheaper still, so CM-1 is the
    // one the reanchor walks DOWN — $4.00 -> $3.40 on day 34. A cut through
    // the ceiling from above is the machinery working, and the old assertion
    // could not tell it apart from a repair drifting up through the ceiling.
    const priceBefore = new Map<string, number>();
    for (const rival of createInitialState(RUN_SEED, {
      rulesetId: LEGACY_V06_RULESET_ID,
    }).rivals) {
      for (const model of rival.models ?? []) {
        priceBefore.set(model.id, model.price);
      }
    }
    const raisesPastCeiling: number[] = [];
    for (const entry of accepted) {
      if (entry.action.type !== 'setPrice') continue;
      const before = priceBefore.get(entry.action.modelId);
      if (
        entry.action.price > CHEAP_DOCTRINE_PRICE * RIVAL_PRICE_REPAIR_CEILING &&
        (before === undefined || entry.action.price > before)
      ) {
        raisesPastCeiling.push(entry.action.price);
      }
      priceBefore.set(entry.action.modelId, entry.action.price);
    }
    expect(
      raisesPastCeiling,
      'price repair drifted past the doctrine ceiling',
    ).toEqual([]);
    expect(cheap.decision.operatingResponse).toMatchObject({
      ruleId: expect.stringMatching(
        /^(unprofitable-service-repair|healthy-price-reanchor|pivot-price-reanchor|profitable-margin-cut|profitable-capacity-recovery)$/,
      ),
      evidenceDay: expect.any(Number),
    });
    expect(
      cheap.decision.operatingResponse?.evidenceDay,
    ).toBeLessThan(run.finalDay.dayStats.day);

    // Capacity is answered through auto-rent now rather than a step on
    // `setRentedGpus`, so the high-water is read off the settled book instead
    // of the action log. The bound is the same bound: a contested market gives
    // CheapMind a book its program level cannot serve, and crossing that level
    // is doctrine — running away from it would not be.
    const highWater = run.actorDays
      .filter((entry) => entry.actorId === cheap.id)
      .reduce((most, entry) => Math.max(most, entry.rentedGpus), 0);
    // `>` -> `>=` on 2026-07-29 (balance pass 2), and the reason is the point
    // again. CheapMind's models are 2.75-4B now rather than 10B, and
    // `perGpuDailyThroughput` divides by parameter count: the same rack carries
    // roughly three and a half times the tokens it used to. The lab reaches its
    // program level and stops there because the book fits — which is what
    // "trains strong SMALL models" is supposed to buy it. The bound that was
    // always the content of this test, that doctrine does not run away, is
    // below and unchanged.
    expect(highWater).toBeGreaterThanOrEqual(CHEAP_PROGRAM_RENTALS);
    expect(
      highWater,
      'CheapMind grew its rented fleet more than 2.5x past its program level',
    ).toBeLessThanOrEqual(Math.round(CHEAP_PROGRAM_RENTALS * 2.5));
  });

  it('turns profitable OpenForge outages into accepted capacity expansion beyond its static program', () => {
    const open = run.state.rivals.find(
      (rival) => rival.strategy === 'open',
    );
    expect(open).toBeDefined();
    if (!open) return;

    // Read off the settled book rather than the action log: since rivals run
    // the same auto-rent mechanism the player does, capacity expansion is a
    // daily engine pass under a standing instruction, not a step command at a
    // board meeting. What is under test is that the expansion happens.
    expect(
      run.actorDays.some(
        (entry) => entry.actorId === open.id && entry.rentedGpus > 90,
      ),
      'OpenForge never expanded beyond its static rental cap despite profitable unmet demand',
    ).toBe(true);
  });

  it('clears service pressure with explicit data-policy consequences and no hidden subsidy', () => {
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

    // Cycle 9 comparison baselines: Cheap 35.4% Q12 degradation; Open 32.0%
    // degradation / trust 31. Service recovery must move both in the healthy
    // direction while cash and current-rules data policy remain explicit.
    expect(average(cheapQ12, (entry) => entry.degradation)).toBeLessThanOrEqual(
      1e-12,
    );
    expect(
      cheapQ12.every(
        (entry) =>
          entry.trustDelta - entry.dataPolicyAppliedTrustDelta >= -1e-12,
      ),
    ).toBe(true);

    const cheapPolicy = run.finalDay.dataEconomy?.dataPolicyOutcomes.filter(
      (outcome) => outcome.actorId === cheap.id,
    ) ?? [];
    expect(cheapPolicy.length).toBeGreaterThan(0);
    expect(
      cheapPolicy.every((outcome) => outcome.retention === 'standard-retention'),
    ).toBe(true);
    const requestedDataTrust = cheapPolicy.reduce(
      (sum, outcome) => sum + outcome.requestedTrustDelta,
      0,
    );
    const appliedDataTrust = cheapPolicy.reduce(
      (sum, outcome) => sum + outcome.appliedTrustDelta,
      0,
    );
    expect(requestedDataTrust).toBeLessThan(0);
    expect(appliedDataTrust).toBeLessThan(0);
    expect(Math.abs(appliedDataTrust)).toBeLessThan(
      Math.abs(requestedDataTrust),
    );
    const cheapFinalRow = cheapQ12.at(-1)!;
    expect(cheapFinalRow.trust).toBe(0);
    expect(cheapFinalRow.trustDelta).toBeCloseTo(0, 12);
    expect(
      cheapFinalRow.trustDelta - appliedDataTrust,
      'flawless service recovery is offset only by the bounded policy effect',
    ).toBeCloseTo(-appliedDataTrust, 12);
    expect(cheap.company.trust).toBe(0);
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

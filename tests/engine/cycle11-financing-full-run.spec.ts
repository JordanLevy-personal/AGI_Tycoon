import { beforeAll, describe, expect, it } from 'vitest';
import {
  DAYS_PER_QUARTER,
  GAME_LENGTH_QUARTERS,
} from '../../src/engine/constants';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type {
  ActorActionOutcome,
  ActorDayStats,
  DayResult,
  QuarterReport,
  RivalDecisionTelemetry,
} from '../../src/engine/types';

type FullRun = {
  final: DayResult;
  reports: QuarterReport[];
  actorDays: ActorDayStats[];
  actions: Array<ActorActionOutcome & { day: number }>;
  decisions: RivalDecisionTelemetry[];
};

function runPassiveSeedSeven(): FullRun {
  let state = createInitialState(7);
  let final: DayResult | undefined;
  const reports: QuarterReport[] = [];
  const actorDays: ActorDayStats[] = [];
  const actions: Array<ActorActionOutcome & { day: number }> = [];
  const decisions: RivalDecisionTelemetry[] = [];

  for (
    let index = 0;
    index < GAME_LENGTH_QUARTERS * DAYS_PER_QUARTER;
    index += 1
  ) {
    final = runDay(state, []);
    state = final.state;
    actorDays.push(...final.dayStats.actorStats);
    actions.push(
      ...final.actorActions.map((entry) => ({
        ...entry,
        day: final!.dayStats.day,
      })),
    );
    decisions.push(...final.rivalDecisions);
    if (final.quarterReport) {
      reports.push(final.quarterReport);
    }
  }

  if (!final) {
    throw new Error('Expected a complete passive run');
  }
  return { final, reports, actorDays, actions, decisions };
}

describe('Cycle 11: full-run financing comparison', () => {
  let run: FullRun;

  beforeAll(() => {
    run = runPassiveSeedSeven();
  });

  it('publishes five exact, reconciled finance books at every quarter close', () => {
    expect(run.reports).toHaveLength(GAME_LENGTH_QUARTERS);
    for (const report of run.reports) {
      expect(report.actorFinance).toHaveLength(5);
      const startDay =
        (report.quarter - 1) * DAYS_PER_QUARTER + 1;
      const endDay = report.quarter * DAYS_PER_QUARTER;

      for (const finance of report.actorFinance) {
        const days = run.actorDays.filter(
          (entry) =>
            entry.actorId === finance.actorId &&
            entry.day >= startDay &&
            entry.day <= endDay,
        );
        expect(days).toHaveLength(DAYS_PER_QUARTER);
        expect(finance.closedDay).toBe(endDay);
        expect(finance.recurringCostsTotal).toBeCloseTo(
          finance.opex +
            finance.research +
            finance.rent +
            finance.dataLicenses,
          6,
        );
        expect(finance.realizedNet).toBeCloseTo(
          finance.revenue - finance.recurringCostsTotal,
          6,
        );
        expect(finance.netBurn).toBeCloseTo(
          Math.max(0, -finance.realizedNet),
          6,
        );
        expect(finance.revenue).toBeCloseTo(
          days.reduce(
            (sum, entry) => sum + entry.revenueToday,
            0,
          ),
          5,
        );
        expect(finance.recurringCostsTotal).toBeCloseTo(
          days.reduce(
            (sum, entry) => sum + entry.costToday,
            0,
          ),
          5,
        );
      }
    }
  });

  it('holds healthy offers and makes no hidden balance move in the natural run', () => {
    const acceptedFunding = run.actions.filter(
      (entry) =>
        entry.origin === 'rival' &&
        entry.outcome === 'accepted' &&
        entry.action.type === 'acceptFunding',
    );
    const offerReviews = run.decisions.filter(
      (entry) =>
        entry.fundingRuleId === 'profitable-quarter-hold' ||
        entry.fundingRuleId === 'adequate-runway-hold',
    );

    expect(acceptedFunding).toEqual([]);
    expect(offerReviews.length).toBeGreaterThan(0);
    for (const review of offerReviews) {
      if (review.fundingEvidenceDay !== undefined) {
        expect(review.fundingEvidenceDay).toBeLessThan(review.day);
      }
    }
  });

  it('preserves the Cycle 10 seed-seven market outcome before any accepted capital', () => {
    const shares = Object.fromEntries(
      run.final.dayStats.shares.map((entry) => [
        entry.actorId,
        entry.share,
      ]),
    );

    // Re-pinned in Cycle 1: shares are now measured on served tokens out of
    // one contested pool, so every number here moved. OpenForge's cheap open
    // weights overtake CheapMind; the passive player fades faster than before.
    //
    // Re-pinned again in Cycle 2, and the movement is the point. Rival price
    // repair used to be a one-way ratchet: FrontierMax spent the back half of
    // the run pricing itself out of its own market. Bounded repair plus mean
    // reversion nearly doubles its share (7.7% -> 15.0%), CheapMind gives back
    // a little of what it was winning by default (36.9% -> 35.5%), and a
    // passive player fades a little further (0.72% -> 0.64%) because every
    // rival it is ignoring now prices like the lab it claims to be.
    //
    // Re-pinned a third time in Cycle 3, and the movement is small because
    // rivals were never really contesting compute before: one shared shelf
    // plus a live rental rate shifts each lab a point or two, and the seeded
    // cadence jitter re-times their reviews. OpenForge gives back some of its
    // open-weights lead to CheapMind (43.8% -> 41.7% against 35.5% -> 37.0%)
    // because a slack shelf rents at 0.9x the reference and volume is what
    // cheap tokens buy; FrontierMax edges up (15.0% -> 15.4%) and the passive
    // player is unchanged to three figures at 0.65%.
    expect(shares.player).toBeCloseTo(0.00653, 4);
    expect(shares.frontiermax).toBeCloseTo(0.1542, 3);
    expect(shares.cheapmind).toBeCloseTo(0.3701, 3);
    expect(shares.openforge).toBeCloseTo(0.4174, 3);
    expect(shares.enterpriseai).toBeCloseTo(0.0518, 3);
  });
});

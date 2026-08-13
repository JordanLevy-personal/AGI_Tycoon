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
  let state = createInitialState(7, { rulesetId: 'v0.4.0' });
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

  beforeAll(
    () => {
      run = runPassiveSeedSeven();
    },
    30_000,
  );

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

  it('pins the v0.4 seed-seven market outcome before any accepted capital', () => {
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
    //
    // Re-pinned a fourth time for compute market v2, and the movement is
    // small and in one direction. Rent is no longer a market-wide band: the
    // pools open cheap (0.85x their own list, against Cycle 3's 0.9x of the
    // reference) and only get dear as they fill, and a lab whose training hold
    // was starving its own serving book now yields that hold daily. Both
    // favour the labs that were renting hardest. OpenForge's open weights take
    // the biggest step forward (41.7% -> 44.1%) at CheapMind's expense
    // (37.0% -> 35.6%), FrontierMax gives back most of its Cycle 3 gain
    // (15.4% -> 14.8%), EnterpriseAI slips (5.2% -> 5.0%), and the passive
    // player fades a shade further (0.653% -> 0.628%) for the usual reason:
    // it is the only lab in the market not answering any of this.
    //
    // Re-pinned a fifth time for the serve-first contract, and this is the
    // smallest move any re-pin has produced. A rival's serving forecast was
    // structurally zero — its models carry no `demandBase`, so its own
    // allocator read the whole cluster as idle — which let an auto-reserved
    // training run take the lot. On a passive-player seed the labs that lost
    // days to that are CheapMind above all (35.6% -> 35.4%, the doctrine whose
    // margins make its serving "unprofitable" most often), and the tokens it
    // drops on those days are exactly the ones OpenForge was picking up
    // (44.1% -> 44.2%). The player, still doing nothing, is unchanged to five
    // figures: 0.628%.
    //
    // Re-pinned a sixth time, same day, for the second half of the same cycle:
    // rivals now rent through auto-rent and buy through the producer's queue.
    // This is the largest move since Cycle 1, and it is one lab's story.
    // CheapMind is the doctrine whose book most exceeds its fleet, so it is the
    // one a working rental mechanism helps most: 35.4% -> 45.4%, its owned
    // fleet up from 110 to 195 racks over the run. OpenForge gives back most of
    // it (44.2% -> 36.6%) and FrontierMax a little (14.8% -> 13.1%), because a
    // contested pool is zero-sum and the tokens CheapMind used to drop were
    // theirs. The passive player fades from 0.628% to 0.539% for the reason it
    // always does: it is the only lab in the market not answering any of this.
    //
    // Re-pinned a seventh time, 2026-07-28, for parking distillation
    // (constants.ts DISTILLATION_ENABLED). CheapMind is the only lab whose
    // program used the mechanic, and taking it away made CheapMind *stronger*
    // on this seed: 45.4% -> 48.1%. That is not a paradox, and it is worth
    // writing down. A rival holds one training slot at a time, so the distill
    // spent the slot its next pretrain wanted: measured on this same seed, the
    // distilling CheapMind ends with an eight-model ladder that peaks at
    // capability 39 and a $14.4M book, against a seven-model ladder peaking at
    // 43 and $16.3M without. It also advertised the 2.5B student, and a
    // contested pool prices a lab on the model it is advertising. Distillation
    // dominated in the PLAYER's hands — where the teacher is a real frontier
    // run — and was a trap in a scripted cheap rival's. OpenForge concedes
    // most of the difference (36.6% -> 34.7%) and FrontierMax a little (13.1%
    // -> 12.4%), because the pool is zero-sum. The passive player, still doing
    // nothing, fades 0.539% -> 0.509%.
    // Re-pinned an eighth time, 2026-07-29, for balance pass 2 — all three
    // fronts land on this snapshot at once, and they mostly pull the same way.
    // Enterprise and developer demand now scales as capability^2.8 and ^2.6
    // against elasticities of 0.5 and 0.9, so the two labs with the strongest
    // models gain: FrontierMax 12.4% -> 15.5% and EnterpriseAI 4.3% -> 8.7%,
    // and they gain it from the two that were winning on price alone —
    // CheapMind 48.1% -> 44.0% and OpenForge 34.7% -> 31.6%. Rival training
    // ambition compounds it: FrontierMax trains 40B+ models and holds the bench
    // outright on this seed. The passive player fades again, 0.509% -> 0.189%,
    // and for the reason it always does — everyone else answered and it did
    // not. That is the elasticity rebalance doing exactly what ranked problem
    // #10 asked for, read on the one seed in this repo where nobody is playing.
    // v0.4: the 0.9 parameter exponent removes FrontierMax's old small-model
    // advantage, the smooth halos let close challengers retain preference,
    // and CheapMind now spends profitable margin through canonical repricing.
    // The passive player still loses; the important result is the explained
    // redistribution, not preserving a v0.3.1 balance snapshot.
    // Re-pinned a ninth time after the final model-margin Green. The prior
    // v0.4 draft still read actor-wide net, so CheapMind did not spend a
    // profitable model's contribution margin while fixed lab costs kept the
    // company book negative. It now follows the settled serving-model row to
    // the $1.20 commercial floor through accepted price actions. On this
    // passive seed that raises CheapMind from 40.7% to 55.4%; OpenForge gives
    // back most of the zero-sum pool, while the more capable FrontierMax takes
    // some of it back through the smoother benchmark halo. The final 20-seed
    // by three-difficulty release matrix and controls have zero attribution
    // anomalies, so this is the intended economic law, not an unexplained
    // drift in the financing system under test.
    expect(shares.player).toBeCloseTo(0.001139, 4);
    expect(shares.frontiermax).toBeCloseTo(0.10539, 3);
    expect(shares.cheapmind).toBeCloseTo(0.55380, 3);
    expect(shares.openforge).toBeCloseTo(0.25641, 3);
    expect(shares.enterpriseai).toBeCloseTo(0.08327, 3);
  });
});

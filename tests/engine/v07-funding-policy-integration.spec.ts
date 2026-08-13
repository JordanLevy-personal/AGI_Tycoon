import { describe, expect, it } from 'vitest';
import {
  applyActions,
  applyRivalActions,
  runDay,
} from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { GameState } from '../../src/engine/types';
import { V07_RULESET_ID } from '../../src/engine/core/rules';
import { buildStartupFinanceSnapshot } from '../../src/engine/company/StartupFinanceSnapshot';
import {
  applyOptionPoolTopUp,
  totalAsConvertedShares,
} from '../../src/engine/company/capTable';

function state(): GameState {
  const state = createInitialState(70_713, { rulesetId: V07_RULESET_ID });
  for (const rival of state.rivals) rival.decision.nextDecisionDay = 1_000;
  return state;
}

function twoDays(source: GameState): ReturnType<typeof runDay> {
  const first = runDay(source, []);
  const second = runDay(first.state, []);
  expect(first.state.dayOfQuarter).toBe(2);
  expect(second.state.dayOfQuarter).toBe(3);
  return second;
}

describe('v0.7 daily funding offer publication', () => {
  it('keeps one preparation day, then publishes two seeded player offers with evidence', () => {
    const started = applyActions(state(), [
      { type: 'startFundingRound', stage: 'series-a' },
    ]);
    expect(started.state.company.capital?.rounds[0]).toMatchObject({
      status: 'preparing',
      offers: [],
      openedDay: 1,
      closesDay: 31,
    });

    const first = runDay(started.state, []);
    expect(first.state.company.capital?.rounds[0]?.status).toBe('preparing');
    const expectedSnapshot = buildStartupFinanceSnapshot(first.state, 'player');
    const second = runDay(first.state, []);
    const round = second.state.company.capital?.rounds[0];

    expect(round?.status).toBe('open');
    expect(round?.offers).toHaveLength(2);
    expect(round?.offers.map(({ investorId }) => investorId)).toEqual([
      'patient-capital',
      'protective-capital',
    ]);
    const evidence = second.researchTalentFinance?.find(
      ({ actorId }) => actorId === 'player',
    );
    expect(evidence?.funding?.events).toEqual([
      expect.objectContaining({
        kind: 'offer-published',
        offerId: round?.offers[0]?.id,
        investorId: 'patient-capital',
        cashProceeds: 0,
        issuedShares: 0,
      }),
      expect.objectContaining({
        kind: 'offer-published',
        offerId: round?.offers[1]?.id,
        investorId: 'protective-capital',
        cashProceeds: 0,
        issuedShares: 0,
      }),
    ]);
    const published = evidence?.funding?.events[0];
    expect(published).toMatchObject({
      offer: round?.offers[0],
      snapshot: {
        stage: 'founder',
        cash: expect.any(Number),
        mau: expect.any(Number),
      },
      valuation: {
        before: 5_000_000,
        low: expect.any(Number),
        base: expect.any(Number),
        high: expect.any(Number),
        contributions: expect.any(Array),
      },
    });
    const valuation = (
      published as typeof published & {
        valuation?: {
          before: number;
          base: number;
          contributions: readonly { readonly amount: number }[];
        };
      }
    )?.valuation;
    expect(
      valuation?.before +
        (valuation?.contributions.reduce(
          (sum, contribution) => sum + contribution.amount,
          0,
        ) ?? Number.NaN),
    ).toBe(valuation?.base);
    expect(published?.snapshot).toEqual(expectedSnapshot);
    expect(evidence?.capital).toEqual(second.state.company.capital);
  });

  it('publishes through the same daily adapter for a rival startup', () => {
    const source = state();
    const rivalId = source.rivals[0]!.id;
    const started = applyRivalActions(source, rivalId, [
      { type: 'startFundingRound', stage: 'series-a' },
    ]);
    const first = runDay(started.state, []);
    const expectedSnapshot = buildStartupFinanceSnapshot(first.state, rivalId);
    const result = runDay(first.state, []);
    const rival = result.state.rivals.find(({ id }) => id === rivalId)!;

    expect(rival.company.capital?.rounds[0]).toMatchObject({
      status: 'open',
      offers: [{}, {}],
    });
    expect(
      result.researchTalentFinance
        ?.find(({ actorId }) => actorId === rivalId)
        ?.funding?.events.map(({ kind }) => kind),
    ).toEqual(['offer-published', 'offer-published']);
    expect(
      result.researchTalentFinance?.find(({ actorId }) => actorId === rivalId)
        ?.funding?.events[0]?.snapshot,
    ).toEqual(expectedSnapshot);
  });

  it('replays the exact offer book for the same seed and public facts', () => {
    const start = (): GameState =>
      applyActions(state(), [{ type: 'startFundingRound', stage: 'series-a' }])
        .state;

    expect(twoDays(start()).state.company.capital?.rounds[0]?.offers).toEqual(
      twoDays(start()).state.company.capital?.rounds[0]?.offers,
    );
  });

  it('funds a published MAU milestone from exact actor public evidence once', () => {
    const open = twoDays(
      applyActions(state(), [
        { type: 'startFundingRound', stage: 'series-a' },
      ]).state,
    ).state;
    const offer = open.company.capital?.rounds[0]?.offers[0];
    const milestone = offer?.tranches.find(
      (tranche) => tranche.condition.kind === 'milestone',
    );
    if (!offer || milestone?.condition.kind !== 'milestone') {
      throw new Error('Published funding fixture has no milestone offer.');
    }
    const accepted = applyActions(open, [
      { type: 'acceptFunding', offerId: offer.id },
    ]).state;
    const targetMau = milestone.condition.milestone.threshold;
    let assignedTarget = false;
    accepted.userMarket = {
      ...accepted.userMarket,
      cohorts: accepted.userMarket.cohorts.map((cohort) => {
        if (cohort.labId !== 'player') return cohort;
        const active30d = assignedTarget ? 0 : targetMau;
        assignedTarget = true;
        return {
          ...cohort,
          users: Math.max(cohort.users, active30d),
          active7d: Math.min(cohort.active7d, active30d),
          active30d,
        };
      }),
    };

    const funded = runDay(accepted, []);
    const event = funded.researchTalentFinance
      ?.find(({ actorId }) => actorId === 'player')
      ?.funding?.events.find(({ kind }) => kind === 'tranche-funded');
    const closedMau = buildStartupFinanceSnapshot(
      funded.state,
      'player',
    ).mau;
    expect(event).toMatchObject({
      kind: 'tranche-funded',
      trancheId: milestone.id,
      cashProceeds: milestone.investment,
      milestone: {
        metricId: 'mau',
        actual: closedMau,
      },
      cashTrace: {
        contributions: [{ amount: milestone.investment }],
      },
    });
    const repeated = runDay(funded.state, []);
    expect(
      repeated.researchTalentFinance
        ?.find(({ actorId }) => actorId === 'player')
        ?.funding?.events.some(({ kind }) => kind === 'tranche-funded') ??
        false,
    ).toBe(false);
  });

  it('preserves one exact offer-acceptance trace when acceptance occurs inside runDay', () => {
    const open = twoDays(
      applyActions(state(), [
        { type: 'startFundingRound', stage: 'series-a' },
      ]).state,
    ).state;
    const offer = open.company.capital?.rounds[0]?.offers[0];
    const onClose = offer?.tranches.find(
      (tranche) => tranche.condition.kind === 'on-close',
    );
    if (!offer || !onClose) {
      throw new Error('Published funding fixture has no on-close tranche.');
    }

    const accepted = runDay(open, [
      { type: 'acceptFunding', offerId: offer.id },
    ]);
    const evidence = accepted.researchTalentFinance?.find(
      ({ actorId }) => actorId === 'player',
    );
    const acceptanceEvents = evidence?.funding?.events.filter(
      ({ kind }) => kind === 'offer-accepted',
    );

    expect(accepted.actorActions).toContainEqual(
      expect.objectContaining({
        actorId: 'player',
        action: { type: 'acceptFunding', offerId: offer.id },
        outcome: 'accepted',
      }),
    );
    expect(acceptanceEvents).toEqual([
      expect.objectContaining({
        kind: 'offer-accepted',
        roundId: offer.roundId,
        offerId: offer.id,
        investorId: offer.investorId,
        trancheId: onClose.id,
        cashProceeds: onClose.investment,
        cashTrace: {
          before: open.company.cash,
          contributions: [
            expect.objectContaining({ amount: onClose.investment }),
          ],
          after: open.company.cash + onClose.investment,
        },
      }),
    ]);
    expect(evidence?.capital).toEqual(accepted.state.company.capital);
  });

  it('settles an older milestone before pricing and publishing the next round', () => {
    const seriesAOpen = twoDays(
      applyActions(state(), [
        { type: 'startFundingRound', stage: 'series-a' },
      ]).state,
    ).state;
    const seriesAOffer = seriesAOpen.company.capital?.rounds[0]?.offers[0];
    const milestone = seriesAOffer?.tranches.find(
      (tranche) => tranche.condition.kind === 'milestone',
    );
    if (!seriesAOffer || milestone?.condition.kind !== 'milestone') {
      throw new Error('Series A fixture has no milestone tranche.');
    }
    const seriesBPreparing = applyActions(seriesAOpen, [
      { type: 'acceptFunding', offerId: seriesAOffer.id },
      { type: 'startFundingRound', stage: 'series-b' },
    ]).state;
    seriesBPreparing.dayOfQuarter += 1;
    const sharesBeforeMilestone = totalAsConvertedShares(
      seriesBPreparing.company.capital!.capTable,
    );
    const milestoneShares =
      milestone.investment / seriesAOffer.pricePerShare;
    let assignedTarget = false;
    seriesBPreparing.userMarket = {
      ...seriesBPreparing.userMarket,
      cohorts: seriesBPreparing.userMarket.cohorts.map((cohort) => {
        if (cohort.labId !== 'player') return cohort;
        const active30d = assignedTarget
          ? 0
          : milestone.condition.milestone.threshold;
        assignedTarget = true;
        return {
          ...cohort,
          users: Math.max(cohort.users, active30d),
          active7d: Math.min(cohort.active7d, active30d),
          active30d,
        };
      }),
    };

    const settled = runDay(seriesBPreparing, []);
    const evidence = settled.researchTalentFinance?.find(
      ({ actorId }) => actorId === 'player',
    );
    expect(evidence?.funding?.events.map(({ kind }) => kind)).toEqual([
      'tranche-funded',
      'offer-published',
      'offer-published',
    ]);
    const seriesB = settled.state.company.capital?.rounds.find(
      ({ stage }) => stage === 'series-b',
    );
    expect(seriesB?.offers).toHaveLength(2);
    for (const offer of seriesB?.offers ?? []) {
      const proForma = applyOptionPoolTopUp(
        settled.state.company.capital!.capTable,
        offer.optionPool!,
      );
      expect(offer.pricePerShare).toBe(
        offer.preMoneyValuation /
          proForma.ownershipAfter.totalAsConvertedShares,
      );
      expect(proForma.ownershipBefore.totalAsConvertedShares).toBe(
        sharesBeforeMilestone + milestoneShares,
      );
    }
  });

  it('evaluates an accepted MAU milestone from the closed user book', () => {
    const open = twoDays(
      applyActions(state(), [
        { type: 'startFundingRound', stage: 'series-a' },
      ]).state,
    ).state;
    const control = runDay(open, []);
    const openingMau = buildStartupFinanceSnapshot(open, 'player').mau;
    const closedMau = buildStartupFinanceSnapshot(
      control.state,
      'player',
    ).mau;
    expect(closedMau).toBeGreaterThan(openingMau);
    const threshold = (openingMau + closedMau) / 2;

    const amended = structuredClone(open);
    const round = amended.company.capital?.rounds[0];
    const offer = round?.offers[0];
    const milestone = offer?.tranches.find(
      (tranche) => tranche.condition.kind === 'milestone',
    );
    if (!round || !offer || milestone?.condition.kind !== 'milestone') {
      throw new Error('Published funding fixture has no milestone offer.');
    }
    milestone.condition.milestone.threshold = threshold;
    const accepted = applyActions(amended, [
      { type: 'acceptFunding', offerId: offer.id },
    ]).state;

    const result = runDay(accepted, []);
    expect(
      result.researchTalentFinance
        ?.find(({ actorId }) => actorId === 'player')
        ?.funding?.events.find(({ kind }) => kind === 'tranche-funded'),
    ).toMatchObject({
      trancheId: milestone.id,
      milestone: {
        metricId: 'mau',
        threshold,
        actual: closedMau,
      },
    });
  });
});

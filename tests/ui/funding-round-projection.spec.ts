import { describe, expect, it } from 'vitest';
import { V07_RULESET_ID } from '../../src/engine/core/rules';
import { applyActions, runDay } from '../../src/engine/simulation';
import { createInitialState, currentDay } from '../../src/engine/state';
import { buildFundingRoundProjection } from '../../src/ui/fundingRoundProjection';

function openRoundFixture() {
  const source = createInitialState(70_716, { rulesetId: V07_RULESET_ID });
  for (const rival of source.rivals) rival.decision.nextDecisionDay = 1_000;
  source.lastClosedFinance = {
    quarter: 1,
    closedDay: 90,
    revenue: 1_000_000,
    opex: 4_000_000,
    research: 500_000,
    talent: 250_000,
    rent: 250_000,
    dataLicenses: 0,
    recurringCostsTotal: 5_000_000,
    realizedNet: -4_000_000,
    netBurn: 4_000_000,
    runwayQuarters: source.company.cash / 4_000_000,
    valuation: source.company.valuation,
    cash: source.company.cash,
    ownershipFraction: source.company.ownershipFraction,
  };
  const started = applyActions(source, [
    { type: 'startFundingRound', stage: 'series-a' },
  ]).state;
  const first = runDay(started, []).state;
  const open = runDay(first, []).state;
  const capital = open.company.capital;
  const round = capital?.rounds.find(({ id }) => id === capital.activeRoundId);
  const offer = round?.offers[0];
  if (!capital || !round || !offer || !round.publication) {
    throw new Error('Funding projection fixture did not publish offers.');
  }
  return { open, capital, round, offer };
}

describe('v0.7 funding round projection', () => {
  it('uses pure funding, runway, ownership, and waterfall laws for one offer', () => {
    const fixture = openRoundFixture();
    const source = structuredClone(fixture);
    const result = buildFundingRoundProjection({
      day: currentDay(fixture.open),
      capital: fixture.capital,
      roundId: fixture.round.id,
      offerId: fixture.offer.id,
    });

    expect(result.kind).toBe('ready');
    if (result.kind !== 'ready') throw new Error(result.reason);
    expect(result.view).toMatchObject({
      roundId: fixture.round.id,
      offerId: fixture.offer.id,
      investorId: fixture.offer.investorId,
      financeSnapshot: fixture.round.publication.snapshot,
      valuation: {
        low: fixture.round.publication.valuation.low,
        base: fixture.round.publication.valuation.base,
        high: fixture.round.publication.valuation.high,
      },
      terms: {
        preMoneyValuation: fixture.offer.preMoneyValuation,
        pricePerShare: fixture.offer.pricePerShare,
      },
      deadlines: {
        offerExpiresDay: fixture.offer.expiresDay,
        roundClosesDay: fixture.round.closesDay,
      },
    });
    expect(result.view.runway.immediateDays).not.toBe(
      result.view.runway.currentDays,
    );
    expect(result.view.runway.fullyFundedDays).not.toBe(
      result.view.runway.immediateDays,
    );
    expect(result.view.dilution.fullyFunded).toBeGreaterThanOrEqual(
      result.view.dilution.immediate,
    );
    expect(result.view.optionPool).toMatchObject({
      holderId: 'employee-option-pool',
      targetPreMoneyOwnershipFraction:
        fixture.offer.optionPool?.targetPreMoneyOwnershipFraction,
      dilutionBearerHolderIds: ['founder'],
    });
    expect(result.view.optionPool?.addedShares).toBeGreaterThan(0);
    expect(
      result.view.capTable.proFormaPreMoney.positions.find(
        ({ holderId }) => holderId === 'employee-option-pool',
      )?.ownershipFraction,
    ).toBeCloseTo(
      fixture.offer.optionPool?.targetPreMoneyOwnershipFraction ?? 0,
      12,
    );
    expect(
      result.view.exitExample.payouts.reduce(
        (sum, row) => sum + row.amount,
        0,
      ),
    ).toBe(result.view.exitExample.proceeds);
    expect(result.view.exitExample.proceeds).toBe(
      fixture.round.publication!.valuation.high * 2,
    );
    expect(fixture).toEqual(source);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it('returns an explicit compatibility result when publication context is absent', () => {
    const fixture = openRoundFixture();
    const capital = structuredClone(fixture.capital);
    const roundIndex = capital.rounds.findIndex(
      ({ id }) => id === fixture.round.id,
    );
    capital.rounds[roundIndex] = {
      ...capital.rounds[roundIndex]!,
      publication: undefined,
    };
    expect(
      buildFundingRoundProjection({
        day: currentDay(fixture.open),
        capital,
        roundId: fixture.round.id,
        offerId: fixture.offer.id,
        exitProceeds: 100_000_000,
      }),
    ).toEqual({
      kind: 'unavailable',
      reason: 'This saved offer has no durable valuation context.',
    });
  });

  it('does not project an offer after its acceptance deadline', () => {
    const fixture = openRoundFixture();

    expect(
      buildFundingRoundProjection({
        day: fixture.offer.expiresDay + 1,
        capital: fixture.capital,
        roundId: fixture.round.id,
        offerId: fixture.offer.id,
      }),
    ).toEqual({
      kind: 'unavailable',
      reason: 'This funding offer has expired.',
    });
  });

  it('does not project terms made stale by a later share issue', () => {
    const fixture = openRoundFixture();
    const capital = structuredClone(fixture.capital);
    capital.capTable = {
      ...capital.capTable,
      holdings: [
        ...capital.capTable.holdings,
        {
          holderId: 'later-holder',
          securityClassId: 'common',
          shares: 1_000_000,
        },
      ],
    };

    expect(
      buildFundingRoundProjection({
        day: currentDay(fixture.open),
        capital,
        roundId: fixture.round.id,
        offerId: fixture.offer.id,
      }),
    ).toEqual({
      kind: 'unavailable',
      reason: 'This funding offer is stale for the current cap table.',
    });
  });

  it('does not rewind a missed milestone to invent fully funded proceeds', () => {
    const fixture = openRoundFixture();
    const capital = structuredClone(fixture.capital);
    const roundIndex = capital.rounds.findIndex(
      ({ id }) => id === fixture.round.id,
    );
    const round = capital.rounds[roundIndex]!;
    capital.rounds[roundIndex] = {
      ...round,
      offers: round.offers.map((offer) => ({
        ...offer,
        tranches: offer.tranches.map((tranche) =>
          tranche.condition.kind === 'milestone'
            ? {
                ...tranche,
                condition: {
                  kind: 'milestone' as const,
                  milestone: {
                    ...tranche.condition.milestone,
                    deadlineDay: currentDay(fixture.open) - 1,
                  },
                },
              }
            : tranche,
        ),
      })),
    };

    expect(
      buildFundingRoundProjection({
        day: currentDay(fixture.open),
        capital,
        roundId: fixture.round.id,
        offerId: fixture.offer.id,
      }),
    ).toEqual({
      kind: 'unavailable',
      reason: 'This funding offer has a missed milestone deadline.',
    });
  });
});

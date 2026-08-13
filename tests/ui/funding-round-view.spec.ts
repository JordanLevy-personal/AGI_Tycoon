import { describe, expect, it } from 'vitest';
import { ownershipBreakdown } from '../../src/engine/company/capTable';
import type {
  AcceptedTermSheet,
  CapTable,
  CompanyCapitalState,
  FinanceSnapshot,
  FundingRound,
  FundingRoundOffer,
} from '../../src/engine/company/contracts';
import { calculateExitWaterfall } from '../../src/engine/company/exitWaterfall';
import { fundTranche, priceTermSheet } from '../../src/engine/company/funding';
import { createRunwayModel } from '../../src/engine/company/RunwayModel';
import { createStartupValuationModel } from '../../src/engine/company/StartupValuationModel';
import { resolveRuleset, V07_RULESET_ID } from '../../src/engine/core/rules';
import { buildFundingRoundView } from '../../src/ui/fundingRoundView';

const RULES = resolveRuleset(V07_RULESET_ID, 'challenger');

function founderTable(): CapTable {
  return {
    securityClasses: [{ id: 'common', kind: 'common' }],
    holdings: [
      { holderId: 'founder', securityClassId: 'common', shares: 10_000_000 },
    ],
  };
}

describe('v0.7 funding round pure view', () => {
  it('maps canonical valuation, dilution, legal terms, tranches, and waterfall projections', () => {
    const snapshot: FinanceSnapshot = {
      stage: 'series-a',
      revenueRunRate: 2_000_000,
      grossMargin: 0.6,
      growth: 0.5,
      wau: 100_000,
      mau: 250_000,
      retention: 0.5,
      researchAssetValue: 5_000_000,
      frontierPosition: 0.75,
      risk: 0.2,
      cash: 3_000_000,
      recurringBurn: 100_000,
    };
    const valuation = createStartupValuationModel(
      RULES.finance.startupRounds.valuation,
    ).value(snapshot);
    const priced = priceTermSheet(founderTable(), {
      id: 'series-a-offer',
      investorId: 'series-a-investor',
      preMoneyValuation: 40_000_000,
      preferredClassId: 'series-a-preferred',
      antiDilution: 'broad-based-weighted-average',
      liquidationPreference: {
        multiple: 1,
        participation: 'non-participating',
      },
      tranches: [
        { id: 'close', investment: 4_000_000, condition: { kind: 'on-close' } },
        {
          id: 'growth',
          investment: 6_000_000,
          condition: {
            kind: 'milestone',
            milestone: {
              metricId: 'mau',
              comparator: 'at-least',
              threshold: 100_000,
              deadlineDay: 270,
            },
          },
        },
      ],
    });
    const governance = {
      founderSeats: 1,
      investorSeats: 1,
      independentSeats: 1,
      protectedDecisions: ['new-financing', 'sale'],
    } as const;
    const offer: FundingRoundOffer = {
      ...priced,
      roundId: 'funding-round-0001',
      stage: 'series-a',
      governance,
      expiresDay: 115,
    };
    const round: FundingRound = {
      id: 'funding-round-0001',
      stage: 'series-a',
      openedDay: 90,
      closesDay: 120,
      offers: [offer],
      status: 'open',
    };
    const capital: CompanyCapitalState = {
      stage: 'founder',
      capTable: founderTable(),
      governance: {
        founderSeats: 1,
        investorSeats: 0,
        independentSeats: 0,
        protectedDecisions: [],
      },
      rounds: [round],
      activeRoundId: round.id,
      acceptedAgreements: [],
      nextRoundSequence: 2,
    };
    const agreement: AcceptedTermSheet = {
      termSheet: offer,
      fundedTrancheIds: [],
    };
    const immediate = fundTranche(capital.capTable, agreement, 'close', {
      day: 100,
      metrics: {},
    });
    if (immediate.status !== 'funded') throw new Error('close projection failed');
    const fullyFunded = fundTranche(
      immediate.capTable,
      immediate.agreement,
      'growth',
      { day: 200, metrics: { mau: 100_000 } },
    );
    if (fullyFunded.status !== 'funded') throw new Error('full projection failed');
    const runway = createRunwayModel();
    const exitWaterfall = calculateExitWaterfall(
      fullyFunded.capTable,
      100_000_000,
    );

    const view = buildFundingRoundView({
      day: 100,
      snapshot,
      valuation,
      capital,
      round,
      offer,
      currentRunwayDays: runway.runwayDays(snapshot),
      immediateFunding: {
        cashProceeds: immediate.cashProceeds,
        capTable: immediate.capTable,
        ownership: ownershipBreakdown(immediate.capTable),
        runwayDays: runway.runwayDays({
          cash: snapshot.cash + immediate.cashProceeds,
          recurringBurn: snapshot.recurringBurn,
        }),
      },
      fullyFundedFunding: {
        cashProceeds: immediate.cashProceeds + fullyFunded.cashProceeds,
        capTable: fullyFunded.capTable,
        ownership: ownershipBreakdown(fullyFunded.capTable),
        runwayDays: runway.runwayDays({
          cash: snapshot.cash + immediate.cashProceeds + fullyFunded.cashProceeds,
          recurringBurn: snapshot.recurringBurn,
        }),
      },
      exitWaterfall,
    });

    expect(view.valuation).toEqual({
      low: valuation.low,
      base: valuation.base,
      high: valuation.high,
      reasons: valuation.contributions,
    });
    expect(view.runway).toEqual({ currentDays: 30, immediateDays: 70, fullyFundedDays: 130 });
    expect(view.terms).toEqual({
      preMoneyValuation: 40_000_000,
      investment: 10_000_000,
      postMoneyValuation: 50_000_000,
      pricePerShare: 4,
      liquidationPreference: { multiple: 1, participation: 'non-participating' },
      antiDilution: 'broad-based-weighted-average',
    });
    expect(view.dilution.immediate).toBeCloseTo(1 / 11, 12);
    expect(view.dilution.fullyFunded).toBeCloseTo(0.2, 12);
    expect(view.capTable.before).toEqual(ownershipBreakdown(capital.capTable));
    expect(view.governance).toEqual(governance);
    expect(view.protectedDecisions).toEqual(['new-financing', 'sale']);
    expect(view.tranches).toEqual([
      expect.objectContaining({ id: 'close', investment: 4_000_000, kind: 'on-close' }),
      expect.objectContaining({
        id: 'growth',
        investment: 6_000_000,
        kind: 'milestone',
        metricId: 'mau',
        comparator: 'at-least',
        threshold: 100_000,
        deadlineDay: 270,
      }),
    ]);
    expect(view.deadlines).toEqual({ offerExpiresDay: 115, roundClosesDay: 120 });
    expect(view.exitExample).toEqual(exitWaterfall);
    expect(view.exitExample.elections).toEqual([
      { securityClassId: 'series-a-preferred', election: 'convert' },
    ]);
  });
});

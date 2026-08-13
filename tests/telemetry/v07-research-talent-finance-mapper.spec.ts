import { describe, expect, it } from 'vitest';
import type {
  CompanyCapitalState,
  FinanceSnapshot,
  FundingRoundOffer,
  ValuationExplanation,
} from '../../src/engine/company/contracts';
import type { ActorResearchTalentDayResult } from '../../src/engine/research/ActorResearchTalentDay';
import type {
  ResearchEffectFact,
  ResearchPortfolioState,
  ResearchProgram,
} from '../../src/engine/research/contracts';
import type { ActorResearchTalentFinanceDay } from '../../src/engine/types';
import { mapActorResearchTalentFinanceDayToTelemetry } from '../../src/telemetry/researchTalentFinance';

function capitalState(): CompanyCapitalState {
  return {
    stage: 'series-a',
    capTable: {
      securityClasses: [{ id: 'founder-common', kind: 'common' }],
      holdings: [
        {
          holderId: 'founder',
          securityClassId: 'founder-common',
          shares: 1_000_000,
        },
      ],
    },
    governance: {
      founderSeats: 1,
      investorSeats: 0,
      independentSeats: 0,
      protectedDecisions: [],
    },
    rounds: [],
    acceptedAgreements: [],
    nextRoundSequence: 2,
  };
}

function completeProgram(id: string, completedDay: number): ResearchProgram {
  return {
    id,
    definitionId: `${id}-definition`,
    definitionVersion: 1,
    createdDay: 1,
    cashBudgetPerDay: 0,
    computeBudgetPerDay: 0,
    requestedTalentCapacity: 0,
    progress: 1,
    active: false,
    status: 'complete',
    completedDay,
  };
}

function effectFact(
  sourceProgramId: string,
  completedDay: number,
  value: number,
): ResearchEffectFact {
  return {
    sourceProgramId,
    completedDay,
    effect: {
      id: 'training.algorithmic-efficiency',
      operation: 'multiply',
      value,
    },
  };
}

function researchResult(
  portfolio: ResearchPortfolioState,
  emittedEffectFacts: readonly ResearchEffectFact[],
): ActorResearchTalentDayResult {
  return {
    actorId: 'player',
    talent: {
      providerId: 'aggregate-v1',
      domains: [],
      pendingHires: [],
      nextHireSequence: 1,
    },
    portfolio,
    computeAllocation: {
      assignments: [],
      availableGpus: 0,
      requestedCompute: 0,
      budgetedCompute: 0,
      budgetLimitedCompute: 0,
      assignedCompute: 0,
      idleCompute: 0,
      overcommittedCompute: 0,
    },
    talentAllocation: { assignments: [], domains: [] },
    researchDay: {
      portfolio,
      settlements: [],
      cashTrace: { before: 0, contributions: [], after: 0 },
      emittedEffectFacts,
    },
    researchCashContribution: 0,
    salaryCashContribution: 0,
  };
}

describe('v0.7 research, talent, and finance telemetry mapper', () => {
  it('records only the newly applied effect contribution in its exact canonical position', () => {
    const priorFact = effectFact('program-a', 3, 2);
    const emittedFact = effectFact('program-b', 4, 1.5);
    const researchBefore: ResearchPortfolioState = {
      programs: [completeProgram('program-a', 3)],
      effectFacts: [priorFact],
      nextProgramSequence: 2,
    };
    const portfolio: ResearchPortfolioState = {
      programs: [
        completeProgram('program-a', 3),
        completeProgram('program-b', 4),
      ],
      effectFacts: [priorFact, emittedFact],
      nextProgramSequence: 3,
    };

    const mapped = mapActorResearchTalentFinanceDayToTelemetry({
      day: 4,
      actorId: 'player',
      actorKind: 'player',
      cash: 0,
      valuation: 0,
      ownershipFraction: 1,
      researchBefore,
      research: researchResult(portfolio, [emittedFact]),
    });

    expect(mapped.researchEffectApplications).toEqual([
      {
        day: 4,
        actorId: 'player',
        actorKind: 'player',
        programId: 'program-b',
        completedDay: 4,
        effect: emittedFact.effect,
        metricTrace: {
          effectId: 'training.algorithmic-efficiency',
          before: 2,
          contributions: [
            {
              source: 'research:program-b',
              label: 'training.algorithmic-efficiency from program-b',
              operation: 'multiply',
              configuredValue: 1.5,
              before: 2,
              amount: 1,
              after: 3,
            },
          ],
          after: 3,
        },
      },
    ]);
  });

  it('preserves exact milestone condition and observed-value evidence', () => {
    const capital = capitalState();
    const day: ActorResearchTalentFinanceDay = {
      day: 12,
      actorId: 'player',
      actorKind: 'player',
      cash: 7_500_000,
      valuation: 42_000_000,
      ownershipFraction: 0.625,
      funding: {
        capital,
        cashContributions: [],
        fundedTrancheIds: [],
        cancelledTrancheIds: ['milestone-1'],
        events: [
          {
            kind: 'tranche-cancelled',
            roundId: 'player:round:000001',
            offerId: 'offer-series-a',
            investorId: 'northstar',
            trancheId: 'milestone-1',
            cashProceeds: 0,
            issuedShares: 0,
            milestone: {
              metricId: 'released-model',
              comparator: 'at-least',
              threshold: 1,
              actual: null,
              deadlineDay: 12,
            },
          },
        ],
      },
    };

    const mapped = mapActorResearchTalentFinanceDayToTelemetry(day);

    expect(mapped.fundingEvents).toEqual([
      {
        day: 12,
        actorId: 'player',
        actorKind: 'player',
        kind: 'tranche-cancelled',
        roundId: 'player:round:000001',
        offerId: 'offer-series-a',
        investorId: 'northstar',
        trancheId: 'milestone-1',
        cashProceeds: 0,
        issuedShares: 0,
        milestone: {
          metricId: 'released-model',
          comparator: 'at-least',
          threshold: 1,
          actual: null,
          deadlineDay: 12,
        },
      },
    ]);
  });

  it('preserves the exact centrally booked funding cash trace', () => {
    const capital = capitalState();
    const contribution = {
      source: 'funding',
      label: 'Milestone funding milestone-1 from northstar',
      amount: 3_000_000,
    } as const;
    const day: ActorResearchTalentFinanceDay = {
      day: 12,
      actorId: 'player',
      actorKind: 'player',
      cash: 10_500_000,
      valuation: 42_000_000,
      ownershipFraction: 0.625,
      funding: {
        capital,
        cashContributions: [contribution],
        fundedTrancheIds: ['milestone-1'],
        cancelledTrancheIds: [],
        events: [
          {
            kind: 'tranche-funded',
            roundId: 'player:round:000001',
            offerId: 'offer-series-a',
            investorId: 'northstar',
            trancheId: 'milestone-1',
            cashProceeds: 3_000_000,
            issuedShares: 150_000,
            cashTrace: {
              before: 7_500_000,
              contributions: [contribution],
              after: 10_500_000,
            },
          },
        ],
      },
    };

    const mapped = mapActorResearchTalentFinanceDayToTelemetry(day);

    expect(mapped.fundingEvents[0]?.cashTrace).toEqual({
      before: 7_500_000,
      contributions: [contribution],
      after: 10_500_000,
    });
  });

  it('preserves detached offer terms, valuation inputs, and named valuation contributions', () => {
    const capital = capitalState();
    const snapshot: FinanceSnapshot = {
      stage: 'founder',
      revenueRunRate: 2_000_000,
      grossMargin: 0.6,
      growth: 0.4,
      wau: 8_000,
      mau: 20_000,
      retention: 0.5,
      researchAssetValue: 1_000_000,
      frontierPosition: 0.7,
      risk: 0.2,
      cash: 6_000_000,
      recurringBurn: 40_000,
    };
    const valuation: ValuationExplanation = {
      before: 5_000_000,
      low: 8_000_000,
      base: 10_000_000,
      high: 12_500_000,
      contributions: [
        {
          source: 'revenue-run-rate',
          label: 'Revenue run rate',
          amount: 5_000_000,
        },
      ],
    };
    const offer: FundingRoundOffer = {
      id: 'offer-series-a',
      investorId: 'northstar',
      preMoneyValuation: 10_000_000,
      pricePerShare: 10,
      preferredClassId: 'series-a-preferred',
      antiDilution: 'broad-based-weighted-average',
      liquidationPreference: {
        multiple: 1,
        participation: 'non-participating',
      },
      tranches: [
        {
          id: 'offer-series-a-close',
          investment: 2_000_000,
          condition: { kind: 'on-close' },
        },
      ],
      roundId: 'funding-round-0001',
      stage: 'series-a',
      governance: {
        founderSeats: 1,
        investorSeats: 1,
        independentSeats: 1,
        protectedDecisions: ['new-financing'],
      },
      expiresDay: 30,
    };
    const mapped = mapActorResearchTalentFinanceDayToTelemetry({
      day: 2,
      actorId: 'player',
      actorKind: 'player',
      cash: snapshot.cash,
      valuation: valuation.base,
      ownershipFraction: 1,
      funding: {
        capital,
        cashContributions: [],
        fundedTrancheIds: [],
        cancelledTrancheIds: [],
        events: [
          {
            kind: 'offer-published',
            roundId: offer.roundId,
            offerId: offer.id,
            investorId: offer.investorId,
            cashProceeds: 0,
            issuedShares: 0,
            offer,
            snapshot,
            valuation,
          },
        ],
      },
    });

    expect(mapped.fundingEvents[0]).toMatchObject({
      offer,
      snapshot,
      valuation,
    });
    expect(mapped.fundingEvents[0]?.offer).not.toBe(offer);
    expect(mapped.fundingEvents[0]?.snapshot).not.toBe(snapshot);
    expect(mapped.fundingEvents[0]?.valuation).not.toBe(valuation);
  });

  it('records compatibility cash, valuation, and ownership from the actor-day evidence', () => {
    const capital = capitalState();
    const day: ActorResearchTalentFinanceDay = {
      day: 13,
      actorId: 'frontier-max',
      actorKind: 'rival',
      cash: 7_500_000,
      valuation: 42_000_000,
      ownershipFraction: 0.625,
      capital,
    };

    const mapped = mapActorResearchTalentFinanceDayToTelemetry(day);

    expect(mapped.capitalSnapshots).toEqual([
      {
        day: 13,
        actorId: 'frontier-max',
        actorKind: 'rival',
        cash: 7_500_000,
        valuation: 42_000_000,
        ownershipFraction: 0.625,
        stage: 'series-a',
        capTable: capital.capTable,
        totalAsConvertedShares: 1_000_000,
        ownership: [
          {
            holderId: 'founder',
            asConvertedShares: 1_000_000,
            ownershipFraction: 1,
          },
        ],
        governance: capital.governance,
        rounds: [],
        acceptedAgreements: [],
      },
    ]);
  });
});

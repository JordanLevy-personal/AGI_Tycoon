import { describe, expect, it } from 'vitest';
import type {
  CompanyCapitalState,
  IncumbentFinanceState,
} from '../../src/engine/company/contracts';
import {
  FounderControlOfferSelector,
  planV07ResearchTalentFinance,
  type ActorResearchTalentFinanceDoctrine,
  type ActorResearchTalentFinanceObservation,
} from '../../src/engine/strategy/ActorResearchTalentFinancePolicy';
import { V07_RESOURCE_POLICY_PROFILES } from '../../src/engine/strategy/V07ResourceDoctrines';

const PUBLIC_INCUMBENT_DOCTRINE = {
  id: 'test-public-incumbent',
  programs: [],
  funding: {
    earliestQuarterByStage: {},
    publicIncumbent: {
      reserveThreshold: 10_000_000,
      requestAmount: 100_000_000,
    },
  },
} as const satisfies ActorResearchTalentFinanceDoctrine;

function incumbentFinance(
  overrides: Partial<IncumbentFinanceState> = {},
): IncumbentFinanceState {
  return {
    stage: 'public-incumbent',
    obligations: [],
    approvalDecisionDelayDays: 30,
    capitalBudget: {
      approvedAmount: 50_000_000,
      committedAmount: 45_000_000,
      approvedDay: 1,
    },
    commitments: [],
    nextBudgetRequestSequence: 1,
    lastSettledDay: 0,
    ...overrides,
  };
}

function startupCapital(): CompanyCapitalState {
  return {
    stage: 'founder',
    capTable: {
      securityClasses: [{ id: 'common', kind: 'common' }],
      holdings: [
        { holderId: 'founder', securityClassId: 'common', shares: 10_000_000 },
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
    nextRoundSequence: 1,
  };
}

function observation(
  finance:
    | { readonly incumbentFinance: IncumbentFinanceState }
    | { readonly capital: CompanyCapitalState },
): ActorResearchTalentFinanceObservation {
  return {
    actorId: 'enterpriseai',
    day: 1,
    quarter: 1,
    cash: 25_000_000,
    portfolio: { programs: [], effectFacts: [], nextProgramSequence: 1 },
    talent: {
      providerId: 'aggregate-v1',
      domains: [],
      pendingHires: [],
      nextHireSequence: 1,
    },
    definitions: [],
    programHorizon: {
      finalDay: 1_080,
      settlementRules: {
        baseDailyWork: 1,
        minimumTalentQualityFactor: 0.5,
        maximumTalentQualityFactor: 1.5,
        maximumPrograms: 8,
        maximumEffectFacts: 32,
        maximumProgramSequence: 1_000_000,
      },
    },
    limits: {
      maximumPrograms: 8,
      maximumActivePrograms: 4,
      maximumHeadcountPerDomain: 100,
      publicIncumbent: {
        maximumCapitalBudget: 60_000_000,
        maximumBudgetRequestAmount: 25_000_000,
      },
    },
    ...finance,
  };
}

describe('v0.7 public-incumbent resource doctrine', () => {
  it('clamps one request by the total capital limit', () => {
    expect(
      planV07ResearchTalentFinance(
        observation({ incumbentFinance: incumbentFinance() }),
        PUBLIC_INCUMBENT_DOCTRINE,
        new FounderControlOfferSelector(),
      ),
    ).toEqual([
      { type: 'requestIncumbentCapitalBudget', amount: 10_000_000 },
    ]);
  });

  it('clamps one request by the per-request limit when total room is larger', () => {
    const finance = incumbentFinance({
      capitalBudget: {
        approvedAmount: 30_000_000,
        committedAmount: 25_000_000,
        approvedDay: 1,
      },
    });

    expect(
      planV07ResearchTalentFinance(
        observation({ incumbentFinance: finance }),
        PUBLIC_INCUMBENT_DOCTRINE,
        new FounderControlOfferSelector(),
      ),
    ).toEqual([
      { type: 'requestIncumbentCapitalBudget', amount: 25_000_000 },
    ]);
  });

  it('does not request while approval is pending or while reserve is sufficient', () => {
    const pending = incumbentFinance({
      pendingBudgetRequest: {
        id: 'capital-budget-request-000001',
        requestedDay: 1,
        decisionDay: 31,
        amount: 10_000_000,
      },
    });
    const sufficient = incumbentFinance({
      capitalBudget: {
        approvedAmount: 50_000_000,
        committedAmount: 30_000_000,
        approvedDay: 1,
      },
    });

    for (const state of [pending, sufficient]) {
      expect(
        planV07ResearchTalentFinance(
          observation({ incumbentFinance: state }),
          PUBLIC_INCUMBENT_DOCTRINE,
          new FounderControlOfferSelector(),
        ),
      ).toEqual([]);
    }
  });

  it('keeps venture and public-incumbent finance mutually exclusive', () => {
    expect(() =>
      planV07ResearchTalentFinance(
        {
          ...observation({ capital: startupCapital() }),
          incumbentFinance: incumbentFinance(),
        },
        PUBLIC_INCUMBENT_DOCTRINE,
        new FounderControlOfferSelector(),
      ),
    ).toThrow(/mutually exclusive/i);

    expect(
      planV07ResearchTalentFinance(
        observation({ capital: startupCapital() }),
        PUBLIC_INCUMBENT_DOCTRINE,
        new FounderControlOfferSelector(),
      ),
    ).toEqual([]);
  });

  it('assigns the public budget doctrine only to EnterpriseAI', () => {
    expect(
      V07_RESOURCE_POLICY_PROFILES.enterprise.doctrine.funding.publicIncumbent,
    ).toEqual({
      reserveThreshold: 15_000_000,
      requestAmount: 60_000_000,
    });
    for (const id of [
      'frontier',
      'cheap',
      'open',
      'consumer-flywheel',
      'mediocre',
    ] as const) {
      expect(
        V07_RESOURCE_POLICY_PROFILES[id].doctrine.funding.publicIncumbent,
        id,
      ).toBeUndefined();
    }
  });
});

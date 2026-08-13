import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { IncumbentFinanceState } from '../../src/engine/company/contracts';
import { RivalCard } from '../../src/ui/tabs/MarketTab';
import { makeCompany, makeRival } from '../engine/fixtures';

function incumbentFinance(): IncumbentFinanceState {
  return {
    stage: 'public-incumbent',
    obligations: [
      { id: 'legacy', label: 'Legacy product support', amountPerDay: 45_000 },
      { id: 'public', label: 'Public-company cost base', amountPerDay: 30_000 },
      {
        id: 'infrastructure',
        label: 'Infrastructure commitments',
        amountPerDay: 25_000,
      },
    ],
    approvalDecisionDelayDays: 30,
    capitalBudget: {
      approvedAmount: 15_000_000,
      committedAmount: 7_000_000,
      approvedDay: 1,
    },
    pendingBudgetRequest: {
      id: 'incumbent-budget-2',
      requestedDay: 15,
      decisionDay: 45,
      amount: 25_000_000,
    },
    commitments: [
      {
        programId: 'alignment-evals',
        committedDay: 18,
        amount: 7_000_000,
      },
    ],
    nextBudgetRequestSequence: 3,
    lastSettledDay: 20,
  };
}

describe('public-incumbent rival finance presentation', () => {
  it('shows EnterpriseAI public capital facts and no startup finance claims', () => {
    const rival = makeRival({
      id: 'enterpriseai',
      strategy: 'enterprise',
      company: makeCompany({ incumbentFinance: incumbentFinance() }),
    });

    const html = renderToStaticMarkup(<RivalCard rival={rival} />);

    expect(html).toContain('PUBLIC INCUMBENT');
    expect(html).toContain('$15.0M approved');
    expect(html).toContain('$7.0M committed');
    expect(html).toContain('$8.0M available');
    expect(html).toContain('REQUEST $25.0M');
    expect(html).toContain('decision D45');
    expect(html).toContain('OBLIGATIONS $100K/day');
    expect(html).toContain('alignment-evals');
    expect(html).toContain('committed D18');
    expect(html).not.toContain('FOUNDER');
    expect(html).not.toContain('RUNWAY');
    expect(html).not.toContain('financing offer');
  });

  it('keeps startup finance facts on startup rival cards', () => {
    const rival = makeRival({
      id: 'cheapmind',
      strategy: 'cheap',
      finance: {
        current: {
          quarter: 2,
          complete: true,
          revenue: 0,
          opex: 0,
          research: 0,
          rent: 0,
          dataLicenses: 0,
        },
        lastClosed: {
          quarter: 1,
          complete: true,
          revenue: 3_000_000,
          opex: 1_000_000,
          research: 1_000_000,
          rent: 0,
          dataLicenses: 0,
          closedDay: 90,
          recurringCostsTotal: 2_000_000,
          realizedNet: 1_000_000,
          netBurn: 0,
          runwayQuarters: null,
          valuation: 25_000_000,
          cash: 20_000_000,
          ownershipFraction: 1,
        },
      },
    });

    const html = renderToStaticMarkup(<RivalCard rival={rival} />);

    expect(html).toContain('FOUNDER');
    expect(html).toContain('RUNWAY');
    expect(html).toContain('No pending financing offer');
    expect(html).not.toContain('PUBLIC INCUMBENT');
  });
});

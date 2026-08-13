import { describe, expect, it } from 'vitest';
import type { IncumbentFinanceState } from '../../src/engine/company/contracts';
import { buildIncumbentFinanceView } from '../../src/ui/incumbentFinanceView';

function finance(
  overrides: Partial<IncumbentFinanceState> = {},
): IncumbentFinanceState {
  return {
    stage: 'public-incumbent',
    obligations: [
      {
        id: 'legacy-products',
        label: 'Legacy product support',
        amountPerDay: 45_000,
      },
      {
        id: 'public-company-base',
        label: 'Public-company cost base',
        amountPerDay: 30_000,
      },
      {
        id: 'infrastructure-commitments',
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
        amount: 5_000_000,
      },
      {
        programId: 'architecture-research',
        committedDay: 12,
        amount: 2_000_000,
      },
    ],
    nextBudgetRequestSequence: 3,
    lastSettledDay: 20,
    ...overrides,
  };
}

describe('buildIncumbentFinanceView', () => {
  it('projects the durable public-incumbent budget without startup finance terms', () => {
    const view = buildIncumbentFinanceView(finance());

    expect(view).toMatchObject({
      stageLabel: 'PUBLIC INCUMBENT',
      capitalBudget: {
        approvedAmount: 15_000_000,
        approvedLabel: '$15.0M',
        committedAmount: 7_000_000,
        committedLabel: '$7.0M',
        availableAmount: 8_000_000,
        availableLabel: '$8.0M',
      },
      pendingBudgetRequest: {
        amount: 25_000_000,
        amountLabel: '$25.0M',
        decisionDay: 45,
        decisionLabel: 'decision D45',
      },
      obligations: {
        amountPerDay: 100_000,
        amountPerDayLabel: '$100K/day',
      },
      latestCommitment: {
        programId: 'alignment-evals',
        amount: 5_000_000,
        amountLabel: '$5.0M',
        committedDay: 18,
        committedDayLabel: 'committed D18',
      },
    });
  });

  it('keeps absent requests and commitments absent', () => {
    const view = buildIncumbentFinanceView(
      finance({ pendingBudgetRequest: undefined, commitments: [] }),
    );

    expect(view.pendingBudgetRequest).toBeUndefined();
    expect(view.latestCommitment).toBeUndefined();
  });
});

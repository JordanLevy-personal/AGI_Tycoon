import { describe, expect, it } from 'vitest';
import {
  commitIncumbentProgramSpend,
  createIncumbentFinanceState,
  requestIncumbentCapitalBudget,
  settleIncumbentFinanceDay,
} from '../../src/engine/company/IncumbentFinanceSystem';
import type {
  IncumbentFinanceMetricTrace,
  IncumbentFinanceRules,
} from '../../src/engine/company/contracts';

const RULES = {
  version: 'v0.7',
  approvalDecisionDelayDays: 3,
  maximumObligations: 8,
  maximumCommitments: 16,
  maximumCapitalBudget: 20_000_000,
  maximumBudgetRequestAmount: 10_000_000,
  maximumBudgetRequestSequence: 999,
  openingApprovedCapitalBudget: 4_000_000,
  openingObligations: [
    {
      id: 'legacy-products',
      label: 'Legacy product support',
      amountPerDay: 750_000,
    },
    {
      id: 'corporate-base',
      label: 'Public-company cost base',
      amountPerDay: 250_000,
    },
  ],
} as const satisfies IncumbentFinanceRules;

function expectExactTrace(trace: IncumbentFinanceMetricTrace): void {
  expect(
    trace.before +
      trace.contributions.reduce((sum, contribution) => sum + contribution.amount, 0),
  ).toBe(trace.after);
}

describe('v0.7 public-incumbent finance system', () => {
  it('settles attributed operating cash and every explicit obligation with exact traces', () => {
    const source = createIncumbentFinanceState({
      rules: RULES,
    });
    const before = structuredClone(source);

    const result = settleIncumbentFinanceDay({
      state: source,
      day: 1,
      cashBefore: 10_000_000,
      operatingCashContributions: [
        {
          source: 'operating-cash:legacy-products',
          label: 'Legacy products operating cash',
          amount: 2_000_000,
        },
      ],
      rules: RULES,
    });

    expect(source).toEqual(before);
    expect(result.state).not.toBe(source);
    expect(result.state).not.toHaveProperty('operatingCash');
    expect(result.state.lastSettledDay).toBe(1);
    expect(result.operatingCashTrace).toEqual({
      metric: 'operating-cash',
      before: 10_000_000,
      contributions: [
        {
          source: 'operating-cash:legacy-products',
          label: 'Legacy products operating cash',
          amount: 2_000_000,
        },
        {
          source: 'obligation:legacy-products',
          label: 'Legacy product support',
          amount: -750_000,
        },
        {
          source: 'obligation:corporate-base',
          label: 'Public-company cost base',
          amount: -250_000,
        },
      ],
      after: 11_000_000,
    });
    expectExactTrace(result.operatingCashTrace);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.state.obligations)).toBe(true);
  });

  it('makes a capital-budget increase wait for the configured approval day', () => {
    const source = createIncumbentFinanceState({
      rules: RULES,
    });
    const requested = requestIncumbentCapitalBudget({
      state: source,
      day: 1,
      amount: 6_000_000,
      rules: RULES,
    });

    expect(requested.pendingBudgetRequest).toEqual({
      id: 'capital-budget-request-000001',
      requestedDay: 1,
      decisionDay: 4,
      amount: 6_000_000,
    });
    expect(requested.nextBudgetRequestSequence).toBe(2);

    const beforeDecision = settleIncumbentFinanceDay({
      state: requested,
      day: 3,
      cashBefore: 20_000_000,
      operatingCashContributions: [],
      rules: RULES,
    });
    expect(beforeDecision.state.pendingBudgetRequest).toEqual(
      requested.pendingBudgetRequest,
    );
    expect(beforeDecision.capitalBudgetTrace).toBeUndefined();

    const decided = settleIncumbentFinanceDay({
      state: beforeDecision.state,
      day: 4,
      cashBefore: beforeDecision.operatingCashTrace.after,
      operatingCashContributions: [],
      rules: RULES,
    });
    expect(decided.state.pendingBudgetRequest).toBeUndefined();
    expect(decided.state.capitalBudget).toEqual({
      approvedAmount: 10_000_000,
      committedAmount: 0,
      approvedDay: 4,
    });
    expect(decided.approvedRequestId).toBe('capital-budget-request-000001');
    expect(decided.capitalBudgetTrace).toEqual({
      metric: 'approved-capital-budget',
      before: 4_000_000,
      contributions: [
        {
          source: 'capital-budget-approval:capital-budget-request-000001',
          label: 'Approved capital budget request capital-budget-request-000001',
          amount: 6_000_000,
        },
      ],
      after: 10_000_000,
    });
    expectExactTrace(decided.capitalBudgetTrace!);
  });

  it('rejects program spend above the approved available budget without mutating state', () => {
    const source = createIncumbentFinanceState({
      rules: RULES,
    });
    const before = structuredClone(source);

    const rejected = commitIncumbentProgramSpend({
      state: source,
      day: 1,
      programId: 'architecture-recipes',
      amount: 4_000_001,
      availableOperatingCash: 10_000_000,
      rules: RULES,
    });

    expect(rejected).toEqual({
      status: 'rejected',
      reason: 'capital-budget-exceeded',
      state: before,
    });
    expect(rejected.state).not.toBe(source);
    expect(source).toEqual(before);

    const accepted = commitIncumbentProgramSpend({
      state: source,
      day: 1,
      programId: 'architecture-recipes',
      amount: 3_999_999,
      availableOperatingCash: 10_000_000,
      rules: RULES,
    });
    expect(accepted.status).toBe('accepted');
    if (accepted.status !== 'accepted') throw new Error('Expected accepted spend.');
    expect(accepted.state).not.toHaveProperty('operatingCash');
    expect(accepted.operatingCashTrace).toMatchObject({
      before: 10_000_000,
      after: 6_000_001,
    });
    expect(accepted.state.capitalBudget.committedAmount).toBe(3_999_999);
    expect(accepted.state.commitments).toEqual([
      {
        programId: 'architecture-recipes',
        committedDay: 1,
        amount: 3_999_999,
      },
    ]);
    expectExactTrace(accepted.operatingCashTrace);
    expectExactTrace(accepted.committedCapitalTrace);

    const duplicate = commitIncumbentProgramSpend({
      state: accepted.state,
      day: 1,
      programId: 'architecture-recipes',
      amount: 1,
      availableOperatingCash: accepted.operatingCashTrace.after,
      rules: RULES,
    });
    expect(duplicate.status).toBe('accepted');
    if (duplicate.status !== 'accepted') throw new Error('Expected more spend.');
    expect(duplicate.state.capitalBudget.committedAmount).toBe(4_000_000);
    expect(duplicate.state.commitments).toEqual([
      {
        programId: 'architecture-recipes',
        committedDay: 1,
        amount: 4_000_000,
      },
    ]);
  });

  it('lets obligations make an approved program unaffordable', () => {
    const source = createIncumbentFinanceState({
      rules: RULES,
    });
    const settled = settleIncumbentFinanceDay({
      state: source,
      day: 1,
      cashBefore: 500_000,
      operatingCashContributions: [],
      rules: RULES,
    });

    expect(settled.operatingCashTrace.after).toBe(-500_000);
    const result = commitIncumbentProgramSpend({
      state: settled.state,
      day: 1,
      programId: 'systems-inference-kernels',
      amount: 1_000_000,
      availableOperatingCash: settled.operatingCashTrace.after,
      rules: RULES,
    });
    expect(result).toMatchObject({
      status: 'rejected',
      reason: 'operating-cash-insufficient',
    });
  });
});

import { describe, expect, it } from 'vitest';
import type {
  ActorIncumbentFinanceDay,
  ActorIncumbentFinanceEvent,
} from '../../src/engine/types';
import type {
  IncumbentCapitalBudgetRequest,
  IncumbentFinanceMetricTrace,
  IncumbentFinanceState,
} from '../../src/engine/company/contracts';

const OPERATING_CASH_TRACE: IncumbentFinanceMetricTrace = {
  metric: 'operating-cash',
  before: 100,
  contributions: [{ source: 'test', label: 'Test', amount: -10 }],
  after: 90,
};

const CAPITAL_BUDGET_TRACE: IncumbentFinanceMetricTrace = {
  metric: 'approved-capital-budget',
  before: 15_000_000,
  contributions: [
    { source: 'test', label: 'Test', amount: 10_000_000 },
  ],
  after: 25_000_000,
};

const COMMITTED_CAPITAL_TRACE: IncumbentFinanceMetricTrace = {
  metric: 'committed-capital',
  before: 0,
  contributions: [{ source: 'test', label: 'Test', amount: 10 }],
  after: 10,
};

const REQUEST: IncumbentCapitalBudgetRequest = {
  id: 'capital-budget-request-000001',
  requestedDay: 1,
  decisionDay: 31,
  amount: 10_000_000,
};

const STATE: IncumbentFinanceState = {
  stage: 'public-incumbent',
  obligations: [],
  approvalDecisionDelayDays: 30,
  capitalBudget: {
    approvedAmount: 15_000_000,
    committedAmount: 0,
    approvedDay: 0,
  },
  commitments: [],
  nextBudgetRequestSequence: 2,
  lastSettledDay: 1,
};

const EVENTS = [
  {
    kind: 'budget-requested',
    actorId: 'enterpriseai',
    day: 1,
    request: REQUEST,
    amount: REQUEST.amount,
  },
  {
    kind: 'budget-approved',
    actorId: 'enterpriseai',
    day: 31,
    requestId: REQUEST.id,
    amount: REQUEST.amount,
    capitalBudgetTrace: CAPITAL_BUDGET_TRACE,
  },
  {
    kind: 'obligations-settled',
    actorId: 'enterpriseai',
    day: 1,
    amount: 100_000,
    operatingCashTrace: OPERATING_CASH_TRACE,
  },
  {
    kind: 'program-commitment-accepted',
    actorId: 'enterpriseai',
    day: 1,
    programId: 'enterpriseai-research-000001',
    amount: 10,
    committedCapitalTrace: COMMITTED_CAPITAL_TRACE,
  },
  {
    kind: 'program-commitment-rejected',
    actorId: 'enterpriseai',
    day: 1,
    programId: 'enterpriseai-research-000001',
    amount: 10,
    reason: 'capital-budget-exceeded',
  },
] satisfies readonly ActorIncumbentFinanceEvent[];

const DAY = {
  state: STATE,
  events: EVENTS,
} satisfies ActorIncumbentFinanceDay;

describe('v0.7 public-incumbent action and evidence surface', () => {
  it('keeps one typed, actor-attributed event union for every authority transition', () => {
    expect(DAY.events.map(({ kind }) => kind)).toEqual([
      'budget-requested',
      'budget-approved',
      'obligations-settled',
      'program-commitment-accepted',
      'program-commitment-rejected',
    ]);
    expect(DAY.state).toBe(STATE);
  });
});

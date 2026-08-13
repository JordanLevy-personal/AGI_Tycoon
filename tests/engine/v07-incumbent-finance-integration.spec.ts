import { describe, expect, it } from 'vitest';
import { V07_RULESET_ID } from '../../src/engine/core/rules';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../../src/engine/research/programCatalog';
import {
  applyActions,
  applyRivalActions,
  runDay,
} from '../../src/engine/simulation';
import { createInitialState, currentDay } from '../../src/engine/state';
import type {
  ActorResearchTalentFinanceDay,
  GameState,
  PlayerAction,
  ResearchState,
} from '../../src/engine/types';

type BudgetRequestAction = {
  readonly type: 'requestIncumbentCapitalBudget';
  readonly amount: number;
};

interface IncumbentFinanceEvidence {
  readonly state: NonNullable<GameState['company']['incumbentFinance']>;
  readonly events: readonly {
    readonly kind:
      | 'budget-requested'
      | 'budget-approved'
      | 'obligations-settled'
      | 'program-commitment-accepted'
      | 'program-commitment-rejected';
    readonly programId?: string;
    readonly amount?: number;
    readonly operatingCashTrace?: {
      readonly before: number;
      readonly contributions: readonly { readonly amount: number }[];
      readonly after: number;
    };
    readonly committedCapitalTrace?: {
      readonly before: number;
      readonly contributions: readonly { readonly amount: number }[];
      readonly after: number;
    };
  }[];
}

const ARCHITECTURE = V07_RESEARCH_PROGRAM_DEFINITIONS.find(
  ({ id }) => id === 'architecture-recipes',
)!;

function budgetRequest(amount: number): PlayerAction {
  return { type: 'requestIncumbentCapitalBudget', amount } as unknown as PlayerAction;
}

function v07State(seed = 70_770): GameState {
  const state = createInitialState(seed, { rulesetId: V07_RULESET_ID });
  for (const rival of state.rivals) rival.decision.nextDecisionDay = 1_000_000;
  return state;
}

function incumbent(state: GameState) {
  const rival = state.rivals.find(({ id }) => id === 'enterpriseai');
  if (!rival?.company.incumbentFinance) {
    throw new Error('Missing EnterpriseAI public-incumbent finance.');
  }
  return rival;
}

function activeArchitectureResearch(actorId: string): ResearchState {
  return {
    focusNodeId: undefined,
    queue: [],
    budgetPerQuarter: 0,
    progress: {},
    unlocked: [],
    multipliers: {
      algoEfficiency: 1,
      inferenceThroughput: 1,
      dataQuality: 1,
      postTrainHeadroom: 4,
    },
    portfolio: {
      programs: [
        {
          id: `${actorId}-research-000001`,
          definitionId: ARCHITECTURE.id,
          definitionVersion: ARCHITECTURE.version,
          createdDay: 1,
          cashBudgetPerDay: ARCHITECTURE.usefulCashPerDay,
          computeBudgetPerDay: ARCHITECTURE.usefulComputePerDay,
          requestedTalentCapacity: ARCHITECTURE.talent.usefulCapacity,
          progress: 0,
          active: true,
          status: 'active',
        },
      ],
      effectFacts: [],
      nextProgramSequence: 2,
    },
  };
}

function removeMarketWork(state: GameState): void {
  state.trainingRuns = [];
  for (const model of state.models) model.status = 'deprecated';
  for (const rival of state.rivals) {
    rival.trainingRuns = [];
    for (const model of rival.models) model.status = 'deprecated';
  }
  for (const cohort of state.userMarket.cohorts) {
    cohort.users = 0;
    cohort.activeToday = 0;
    cohort.active7d = 0;
    cohort.active30d = 0;
  }
  for (const population of state.userMarket.segmentPopulations) {
    population.unallocatedUsers = population.totalUsers;
  }
}

function traceReconciles(trace: {
  readonly before: number;
  readonly contributions: readonly { readonly amount: number }[];
  readonly after: number;
}): boolean {
  return (
    trace.before +
      trace.contributions.reduce((total, row) => total + row.amount, 0) ===
    trace.after
  );
}

function incumbentEvidence(
  row: ActorResearchTalentFinanceDay | undefined,
): IncumbentFinanceEvidence | undefined {
  return (
    row as ActorResearchTalentFinanceDay & {
      incumbentFinance?: IncumbentFinanceEvidence;
    }
  )?.incumbentFinance;
}

describe('v0.7 public-incumbent central integration', () => {
  it('routes capital-budget requests only through the public-incumbent actor', () => {
    const state = v07State();
    const source = structuredClone(state);
    const action: BudgetRequestAction = {
      type: 'requestIncumbentCapitalBudget',
      amount: 10_000_000,
    };

    const startup = applyActions(state, [budgetRequest(action.amount)]);
    expect(startup.actorActions[0]).toMatchObject({
      outcome: 'rejected',
      action,
    });
    expect(startup.warnings[0]).toMatch(
      /^requestIncumbentCapitalBudget rejected:/,
    );

    const result = applyRivalActions(state, 'enterpriseai', [
      budgetRequest(action.amount),
    ]);
    expect(result.warnings).toEqual([]);
    expect(result.actorActions[0]).toMatchObject({
      actorId: 'enterpriseai',
      origin: 'rival',
      outcome: 'accepted',
      action,
    });
    expect(incumbent(result.state).company.incumbentFinance?.pendingBudgetRequest).toEqual({
      id: 'capital-budget-request-000001',
      requestedDay: 1,
      decisionDay: 31,
      amount: 10_000_000,
    });
    expect(
      incumbentEvidence(result.researchTalentFinance?.[0])?.events,
    ).toMatchObject([
      {
        kind: 'budget-requested',
        amount: 10_000_000,
      },
    ]);
    expect(state).toEqual(source);
  });

  it('books obligations and budget-limited program spend once with exact evidence', () => {
    const state = v07State(70_771);
    removeMarketWork(state);
    const rival = incumbent(state);
    const finance = rival.company.incumbentFinance!;
    rival.company.incumbentFinance = {
      ...structuredClone(finance),
      capitalBudget: {
        ...finance.capitalBudget,
        approvedAmount: 25_000,
      },
    };
    rival.company.cash = 5_000_000;
    rival.research = activeArchitectureResearch(rival.id);
    rival.company.gpus = 32;
    const cashBefore = rival.company.cash;
    const day = currentDay(state);

    const result = runDay(state, []);
    const settled = incumbent(result.state);
    const program = settled.research.portfolio?.programs[0];
    const row = result.researchTalentFinance?.find(
      ({ actorId }) => actorId === settled.id,
    );
    const evidence = incumbentEvidence(row);
    const commitment = evidence?.events.find(
      ({ kind }) => kind === 'program-commitment-accepted',
    );
    const obligations = evidence?.events.find(
      ({ kind }) => kind === 'obligations-settled',
    );

    expect(program?.progress).toBeGreaterThan(0);
    expect(row?.research?.researchCashContribution).toBe(-25_000);
    expect(settled.company.incumbentFinance).toMatchObject({
      lastSettledDay: day,
      capitalBudget: {
        approvedAmount: 25_000,
        committedAmount: 25_000,
      },
      commitments: [
        {
          programId: `${settled.id}-research-000001`,
          committedDay: day,
          amount: 25_000,
        },
      ],
    });
    expect(obligations?.operatingCashTrace?.contributions).toMatchObject([
      { amount: 250_000 },
      { amount: -45_000 },
      { amount: -30_000 },
      { amount: -25_000 },
    ]);
    expect(traceReconciles(obligations!.operatingCashTrace!)).toBe(true);
    expect(commitment).toMatchObject({
      programId: `${settled.id}-research-000001`,
      amount: 25_000,
    });
    expect(commitment?.operatingCashTrace).toBeUndefined();
    expect(traceReconciles(commitment!.committedCapitalTrace!)).toBe(true);
    const stats = result.dayStats.actorStats.find(
      ({ actorId }) => actorId === settled.id,
    );
    expect(stats?.cash).toBe(settled.company.cash);
    expect(stats?.revenueToday).toBeGreaterThanOrEqual(250_000);
    expect(stats?.costToday).toBeGreaterThanOrEqual(125_000);
    expect(cashBefore + stats!.revenueToday - stats!.costToday).toBe(
      settled.company.cash,
    );
  });

  it('applies a due budget decision without adding cash', () => {
    const requested = applyRivalActions(v07State(70_772), 'enterpriseai', [
      budgetRequest(10_000_000),
    ]).state;
    requested.dayOfQuarter = 31;
    removeMarketWork(requested);
    const before = incumbent(requested);
    const cashBefore = before.company.cash;

    const result = runDay(requested, []);
    const settled = incumbent(result.state);
    const row = result.researchTalentFinance?.find(
      ({ actorId }) => actorId === settled.id,
    );
    const approved = incumbentEvidence(row)?.events.find(
      ({ kind }) => kind === 'budget-approved',
    );

    expect(settled.company.incumbentFinance?.pendingBudgetRequest).toBeUndefined();
    expect(settled.company.incumbentFinance?.capitalBudget).toMatchObject({
      approvedAmount: 25_000_000,
      committedAmount: 0,
      approvedDay: 31,
    });
    expect(approved).toMatchObject({ kind: 'budget-approved', amount: 10_000_000 });
    const stats = result.dayStats.actorStats.find(
      ({ actorId }) => actorId === settled.id,
    );
    expect(cashBefore + stats!.revenueToday - stats!.costToday).toBe(
      settled.company.cash,
    );
  });
});

import { describe, expect, it } from 'vitest';
import {
  createSaveEnvelope,
  migrateSave,
} from '../../src/persistence/saveEnvelope';
import { perGpuDailyThroughput } from '../../src/engine/_demand';
import {
  resolveRuleset,
  V07_RULESET_ID,
} from '../../src/engine/core/rules';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../../src/engine/research/programCatalog';
import { runDay } from '../../src/engine/simulation';
import { createInitialState, currentDay } from '../../src/engine/state';
import { createCohortDemandModel } from '../../src/engine/users/CohortDemandModel';
import type {
  AggregateTalentState,
  TalentDomain,
} from '../../src/engine/talent/contracts';
import type { GameState, ResearchState } from '../../src/engine/types';

const PROGRAM_DEFINITION = V07_RESEARCH_PROGRAM_DEFINITIONS.find(
  ({ id }) => id === 'architecture-recipes',
)!;

function v07State(seed: number): GameState {
  const state = createInitialState(seed, { rulesetId: V07_RULESET_ID });
  for (const rival of state.rivals) rival.decision.nextDecisionDay = 1_000_000;
  return state;
}

function activeResearch(actorId: string, progress = 0): ResearchState {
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
          definitionId: PROGRAM_DEFINITION.id,
          definitionVersion: PROGRAM_DEFINITION.version,
          createdDay: 1,
          cashBudgetPerDay: PROGRAM_DEFINITION.usefulCashPerDay,
          computeBudgetPerDay: PROGRAM_DEFINITION.usefulComputePerDay,
          requestedTalentCapacity:
            PROGRAM_DEFINITION.talent.usefulCapacity,
          progress,
          active: true,
          status: 'active',
        },
      ],
      effectFacts: [],
      nextProgramSequence: 2,
    },
  };
}

function noMarketWork(state: GameState): void {
  for (const model of state.models) {
    model.status = 'deprecated';
    model.demandBase = 0;
    model.demandRamp = undefined;
  }
  state.trainingRuns = [];
  state.dataSources = [];
  for (const rival of state.rivals) {
    for (const model of rival.models) {
      model.status = 'deprecated';
      model.demandBase = 0;
      model.demandRamp = undefined;
    }
    rival.trainingRuns = [];
    rival.dataSources = [];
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

function salary(state: AggregateTalentState): number {
  return state.domains.reduce(
    (total, row) => total + row.headcount * row.salaryPerHeadPerDay,
    0,
  );
}

function cashContribution(
  state: GameState,
  source: string,
): number {
  return (state.accrual.contributions.cash ?? [])
    .filter((row) => row.source === source)
    .reduce((total, row) => total + row.amount, 0);
}

function setDomainHeadcount(
  talent: AggregateTalentState,
  domain: TalentDomain,
  headcount: number,
): void {
  const row = talent.domains.find((candidate) => candidate.domain === domain);
  if (!row) throw new Error(`Missing ${domain} talent`);
  row.headcount = headcount;
}

function actorCohortServingGpus(
  state: GameState,
  actorId: string,
): number {
  const rules = resolveRuleset(state);
  const actor = state.rivals.find((rival) => rival.id === actorId);
  if (!actor) throw new Error(`Missing ${actorId}`);
  const projected = createCohortDemandModel(rules.users.demand).project({
    day: currentDay(state),
    cohorts: state.userMarket.cohorts,
  });
  const cohortById = new Map(
    state.userMarket.cohorts.map((cohort) => [cohort.id, cohort] as const),
  );
  const tokensByModel = new Map<string, number>();
  for (const row of projected.rows) {
    const cohort = cohortById.get(row.cohortId);
    if (cohort?.labId !== actorId) continue;
    tokensByModel.set(
      cohort.modelId,
      (tokensByModel.get(cohort.modelId) ?? 0) + row.requestedTokens,
    );
  }
  return actor.models.reduce((total, model) => {
    const throughput = perGpuDailyThroughput(
      model,
      actor.research.multipliers.inferenceThroughput,
    );
    return throughput > 0
      ? total + (tokensByModel.get(model.id) ?? 0) / throughput
      : total;
  }, 0);
}

describe('v0.7 daily research and aggregate-talent pipeline', () => {
  it('settles player and rival from substitutable resources through one daily law', () => {
    const state = v07State(70_701);
    noMarketWork(state);
    const rival = state.rivals[0]!;
    state.company.gpus = 16;
    rival.company.gpus = 16;
    state.company.cash = 10_000_000;
    rival.company.cash = 10_000_000;
    state.research = activeResearch('player');
    rival.research = activeResearch(rival.id);
    rival.company.talent = structuredClone(state.company.talent);
    const playerTalent = state.company.talent!;
    const rivalTalent = rival.company.talent!;
    setDomainHeadcount(playerTalent, 'architectures', 10);
    setDomainHeadcount(rivalTalent, 'architectures', 10);
    const source = structuredClone(state);

    const result = runDay(state, []);
    const settledRival = result.state.rivals[0]!;
    const playerProgram = result.state.research.portfolio!.programs[0]!;
    const rivalProgram = settledRival.research.portfolio!.programs[0]!;

    expect(playerProgram.progress).toBeGreaterThan(0);
    expect(rivalProgram.progress).toBe(playerProgram.progress);
    expect(cashContribution(result.state, 'talent:salary')).toBe(
      -salary(result.state.company.talent!),
    );
    expect(result.dayStats.costBreakdown.talent).toBe(
      salary(result.state.company.talent!),
    );
    expect(
      result.dayStats.costBreakdown.opex +
        result.dayStats.costBreakdown.rent +
        result.dayStats.costBreakdown.research +
        (result.dayStats.costBreakdown.talent ?? 0) +
        result.dayStats.costBreakdown.dataLicenses,
    ).toBe(result.dayStats.costToday);
    expect(cashContribution(result.state, `research:${playerProgram.id}`)).toBe(
      -PROGRAM_DEFINITION.usefulCashPerDay,
    );
    expect(settledRival.company.cash).toBe(result.state.company.cash);
    expect(state).toEqual(source);
  });

  it('matures a due hire before allocation and applies completion effects once', () => {
    const state = v07State(70_702);
    noMarketWork(state);
    state.company.gpus = 16;
    state.research = activeResearch(
      'player',
      PROGRAM_DEFINITION.requiredWork - 1,
    );
    const talent = state.company.talent!;
    setDomainHeadcount(talent, 'architectures', 9);
    talent.pendingHires = [
      {
        id: 'aggregate-hire-000001',
        domain: 'architectures',
        headcount: 1,
        arrivesDay: currentDay(state),
        recruitingCost: 250_000,
      },
    ];
    talent.nextHireSequence = 2;

    const completed = runDay(state, []);
    const program = completed.state.research.portfolio!.programs[0]!;
    expect(
      completed.state.company.talent!.domains.find(
        ({ domain }) => domain === 'architectures',
      )?.headcount,
    ).toBe(10);
    expect(completed.state.company.talent!.pendingHires).toEqual([]);
    expect(program).toMatchObject({
      progress: PROGRAM_DEFINITION.requiredWork,
      active: false,
      status: 'complete',
      completedDay: currentDay(state),
    });
    expect(completed.state.research.portfolio!.effectFacts).toHaveLength(
      PROGRAM_DEFINITION.effects.length,
    );
    expect(completed.state.research.multipliers.algoEfficiency).toBe(1.15);

    const repeated = runDay(completed.state, []);
    const restored = migrateSave(
      createSaveEnvelope(
        completed.state,
        {},
        '2026-08-12T23:00:00.000Z',
      ),
    ).state;
    const repeatedAfterReload = runDay(restored, []);
    expect(repeated.state.research.portfolio!.effectFacts).toEqual(
      completed.state.research.portfolio!.effectFacts,
    );
    expect(repeated.state.research.multipliers.algoEfficiency).toBe(1.15);
    expect(repeatedAfterReload.state.research.portfolio).toEqual(
      repeated.state.research.portfolio,
    );
    expect(repeatedAfterReload.state.research.multipliers).toEqual(
      repeated.state.research.multipliers,
    );
  });

  it('uses only compute left after exact training and serving protection', () => {
    const state = v07State(70_703);
    const model = state.models[0]!;
    const rules = resolveRuleset(state);
    state.company.gpus = 20;
    state.research = activeResearch('player');
    setDomainHeadcount(state.company.talent!, 'architectures', 10);
    state.trainingRuns = [
      {
        id: 'training-protection',
        kind: 'posttrain',
        modelId: model.id,
        reservedGpus: 4,
        autoReserve: false,
        targetGpuDays: 100,
        investedGpuDays: 0,
      },
    ];
    for (const rival of state.rivals) {
      rival.decision.nextDecisionDay = 1_000_000;
      for (const rivalModel of rival.models) rivalModel.status = 'deprecated';
    }
    const selected = state.userMarket.cohorts.find(
      (cohort) => cohort.labId === 'player' && cohort.modelId === model.id,
    )!;
    const requestedGpus = 8;
    const tokensPerActiveUser =
      requestedGpus *
      perGpuDailyThroughput(
        model,
        state.research.multipliers.inferenceThroughput,
      ) *
      rules.users.demand.tokensPerEngineUnit;
    for (const cohort of state.userMarket.cohorts) {
      const isSelected = cohort.id === selected.id;
      cohort.activeToday = isSelected ? 1 : 0;
      cohort.active7d = isSelected ? 1 : 0;
      cohort.active30d = isSelected ? 1 : 0;
      cohort.usage = {
        medianTokensPerActiveUser: isSelected ? tokensPerActiveUser : 0,
        tailShape: 0,
        maximumTokensPerUser: isSelected ? tokensPerActiveUser : 0,
      };
      cohort.activityBuckets = [{ day: 0, users: isSelected ? 1 : 0 }];
    }

    const result = runDay(state, []);
    const program = result.state.research.portfolio!.programs[0]!;
    expect(result.dayStats.degradation).toBe(0);
    expect(result.state.trainingRuns[0]?.investedGpuDays).toBe(4);
    expect(program.progress).toBeGreaterThan(0);
    expect(program.progress).toBeLessThan(
      rules.research.fundedPrograms.settlement.baseDailyWork,
    );
  });

  it('protects a rival\'s post-allocation serving book before research', () => {
    const state = v07State(30);
    const rival = state.rivals.find(({ id }) => id === 'cheapmind')!;
    const openingServingGpus = actorCohortServingGpus(state, rival.id);
    rival.trainingRuns = [];
    rival.research = activeResearch(rival.id);
    setDomainHeadcount(rival.company.talent!, 'architectures', 10);
    rival.company.cash = 10_000_000;
    rival.company.gpus =
      Math.ceil(openingServingGpus) + PROGRAM_DEFINITION.usefulComputePerDay;
    rival.company.rentedGpus = 0;
    rival.company.rentals = {};

    const result = runDay(state, []);
    const settled = result.state.rivals.find(({ id }) => id === rival.id)!;

    expect(settled.lastDayStats?.gpusRequested).toBeGreaterThan(
      Math.ceil(openingServingGpus),
    );
    expect(settled.lastDayStats?.degradation).toBe(0);
    expect(settled.research.portfolio!.programs[0]!.progress).toBeGreaterThan(
      0,
    );
  });

  it('closes v0.7 research and talent as named recurring quarter costs', () => {
    const state = v07State(70_704);
    noMarketWork(state);
    state.dayOfQuarter = 90;
    state.company.gpus = 16;
    state.research = activeResearch('player');
    setDomainHeadcount(state.company.talent!, 'architectures', 10);

    const result = runDay(state, []);
    const finance = result.state.lastClosedFinance!;
    expect(finance.research).toBe(PROGRAM_DEFINITION.usefulCashPerDay);
    expect(finance.talent).toBe(salary(result.state.company.talent!));
    expect(finance.recurringCostsTotal).toBe(
      finance.opex +
        finance.research +
        (finance.talent ?? 0) +
        finance.rent +
        finance.dataLicenses,
    );
  });
});

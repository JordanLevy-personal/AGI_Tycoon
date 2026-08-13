import { describe, expect, it } from 'vitest';
import { resolveRuleset, V07_RULESET_ID } from '../../../src/engine/core/rules';
import { settleActorResearchTalentDay } from '../../../src/engine/research/ActorResearchTalentDay';
import type {
  ResearchPortfolioState,
  ResearchProgram,
} from '../../../src/engine/research/contracts';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../../../src/engine/research/programCatalog';
import type { AggregateTalentState } from '../../../src/engine/talent/contracts';

const RULES = resolveRuleset(V07_RULESET_ID, 'challenger');
const DEFINITION = V07_RESEARCH_PROGRAM_DEFINITIONS.find(
  ({ id }) => id === 'architecture-recipes',
)!;
const FIXTURE_ARCHITECTURE_HEADCOUNT_BEFORE_HIRE = 5;

function program(
  actorId: string,
  overrides: Partial<ResearchProgram> = {},
): ResearchProgram {
  return {
    id: `${actorId}-research-000001`,
    definitionId: DEFINITION.id,
    definitionVersion: DEFINITION.version,
    createdDay: 1,
    cashBudgetPerDay: DEFINITION.usefulCashPerDay,
    computeBudgetPerDay: DEFINITION.usefulComputePerDay,
    requestedTalentCapacity: DEFINITION.talent.usefulCapacity,
    progress: 0,
    active: true,
    status: 'active',
    ...overrides,
  };
}

function portfolio(
  actorId: string,
  overrides: Partial<ResearchProgram> = {},
): ResearchPortfolioState {
  return {
    programs: [program(actorId, overrides)],
    effectFacts: [],
    nextProgramSequence: 2,
  };
}

function talent(): AggregateTalentState {
  return {
    providerId: 'aggregate-v1',
    domains: RULES.talent.openingDomains.map((row) => ({
      ...row,
      headcount:
        row.domain === 'architectures'
          ? FIXTURE_ARCHITECTURE_HEADCOUNT_BEFORE_HIRE
          : row.headcount,
    })),
    pendingHires: [
      {
        id: 'aggregate-hire-000001',
        domain: 'architectures',
        headcount: 1,
        arrivesDay: 10,
        recruitingCost: RULES.talent.hiring.recruitingCostPerHead,
      },
    ],
    nextHireSequence: 2,
  };
}

function settle(
  actorId: string,
  overrides: {
    portfolio?: ResearchPortfolioState;
    talent?: AggregateTalentState;
    availableCash?: number;
    maximumResearchCash?: number;
    availableResearchGpus?: number;
  } = {},
) {
  return settleActorResearchTalentDay({
    actorId,
    day: 10,
    availableCash: overrides.availableCash ?? 1_000_000,
    ...(overrides.maximumResearchCash !== undefined
      ? { maximumResearchCash: overrides.maximumResearchCash }
      : {}),
    availableResearchGpus: overrides.availableResearchGpus ?? 16,
    portfolio: overrides.portfolio ?? portfolio(actorId),
    talent: overrides.talent ?? talent(),
    definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
    rules: {
      research: RULES.research.fundedPrograms.settlement,
      hiring: RULES.talent.hiring,
    },
  });
}

function expectDeepFrozen(value: unknown): void {
  if (typeof value !== 'object' || value === null) return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value)) expectDeepFrozen(child);
}

describe('ActorResearchTalentDay', () => {
  it('settles hires, salary, compute, talent, cash, and progress in one pure result', () => {
    const sourcePortfolio = portfolio('player');
    const sourceTalent = talent();
    const beforePortfolio = structuredClone(sourcePortfolio);
    const beforeTalent = structuredClone(sourceTalent);
    const result = settleActorResearchTalentDay({
      actorId: 'player',
      day: 10,
      availableCash: 1_000_000,
      availableResearchGpus: 16,
      portfolio: sourcePortfolio,
      talent: sourceTalent,
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      rules: {
        research: RULES.research.fundedPrograms.settlement,
        hiring: RULES.talent.hiring,
      },
    });

    expect(
      result.talent.domains.find(({ domain }) => domain === 'architectures')
        ?.headcount,
    ).toBe(6);
    expect(result.talent.pendingHires).toEqual([]);
    expect(result.salaryCashContribution).toBeLessThan(0);
    expect(result.computeAllocation.assignedCompute).toBe(16);
    expect(result.talentAllocation.assignments).toHaveLength(1);
    expect(result.researchCashContribution).toBe(
      -DEFINITION.usefulCashPerDay,
    );
    expect(result.researchDay.settlements[0]!.dailyWork).toBeGreaterThan(0);
    expect(result.portfolio.programs[0]!.progress).toBe(
      result.researchDay.settlements[0]!.dailyWork,
    );
    expect(sourcePortfolio).toEqual(beforePortfolio);
    expect(sourceTalent).toEqual(beforeTalent);
    expectDeepFrozen(result);
  });

  it('caps program cash separately from the actor cash that pays salaries', () => {
    const result = settleActorResearchTalentDay({
      actorId: 'enterpriseai',
      day: 10,
      availableCash: 1_000_000,
      maximumResearchCash: 25_000,
      availableResearchGpus: 16,
      portfolio: portfolio('enterpriseai'),
      talent: talent(),
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      rules: {
        research: RULES.research.fundedPrograms.settlement,
        hiring: RULES.talent.hiring,
      },
    });

    expect(result.researchDay.cashTrace.before).toBe(25_000);
    expect(result.researchCashContribution).toBe(-25_000);
    expect(result.salaryCashContribution).toBeLessThan(0);
  });

  it('protects planned cash below exact minimum compute and restores it at the boundary', () => {
    const configuredCash = DEFINITION.usefulCashPerDay;
    const belowMinimum = settle('player', {
      availableResearchGpus: DEFINITION.minimumComputePerDay - 1,
    });
    const protectedRow = belowMinimum.researchDay.settlements[0]!;

    expect(protectedRow.cash).toMatchObject({
      requested: configuredCash,
      available: 0,
      consumed: 0,
      allocationReason: 'compute-below-minimum',
    });
    expect(belowMinimum.researchCashContribution).toBe(0);
    expect(protectedRow.limiting).toEqual(['compute']);
    expect(belowMinimum.portfolio.programs[0]).toMatchObject({
      cashBudgetPerDay: configuredCash,
      progress: 0,
      status: 'compute-limited',
    });

    const exactMinimum = settle('player', {
      availableResearchGpus: DEFINITION.minimumComputePerDay,
    });
    const fundedRow = exactMinimum.researchDay.settlements[0]!;
    expect(fundedRow.compute.available).toBe(DEFINITION.minimumComputePerDay);
    expect(fundedRow.cash).toMatchObject({
      requested: configuredCash,
      available: configuredCash,
      consumed: configuredCash,
    });
    expect(fundedRow.cash.allocationReason).toBeUndefined();
    expect(fundedRow.dailyWork).toBeGreaterThan(0);
  });

  it('reallocates an actor cash cap away from compute-blocked programs', () => {
    const validDefinition = V07_RESEARCH_PROGRAM_DEFINITIONS.find(
      ({ id }) => id === 'alignment-control',
    )!;
    const blocked = program('player', {
      cashBudgetPerDay: DEFINITION.minimumCashPerDay,
      computeBudgetPerDay: 0,
    });
    const valid: ResearchProgram = {
      ...program('player'),
      id: 'player-research-000002',
      definitionId: validDefinition.id,
      definitionVersion: validDefinition.version,
      cashBudgetPerDay: validDefinition.minimumCashPerDay,
      computeBudgetPerDay: validDefinition.minimumComputePerDay,
      requestedTalentCapacity: validDefinition.talent.minimumCapacity,
    };

    const result = settle('player', {
      portfolio: {
        programs: [blocked, valid],
        effectFacts: [],
        nextProgramSequence: 3,
      },
      maximumResearchCash: validDefinition.minimumCashPerDay,
      availableResearchGpus: validDefinition.minimumComputePerDay,
    });
    const rows = new Map(
      result.researchDay.settlements.map((row) => [row.programId, row]),
    );

    expect(rows.get(blocked.id)?.cash).toMatchObject({
      requested: DEFINITION.minimumCashPerDay,
      available: 0,
      consumed: 0,
      allocationReason: 'compute-below-minimum',
    });
    expect(rows.get(valid.id)?.cash).toMatchObject({
      requested: validDefinition.minimumCashPerDay,
      available: validDefinition.minimumCashPerDay,
      consumed: validDefinition.minimumCashPerDay,
    });
    expect(rows.get(valid.id)?.dailyWork).toBeGreaterThan(0);
    expect(result.researchCashContribution).toBe(
      -validDefinition.minimumCashPerDay,
    );
  });

  it('is actor-substitutable and leaves a paused program resource-inert', () => {
    const player = settle('player');
    const rival = settle('frontiermax');
    expect(rival.computeAllocation.assignedCompute).toBe(
      player.computeAllocation.assignedCompute,
    );
    expect(rival.talentAllocation.assignments[0]!.assignedCapacity).toBe(
      player.talentAllocation.assignments[0]!.assignedCapacity,
    );
    expect(rival.researchDay.settlements[0]!.dailyWork).toBe(
      player.researchDay.settlements[0]!.dailyWork,
    );
    expect(rival.researchCashContribution).toBe(
      player.researchCashContribution,
    );

    const paused = settle('player', {
      portfolio: portfolio('player', { active: false, status: 'planned' }),
    });
    expect(paused.computeAllocation.assignments).toEqual([]);
    expect(paused.talentAllocation.assignments).toEqual([]);
    expect(paused.researchCashContribution).toBe(0);
    expect(paused.researchDay.settlements[0]).toMatchObject({
      status: 'planned',
      dailyWork: 0,
    });
  });

  it('clamps completion and emits effects once across repeated settlement', () => {
    const first = settle('player', {
      portfolio: portfolio('player', {
        // Fixture architecture supply plus the due hire delivers 0.63 work.
        // Put the program inside that exact remaining-work boundary.
        progress: DEFINITION.requiredWork - 0.5,
      }),
    });
    expect(first.portfolio.programs[0]).toMatchObject({
      progress: DEFINITION.requiredWork,
      status: 'complete',
      active: false,
      completedDay: 10,
    });
    expect(first.researchDay.emittedEffectFacts).toHaveLength(
      DEFINITION.effects.length,
    );

    const second = settle('player', {
      portfolio: first.portfolio,
      talent: first.talent,
    });
    expect(second.researchDay.emittedEffectFacts).toEqual([]);
    expect(second.portfolio.effectFacts).toEqual(first.portfolio.effectFacts);
  });
});

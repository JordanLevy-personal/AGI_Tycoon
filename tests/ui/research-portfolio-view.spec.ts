import { describe, expect, it } from 'vitest';
import { resolveRuleset, V07_RULESET_ID } from '../../src/engine/core/rules';
import { settleActorResearchTalentDay } from '../../src/engine/research/ActorResearchTalentDay';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../../src/engine/research/programCatalog';
import type { ResearchPortfolioState } from '../../src/engine/research/contracts';
import type { AggregateTalentState } from '../../src/engine/talent/contracts';
import { buildResearchPortfolioView } from '../../src/ui/researchPortfolioView';

const RULES = resolveRuleset(V07_RULESET_ID, 'challenger');
const DEFINITION = V07_RESEARCH_PROGRAM_DEFINITIONS.find(
  ({ id }) => id === 'alignment-control',
)!;

describe('v0.7 research portfolio pure view', () => {
  it('uses durable state before the first settlement without inventing daily evidence', () => {
    const portfolio: ResearchPortfolioState = {
      programs: [
        {
          id: 'player-research-000001',
          definitionId: DEFINITION.id,
          definitionVersion: DEFINITION.version,
          createdDay: 1,
          cashBudgetPerDay: 60_000,
          computeBudgetPerDay: 6,
          requestedTalentCapacity: 5,
          progress: 12,
          active: false,
          status: 'planned',
        },
      ],
      effectFacts: [],
      nextProgramSequence: 2,
    };
    const talent: AggregateTalentState = {
      providerId: 'aggregate-v1',
      domains: RULES.talent.openingDomains.map((domain) => ({ ...domain })),
      pendingHires: [
        {
          id: 'aggregate-hire-000001',
          domain: 'alignment',
          headcount: 2,
          arrivesDay: 12,
          recruitingCost: 500_000,
        },
      ],
      nextHireSequence: 2,
    };

    const view = buildResearchPortfolioView({
      actorId: 'player',
      day: 1,
      hiringDay: 1,
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      portfolio,
      talent,
      limits: RULES.research.fundedPrograms.limits,
      hiringRules: RULES.talent.hiring,
      requestedHireHeadcounts: { alignment: 3 },
    });

    expect(view.hasSettlement).toBe(false);
    expect(view.programs).toEqual([
      expect.objectContaining({
        programId: 'player-research-000001',
        status: 'planned',
        progress: { completed: 12, required: 120 },
        cash: { configuredPerDay: 60_000 },
        compute: { configuredPerDay: 6 },
        talent: { requestedCapacity: 5, usefulCapacity: 8 },
        bottlenecks: undefined,
      }),
    ]);
    expect(view.talent.domains[0]).toEqual(
      expect.objectContaining({
        availableCapacity: undefined,
        requestedCapacity: undefined,
        assignedCapacity: undefined,
        idleCapacity: undefined,
        overcommittedCapacity: undefined,
        hire: {
          requestedHeadcount: 3,
          recruitingCost: 750_000,
          recruitingDelayDays: 30,
          arrivesDay: 31,
          addedSalaryPerDay: 3_300,
          action: { enabled: true },
        },
      }),
    );
    expect(view.talent.pendingHires).toEqual([
      {
        id: 'aggregate-hire-000001',
        domain: 'alignment',
        headcount: 2,
        arrivesDay: 12,
        recruitingCost: 500_000,
      },
    ]);
  });

  it('maps canonical program and talent settlement facts without recreating resource law', () => {
    const portfolio: ResearchPortfolioState = {
      programs: [
        {
          id: 'player-research-000001',
          definitionId: DEFINITION.id,
          definitionVersion: DEFINITION.version,
          createdDay: 1,
          cashBudgetPerDay: DEFINITION.usefulCashPerDay,
          computeBudgetPerDay: DEFINITION.usefulComputePerDay,
          requestedTalentCapacity: DEFINITION.talent.usefulCapacity,
          progress: 10,
          active: true,
          status: 'active',
        },
      ],
      effectFacts: [],
      nextProgramSequence: 2,
    };
    const talent: AggregateTalentState = {
      providerId: 'aggregate-v1',
      domains: RULES.talent.openingDomains.map((domain) => ({
        ...domain,
        headcount: domain.domain === 'alignment' ? 2 : 0,
        capacityPerHead: 1,
        quality: 1,
        salaryPerHeadPerDay: domain.domain === 'alignment' ? 1_000 : 0,
      })),
      pendingHires: [
        {
          id: 'aggregate-hire-000001',
          domain: 'alignment',
          headcount: 3,
          arrivesDay: 50,
          recruitingCost: 750_000,
        },
      ],
      nextHireSequence: 2,
    };
    const settlement = settleActorResearchTalentDay({
      actorId: 'player',
      day: 42,
      // Salary leaves exactly the minimum cash, tying all three resources.
      availableCash: DEFINITION.minimumCashPerDay + 2_000,
      availableResearchGpus: DEFINITION.minimumComputePerDay,
      portfolio,
      talent,
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      rules: {
        research: RULES.research.fundedPrograms.settlement,
        hiring: RULES.talent.hiring,
      },
    });
    const currentTalent: AggregateTalentState = {
      ...structuredClone(settlement.talent),
      pendingHires: [
        ...settlement.talent.pendingHires,
        {
          id: 'aggregate-hire-000002',
          domain: 'systems',
          headcount: 1,
          arrivesDay: 55,
          recruitingCost: 250_000,
        },
      ],
      nextHireSequence: 3,
    };

    const view = buildResearchPortfolioView({
      day: 42,
      hiringDay: 43,
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      settlement,
      portfolio: settlement.portfolio,
      talent: currentTalent,
      limits: RULES.research.fundedPrograms.limits,
      hiringRules: RULES.talent.hiring,
    });

    expect(view.hasSettlement).toBe(true);
    expect(view.programs).toEqual([
      expect.objectContaining({
        programId: 'player-research-000001',
        definitionId: 'alignment-control',
        name: 'Alignment Control Science',
        prerequisiteDefinitionIds: [],
        status: 'funding-limited',
        progress: {
          completed: settlement.portfolio.programs[0]!.progress,
          required: 120,
        },
        cash: {
          configuredPerDay: 80_000,
          usefulPerDay: 80_000,
          allocatedToday: 20_000,
          consumedToday: 20_000,
        },
        compute: { configuredPerDay: 8, usefulPerDay: 8, assignedToday: 2 },
        talent: {
          requestedCapacity: 8,
          assignedCapacity: 2,
          usefulCapacity: 8,
        },
        bottlenecks: ['funding', 'compute', 'talent'],
        completionEffects: DEFINITION.effects,
      }),
    ]);
    expect(view.talent).toEqual(
      expect.objectContaining({
        salaryPerDay: 2_000,
        domains: expect.arrayContaining([
          expect.objectContaining({
            domain: 'alignment',
            headcount: 2,
            availableCapacity: 2,
            assignedCapacity: 2,
            idleCapacity: 0,
            overcommittedCapacity: 6,
          }),
        ]),
        pendingHires: [
          {
            id: 'aggregate-hire-000001',
            domain: 'alignment',
            headcount: 3,
            arrivesDay: 50,
            recruitingCost: 750_000,
          },
          {
            id: 'aggregate-hire-000002',
            domain: 'systems',
            headcount: 1,
            arrivesDay: 55,
            recruitingCost: 250_000,
          },
        ],
      }),
    );

    const protectedSettlement = settleActorResearchTalentDay({
      actorId: 'player',
      day: 42,
      availableCash: 1_000_000,
      availableResearchGpus: DEFINITION.minimumComputePerDay - 1,
      portfolio,
      talent,
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      rules: {
        research: RULES.research.fundedPrograms.settlement,
        hiring: RULES.talent.hiring,
      },
    });
    const protectedView = buildResearchPortfolioView({
      day: 42,
      hiringDay: 43,
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      settlement: protectedSettlement,
      limits: RULES.research.fundedPrograms.limits,
      hiringRules: RULES.talent.hiring,
    });
    expect(protectedView.programs[0]?.cash).toEqual({
      configuredPerDay: DEFINITION.usefulCashPerDay,
      usefulPerDay: DEFINITION.usefulCashPerDay,
      allocatedToday: 0,
      consumedToday: 0,
      allocationReason: 'compute-below-minimum',
    });
  });

  it('derives prerequisite, portfolio-cap, active-cap, and existing-status actions', () => {
    const talent: AggregateTalentState = {
      providerId: 'aggregate-v1',
      domains: RULES.talent.openingDomains.map((domain) => ({ ...domain })),
      pendingHires: [],
      nextHireSequence: 1,
    };
    const empty: ResearchPortfolioState = {
      programs: [],
      effectFacts: [],
      nextProgramSequence: 1,
    };
    const prerequisiteView = buildResearchPortfolioView({
      actorId: 'player',
      day: 1,
      hiringDay: 1,
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      portfolio: empty,
      talent,
      limits: RULES.research.fundedPrograms.limits,
      hiringRules: RULES.talent.hiring,
    });

    expect(
      prerequisiteView.opportunities.find(
        ({ definitionId }) => definitionId === 'automation-research',
      ),
    ).toMatchObject({
      status: 'not-started',
      prerequisites: [
        {
          definitionId: 'architecture-recipes',
          name: 'Architecture Scaling Recipes',
          complete: false,
        },
      ],
      action: {
        kind: 'start',
        enabled: false,
        reason: 'Complete prerequisites: Architecture Scaling Recipes.',
      },
    });

    const alignment = V07_RESEARCH_PROGRAM_DEFINITIONS.find(
      ({ id }) => id === 'alignment-control',
    )!;
    const oneProgram: ResearchPortfolioState = {
      programs: [
        {
          id: 'player-research-000001',
          definitionId: alignment.id,
          definitionVersion: alignment.version,
          createdDay: 1,
          cashBudgetPerDay: 0,
          computeBudgetPerDay: 0,
          requestedTalentCapacity: 0,
          progress: 0,
          active: false,
          status: 'planned',
        },
      ],
      effectFacts: [],
      nextProgramSequence: 2,
    };
    const portfolioCapView = buildResearchPortfolioView({
      actorId: 'player',
      day: 1,
      hiringDay: 1,
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      portfolio: oneProgram,
      talent,
      limits: {
        ...RULES.research.fundedPrograms.limits,
        maximumPrograms: 1,
        maximumActivePrograms: 1,
      },
      hiringRules: RULES.talent.hiring,
    });

    expect(
      portfolioCapView.opportunities.find(
        ({ definitionId }) => definitionId === 'architecture-recipes',
      )?.action,
    ).toEqual({
      kind: 'start',
      enabled: false,
      reason: 'The research portfolio is at its 1-program limit.',
    });

    const activeDefinitions = V07_RESEARCH_PROGRAM_DEFINITIONS.filter(
      ({ id }) => id !== alignment.id,
    ).slice(0, RULES.research.fundedPrograms.limits.maximumActivePrograms);
    const activeCapPortfolio: ResearchPortfolioState = {
      programs: [
        ...activeDefinitions.map((definition, index) => ({
          id: `player-research-${String(index + 1).padStart(6, '0')}`,
          definitionId: definition.id,
          definitionVersion: definition.version,
          createdDay: 1,
          cashBudgetPerDay: 0,
          computeBudgetPerDay: 0,
          requestedTalentCapacity: 0,
          progress: 0,
          active: true,
          status: 'active' as const,
        })),
        {
          id: 'player-research-000005',
          definitionId: alignment.id,
          definitionVersion: alignment.version,
          createdDay: 1,
          cashBudgetPerDay: 0,
          computeBudgetPerDay: 0,
          requestedTalentCapacity: 0,
          progress: 0,
          active: false,
          status: 'planned' as const,
        },
      ],
      effectFacts: [],
      nextProgramSequence: 6,
    };
    const activeCapView = buildResearchPortfolioView({
      actorId: 'player',
      day: 1,
      hiringDay: 1,
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      portfolio: activeCapPortfolio,
      talent,
      limits: RULES.research.fundedPrograms.limits,
      hiringRules: RULES.talent.hiring,
    });

    expect(
      activeCapView.opportunities.find(
        ({ definitionId }) => definitionId === alignment.id,
      ),
    ).toMatchObject({
      status: 'planned',
      action: {
        kind: 'resume',
        enabled: false,
        reason:
          'All 4 active program slots are in use. Pause one program before starting or resuming another.',
      },
    });
    expect(
      activeCapView.opportunities.find(
        ({ definitionId }) => definitionId === activeDefinitions[0]!.id,
      )?.action,
    ).toEqual({ kind: 'pause', enabled: true });
  });

  it('disables a hire preview from canonical durable pending-state limits', () => {
    const talent: AggregateTalentState = {
      providerId: 'aggregate-v1',
      domains: RULES.talent.openingDomains.map((domain) => ({ ...domain })),
      pendingHires: Array.from(
        { length: RULES.talent.hiring.maximumPendingHires },
        (_, index) => ({
          id: `aggregate-hire-${String(index + 1).padStart(6, '0')}`,
          domain: 'automation' as const,
          headcount: 1,
          arrivesDay: 31 + index,
          recruitingCost: RULES.talent.hiring.recruitingCostPerHead,
        }),
      ),
      nextHireSequence: RULES.talent.hiring.maximumPendingHires + 1,
    };
    const view = buildResearchPortfolioView({
      actorId: 'player',
      day: 7,
      hiringDay: 7,
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      portfolio: { programs: [], effectFacts: [], nextProgramSequence: 1 },
      talent,
      limits: RULES.research.fundedPrograms.limits,
      hiringRules: RULES.talent.hiring,
      requestedHireHeadcounts: { alignment: 1 },
    });

    expect(
      view.talent.domains.find(({ domain }) => domain === 'alignment')?.hire,
    ).toEqual({
      requestedHeadcount: 1,
      action: {
        enabled: false,
        reason: 'Cannot start aggregate hire: pending hire limit reached.',
      },
    });
  });
});

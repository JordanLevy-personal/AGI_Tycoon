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
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      portfolio,
      talent,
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
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      settlement,
      portfolio: settlement.portfolio,
      talent: currentTalent,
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
  });
});

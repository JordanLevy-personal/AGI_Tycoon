import { describe, expect, it } from 'vitest';
import type {
  CompanyCapitalState,
  FundingRoundOffer,
} from '../../src/engine/company/contracts';
import {
  FounderControlOfferSelector,
  ImmediateRunwayOfferSelector,
  nextStartupFundingStage,
  planV07ResearchTalentFinance,
  type ActorResearchTalentFinanceDoctrine,
  type ActorResearchTalentFinanceObservation,
} from '../../src/engine/strategy/ActorResearchTalentFinancePolicy';
import type { ResearchProgramDefinition } from '../../src/engine/research/contracts';
import type { AggregateTalentState } from '../../src/engine/talent/contracts';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../../src/engine/research/programCatalog';
import { V07_RESOURCE_POLICY_PROFILES } from '../../src/engine/strategy/V07ResourceDoctrines';

const HORIZON_RULES = {
  baseDailyWork: 1,
  minimumTalentQualityFactor: 0.5,
  maximumTalentQualityFactor: 1.5,
  maximumPrograms: 8,
  maximumEffectFacts: 32,
  maximumProgramSequence: 1_000_000,
} as const;

const DEFINITIONS: readonly ResearchProgramDefinition[] = [
  {
    id: 'architecture-recipes',
    version: 1,
    name: 'Architecture Recipes',
    domain: 'architectures',
    prerequisiteDefinitionIds: [],
    requiredWork: 100,
    minimumCashPerDay: 10,
    usefulCashPerDay: 40,
    minimumComputePerDay: 1,
    usefulComputePerDay: 4,
    talent: { domain: 'architectures', minimumCapacity: 1, usefulCapacity: 4 },
    effects: [],
  },
  {
    id: 'automation-research',
    version: 1,
    name: 'Research Automation',
    domain: 'automation',
    prerequisiteDefinitionIds: ['architecture-recipes'],
    requiredWork: 100,
    minimumCashPerDay: 20,
    usefulCashPerDay: 80,
    minimumComputePerDay: 2,
    usefulComputePerDay: 8,
    talent: { domain: 'automation', minimumCapacity: 2, usefulCapacity: 6 },
    effects: [],
  },
];

const DOCTRINE: ActorResearchTalentFinanceDoctrine = {
  id: 'test-doctrine',
  programs: [
    {
      definitionId: 'automation-research',
      cashBudgetPerDay: 80,
      computeBudgetPerDay: 8,
      requestedTalentCapacity: 6,
    },
    {
      definitionId: 'architecture-recipes',
      cashBudgetPerDay: 40,
      computeBudgetPerDay: 4,
      requestedTalentCapacity: 4,
    },
  ],
  funding: {
    earliestQuarterByStage: {
      founder: 1,
      'series-a': 3,
      'series-b': 7,
    },
  },
};

function talent(): AggregateTalentState {
  return {
    providerId: 'aggregate-v1',
    domains: [
      {
        domain: 'architectures',
        headcount: 3,
        quality: 1,
        capacityPerHead: 1,
        salaryPerHeadPerDay: 1,
      },
      {
        domain: 'automation',
        headcount: 4,
        quality: 1,
        capacityPerHead: 1,
        salaryPerHeadPerDay: 1,
      },
    ],
    pendingHires: [],
    nextHireSequence: 1,
  };
}

function capital(
  overrides: Partial<CompanyCapitalState> = {},
): CompanyCapitalState {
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
    ...overrides,
  };
}

function offer(
  id: string,
  overrides: Partial<FundingRoundOffer> = {},
): FundingRoundOffer {
  return {
    id,
    roundId: 'funding-round-0001',
    investorId: `${id}-investor`,
    stage: 'series-a',
    preMoneyValuation: 20_000_000,
    pricePerShare: 2,
    preferredClassId: `${id}-preferred`,
    antiDilution: 'broad-based-weighted-average',
    liquidationPreference: { multiple: 1, participation: 'non-participating' },
    governance: {
      founderSeats: 1,
      investorSeats: 1,
      independentSeats: 0,
      protectedDecisions: [],
    },
    tranches: [
      {
        id: `${id}-close`,
        investment: 4_000_000,
        condition: { kind: 'on-close' },
      },
    ],
    expiresDay: 30,
    ...overrides,
  };
}

function observation(
  overrides: Partial<ActorResearchTalentFinanceObservation> = {},
): ActorResearchTalentFinanceObservation {
  return {
    actorId: 'player',
    day: 1,
    quarter: 1,
    cash: 25_000_000,
    portfolio: { programs: [], effectFacts: [], nextProgramSequence: 1 },
    talent: talent(),
    capital: capital(),
    definitions: DEFINITIONS,
    programHorizon: {
      finalDay: 1_080,
      settlementRules: HORIZON_RULES,
    },
    limits: {
      maximumPrograms: 8,
      maximumActivePrograms: 4,
      maximumHeadcountPerDomain: 100,
    },
    ...overrides,
  };
}

function completedProgram(
  definitionId: string,
  completedDay: number,
) {
  const definition = V07_RESEARCH_PROGRAM_DEFINITIONS.find(
    (candidate) => candidate.id === definitionId,
  );
  if (!definition) throw new Error(`Missing ${definitionId}.`);
  return {
    id: `player-${definitionId}`,
    definitionId,
    definitionVersion: definition.version,
    createdDay: 1,
    cashBudgetPerDay: definition.minimumCashPerDay,
    computeBudgetPerDay: definition.minimumComputePerDay,
    requestedTalentCapacity: definition.talent.minimumCapacity,
    progress: definition.requiredWork,
    active: false,
    status: 'complete' as const,
    completedDay,
  };
}

function horizonTalent(): AggregateTalentState {
  return {
    providerId: 'aggregate-v1',
    domains: [
      'alignment',
      'architectures',
      'automation',
      'data',
      'efficiency',
      'systems',
    ].map((domain) => ({
      domain: domain as AggregateTalentState['domains'][number]['domain'],
      headcount: 0,
      quality: domain === 'architectures' ? 1.05 : 1,
      capacityPerHead: 1,
      salaryPerHeadPerDay: 1,
    })),
    pendingHires: [],
    nextHireSequence: 1,
  };
}

function acceptedRoundAt(
  publishedDay: number,
): CompanyCapitalState['rounds'][number] {
  return {
    id: 'funding-round-0002',
    stage: 'series-b',
    openedDay: publishedDay - 1,
    closesDay: publishedDay + 30,
    offers: [],
    status: 'accepted',
    publication: {
      publishedDay,
      snapshot: {
        stage: 'series-a',
        revenueRunRate: 0,
        grossMargin: 0,
        growth: 0,
        wau: 0,
        mau: 0,
        retention: 0,
        researchAssetValue: 0,
        frontierPosition: 0,
        risk: 0,
        cash: 0,
        recurringBurn: 0,
      },
      valuation: {
        before: 0,
        low: 0,
        base: 0,
        high: 0,
        contributions: [],
      },
    },
  };
}

const FUNDING_ONLY_DOCTRINE: ActorResearchTalentFinanceDoctrine = {
  ...DOCTRINE,
  programs: [],
  funding: {
    earliestQuarterByStage: {
      founder: 1,
      'series-a': 4,
      'series-b': 8,
    },
  },
};

describe('v0.7 actor-neutral research, talent, and finance policy', () => {
  it('accepts finite negative cash as a valid distressed-company observation', () => {
    expect(
      planV07ResearchTalentFinance(
        observation({ cash: -1, capital: capital({ stage: 'growth' }) }),
        DOCTRINE,
        new FounderControlOfferSelector(),
      ),
    ).toEqual([]);
    expect(
      planV07ResearchTalentFinance(
        observation({ cash: -1 }),
        DOCTRINE,
        new FounderControlOfferSelector(),
      ),
    ).toEqual([{ type: 'startFundingRound', stage: 'series-a' }]);
  });

  it('uses one shared stage law and starts the next eligible round once', () => {
    expect(nextStartupFundingStage('founder')).toBe('series-a');
    expect(nextStartupFundingStage('series-a')).toBe('series-b');
    expect(nextStartupFundingStage('series-b')).toBe('growth');
    expect(nextStartupFundingStage('growth')).toBeUndefined();

    const player = planV07ResearchTalentFinance(
      observation(),
      DOCTRINE,
      new FounderControlOfferSelector(),
    );
    const rival = planV07ResearchTalentFinance(
      observation({ actorId: 'frontiermax' }),
      DOCTRINE,
      new FounderControlOfferSelector(),
    );
    expect(player).toContainEqual({ type: 'startFundingRound', stage: 'series-a' });
    expect(rival).toEqual(player);
    expect(
      planV07ResearchTalentFinance(
        observation({
          capital: capital({
            activeRoundId: 'funding-round-0001',
            rounds: [
              {
                id: 'funding-round-0001',
                stage: 'series-a',
                openedDay: 1,
                closesDay: 31,
                offers: [],
                status: 'preparing',
              },
            ],
          }),
        }),
        { ...DOCTRINE, programs: [] },
        new FounderControlOfferSelector(),
      ),
    ).toEqual([]);
  });

  it('selects one real open offer deterministically and ignores input order', () => {
    const control = offer('control', {
      preMoneyValuation: 24_000_000,
      governance: {
        founderSeats: 1,
        investorSeats: 0,
        independentSeats: 1,
        protectedDecisions: [],
      },
    });
    const protective = offer('protective', {
      governance: {
        founderSeats: 1,
        investorSeats: 1,
        independentSeats: 1,
        protectedDecisions: ['sale'],
      },
      tranches: [
        {
          id: 'protective-close',
          investment: 7_000_000,
          condition: { kind: 'on-close' },
        },
      ],
    });
    const openCapital = (offers: readonly FundingRoundOffer[]) =>
      capital({
        activeRoundId: 'funding-round-0001',
        rounds: [
          {
            id: 'funding-round-0001',
            stage: 'series-a',
            openedDay: 1,
            closesDay: 31,
            offers,
            status: 'open',
          },
        ],
      });

    for (const offers of [
      [protective, control],
      [control, protective],
    ] as const) {
      expect(
        planV07ResearchTalentFinance(
          observation({ capital: openCapital(offers) }),
          DOCTRINE,
          new FounderControlOfferSelector(),
        ),
      ).toEqual([{ type: 'acceptFunding', offerId: 'control' }]);
      expect(
        planV07ResearchTalentFinance(
          observation({ capital: openCapital(offers) }),
          DOCTRINE,
          new ImmediateRunwayOfferSelector(),
        ),
      ).toEqual([{ type: 'acceptFunding', offerId: 'protective' }]);
    }
  });

  it('starts the first eligible absent program and never bypasses prerequisites', () => {
    const source = observation();
    const snapshot = structuredClone(source);
    const actions = planV07ResearchTalentFinance(
      source,
      { ...DOCTRINE, funding: { earliestQuarterByStage: {} } },
      new FounderControlOfferSelector(),
    );
    expect(actions).toContainEqual({
      type: 'startResearchProgram',
      definitionId: 'architecture-recipes',
      cashBudgetPerDay: 40,
      computeBudgetPerDay: 4,
      requestedTalentCapacity: 4,
    });
    expect(
      actions.some(
        (action) =>
          action.type === 'startResearchProgram' &&
          action.definitionId === 'automation-research',
      ),
    ).toBe(false);
    expect(source).toEqual(snapshot);
    expect(Object.isFrozen(actions)).toBe(true);
  });

  it('skips current doctrine starts that cannot finish by D1080 and preserves prerequisite starts that can', () => {
    const cases = [
      {
        id: 'frontier-automation-D837',
        day: 837,
        profile: V07_RESOURCE_POLICY_PROFILES.frontier,
        completed: [completedProgram('architecture-recipes', 836)],
        expectedDefinitionId: 'automation-research',
        starts: false,
      },
      {
        id: 'cheap-efficiency-D666',
        day: 666,
        profile: V07_RESOURCE_POLICY_PROFILES.cheap,
        completed: [completedProgram('architecture-recipes', 665)],
        expectedDefinitionId: 'efficiency-inference',
        starts: false,
      },
      {
        id: 'open-architecture-D631',
        day: 631,
        profile: V07_RESOURCE_POLICY_PROFILES.open,
        completed: [completedProgram('data-synthetic-curricula', 630)],
        expectedDefinitionId: 'architecture-recipes',
        starts: true,
      },
      {
        id: 'open-automation-D1012',
        day: 1_012,
        profile: V07_RESOURCE_POLICY_PROFILES.open,
        completed: [
          completedProgram('data-synthetic-curricula', 630),
          completedProgram('architecture-recipes', 1_011),
        ],
        expectedDefinitionId: 'automation-research',
        starts: false,
      },
      {
        id: 'enterprise-alignment-D1',
        day: 1,
        profile: V07_RESOURCE_POLICY_PROFILES.enterprise,
        completed: [],
        expectedDefinitionId: 'alignment-control',
        starts: true,
      },
      {
        id: 'enterprise-architecture-D481',
        day: 481,
        profile: V07_RESOURCE_POLICY_PROFILES.enterprise,
        completed: [completedProgram('alignment-control', 480)],
        expectedDefinitionId: 'architecture-recipes',
        starts: true,
      },
      {
        id: 'enterprise-efficiency-D862',
        day: 862,
        profile: V07_RESOURCE_POLICY_PROFILES.enterprise,
        completed: [
          completedProgram('alignment-control', 480),
          completedProgram('architecture-recipes', 861),
        ],
        expectedDefinitionId: 'efficiency-inference',
        starts: false,
      },
    ] as const;

    for (const source of cases) {
      const actions = planV07ResearchTalentFinance(
        observation({
          day: source.day,
          quarter: Math.ceil(source.day / 90),
          capital: capital({ stage: 'growth' }),
          portfolio: {
            programs: [...source.completed],
            effectFacts: [],
            nextProgramSequence: source.completed.length + 1,
          },
          talent: horizonTalent(),
          definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
        }),
        source.profile.doctrine,
        new FounderControlOfferSelector(),
      );
      const started = actions.some(
        (action) =>
          action.type === 'startResearchProgram' &&
          action.definitionId === source.expectedDefinitionId,
      );

      expect(started, source.id).toBe(source.starts);
    }
  });

  it('uses a completed automation effect when it projects a new program', () => {
    const architecture = completedProgram('architecture-recipes', 100);
    const automation = completedProgram('automation-research', 200);
    const definition: ResearchProgramDefinition = {
      id: 'post-automation-program',
      version: 1,
      name: 'Post-automation program',
      domain: 'automation',
      prerequisiteDefinitionIds: ['automation-research'],
      requiredWork: 6,
      minimumCashPerDay: 1,
      usefulCashPerDay: 1,
      minimumComputePerDay: 1,
      usefulComputePerDay: 1,
      talent: { domain: 'automation', minimumCapacity: 1, usefulCapacity: 1 },
      effects: [],
    };
    const doctrine: ActorResearchTalentFinanceDoctrine = {
      id: 'post-automation',
      programs: [
        {
          definitionId: definition.id,
          cashBudgetPerDay: 1,
          computeBudgetPerDay: 1,
          requestedTalentCapacity: 1,
        },
      ],
      funding: { earliestQuarterByStage: {} },
    };
    const source = observation({
      day: 1_076,
      quarter: 12,
      capital: capital({ stage: 'growth' }),
      portfolio: {
        programs: [architecture, automation],
        effectFacts: [
          {
            sourceProgramId: automation.id,
            completedDay: automation.completedDay,
            effect: {
              id: 'automation.research-efficiency',
              operation: 'multiply',
              value: 1.2,
            },
          },
        ],
        nextProgramSequence: 3,
      },
      talent: horizonTalent(),
      definitions: [...V07_RESEARCH_PROGRAM_DEFINITIONS, definition],
    });

    expect(
      planV07ResearchTalentFinance(
        source,
        doctrine,
        new FounderControlOfferSelector(),
      ),
    ).toContainEqual({
      type: 'startResearchProgram',
      definitionId: definition.id,
      cashBudgetPerDay: 0,
      computeBudgetPerDay: 1,
      requestedTalentCapacity: 1,
    });
  });

  it('keeps correcting, activating, and hiring for an existing late program', () => {
    const late = {
      id: 'player-program-0001',
      definitionId: 'architecture-recipes',
      definitionVersion: 1,
      createdDay: 1_080,
      cashBudgetPerDay: 0,
      computeBudgetPerDay: 1,
      requestedTalentCapacity: 1,
      progress: 0,
      active: false,
      status: 'planned' as const,
    };
    const sourceTalent = talent();
    sourceTalent.domains[0] = {
      ...sourceTalent.domains[0]!,
      headcount: 0,
      capacityPerHead: 1,
    };

    expect(
      planV07ResearchTalentFinance(
        observation({
          day: 1_080,
          quarter: 12,
          capital: capital({ stage: 'growth' }),
          portfolio: {
            programs: [late],
            effectFacts: [],
            nextProgramSequence: 2,
          },
          talent: sourceTalent,
        }),
        { ...DOCTRINE, funding: { earliestQuarterByStage: {} } },
        new FounderControlOfferSelector(),
      ),
    ).toEqual([
      {
        type: 'setResearchProgramBudgets',
        programId: late.id,
        cashBudgetPerDay: 0,
        computeBudgetPerDay: 4,
      },
      {
        type: 'setResearchTalentAllocation',
        programId: late.id,
        requestedTalentCapacity: 4,
      },
      { type: 'setResearchProgramActive', programId: late.id, active: true },
      { type: 'hireAggregateTalent', domain: 'architectures', headcount: 4 },
    ]);
  });

  it('starts a talent-blocked program at zero cash and hires only its exact capacity shortfall', () => {
    const sourceTalent = talent();
    sourceTalent.domains[0] = {
      ...sourceTalent.domains[0]!,
      headcount: 0,
      capacityPerHead: 2,
    };

    expect(
      planV07ResearchTalentFinance(
        observation({ talent: sourceTalent }),
        { ...DOCTRINE, funding: { earliestQuarterByStage: {} } },
        new FounderControlOfferSelector(),
      ),
    ).toEqual([
      {
        type: 'startResearchProgram',
        definitionId: 'architecture-recipes',
        cashBudgetPerDay: 0,
        computeBudgetPerDay: 4,
        requestedTalentCapacity: 4,
      },
      {
        type: 'hireAggregateTalent',
        domain: 'architectures',
        headcount: 2,
      },
    ]);
  });

  it('does not duplicate a sufficient pending hire or fund research before talent arrives', () => {
    const sourceTalent = talent();
    sourceTalent.domains[0] = {
      ...sourceTalent.domains[0]!,
      headcount: 0,
      capacityPerHead: 2,
    };
    sourceTalent.pendingHires.push({
      id: 'player-hire-0001',
      domain: 'architectures',
      headcount: 2,
      arrivesDay: 31,
      recruitingCost: 10,
    });

    const actions = planV07ResearchTalentFinance(
      observation({ talent: sourceTalent }),
      { ...DOCTRINE, funding: { earliestQuarterByStage: {} } },
      new FounderControlOfferSelector(),
    );

    expect(actions).toEqual([
      {
        type: 'startResearchProgram',
        definitionId: 'architecture-recipes',
        cashBudgetPerDay: 0,
        computeBudgetPerDay: 4,
        requestedTalentCapacity: 4,
      },
    ]);
  });

  it('restores the doctrine cash budget only after arrived talent can progress', () => {
    const blockedProgram = {
      id: 'player-program-0001',
      definitionId: 'architecture-recipes',
      definitionVersion: 1,
      createdDay: 1,
      cashBudgetPerDay: 0,
      computeBudgetPerDay: 4,
      requestedTalentCapacity: 4,
      progress: 0,
      active: true,
      status: 'funding-limited' as const,
    };
    const sourceTalent = talent();
    sourceTalent.domains[0] = {
      ...sourceTalent.domains[0]!,
      headcount: 2,
      capacityPerHead: 2,
    };

    expect(
      planV07ResearchTalentFinance(
        observation({
          portfolio: {
            programs: [blockedProgram],
            effectFacts: [],
            nextProgramSequence: 2,
          },
          talent: sourceTalent,
        }),
        { ...DOCTRINE, funding: { earliestQuarterByStage: {} } },
        new FounderControlOfferSelector(),
      ),
    ).toEqual([
      {
        type: 'setResearchProgramBudgets',
        programId: blockedProgram.id,
        cashBudgetPerDay: 40,
        computeBudgetPerDay: 4,
      },
    ]);
  });

  it('funds at catalog minimum talent while an identity-specific hire matures', () => {
    const sourceTalent = talent();
    sourceTalent.domains[0] = {
      ...sourceTalent.domains[0]!,
      headcount: 1,
      capacityPerHead: 1,
    };
    sourceTalent.pendingHires.push({
      id: 'player-hire-0001',
      domain: 'architectures',
      headcount: 3,
      arrivesDay: 31,
      recruitingCost: 10,
    });

    expect(
      planV07ResearchTalentFinance(
        observation({ talent: sourceTalent }),
        { ...DOCTRINE, funding: { earliestQuarterByStage: {} } },
        new FounderControlOfferSelector(),
      ),
    ).toEqual([
      {
        type: 'startResearchProgram',
        definitionId: 'architecture-recipes',
        cashBudgetPerDay: 40,
        computeBudgetPerDay: 4,
        requestedTalentCapacity: 4,
      },
    ]);
  });

  it('keeps cash at zero when configured compute or talent cannot meet the catalog minimum', () => {
    for (const blockedProgram of [
      { computeBudgetPerDay: 0, requestedTalentCapacity: 4 },
      { computeBudgetPerDay: 4, requestedTalentCapacity: 0 },
    ]) {
      const actions = planV07ResearchTalentFinance(
        observation(),
        {
          ...DOCTRINE,
          programs: [
            {
              definitionId: 'architecture-recipes',
              cashBudgetPerDay: 40,
              ...blockedProgram,
            },
          ],
          funding: { earliestQuarterByStage: {} },
        },
        new FounderControlOfferSelector(),
      );

      expect(actions[0]).toMatchObject({
        type: 'startResearchProgram',
        cashBudgetPerDay: 0,
      });
    }
  });

  it('updates only drifted program controls and respects active and durable caps', () => {
    const program = {
      id: 'player-program-0001',
      definitionId: 'architecture-recipes',
      definitionVersion: 1,
      createdDay: 1,
      cashBudgetPerDay: 20,
      computeBudgetPerDay: 4,
      requestedTalentCapacity: 2,
      progress: 1,
      active: false,
      status: 'planned' as const,
    };
    expect(
      planV07ResearchTalentFinance(
        observation({
          portfolio: {
            programs: [program],
            effectFacts: [],
            nextProgramSequence: 2,
          },
        }),
        { ...DOCTRINE, funding: { earliestQuarterByStage: {} } },
        new FounderControlOfferSelector(),
      ).filter((action) => action.type.startsWith('setResearch')),
    ).toEqual([
      {
        type: 'setResearchProgramBudgets',
        programId: program.id,
        cashBudgetPerDay: 40,
        computeBudgetPerDay: 4,
      },
      {
        type: 'setResearchTalentAllocation',
        programId: program.id,
        requestedTalentCapacity: 4,
      },
      { type: 'setResearchProgramActive', programId: program.id, active: true },
    ]);

    const activePrograms = Array.from({ length: 4 }, (_, index) => ({
      ...program,
      id: `player-program-${index + 1}`,
      definitionId: `other-${index}`,
      active: true,
      status: 'active' as const,
    }));
    expect(
      planV07ResearchTalentFinance(
        observation({
          portfolio: {
            programs: activePrograms,
            effectFacts: [],
            nextProgramSequence: 5,
          },
        }),
        { ...DOCTRINE, funding: { earliestQuarterByStage: {} } },
        new FounderControlOfferSelector(),
      ).some((action) => action.type === 'startResearchProgram'),
    ).toBe(false);
  });

  it('counts pending capacity and emits one bounded selected-program shortfall hire', () => {
    const sourceTalent = talent();
    sourceTalent.domains[0] = {
      ...sourceTalent.domains[0]!,
      headcount: 1,
      capacityPerHead: 1,
    };
    sourceTalent.pendingHires.push({
      id: 'player-hire-0001',
      domain: 'architectures',
      headcount: 2,
      arrivesDay: 31,
      recruitingCost: 10,
    });
    expect(
      planV07ResearchTalentFinance(
        observation({ talent: sourceTalent }),
        { ...DOCTRINE, funding: { earliestQuarterByStage: {} } },
        new FounderControlOfferSelector(),
      ),
    ).toContainEqual({
      type: 'hireAggregateTalent',
      domain: 'architectures',
      headcount: 1,
    });
  });

  it('does not hire an unrelated doctrine target without a selected program', () => {
    expect(
      planV07ResearchTalentFinance(
        observation(),
        { ...DOCTRINE, programs: [], funding: { earliestQuarterByStage: {} } },
        new FounderControlOfferSelector(),
      ),
    ).toEqual([]);
  });

  it('respects injected program and pending-hire limits before issuing commands', () => {
    const sourceTalent = talent();
    sourceTalent.pendingHires.push({
      id: 'player-hire-0001',
      domain: 'data',
      headcount: 1,
      arrivesDay: 31,
      recruitingCost: 10,
    });
    const limits = {
      maximumPrograms: 8,
      maximumActivePrograms: 4,
      maximumCashPerDay: 100,
      maximumComputePerDay: 10,
      maximumTalentCapacity: 10,
      maximumPendingHires: 1,
      maximumHeadcountPerDomain: 100,
    } as ActorResearchTalentFinanceObservation['limits'];

    expect(
      planV07ResearchTalentFinance(
        observation({ talent: sourceTalent, limits }),
        { ...DOCTRINE, programs: [], funding: { earliestQuarterByStage: {} } },
        new FounderControlOfferSelector(),
      ),
    ).toEqual([]);
    expect(() =>
      planV07ResearchTalentFinance(
        observation({ limits }),
        {
          ...DOCTRINE,
          programs: [
            {
              definitionId: 'architecture-recipes',
              cashBudgetPerDay: 101,
              computeBudgetPerDay: 4,
              requestedTalentCapacity: 4,
            },
          ],
          funding: { earliestQuarterByStage: {} },
        },
        new FounderControlOfferSelector(),
      ),
    ).toThrow(/cash budget.*maximum/i);
  });

  it('opens later rounds only when the doctrine trigger fires and stops at growth', () => {
    expect(
      planV07ResearchTalentFinance(
        observation({ quarter: 2, capital: capital({ stage: 'series-a' }) }),
        { ...DOCTRINE, programs: [] },
        new FounderControlOfferSelector(),
      ),
    ).toEqual([]);
    expect(
      planV07ResearchTalentFinance(
        observation({ quarter: 3, capital: capital({ stage: 'series-a' }) }),
        { ...DOCTRINE, programs: [] },
        new FounderControlOfferSelector(),
      ),
    ).toEqual([{ type: 'startFundingRound', stage: 'series-b' }]);
    expect(
      planV07ResearchTalentFinance(
        observation({ quarter: 12, capital: capital({ stage: 'growth' }) }),
        { ...DOCTRINE, programs: [] },
        new FounderControlOfferSelector(),
      ),
    ).toEqual([]);
  });

  it('opens growth early when the latest closed book proves current cash cannot reach the planned receipt', () => {
    const actions = planV07ResearchTalentFinance(
      observation({
        day: 361,
        quarter: 5,
        cash: 7_375_000,
        capital: capital({
          stage: 'series-b',
          rounds: [acceptedRoundAt(272)],
        }),
        lastClosedFinance: {
          quarter: 4,
          closedDay: 360,
          netBurn: 6_766_000,
        },
        daysPerQuarter: 90,
        cashReceiptLeadDays: 2,
      }),
      FUNDING_ONLY_DOCTRINE,
      new FounderControlOfferSelector(),
    );

    expect(actions).toEqual([{ type: 'startFundingRound', stage: 'growth' }]);

    expect(
      planV07ResearchTalentFinance(
        observation({
          day: 361,
          quarter: 5,
          cash: 21_000_000,
          capital: capital({
            stage: 'series-b',
            rounds: [acceptedRoundAt(272)],
          }),
          lastClosedFinance: {
            quarter: 4,
            closedDay: 360,
            netBurn: 6_766_000,
          },
          daysPerQuarter: 90,
          cashReceiptLeadDays: 2,
        }),
        FUNDING_ONLY_DOCTRINE,
        new FounderControlOfferSelector(),
      ),
    ).toEqual([]);
  });

  it('waits when early-round evidence is absent, non-causal, non-burning, or stale after an accepted round', () => {
    const causalCapital = capital({
      stage: 'series-b',
      rounds: [acceptedRoundAt(272)],
    });
    const cases: Partial<ActorResearchTalentFinanceObservation>[] = [
      {},
      {
        lastClosedFinance: {
          quarter: 3,
          closedDay: 270,
          netBurn: 6_766_000,
        },
      },
      {
        lastClosedFinance: {
          quarter: 4,
          closedDay: 361,
          netBurn: 6_766_000,
        },
      },
      {
        lastClosedFinance: {
          quarter: 4,
          closedDay: Number.NaN,
          netBurn: 6_766_000,
        },
      },
      {
        lastClosedFinance: { quarter: 4, closedDay: 360, netBurn: 0 },
      },
      {
        lastClosedFinance: {
          quarter: 4,
          closedDay: 360,
          netBurn: Number.NaN,
        },
      },
      {
        capital: capital({
          stage: 'series-b',
          rounds: [acceptedRoundAt(360)],
        }),
        lastClosedFinance: {
          quarter: 4,
          closedDay: 360,
          netBurn: 6_766_000,
        },
      },
    ];

    for (const source of cases) {
      expect(
        planV07ResearchTalentFinance(
          observation({
            day: 361,
            quarter: 5,
            cash: 7_375_000,
            capital: causalCapital,
            daysPerQuarter: 90,
            cashReceiptLeadDays: 2,
            ...source,
          }),
          FUNDING_ONLY_DOCTRINE,
          new FounderControlOfferSelector(),
        ),
      ).toEqual([]);
    }
  });
});

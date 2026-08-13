import { describe, expect, it } from 'vitest';
import { ownershipBreakdown } from '../../src/engine/company/capTable';
import type {
  CompanyCapitalState,
  IncumbentFinanceState,
} from '../../src/engine/company/contracts';
import {
  LEGACY_V06_RULESET_ID,
  resolveRuleset,
  V07_RULESET_ID,
} from '../../src/engine/core/rules';
import type { ResearchPortfolioState } from '../../src/engine/research/contracts';
import { applyActions, applyRivalActions } from '../../src/engine/simulation';
import { createInitialState, normalizeRival } from '../../src/engine/state';
import {
  TALENT_DOMAINS,
  type AggregateTalentState,
} from '../../src/engine/talent/contracts';
import type {
  Company,
  GameState,
  ResearchState,
} from '../../src/engine/types';

type V07Company = Company & {
  talent?: AggregateTalentState;
  capital?: CompanyCapitalState;
  incumbentFinance?: IncumbentFinanceState;
};

type V07ResearchState = ResearchState & {
  portfolio?: ResearchPortfolioState;
};

interface V07ActorState {
  readonly id: string;
  readonly company: V07Company;
  readonly research: V07ResearchState;
}

interface V07CommonActorResources {
  readonly portfolio: ResearchPortfolioState;
  readonly talent: AggregateTalentState;
}

interface V07StartupActorResources extends V07CommonActorResources {
  readonly capital: CompanyCapitalState;
}

const EMPTY_RESEARCH_PORTFOLIO = {
  programs: [],
  effectFacts: [],
  nextProgramSequence: 1,
} satisfies ResearchPortfolioState;

const OPENING_CAPITAL = {
  stage: 'founder',
  capTable: {
    securityClasses: [{ id: 'common', kind: 'common' }],
    holdings: [
      {
        holderId: 'founder',
        securityClassId: 'common',
        shares: 10_000_000,
      },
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
} satisfies CompanyCapitalState;

const V07_OPENING_HEADCOUNT = {
  alignment: 2,
  architectures: 3,
  automation: 0,
  data: 3,
  efficiency: 0,
  systems: 0,
} as const;

function actorStates(state: GameState): V07ActorState[] {
  const player = state as GameState & {
    company: V07Company;
    research: V07ResearchState;
  };

  return [
    {
      id: 'player',
      company: player.company,
      research: player.research,
    },
    ...state.rivals.map((rival) => ({
      id: rival.id,
      company: rival.company as V07Company,
      research: rival.research as V07ResearchState,
    })),
  ];
}

function requireCommonResources(actor: V07ActorState): V07CommonActorResources {
  if (!actor.research.portfolio) {
    throw new Error(`${actor.id} has no v0.7 research portfolio`);
  }
  if (!actor.company.talent) {
    throw new Error(`${actor.id} has no v0.7 aggregate talent state`);
  }
  return {
    portfolio: actor.research.portfolio,
    talent: actor.company.talent,
  };
}

function requireStartupResources(actor: V07ActorState): V07StartupActorResources {
  const common = requireCommonResources(actor);
  if (!actor.company.capital) {
    throw new Error(`${actor.id} has no v0.7 startup capital state`);
  }
  if (actor.company.incumbentFinance) {
    throw new Error(`${actor.id} cannot have public-incumbent finance`);
  }
  return { ...common, capital: actor.company.capital };
}

function requireIncumbentFinance(actor: V07ActorState): IncumbentFinanceState {
  requireCommonResources(actor);
  if (actor.company.capital) {
    throw new Error(`${actor.id} cannot have startup capital`);
  }
  if (!actor.company.incumbentFinance) {
    throw new Error(`${actor.id} has no public-incumbent finance state`);
  }
  return actor.company.incumbentFinance;
}

function expectDetachedResources(
  before: V07StartupActorResources,
  after: V07StartupActorResources,
): void {
  expect(after).toEqual(before);

  expect(after.portfolio).not.toBe(before.portfolio);
  expect(after.portfolio.programs).not.toBe(before.portfolio.programs);
  expect(after.portfolio.effectFacts).not.toBe(before.portfolio.effectFacts);

  expect(after.talent).not.toBe(before.talent);
  expect(after.talent.domains).not.toBe(before.talent.domains);
  expect(after.talent.pendingHires).not.toBe(before.talent.pendingHires);
  for (const [index, domain] of after.talent.domains.entries()) {
    expect(domain).not.toBe(before.talent.domains[index]);
  }

  expect(after.capital).not.toBe(before.capital);
  expect(after.capital.capTable).not.toBe(before.capital.capTable);
  expect(after.capital.capTable.securityClasses).not.toBe(
    before.capital.capTable.securityClasses,
  );
  expect(after.capital.capTable.holdings).not.toBe(
    before.capital.capTable.holdings,
  );
  expect(after.capital.governance).not.toBe(before.capital.governance);
  expect(after.capital.governance.protectedDecisions).not.toBe(
    before.capital.governance.protectedDecisions,
  );
  expect(after.capital.rounds).not.toBe(before.capital.rounds);
  expect(after.capital.acceptedAgreements).not.toBe(
    before.capital.acceptedAgreements,
  );
}

describe('v0.7 initial research, talent, and startup capital state', () => {
  it('creates detached startup finance for startups and public finance for EnterpriseAI', () => {
    const rules = resolveRuleset(V07_RULESET_ID, 'challenger');
    const state = createInitialState(70_701, { rulesetId: V07_RULESET_ID });
    const actors = actorStates(state);
    const resources = actors.map((actor) => ({
      id: actor.id,
      ...requireCommonResources(actor),
    }));

    expect(resources.map(({ id }) => id)).toEqual([
      'player',
      'frontiermax',
      'cheapmind',
      'openforge',
      'enterpriseai',
    ]);
    for (const actor of resources) {
      expect(actor.portfolio).toEqual(EMPTY_RESEARCH_PORTFOLIO);
      expect(actor.talent).toEqual({
        providerId: 'aggregate-v1',
        domains: rules.talent.openingDomains,
        pendingHires: [],
        nextHireSequence: 1,
      });
      expect(actor.talent.domains.map(({ domain }) => domain)).toEqual(
        TALENT_DOMAINS,
      );
      expect(
        Object.fromEntries(
          actor.talent.domains.map(({ domain, headcount }) => [
            domain,
            headcount,
          ]),
        ),
      ).toEqual(V07_OPENING_HEADCOUNT);
      expect(
        actor.talent.domains.reduce(
          (total, { headcount, salaryPerHeadPerDay }) =>
            total + headcount * salaryPerHeadPerDay,
          0,
        ),
      ).toBe(9_700);
    }

    const startups = actors
      .filter(({ id }) => id !== 'enterpriseai')
      .map((actor) => ({ id: actor.id, ...requireStartupResources(actor) }));
    expect(startups.map(({ id }) => id)).toEqual([
      'player',
      'frontiermax',
      'cheapmind',
      'openforge',
    ]);
    for (const actor of startups) {
      expect(actor.capital).toEqual(OPENING_CAPITAL);
      expect(ownershipBreakdown(actor.capital.capTable)).toEqual({
        totalAsConvertedShares: 10_000_000,
        positions: [
          {
            holderId: 'founder',
            asConvertedShares: 10_000_000,
            ownershipFraction: 1,
          },
        ],
      });
    }

    expect(new Set(resources.map(({ portfolio }) => portfolio)).size).toBe(
      resources.length,
    );
    expect(new Set(resources.map(({ talent }) => talent)).size).toBe(
      resources.length,
    );
    expect(new Set(startups.map(({ capital }) => capital)).size).toBe(
      startups.length,
    );
    expect(new Set(resources.map(({ portfolio }) => portfolio.programs)).size).toBe(
      resources.length,
    );
    expect(new Set(resources.map(({ talent }) => talent.domains)).size).toBe(
      resources.length,
    );
    expect(new Set(startups.map(({ capital }) => capital.capTable)).size).toBe(
      startups.length,
    );
    for (const actor of resources) {
      expect(actor.talent.domains).not.toBe(rules.talent.openingDomains);
    }

    const incumbent = actors.find(({ id }) => id === 'enterpriseai');
    if (!incumbent) throw new Error('Missing EnterpriseAI.');
    expect(requireIncumbentFinance(incumbent)).toEqual({
      stage: 'public-incumbent',
      obligations: rules.finance.publicIncumbent?.openingObligations,
      approvalDecisionDelayDays: 30,
      capitalBudget: {
        approvedAmount: 15_000_000,
        committedAmount: 0,
        approvedDay: 0,
      },
      commitments: [],
      nextBudgetRequestSequence: 1,
      lastSettledDay: 0,
    });
  });

  it('does not inject v0.7 resources into an explicit v0.6 opening', () => {
    const state = createInitialState(70_702, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });

    expect(state.rulesetId).toBe('v0.6.0');
    for (const actor of actorStates(state)) {
      expect(actor.research.portfolio).toBeUndefined();
      expect(actor.company.talent).toBeUndefined();
      expect(actor.company.capital).toBeUndefined();
      expect(actor.company.incumbentFinance).toBeUndefined();
    }
  });

  it('deep-clones the new actor resources across both canonical action adapters', () => {
    const source = createInitialState(70_703, { rulesetId: V07_RULESET_ID });
    const playerBefore = requireStartupResources(actorStates(source)[0]!);
    const rivalId = source.rivals[0]!.id;
    const rivalBefore = requireStartupResources(
      actorStates(source).find(({ id }) => id === rivalId)!,
    );

    const playerResult = applyActions(source, []);
    const playerAfter = requireStartupResources(actorStates(playerResult.state)[0]!);
    expectDetachedResources(playerBefore, playerAfter);

    const rivalResult = applyRivalActions(source, rivalId, []);
    const rivalAfter = requireStartupResources(
      actorStates(rivalResult.state).find(({ id }) => id === rivalId)!,
    );
    expectDetachedResources(rivalBefore, rivalAfter);

    const unchangedPlayer = requireStartupResources(actorStates(source)[0]!);
    const unchangedRival = requireStartupResources(
      actorStates(source).find(({ id }) => id === rivalId)!,
    );
    expect(unchangedPlayer).toEqual(playerBefore);
    expect(unchangedPlayer.portfolio).toBe(playerBefore.portfolio);
    expect(unchangedPlayer.talent).toBe(playerBefore.talent);
    expect(unchangedPlayer.capital).toBe(playerBefore.capital);
    expect(unchangedRival).toEqual(rivalBefore);
    expect(unchangedRival.portfolio).toBe(rivalBefore.portfolio);
    expect(unchangedRival.talent).toBe(rivalBefore.talent);
    expect(unchangedRival.capital).toBe(rivalBefore.capital);
  });

  it('deep-clones public-incumbent finance when a rival is normalized', () => {
    const source = createInitialState(70_704, { rulesetId: V07_RULESET_ID });
    const incumbent = source.rivals.find(({ id }) => id === 'enterpriseai');
    if (!incumbent) throw new Error('Missing EnterpriseAI.');
    const before = requireIncumbentFinance({
      id: incumbent.id,
      company: incumbent.company,
      research: incumbent.research,
    });

    const normalized = normalizeRival(incumbent);
    const after = requireIncumbentFinance({
      id: normalized.id,
      company: normalized.company,
      research: normalized.research,
    });

    expect(after).toEqual(before);
    expect(after).not.toBe(before);
    expect(after.obligations).not.toBe(before.obligations);
    expect(after.commitments).not.toBe(before.commitments);
  });
});

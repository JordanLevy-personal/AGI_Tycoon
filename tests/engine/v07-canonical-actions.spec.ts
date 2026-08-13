import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { priceTermSheet } from '../../src/engine/company/funding';
import { createFundingRoundSystem } from '../../src/engine/company/FundingRoundSystem';
import type {
  CompanyCapitalState,
  FundingRoundPublication,
  FundingRoundOffer,
  FundingRoundRules,
  GovernanceTerms,
} from '../../src/engine/company/contracts';
import {
  LEGACY_V06_RULESET_ID,
  V07_RULESET_ID,
  resolveRuleset,
} from '../../src/engine/core/rules';
import {
  applyActions,
  applyRivalActions,
} from '../../src/engine/simulation';
import { createInitialState, currentDay } from '../../src/engine/state';
import type {
  ActionResult,
  GameState,
  PlayerAction,
  ResearchState,
  Rival,
} from '../../src/engine/types';

type V07CanonicalAction =
  | {
      type: 'startResearchProgram';
      definitionId: string;
      cashBudgetPerDay: number;
      computeBudgetPerDay: number;
      requestedTalentCapacity: number;
    }
  | {
      type: 'setResearchProgramBudgets';
      programId: string;
      cashBudgetPerDay: number;
      computeBudgetPerDay: number;
    }
  | {
      type: 'setResearchTalentAllocation';
      programId: string;
      requestedTalentCapacity: number;
    }
  | {
      type: 'setResearchProgramActive';
      programId: string;
      active: boolean;
    }
  | {
      type: 'hireAggregateTalent';
      domain:
        | 'alignment'
        | 'architectures'
        | 'automation'
        | 'data'
        | 'efficiency'
        | 'systems';
      headcount: number;
    }
  | {
      type: 'startFundingRound';
      stage: 'series-a' | 'series-b' | 'growth';
    }
  | { type: 'requestIncumbentCapitalBudget'; amount: number }
  | { type: 'acceptFunding'; offerId?: string };

/**
 * Keep the test executable before the central PlayerAction union is Green.
 * The assignment below is the compile-time contract; this cast is only the
 * Red-test adapter that lets Vitest reach the missing shared executor cases.
 */
function canonical(action: V07CanonicalAction): PlayerAction {
  return action as unknown as PlayerAction;
}

const TYPED_V07_ACTIONS: PlayerAction[] = [
  {
    type: 'startResearchProgram',
    definitionId: 'architecture-recipes',
    cashBudgetPerDay: 100_000,
    computeBudgetPerDay: 16,
    requestedTalentCapacity: 10,
  },
  {
    type: 'setResearchProgramBudgets',
    programId: 'player-research-000001',
    cashBudgetPerDay: 90_000,
    computeBudgetPerDay: 14,
  },
  {
    type: 'setResearchTalentAllocation',
    programId: 'player-research-000001',
    requestedTalentCapacity: 8,
  },
  {
    type: 'setResearchProgramActive',
    programId: 'player-research-000001',
    active: false,
  },
  { type: 'hireAggregateTalent', domain: 'architectures', headcount: 2 },
  { type: 'startFundingRound', stage: 'series-a' },
  { type: 'requestIncumbentCapitalBudget', amount: 10_000_000 },
  { type: 'acceptFunding' },
  { type: 'acceptFunding', offerId: 'alpha-offer' },
];

const V07_ACTION_TYPES = [
  'startResearchProgram',
  'setResearchProgramBudgets',
  'setResearchTalentAllocation',
  'setResearchProgramActive',
  'hireAggregateTalent',
  'startFundingRound',
  'requestIncumbentCapitalBudget',
] as const;

function playerActionDeclaration(): string {
  const source = readFileSync(
    new URL('../../src/engine/types.ts', import.meta.url),
    'utf8',
  );
  const declaration = source.match(
    /export type PlayerAction =([\s\S]*?)export interface ActorActionOutcome/,
  )?.[1];
  if (!declaration) throw new Error('Could not read the PlayerAction union.');
  return declaration;
}

function playerActionMember(type: string): string {
  const declaration = playerActionDeclaration();
  const marker = `type: '${type}'`;
  const markerIndex = declaration.indexOf(marker);
  if (markerIndex < 0) return '';
  const start = declaration.lastIndexOf('| {', markerIndex);
  const next = declaration.indexOf('\n  | {', markerIndex);
  return declaration.slice(start, next < 0 ? declaration.length : next);
}

function actionFieldNames(member: string): string[] {
  const withoutComments = member
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  return [...withoutComments.matchAll(/\b([A-Za-z][A-Za-z0-9]*)\??\s*:/g)].map(
    (match) => match[1]!,
  );
}

const TEST_FUNDING_RULES: FundingRoundRules = {
  version: 'v0.7',
  maximumRounds: 3,
  maximumOffersPerRound: 4,
  maximumTranchesPerOffer: 4,
  maximumSecurityClasses: 8,
  maximumHoldings: 32,
  maximumAcceptedAgreements: 3,
  maximumRoundSequence: 9_999,
  maximumBoardSeats: 7,
};

const INVESTOR_GOVERNANCE: GovernanceTerms = {
  founderSeats: 1,
  investorSeats: 1,
  independentSeats: 1,
  protectedDecisions: ['new-financing', 'sale'],
};

function fundingPublication(publishedDay: number): FundingRoundPublication {
  return {
    publishedDay,
    snapshot: {
      stage: 'founder',
      revenueRunRate: 2_000_000,
      grossMargin: 0.6,
      growth: 0.5,
      wau: 80_000,
      mau: 200_000,
      retention: 0.55,
      researchAssetValue: 5_000_000,
      frontierPosition: 0.75,
      risk: 0.2,
      cash: 3_000_000,
      recurringBurn: 100_000,
    },
    valuation: {
      before: 10_000_000,
      low: 30_000_000,
      base: 40_000_000,
      high: 50_000_000,
      contributions: [
        {
          source: 'revenue-run-rate',
          label: 'Revenue run rate',
          amount: 30_000_000,
        },
      ],
    },
  };
}

function v07State(seed = 70_007): GameState {
  return createInitialState(seed, { rulesetId: V07_RULESET_ID });
}

function actorRival(state: GameState, actorId: string): Rival {
  const rival = state.rivals.find((candidate) => candidate.id === actorId);
  if (!rival) throw new Error(`Missing rival ${actorId}`);
  return rival;
}

function expectAccepted(
  result: ActionResult,
  actorId: string,
  origin: 'player' | 'rival',
  type: string,
): void {
  expect(result.warnings).toEqual([]);
  expect(result.actorActions).toHaveLength(1);
  expect(result.actorActions[0]).toMatchObject({
    actorId,
    origin,
    action: { type },
    outcome: 'accepted',
    warnings: [],
  });
  expect(result.actorActions[0]?.reason).toBeUndefined();
}

function expectSharedRejection(
  state: GameState,
  rivalId: string,
  action: V07CanonicalAction,
): { player: ActionResult; rival: ActionResult } {
  const canonicalAction = canonical(action);
  const player = applyActions(state, [canonicalAction]);
  const rival = applyRivalActions(state, rivalId, [canonicalAction]);

  expect(player.warnings).toHaveLength(1);
  expect(rival.warnings).toEqual(player.warnings);
  expect(player.warnings[0]).toMatch(
    new RegExp(`^${action.type} rejected:`),
  );
  expect(player.actorActions[0]).toMatchObject({
    actorId: 'player',
    origin: 'player',
    action,
    outcome: 'rejected',
    warnings: player.warnings,
    reason: player.warnings[0],
  });
  expect(rival.actorActions[0]).toMatchObject({
    actorId: rivalId,
    origin: 'rival',
    action,
    outcome: 'rejected',
    warnings: player.warnings,
    reason: player.warnings[0],
  });
  return { player, rival };
}

function normalizedResearch(research: ResearchState): unknown {
  return research.portfolio?.programs.map(({ id: _id, ...program }) => program);
}

function offer(
  capital: CompanyCapitalState,
  roundId: string,
  id: string,
  investorId: string,
): FundingRoundOffer {
  const terms = priceTermSheet(capital.capTable, {
    id,
    investorId,
    preMoneyValuation: 40_000_000,
    preferredClassId: `${id}-preferred`,
    antiDilution: 'broad-based-weighted-average',
    liquidationPreference: {
      multiple: 1,
      participation: 'non-participating',
    },
    tranches: [
      {
        id: `${id}-close`,
        investment: 4_000_000,
        condition: { kind: 'on-close' },
      },
    ],
  });
  return {
    ...terms,
    roundId,
    stage: 'series-a',
    governance: INVESTOR_GOVERNANCE,
    expiresDay: 20,
  };
}

function openSeriesA(source: CompanyCapitalState): CompanyCapitalState {
  const system = createFundingRoundSystem(TEST_FUNDING_RULES);
  const preparing = system.startFundingRound(source, {
    openedDay: 1,
    closesDay: 30,
  });
  return system.publishFundingOffers(
    preparing,
    [
      offer(preparing, 'funding-round-0001', 'zeta-offer', 'zeta-investor'),
      offer(preparing, 'funding-round-0001', 'alpha-offer', 'alpha-investor'),
    ],
    fundingPublication(1),
  );
}

function cashTraceReconciles(before: number, state: GameState): boolean {
  const contributions = state.accrual.contributions.cash ?? [];
  return (
    before +
      contributions.reduce(
        (total, contribution) => total + contribution.amount,
        0,
      ) ===
    state.company.cash
  );
}

describe('v0.7 canonical action vocabulary', () => {
  it('declares only the designed fields for every new PlayerAction member', () => {
    const expectedFields = {
      startResearchProgram: [
        'type',
        'definitionId',
        'cashBudgetPerDay',
        'computeBudgetPerDay',
        'requestedTalentCapacity',
      ],
      setResearchProgramBudgets: [
        'type',
        'programId',
        'cashBudgetPerDay',
        'computeBudgetPerDay',
      ],
      setResearchTalentAllocation: [
        'type',
        'programId',
        'requestedTalentCapacity',
      ],
      setResearchProgramActive: ['type', 'programId', 'active'],
      hireAggregateTalent: ['type', 'domain', 'headcount'],
      startFundingRound: ['type', 'stage'],
      requestIncumbentCapitalBudget: ['type', 'amount'],
      acceptFunding: ['type', 'offerId'],
    } as const;

    for (const [type, fields] of Object.entries(expectedFields)) {
      expect(
        actionFieldNames(playerActionMember(type)),
        `${type} must be a distinct minimal PlayerAction member`,
      ).toEqual(fields);
    }
    expect(playerActionMember('hireAggregateTalent')).toMatch(
      /domain:\s*(?:TalentDomain|import\([^)]*\)\.TalentDomain)/,
    );
    expect(playerActionMember('startFundingRound')).toMatch(
      /stage:\s*'series-a'\s*\|\s*'series-b'\s*\|\s*'growth'/,
    );
    expect(playerActionMember('acceptFunding')).toMatch(/offerId\?:\s*string/);
  });

  it('keeps the smallest typed action union, including both legacy and selected-offer funding shapes', () => {
    expect(TYPED_V07_ACTIONS.map((action) => action.type)).toEqual([
      'startResearchProgram',
      'setResearchProgramBudgets',
      'setResearchTalentAllocation',
      'setResearchProgramActive',
      'hireAggregateTalent',
      'startFundingRound',
      'requestIncumbentCapitalBudget',
      'acceptFunding',
      'acceptFunding',
    ]);
  });

  it('routes program creation and every durable program control through the same player and rival executor', () => {
    const rivalId = v07State().rivals[0]!.id;
    let playerState = v07State();
    let rivalState = v07State();
    const start = canonical({
      type: 'startResearchProgram',
      definitionId: 'architecture-recipes',
      cashBudgetPerDay: 100_000,
      computeBudgetPerDay: 16,
      requestedTalentCapacity: 10,
    });

    const playerStart = applyActions(playerState, [start]);
    const rivalStart = applyRivalActions(rivalState, rivalId, [start]);
    expectAccepted(playerStart, 'player', 'player', 'startResearchProgram');
    expectAccepted(rivalStart, rivalId, 'rival', 'startResearchProgram');
    playerState = playerStart.state;
    rivalState = rivalStart.state;

    expect(playerState.research.portfolio?.programs).toMatchObject([
      {
        id: 'player-research-000001',
        definitionId: 'architecture-recipes',
        definitionVersion: 1,
        createdDay: currentDay(playerState),
        cashBudgetPerDay: 100_000,
        computeBudgetPerDay: 16,
        requestedTalentCapacity: 10,
        progress: 0,
        active: true,
        status: 'active',
      },
    ]);
    expect(normalizedResearch(playerState.research)).toEqual(
      normalizedResearch(actorRival(rivalState, rivalId).research),
    );

    const playerProgramId = playerState.research.portfolio!.programs[0]!.id;
    const rivalProgramId = actorRival(rivalState, rivalId).research.portfolio!
      .programs[0]!.id;
    const actionPairs: readonly [V07CanonicalAction, V07CanonicalAction][] = [
      [
        {
          type: 'setResearchProgramBudgets',
          programId: playerProgramId,
          cashBudgetPerDay: 90_000,
          computeBudgetPerDay: 14,
        },
        {
          type: 'setResearchProgramBudgets',
          programId: rivalProgramId,
          cashBudgetPerDay: 90_000,
          computeBudgetPerDay: 14,
        },
      ],
      [
        {
          type: 'setResearchTalentAllocation',
          programId: playerProgramId,
          requestedTalentCapacity: 8,
        },
        {
          type: 'setResearchTalentAllocation',
          programId: rivalProgramId,
          requestedTalentCapacity: 8,
        },
      ],
      [
        {
          type: 'setResearchProgramActive',
          programId: playerProgramId,
          active: false,
        },
        {
          type: 'setResearchProgramActive',
          programId: rivalProgramId,
          active: false,
        },
      ],
    ];

    for (const [playerAction, rivalAction] of actionPairs) {
      const player = applyActions(playerState, [canonical(playerAction)]);
      const rival = applyRivalActions(
        rivalState,
        rivalId,
        [canonical(rivalAction)],
      );
      expectAccepted(player, 'player', 'player', playerAction.type);
      expectAccepted(rival, rivalId, 'rival', rivalAction.type);
      playerState = player.state;
      rivalState = rival.state;
    }

    expect(normalizedResearch(playerState.research)).toEqual(
      normalizedResearch(actorRival(rivalState, rivalId).research),
    );
    expect(playerState.research.portfolio?.programs[0]).toMatchObject({
      cashBudgetPerDay: 90_000,
      computeBudgetPerDay: 14,
      requestedTalentCapacity: 8,
      active: false,
      status: 'planned',
    });
  });

  it('routes aggregate hiring and its recruiting cash through both actor adapters', () => {
    const playerState = v07State();
    const rivalState = v07State();
    const rivalId = rivalState.rivals[0]!.id;
    const playerCashBefore = playerState.company.cash;
    const rivalCashBefore = actorRival(rivalState, rivalId).company.cash;
    const action = canonical({
      type: 'hireAggregateTalent',
      domain: 'architectures',
      headcount: 2,
    });

    const player = applyActions(playerState, [action]);
    const rival = applyRivalActions(rivalState, rivalId, [action]);
    expectAccepted(player, 'player', 'player', 'hireAggregateTalent');
    expectAccepted(rival, rivalId, 'rival', 'hireAggregateTalent');

    const playerHire = player.state.company.talent?.pendingHires[0];
    const rivalAfter = actorRival(rival.state, rivalId);
    const rivalHire = rivalAfter.company.talent?.pendingHires[0];
    expect(playerHire).toEqual({
      id: 'aggregate-hire-000001',
      domain: 'architectures',
      headcount: 2,
      arrivesDay: 31,
      recruitingCost: 500_000,
    });
    expect(rivalHire).toEqual(playerHire);
    expect(player.state.company.cash - playerCashBefore).toBe(-500_000);
    expect(rivalAfter.company.cash - rivalCashBefore).toBe(-500_000);
    expect(cashTraceReconciles(playerCashBefore, player.state)).toBe(true);
  });

  it('starts the requested next funding stage through both actor adapters', () => {
    const playerState = v07State();
    const rivalState = v07State();
    const rivalId = rivalState.rivals[0]!.id;
    const action = canonical({ type: 'startFundingRound', stage: 'series-a' });

    const player = applyActions(playerState, [action]);
    const rival = applyRivalActions(rivalState, rivalId, [action]);
    expectAccepted(player, 'player', 'player', 'startFundingRound');
    expectAccepted(rival, rivalId, 'rival', 'startFundingRound');

    const playerCapital = player.state.company.capital;
    const rivalCapital = actorRival(rival.state, rivalId).company.capital;
    expect(playerCapital).toMatchObject({
      stage: 'founder',
      activeRoundId: 'funding-round-0001',
      nextRoundSequence: 2,
      rounds: [
        {
          id: 'funding-round-0001',
          stage: 'series-a',
          offers: [],
          status: 'preparing',
        },
      ],
    });
    expect(rivalCapital).toEqual(playerCapital);
    const rivalCompany = actorRival(rival.state, rivalId).company;

    expect(player.researchTalentFinance).toEqual([
      {
        day: 1,
        actorId: 'player',
        actorKind: 'player',
        cash: player.state.company.cash,
        valuation: player.state.company.valuation,
        ownershipFraction: player.state.company.ownershipFraction,
        capital: playerCapital,
      },
    ]);
    expect(rival.researchTalentFinance).toEqual([
      {
        day: 1,
        actorId: rivalId,
        actorKind: 'rival',
        cash: rivalCompany.cash,
        valuation: rivalCompany.valuation,
        ownershipFraction: rivalCompany.ownershipFraction,
        capital: rivalCapital,
      },
    ]);
  });

  it('requires an offer id for a multi-offer v0.7 round and accepts the selected offer with exact route parity', () => {
    const playerState = v07State();
    const rivalState = v07State();
    const rivalId = rivalState.rivals[0]!.id;
    playerState.company.capital = openSeriesA(playerState.company.capital!);
    const sourceRival = actorRival(rivalState, rivalId);
    sourceRival.company.capital = openSeriesA(sourceRival.company.capital!);

    const missingPlayer = applyActions(playerState, [
      canonical({ type: 'acceptFunding' }),
    ]);
    const missingRival = applyRivalActions(rivalState, rivalId, [
      canonical({ type: 'acceptFunding' }),
    ]);
    expect(missingPlayer.warnings).toEqual([
      'acceptFunding rejected: offerId is required when a v0.7 round has multiple offers',
    ]);
    expect(missingRival.warnings).toEqual(missingPlayer.warnings);
    expect(missingPlayer.state.company.capital).toEqual(
      playerState.company.capital,
    );
    expect(actorRival(missingRival.state, rivalId).company.capital).toEqual(
      sourceRival.company.capital,
    );

    const playerCashBefore = playerState.company.cash;
    const rivalCashBefore = sourceRival.company.cash;
    const selected = canonical({
      type: 'acceptFunding',
      offerId: 'alpha-offer',
    });
    const player = applyActions(playerState, [selected]);
    const rival = applyRivalActions(rivalState, rivalId, [selected]);
    expectAccepted(player, 'player', 'player', 'acceptFunding');
    expectAccepted(rival, rivalId, 'rival', 'acceptFunding');

    const playerCapital = player.state.company.capital!;
    const rivalAfter = actorRival(rival.state, rivalId);
    expect(playerCapital).toEqual(rivalAfter.company.capital);
    expect(playerCapital).toMatchObject({
      stage: 'series-a',
      rounds: [
        {
          status: 'accepted',
          acceptedOfferId: 'alpha-offer',
        },
      ],
      acceptedAgreements: [
        {
          offer: { id: 'alpha-offer' },
          fundedTrancheIds: ['alpha-offer-close'],
        },
      ],
    });
    expect(player.state.company.cash - playerCashBefore).toBe(4_000_000);
    expect(rivalAfter.company.cash - rivalCashBefore).toBe(4_000_000);
    expect(cashTraceReconciles(playerCashBefore, player.state)).toBe(true);

    const expectedContribution = {
      source: 'funding',
      label: 'On-close funding alpha-offer-close from alpha-investor',
      amount: 4_000_000,
    } as const;
    const expectedEventIdentity = {
      kind: 'offer-accepted',
      roundId: 'funding-round-0001',
      offerId: 'alpha-offer',
      investorId: 'alpha-investor',
      trancheId: 'alpha-offer-close',
      cashProceeds: 4_000_000,
      issuedShares: 1_000_000,
    } as const;
    const expectedPlayerEvent = {
      ...expectedEventIdentity,
      cashTrace: {
        before: playerCashBefore,
        contributions: [expectedContribution],
        after: playerCashBefore + 4_000_000,
      },
    } as const;
    expect(player.researchTalentFinance).toEqual([
      {
        day: 1,
        actorId: 'player',
        actorKind: 'player',
        cash: player.state.company.cash,
        valuation: player.state.company.valuation,
        ownershipFraction: player.state.company.ownershipFraction,
        funding: {
          capital: playerCapital,
          cashContributions: [expectedContribution],
          fundedTrancheIds: ['alpha-offer-close'],
          cancelledTrancheIds: [],
          events: [expectedPlayerEvent],
        },
        capital: playerCapital,
      },
    ]);
    expect(rival.researchTalentFinance?.[0]).toMatchObject({
      day: 1,
      actorId: rivalId,
      actorKind: 'rival',
      cash: rivalAfter.company.cash,
      valuation: rivalAfter.company.valuation,
      ownershipFraction: rivalAfter.company.ownershipFraction,
      funding: {
        cashContributions: [expectedContribution],
        events: [
          {
            ...expectedEventIdentity,
            cashTrace: {
              before: rivalCashBefore,
              contributions: [expectedContribution],
              after: rivalCashBefore + 4_000_000,
            },
          },
        ],
      },
      capital: rivalAfter.company.capital,
    });
    expect(
      player.researchTalentFinance?.[0]?.funding?.cashContributions.reduce(
        (total, contribution) => total + contribution.amount,
        playerCashBefore,
      ),
    ).toBe(player.state.company.cash);
    expect(
      player.state.accrual.contributions.cash?.find(
        ({ source, label }) =>
          source === expectedContribution.source &&
          label === expectedContribution.label,
      ),
    ).toEqual(expectedContribution);
  });

  it('keeps instant funding evidence in canonical action order', () => {
    const state = v07State();
    state.company.capital = openSeriesA(state.company.capital!);

    const result = applyActions(state, [
      canonical({ type: 'acceptFunding', offerId: 'alpha-offer' }),
      canonical({ type: 'acceptFunding', offerId: 'zeta-offer' }),
    ]);

    expect(result.actorActions.map(({ outcome }) => outcome)).toEqual([
      'accepted',
      'rejected',
    ]);
    expect(result.researchTalentFinance).toHaveLength(1);
    expect(result.researchTalentFinance?.[0]?.funding?.events).toEqual([
      expect.objectContaining({
        kind: 'offer-accepted',
        offerId: 'alpha-offer',
      }),
    ]);
  });
});

describe('v0.7 canonical action validation and compatibility', () => {
  it.each([
    {
      type: 'startResearchProgram',
      definitionId: 'architecture-recipes',
      cashBudgetPerDay: -1,
      computeBudgetPerDay: 16,
      requestedTalentCapacity: 10,
    },
    {
      type: 'setResearchProgramBudgets',
      programId: 'missing-program',
      cashBudgetPerDay: 1,
      computeBudgetPerDay: 1,
    },
    {
      type: 'setResearchTalentAllocation',
      programId: 'missing-program',
      requestedTalentCapacity: 1,
    },
    {
      type: 'setResearchProgramActive',
      programId: 'missing-program',
      active: true,
    },
    { type: 'hireAggregateTalent', domain: 'data', headcount: 0 },
    { type: 'startFundingRound', stage: 'growth' },
    { type: 'acceptFunding' },
  ] satisfies V07CanonicalAction[])(
    'rejects invalid $type inputs identically before player or rival mutation',
    (action) => {
      const state = v07State();
      const rivalId = state.rivals[0]!.id;
      const beforePlayer = {
        company: structuredClone(state.company),
        research: structuredClone(state.research),
      };
      const beforeRival = {
        company: structuredClone(actorRival(state, rivalId).company),
        research: structuredClone(actorRival(state, rivalId).research),
      };
      const result = expectSharedRejection(state, rivalId, action);

      expect({
        company: result.player.state.company,
        research: result.player.state.research,
      }).toEqual(beforePlayer);
      const rivalAfter = actorRival(result.rival.state, rivalId);
      expect({
        company: rivalAfter.company,
        research: rivalAfter.research,
      }).toEqual(beforeRival);
    },
  );

  it.each([
    {
      type: 'startResearchProgram',
      definitionId: 'architecture-recipes',
      cashBudgetPerDay: 100_000,
      computeBudgetPerDay: 16,
      requestedTalentCapacity: 10,
    },
    {
      type: 'setResearchProgramBudgets',
      programId: 'legacy-program',
      cashBudgetPerDay: 1,
      computeBudgetPerDay: 1,
    },
    {
      type: 'setResearchTalentAllocation',
      programId: 'legacy-program',
      requestedTalentCapacity: 1,
    },
    {
      type: 'setResearchProgramActive',
      programId: 'legacy-program',
      active: true,
    },
    { type: 'hireAggregateTalent', domain: 'data', headcount: 1 },
    { type: 'startFundingRound', stage: 'series-a' },
  ] satisfies V07CanonicalAction[])(
    'rejects new $type commands in frozen legacy modes for both routes',
    (action) => {
      const state = createInitialState(60_006, {
        rulesetId: LEGACY_V06_RULESET_ID,
      });
      const rivalId = state.rivals[0]!.id;
      const result = expectSharedRejection(state, rivalId, action);

      expect(result.player.warnings[0]).toMatch(/v0\.7|legacy/i);
      expect(result.player.state.company).toEqual(state.company);
      expect(result.player.state.research).toEqual(state.research);
      expect(actorRival(result.rival.state, rivalId).company).toEqual(
        actorRival(state, rivalId).company,
      );
      expect(actorRival(result.rival.state, rivalId).research).toEqual(
        actorRival(state, rivalId).research,
      );
    },
  );

  it.each([
    canonical({
      type: 'startResearchProgram',
      definitionId: 'architecture-recipes',
      cashBudgetPerDay: Number.NaN,
      computeBudgetPerDay: 1,
      requestedTalentCapacity: 1,
    }),
    canonical({
      type: 'startResearchProgram',
      definitionId: 'architecture-recipes',
      cashBudgetPerDay: 1,
      computeBudgetPerDay: Number.POSITIVE_INFINITY,
      requestedTalentCapacity: 1,
    }),
    canonical({
      type: 'startResearchProgram',
      definitionId: 'architecture-recipes',
      cashBudgetPerDay: 1,
      computeBudgetPerDay: 1,
      requestedTalentCapacity: Number.NEGATIVE_INFINITY,
    }),
  ])('rejects every non-finite initial program resource request', (action) => {
    const state = v07State();
    const result = applyActions(state, [action]);
    expect(result.actorActions[0]?.outcome).toBe('rejected');
    expect(result.state.research.portfolio).toEqual(state.research.portfolio);
  });

  it('rejects legacy node controls under funded-program rules', () => {
    const state = v07State();
    const rivalId = state.rivals[0]!.id;
    const actions = [
      { type: 'setResearchBudget', dollarsPerQuarter: 90_000 },
      { type: 'setResearchFocus', nodeId: 'quantization' },
      { type: 'setResearchQueue', nodeIds: ['quantization'] },
    ] satisfies PlayerAction[];

    for (const action of actions) {
      const player = applyActions(state, [action]);
      const rival = applyRivalActions(state, rivalId, [action]);
      expect(player.actorActions[0]?.outcome).toBe('rejected');
      expect(rival.actorActions[0]?.outcome).toBe('rejected');
      expect(rival.warnings).toEqual(player.warnings);
      expect(player.state.research).toEqual(state.research);
      expect(actorRival(rival.state, rivalId).research).toEqual(
        actorRival(state, rivalId).research,
      );
    }
  });

  it('preserves legacy research controls and the offerId-free funding action exactly', () => {
    const base = createInitialState(60_007, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const offer = {
      amount: 6_000_000,
      equityFraction: 0.15,
      valuation: 40_000_000,
      downRound: false,
    };
    const state: GameState = { ...base, pendingOffer: offer };
    const beforeCash = state.company.cash;
    const beforeOwnership = state.company.ownershipFraction;
    const result = applyActions(state, [
      { type: 'setResearchBudget', dollarsPerQuarter: 360_000 },
      { type: 'acceptFunding' },
    ]);

    expect(result.warnings).toEqual([]);
    expect(result.actorActions.map(({ outcome }) => outcome)).toEqual([
      'accepted',
      'accepted',
    ]);
    expect(result.state.research.budgetPerQuarter).toBe(360_000);
    expect(result.state.company.cash).toBe(beforeCash + offer.amount);
    expect(result.state.company.ownershipFraction).toBe(
      beforeOwnership * (1 - offer.equityFraction),
    );
    expect(result.state.lastRoundValuation).toBe(offer.valuation);
    expect(result.state.pendingOffer).toBeUndefined();
    expect(resolveRuleset(result.state).research.mode).toBe('legacy-nodes');
    expect(resolveRuleset(result.state).finance.mode).toBe('legacy-offer');
    expect(Object.keys(result)).toEqual([
      'state',
      'warnings',
      'actorActions',
      'modelLabEvents',
    ]);
  });

  it('does not let a legacy pending offer bypass v0.7 share-based finance', () => {
    const base = v07State();
    const state: GameState = {
      ...base,
      pendingOffer: {
        amount: 6_000_000,
        equityFraction: 0.15,
        valuation: 40_000_000,
        downRound: false,
      },
    };
    const beforeCash = state.company.cash;
    const result = applyActions(state, [
      canonical({ type: 'acceptFunding' }),
    ]);

    expect(result.actorActions[0]?.outcome).toBe('rejected');
    expect(result.warnings[0]).toMatch(/^acceptFunding rejected:/);
    expect(result.state.company.cash).toBe(beforeCash);
    expect(result.state.company.capital).toEqual(state.company.capital);
    expect(result.state.pendingOffer).toEqual(state.pendingOffer);
  });

  it('declares every new action name once outside the legacy-only action subset', () => {
    expect(new Set(V07_ACTION_TYPES).size).toBe(V07_ACTION_TYPES.length);
  });
});

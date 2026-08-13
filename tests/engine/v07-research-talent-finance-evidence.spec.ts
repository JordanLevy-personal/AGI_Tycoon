import { describe, expect, it } from 'vitest';
import { ownershipBreakdown } from '../../src/engine/company/capTable';
import type {
  CompanyCapitalState,
  FundingRoundOffer,
  FundingRoundPublication,
  GovernanceTerms,
} from '../../src/engine/company/contracts';
import { settleActorFundingDay } from '../../src/engine/company/ActorFundingDay';
import { priceTermSheet } from '../../src/engine/company/funding';
import { createFundingRoundSystem } from '../../src/engine/company/FundingRoundSystem';
import {
  LEGACY_V06_RULESET_ID,
  resolveRuleset,
  V07_RULESET_ID,
} from '../../src/engine/core/rules';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../../src/engine/research/programCatalog';
import { applyActions, runDay } from '../../src/engine/simulation';
import { createInitialState, currentDay } from '../../src/engine/state';
import type {
  GameState,
  PlayerAction,
  ResearchState,
} from '../../src/engine/types';

const PROGRAM = V07_RESEARCH_PROGRAM_DEFINITIONS.find(
  ({ id }) => id === 'architecture-recipes',
)!;
const CLOSE_PROCEEDS = 1_000_000;
const MILESTONE_PROCEEDS = 3_000_000;
const MILESTONE_METRIC = 'released-model';
const GOVERNANCE = {
  founderSeats: 1,
  investorSeats: 1,
  independentSeats: 1,
  protectedDecisions: ['new-financing', 'sale'],
} as const satisfies GovernanceTerms;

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

interface FundingOptions {
  readonly closesDay: number;
  readonly deadlineDay: number;
  readonly threshold: number;
}

function v07State(seed: number, dayOfQuarter = 1): GameState {
  const state = createInitialState(seed, { rulesetId: V07_RULESET_ID });
  state.dayOfQuarter = dayOfQuarter;
  for (const rival of state.rivals) {
    rival.decision.nextDecisionDay = 1_000_000;
  }
  return state;
}

function activeResearch(actorId: string): ResearchState {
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
          definitionId: PROGRAM.id,
          definitionVersion: PROGRAM.version,
          createdDay: 1,
          cashBudgetPerDay: PROGRAM.usefulCashPerDay,
          computeBudgetPerDay: PROGRAM.usefulComputePerDay,
          requestedTalentCapacity: PROGRAM.talent.usefulCapacity,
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
  for (const model of state.models) model.demandBase = 0;
  for (const rival of state.rivals) {
    rival.trainingRuns = [];
    for (const model of rival.models) model.demandBase = 0;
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

function fundingOffer(
  capital: CompanyCapitalState,
  roundId: string,
  id: string,
  investorId: string,
  options: FundingOptions,
): FundingRoundOffer {
  return {
    ...priceTermSheet(capital.capTable, {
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
          investment: CLOSE_PROCEEDS,
          condition: { kind: 'on-close' },
        },
        {
          id: `${id}-release`,
          investment: MILESTONE_PROCEEDS,
          condition: {
            kind: 'milestone',
            milestone: {
              metricId: MILESTONE_METRIC,
              comparator: 'at-least',
              threshold: options.threshold,
              deadlineDay: options.deadlineDay,
            },
          },
        },
      ],
    }),
    roundId,
    stage: 'series-a',
    governance: GOVERNANCE,
    expiresDay: options.closesDay,
  };
}

function openCapital(
  source: CompanyCapitalState,
  openedDay: number,
  options: FundingOptions,
): CompanyCapitalState {
  const system = createFundingRoundSystem(
    resolveRuleset(V07_RULESET_ID, 'challenger').finance.startupRounds
      .lifecycle,
  );
  const preparing = system.startFundingRound(source, {
    openedDay,
    closesDay: options.closesDay,
  });
  const roundId = preparing.activeRoundId;
  if (!roundId) throw new Error('Funding fixture did not create a round');
  return system.publishFundingOffers(
    preparing,
    [
      fundingOffer(preparing, roundId, 'zeta-offer', 'zeta-investor', options),
      fundingOffer(preparing, roundId, 'alpha-offer', 'alpha-investor', options),
    ],
    fundingPublication(openedDay),
  );
}

function acceptedCapital(
  source: CompanyCapitalState,
  acceptedDay: number,
  options: FundingOptions,
): CompanyCapitalState {
  const rules = resolveRuleset(V07_RULESET_ID, 'challenger').finance
    .startupRounds.lifecycle;
  return createFundingRoundSystem(rules).acceptFundingOffer(
    openCapital(source, acceptedDay, options),
    'alpha-offer',
    { day: acceptedDay, metrics: {} },
  ).state;
}

function installAcceptedCapital(
  state: GameState,
  actorId: 'player' | string,
  options: FundingOptions,
): void {
  const company =
    actorId === 'player'
      ? state.company
      : state.rivals.find(({ id }) => id === actorId)?.company;
  if (!company?.capital) throw new Error(`Missing capital for ${actorId}`);
  company.capital = acceptedCapital(
    company.capital,
    currentDay(state),
    options,
  );
  company.cash += CLOSE_PROCEEDS;
  company.ownershipFraction =
    ownershipBreakdown(company.capital.capTable).positions.find(
      ({ holderId }) => holderId === 'founder',
    )?.ownershipFraction ?? 0;
}

describe('v0.7 transient research, talent, and finance evidence', () => {
  it('uses one post-training compute-protected cash law for player and rival', () => {
    function settleAtOwnedGpus(ownedGpus: number) {
      const state = v07State(70_720);
      removeMarketWork(state);
      const rival = state.rivals[0]!;
      state.company.gpus = ownedGpus;
      state.company.rentedGpus = 0;
      rival.company.gpus = ownedGpus;
      rival.company.rentedGpus = 0;
      state.company.cash = 10_000_000;
      rival.company.cash = 10_000_000;
      state.research = activeResearch('player');
      rival.research = activeResearch(rival.id);
      rival.company.talent = structuredClone(state.company.talent);
      return { result: runDay(state, []), rivalId: rival.id };
    }

    const below = settleAtOwnedGpus(PROGRAM.minimumComputePerDay - 1);
    for (const actorId of ['player', below.rivalId]) {
      const row = below.result.researchTalentFinance?.find(
        (candidate) => candidate.actorId === actorId,
      );
      expect(row?.research?.researchDay.settlements[0]?.cash).toMatchObject({
        requested: PROGRAM.usefulCashPerDay,
        available: 0,
        consumed: 0,
        allocationReason: 'compute-below-minimum',
      });
      expect(row?.research?.researchCashContribution).toBe(0);
    }

    const funded = settleAtOwnedGpus(PROGRAM.usefulComputePerDay);
    for (const actorId of ['player', funded.rivalId]) {
      const row = funded.result.researchTalentFinance?.find(
        (candidate) => candidate.actorId === actorId,
      );
      expect(
        row?.research?.researchDay.settlements[0]?.compute.available,
      ).toBeGreaterThanOrEqual(PROGRAM.minimumComputePerDay);
      expect(row?.research?.researchDay.settlements[0]?.cash).toMatchObject({
        requested: PROGRAM.usefulCashPerDay,
        available: PROGRAM.usefulCashPerDay,
        consumed: PROGRAM.usefulCashPerDay,
      });
      expect(
        row?.research?.researchDay.settlements[0]?.dailyWork,
      ).toBeGreaterThan(0);
    }
  });

  it('returns detached exact settlements for the player and a substitutable rival', () => {
    const state = v07State(70_721);
    removeMarketWork(state);
    const rival = state.rivals[0]!;
    state.company.gpus = 16;
    rival.company.gpus = 16;
    state.company.cash = 10_000_000;
    rival.company.cash = 10_000_000;
    state.research = activeResearch('player');
    rival.research = activeResearch(rival.id);
    rival.company.talent = structuredClone(state.company.talent);
    const day = currentDay(state);
    const fundingOptions = {
      closesDay: day + 2,
      deadlineDay: day + 2,
      threshold: 1,
    };
    installAcceptedCapital(state, 'player', fundingOptions);
    installAcceptedCapital(state, rival.id, fundingOptions);
    const source = structuredClone(state);

    const result = runDay(state, []);
    const rows = result.researchTalentFinance ?? [];
    const player = rows.find(({ actorId }) => actorId === 'player');
    const competitor = rows.find(({ actorId }) => actorId === rival.id);
    if (!player || !competitor) throw new Error('Missing actor evidence');

    expect(player).toMatchObject({
      day,
      actorId: 'player',
      actorKind: 'player',
      cash: result.state.company.cash,
      valuation: result.state.company.valuation,
      ownershipFraction: result.state.company.ownershipFraction,
    });
    expect(competitor).toMatchObject({
      day,
      actorId: rival.id,
      actorKind: 'rival',
      cash: result.state.rivals[0]!.company.cash,
      valuation: result.state.rivals[0]!.company.valuation,
      ownershipFraction:
        result.state.rivals[0]!.company.ownershipFraction,
    });
    expect(
      result.dayStats.actorStats.find(({ actorId }) => actorId === 'player')
        ?.cash,
    ).toBe(result.state.company.cash);
    expect(
      result.dayStats.actorStats.find(({ actorId }) => actorId === rival.id)
        ?.cash,
    ).toBe(result.state.rivals[0]!.company.cash);
    expect(player.researchBefore).toEqual(source.research.portfolio);
    expect(competitor.researchBefore).toEqual(
      source.rivals[0]!.research.portfolio,
    );
    expect(player.researchBefore).not.toBe(source.research.portfolio);
    expect(player.research?.portfolio).toEqual(
      result.state.research.portfolio,
    );
    expect(competitor.research?.portfolio).toEqual(
      result.state.rivals[0]!.research.portfolio,
    );
    const playerSettlement = player.research?.researchDay.settlements[0];
    const competitorSettlement =
      competitor.research?.researchDay.settlements[0];
    expect(playerSettlement?.programId).toBe('player-research-000001');
    expect(competitorSettlement?.programId).toBe(
      `${rival.id}-research-000001`,
    );
    expect(playerSettlement?.progressTrace.after).toBe(
      player.research?.portfolio.programs[0]?.progress,
    );
    expect(competitorSettlement?.progressTrace.after).toBe(
      competitor.research?.portfolio.programs[0]?.progress,
    );
    expect(playerSettlement?.progressTrace.contributions[0]?.source).toBe(
      'research:player-research-000001',
    );
    expect(
      competitorSettlement?.progressTrace.contributions[0]?.source,
    ).toBe(`research:${rival.id}-research-000001`);
    for (const row of [playerSettlement, competitorSettlement]) {
      if (!row) throw new Error('Missing exact program settlement');
      expect(row.compute.consumed + row.compute.idle).toBe(
        row.compute.available,
      );
      expect(row.compute.consumed + row.compute.overcommitted).toBe(
        row.compute.requested,
      );
    }
    expect(player.funding?.events).toMatchObject([
      {
        kind: 'tranche-funded',
        roundId: 'funding-round-0001',
        offerId: 'alpha-offer',
        investorId: 'alpha-investor',
        trancheId: 'alpha-offer-release',
        cashProceeds: MILESTONE_PROCEEDS,
        issuedShares: MILESTONE_PROCEEDS / 4,
        milestone: {
          metricId: MILESTONE_METRIC,
          comparator: 'at-least',
          threshold: 1,
          actual: 1,
          deadlineDay: day + 2,
        },
      },
    ]);
    expect(competitor.funding?.events).toMatchObject([
      {
        kind: 'tranche-funded',
        roundId: 'funding-round-0001',
        offerId: 'alpha-offer',
        investorId: 'alpha-investor',
        trancheId: 'alpha-offer-release',
        cashProceeds: MILESTONE_PROCEEDS,
        issuedShares: MILESTONE_PROCEEDS / 4,
      },
    ]);
    const exactContribution = {
      source: 'funding',
      label:
        'Milestone funding alpha-offer-release from alpha-investor',
      amount: MILESTONE_PROCEEDS,
    } as const;
    const playerFundingTrace = player.funding?.events[0]?.cashTrace;
    if (!playerFundingTrace) {
      throw new Error('Missing exact player milestone funding cash trace');
    }
    expect(playerFundingTrace.contributions).toEqual([exactContribution]);
    expect(
      playerFundingTrace.before +
        playerFundingTrace.contributions.reduce(
          (total, contribution) => total + contribution.amount,
          0,
        ),
    ).toBe(playerFundingTrace.after);
    expect(playerFundingTrace.after - playerFundingTrace.before).toBe(
      MILESTONE_PROCEEDS,
    );
    expect(
      result.state.accrual.contributions.cash?.find(
        ({ source, label }) =>
          source === exactContribution.source &&
          label === exactContribution.label,
      ),
    ).toEqual(exactContribution);

    const competitorFundingTrace = competitor.funding?.events[0]?.cashTrace;
    if (!competitorFundingTrace) {
      throw new Error('Missing exact rival milestone funding cash trace');
    }
    expect(
      competitorFundingTrace.before +
        competitorFundingTrace.contributions.reduce(
          (total, contribution) => total + contribution.amount,
          0,
        ),
    ).toBe(competitorFundingTrace.after);
    expect(competitorFundingTrace.contributions).toEqual([exactContribution]);
    expect(player.capital).toEqual(result.state.company.capital);
    expect(competitor.capital).toEqual(result.state.rivals[0]!.company.capital);
    expect(player.capital).not.toBe(result.state.company.capital);
    expect(player.funding?.capital).not.toBe(result.state.company.capital);
    expect(state).toEqual(source);
  });

  it('correlates cancelled tranches and failed rounds without inventing identities', () => {
    const state = v07State(70_722);
    const day = currentDay(state);
    const rules = resolveRuleset(state).finance.startupRounds.lifecycle;
    const capital = state.company.capital!;
    const accepted = acceptedCapital(capital, day, {
      closesDay: day + 2,
      deadlineDay: day,
      threshold: 2,
    });
    const cancelled = settleActorFundingDay({
      capital: accepted,
      evidence: { day: day + 1, metrics: { [MILESTONE_METRIC]: 1 } },
      rules,
    });
    expect(cancelled.events).toEqual([
      {
        kind: 'tranche-cancelled',
        roundId: 'funding-round-0001',
        offerId: 'alpha-offer',
        investorId: 'alpha-investor',
        trancheId: 'alpha-offer-release',
        cashProceeds: 0,
        issuedShares: 0,
        milestone: {
          metricId: MILESTONE_METRIC,
          comparator: 'at-least',
          threshold: 2,
          actual: 1,
          deadlineDay: day,
        },
      },
    ]);

    const open = openCapital(capital, day, {
      closesDay: day + 1,
      deadlineDay: day + 1,
      threshold: 1,
    });
    const failed = settleActorFundingDay({
      capital: open,
      evidence: { day: day + 2, metrics: { [MILESTONE_METRIC]: 1 } },
      rules,
    });
    expect(failed.events).toEqual([
      {
        kind: 'round-failed',
        roundId: 'funding-round-0001',
        cashProceeds: 0,
        issuedShares: 0,
      },
    ]);
  });

  it('keeps instant actions equivalent and leaves the v0.6 result shape inert', () => {
    const state = v07State(70_723, 2);
    removeMarketWork(state);
    const action = {
      type: 'startResearchProgram',
      definitionId: PROGRAM.id,
      cashBudgetPerDay: PROGRAM.usefulCashPerDay,
      computeBudgetPerDay: PROGRAM.usefulComputePerDay,
      requestedTalentCapacity: PROGRAM.talent.usefulCapacity,
    } as const satisfies PlayerAction;

    const direct = runDay(state, [action]);
    const staged = runDay(applyActions(state, [action]).state, []);
    expect(direct.state).toEqual(staged.state);
    expect(direct.researchTalentFinance).toEqual(
      staged.researchTalentFinance,
    );

    const legacy = runDay(
      createInitialState(60_723, { rulesetId: LEGACY_V06_RULESET_ID }),
      [],
    );
    expect(Object.hasOwn(legacy, 'researchTalentFinance')).toBe(false);
  });
});

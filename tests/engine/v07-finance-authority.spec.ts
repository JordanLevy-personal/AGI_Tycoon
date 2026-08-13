import { describe, expect, it } from 'vitest';
import { ownershipBreakdown } from '../../src/engine/company/capTable';
import { priceTermSheet } from '../../src/engine/company/funding';
import { createFundingRoundSystem } from '../../src/engine/company/FundingRoundSystem';
import type {
  CompanyCapitalState,
  FinanceSnapshot,
  FundingRoundOffer,
  GovernanceTerms,
} from '../../src/engine/company/contracts';
import {
  DAYS_PER_QUARTER,
  INVESTOR_PATIENCE_RAISES,
  OFFER_EQUITY_FRACTION,
} from '../../src/engine/constants';
import {
  LEGACY_V06_RULESET_ID,
  resolveRuleset,
  V07_RULESET_ID,
  type RulesetId,
} from '../../src/engine/core/rules';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type {
  ActorQuarterFinanceStats,
  FundingOffer,
  GameState,
  Rival,
} from '../../src/engine/types';

const LEGACY_STALE_OFFER = {
  amount: 3_000_000,
  equityFraction: 0.15,
  valuation: 20_000_000,
  downRound: false,
} satisfies FundingOffer;

const INVESTOR_GOVERNANCE = {
  founderSeats: 1,
  investorSeats: 1,
  independentSeats: 1,
  protectedDecisions: ['new-financing', 'sale'],
} as const satisfies GovernanceTerms;

function fundingSnapshot(stage: FinanceSnapshot['stage']): FinanceSnapshot {
  return {
    stage,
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
  };
}

function fundingOffer(
  capital: CompanyCapitalState,
  roundId: string,
  stage: FundingRoundOffer['stage'],
  suffix: 'alpha' | 'zeta',
): FundingRoundOffer {
  const id = `${stage}-${suffix}-offer`;
  return {
    ...priceTermSheet(capital.capTable, {
      id,
      investorId: `${stage}-${suffix}-investor`,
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
          investment: 1_000_000,
          condition: { kind: 'on-close' },
        },
      ],
    }),
    roundId,
    stage,
    governance: INVESTOR_GOVERNANCE,
    expiresDay: 10,
  };
}

function acceptedGrowthCapital(
  source: CompanyCapitalState,
): CompanyCapitalState {
  const system = createFundingRoundSystem(
    resolveRuleset(V07_RULESET_ID, 'challenger').finance.startupRounds
      .lifecycle,
  );
  let capital = source;
  for (let index = 0; index < 3; index += 1) {
    const stageBeforeRound = capital.stage;
    const preparing = system.startFundingRound(capital, {
      openedDay: 0,
      closesDay: 10,
    });
    const round = preparing.rounds.find(
      ({ id }) => id === preparing.activeRoundId,
    );
    if (!round) throw new Error('Missing active funding round.');
    const alpha = fundingOffer(preparing, round.id, round.stage, 'alpha');
    const open = system.publishFundingOffers(
      preparing,
      [alpha, fundingOffer(preparing, round.id, round.stage, 'zeta')],
      {
        publishedDay: 0,
        snapshot: fundingSnapshot(stageBeforeRound),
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
      },
    );
    capital = system.acceptFundingOffer(open, alpha.id, {
      day: 0,
      metrics: {},
    }).state;
  }
  return capital;
}

function quarterCloseState(seed: number, rulesetId: RulesetId): GameState {
  const state = createInitialState(seed, { rulesetId });
  state.dayOfQuarter = DAYS_PER_QUARTER;
  state.company.cash = -1;
  state.company.hype = 0;
  for (const rival of state.rivals) {
    rival.decision.nextDecisionDay = Number.MAX_SAFE_INTEGER;
  }

  const rival = state.rivals[0]!;
  rival.company.cash = -1;
  rival.company.hype = 0;
  rival.solvency.distressedRaises = 0;
  return state;
}

function financeRow(
  rows: readonly ActorQuarterFinanceStats[],
  actorId: string,
): ActorQuarterFinanceStats {
  const row = rows.find((candidate) => candidate.actorId === actorId);
  if (!row) throw new Error(`Missing finance row for ${actorId}`);
  return row;
}

function expectExactLegacyOffer(
  offer: FundingOffer | undefined,
  valuation: number,
): void {
  expect(offer).toEqual({
    amount: valuation * OFFER_EQUITY_FRACTION,
    equityFraction: OFFER_EQUITY_FRACTION,
    valuation,
    downRound: false,
  });
}

function installTerminallyInsolventRival(rival: Rival): void {
  rival.company.cash = -1;
  rival.pendingOffer = { ...LEGACY_STALE_OFFER };
  rival.decision.nextDecisionDay = Number.MAX_SAFE_INTEGER;
  rival.solvency = {
    status: 'active',
    distressedRaises: INVESTOR_PATIENCE_RAISES,
  };
  rival.finance.lastClosed = {
    quarter: 1,
    closedDay: DAYS_PER_QUARTER,
    revenue: 0,
    opex: 4_000_000,
    research: 0,
    rent: 0,
    dataLicenses: 0,
    recurringCostsTotal: 4_000_000,
    realizedNet: -4_000_000,
    netBurn: 4_000_000,
    runwayQuarters: 0,
    valuation: 5_000_000,
    cash: -1,
    ownershipFraction: rival.company.ownershipFraction,
  };
}

describe('ruleset finance authority', () => {
  it('does not create legacy player or rival offers at an explicit v0.7 quarter close', () => {
    const state = quarterCloseState(70_741, V07_RULESET_ID);
    const rivalId = state.rivals[0]!.id;

    const result = runDay(state, []);
    const report = result.quarterReport;
    if (!report) throw new Error('Expected a quarter close');
    const player = financeRow(report.actorFinance, 'player');
    const rival = financeRow(report.actorFinance, rivalId);

    expect(result.state.pendingOffer).toBeUndefined();
    expect(result.state.rivals[0]!.pendingOffer).toBeUndefined();
    expect(result.state.lastClosedFinance?.offer).toBeUndefined();
    expect(result.state.rivals[0]!.finance.lastClosed?.offer).toBeUndefined();
    expect(player.offer).toBeUndefined();
    expect(rival.offer).toBeUndefined();
    expect(
      result.events.some(({ kind }) => kind === 'offerReceived'),
    ).toBe(false);
  });

  it('keeps the exact scalar offer and report path under explicit v0.6', () => {
    const state = quarterCloseState(60_741, LEGACY_V06_RULESET_ID);
    const rivalId = state.rivals[0]!.id;

    const result = runDay(state, []);
    const report = result.quarterReport;
    if (!report) throw new Error('Expected a quarter close');
    const player = financeRow(report.actorFinance, 'player');
    const rival = financeRow(report.actorFinance, rivalId);

    expectExactLegacyOffer(player.offer, player.valuation);
    expectExactLegacyOffer(rival.offer, rival.valuation);
    expect(result.state.pendingOffer).toEqual(player.offer);
    expect(result.state.lastClosedFinance).toEqual(player);
    expect(result.state.rivals[0]!.pendingOffer).toEqual(rival.offer);
    expect({
      ...result.state.rivals[0]!.finance.lastClosed,
      actorId: rivalId,
      actorKind: 'rival',
      labName: result.state.rivals[0]!.name,
      strategyId: result.state.rivals[0]!.strategy,
    }).toEqual(rival);
    expect(
      result.events.some(({ kind }) => kind === 'offerReceived'),
    ).toBe(true);
  });

  it('does not let a stale scalar offer suppress v0.7 terminal insolvency', () => {
    const state = createInitialState(70_742, {
      rulesetId: V07_RULESET_ID,
    });
    state.quarter = 2;
    state.dayOfQuarter = 1;
    const rival = state.rivals[0]!;
    installTerminallyInsolventRival(rival);

    const result = runDay(state, []);
    const after = result.state.rivals[0]!;

    expect(after.solvency.status).toBe('windingDown');
    expect(after.solvency.windDownStartedDay).toBe(DAYS_PER_QUARTER + 1);
  });

  it('keeps a scalar offer as a valid v0.6 insolvency escape path', () => {
    const state = createInitialState(60_742, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    state.quarter = 2;
    state.dayOfQuarter = 1;
    const rival = state.rivals[0]!;
    installTerminallyInsolventRival(rival);

    const result = runDay(state, []);

    expect(result.state.rivals[0]!.solvency.status).toBe('active');
  });

  it('winds down a cash-negative v0.7 startup after its last canonical stage', () => {
    const state = createInitialState(70_743, {
      rulesetId: V07_RULESET_ID,
    });
    const rival = state.rivals[0]!;
    if (!rival.company.capital) throw new Error('Missing startup capital.');
    rival.company.capital = acceptedGrowthCapital(rival.company.capital);
    rival.company.ownershipFraction =
      ownershipBreakdown(rival.company.capital.capTable).positions.find(
        ({ holderId }) => holderId === 'founder',
      )?.ownershipFraction ?? 0;
    rival.company.cash = -1;
    rival.solvency = { status: 'active', distressedRaises: 0 };
    rival.decision.nextDecisionDay = Number.MAX_SAFE_INTEGER;

    const result = runDay(state, []);

    expect(result.state.rivals[0]!.solvency.status).toBe('windingDown');
  });

  it('keeps a cash-negative v0.7 startup alive while a legal stage remains', () => {
    const state = createInitialState(70_744, {
      rulesetId: V07_RULESET_ID,
    });
    const rival = state.rivals[0]!;
    rival.company.cash = -1;
    rival.solvency = { status: 'active', distressedRaises: 0 };
    rival.decision.nextDecisionDay = Number.MAX_SAFE_INTEGER;

    const result = runDay(state, []);

    expect(result.state.rivals[0]!.solvency.status).toBe('active');
  });
});

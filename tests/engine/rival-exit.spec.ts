import { describe, expect, it } from 'vitest';
import {
  GPU_PRICE,
  INVESTOR_PATIENCE_RAISES,
  INVESTOR_PATIENCE_VALUATION_DECAY,
  RIVAL_FIRE_SALE_FRACTION,
  RIVAL_WIND_DOWN_DAYS,
} from '../../src/engine/constants';
import {
  investorsAreDone,
  maybeGenerateOffer,
  settleQuarterFinance,
} from '../../src/engine/_funding';
import {
  benchmarkLeaderboard,
  playerBenchmarkRank,
  pricePerfLeaderboard,
} from '../../src/engine/_market';
import { runDay } from '../../src/engine/simulation';
import type {
  DayResult,
  GameEvent,
  GameState,
  QuarterFinanceSummary,
  RivalStrategy,
} from '../../src/engine/types';
import { makeCompany, makeModel, makeRival, makeState } from './fixtures';

// Cycle 2: a rival that cannot pay its bills and cannot raise another round
// has to be able to leave the market. Financing gets a memory (investor
// patience), insolvency gets an announced wind-down, and an exit hands the
// contested pool back to whoever is still trading.

const BURNING_QUARTER = {
  quarterRevenue: 1_000_000,
  recurringCosts: { opex: 5_000_000, research: 0, rent: 0, dataLicenses: 0 },
  hype: 0,
  cash: 1_000_000,
};

function burnedBook(
  overrides: Partial<QuarterFinanceSummary> = {},
): QuarterFinanceSummary {
  return {
    quarter: 1,
    closedDay: 90,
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
    ownershipFraction: 0.4,
    offer: undefined,
    ...overrides,
  };
}

/** A rival that has already burned every investor it had. */
function doomedRival(strategy: RivalStrategy = 'frontier', id = 'doomed') {
  return makeRival({
    id,
    strategy,
    company: makeCompany({ cash: -1, gpus: 80, rentedGpus: 12, hype: 0 }),
    decision: {
      policyId: `${strategy}-policy-v2`,
      cadenceDays: 7,
      nextDecisionDay: 9_999, // quiet: the lifecycle, not the policy, is under test
      modelCounter: 1,
      activeProgram: strategy,
      marketMemory: [],
    },
    solvency: {
      status: 'active',
      distressedRaises: INVESTOR_PATIENCE_RAISES,
    },
    finance: {
      current: {
        quarter: 2,
        complete: true,
        revenue: 0,
        opex: 0,
        research: 0,
        rent: 0,
        dataLicenses: 0,
      },
      lastClosed: burnedBook(),
    },
  });
}

function insolventState(overrides: Partial<GameState> = {}): GameState {
  return makeState({
    quarter: 2,
    dayOfQuarter: 1,
    rivals: [doomedRival()],
    ...overrides,
  });
}

function runDays(
  state: GameState,
  days: number,
): { last: DayResult; events: GameEvent[]; state: GameState } {
  let current = state;
  let last: DayResult | undefined;
  const events: GameEvent[] = [];
  for (let i = 0; i < days; i += 1) {
    last = runDay(current, []);
    events.push(...last.events);
    current = last.state;
  }
  if (!last) throw new Error('runDays needs at least one day');
  return { last, events, state: current };
}

describe('investor patience', () => {
  it('shrinks the round and its valuation multiple with every distressed raise', () => {
    const fresh = maybeGenerateOffer(20_000_000, 0, -1, 4_000_000);
    const once = maybeGenerateOffer(20_000_000, 0, -1, 4_000_000, undefined, {
      distressedRaises: 1,
    });
    const twice = maybeGenerateOffer(20_000_000, 0, -1, 4_000_000, undefined, {
      distressedRaises: 2,
    });

    expect(fresh?.valuation).toBe(20_000_000);
    expect(once?.valuation).toBeCloseTo(
      20_000_000 * INVESTOR_PATIENCE_VALUATION_DECAY,
      6,
    );
    expect(twice?.valuation).toBeCloseTo(
      20_000_000 * INVESTOR_PATIENCE_VALUATION_DECAY ** 2,
      6,
    );
    expect(once!.amount).toBeLessThan(fresh!.amount);
    expect(twice!.amount).toBeLessThan(once!.amount);
    // The cheque shrinks; the equity it costs does not.
    expect(twice!.equityFraction).toBe(fresh!.equityFraction);
  });

  it('stops writing cheques once patience is exhausted and the books still bleed', () => {
    expect(
      maybeGenerateOffer(20_000_000, 0, -1, 4_000_000, undefined, {
        distressedRaises: INVESTOR_PATIENCE_RAISES,
      }),
    ).toBeUndefined();
    expect(
      investorsAreDone(INVESTOR_PATIENCE_RAISES, 4_000_000),
    ).toBe(true);
    expect(
      investorsAreDone(INVESTOR_PATIENCE_RAISES - 1, 4_000_000),
    ).toBe(false);
  });

  it('reopens the door for a lab that stopped burning cash', () => {
    // Patience is about bleeding, not about history: a lab that fixed its
    // unit economics can raise again.
    expect(investorsAreDone(INVESTOR_PATIENCE_RAISES, 0)).toBe(false);
    expect(
      maybeGenerateOffer(20_000_000, 0, -1, 0, undefined, {
        distressedRaises: INVESTOR_PATIENCE_RAISES,
      }),
    ).toBeDefined();
  });

  it('threads patience through the shared quarter settlement', () => {
    const patient = settleQuarterFinance(BURNING_QUARTER);
    const impatient = settleQuarterFinance({
      ...BURNING_QUARTER,
      patience: { distressedRaises: INVESTOR_PATIENCE_RAISES },
    });

    expect(patient.offer).toBeDefined();
    expect(impatient.offer).toBeUndefined();
    // Only the offer changes: the realized book is a fact, not a negotiation.
    expect(impatient.realizedNet).toBe(patient.realizedNet);
  });

  it('burns one unit of patience per distressed raise a rival accepts', () => {
    const rival = makeRival({
      id: 'raiser',
      company: makeCompany({ cash: -1, gpus: 40, hype: 0 }),
      pendingOffer: {
        amount: 3_000_000,
        equityFraction: 0.15,
        valuation: 20_000_000,
        downRound: false,
      },
      decision: {
        policyId: 'frontier-policy-v2',
        cadenceDays: 7,
        nextDecisionDay: 91,
        modelCounter: 1,
        activeProgram: 'frontier',
        marketMemory: [],
      },
      solvency: { status: 'active', distressedRaises: 0 },
    });
    const result = runDay(
      makeState({ quarter: 2, dayOfQuarter: 1, rivals: [rival] }),
      [],
    );

    const after = result.state.rivals[0]!;
    expect(after.company.cash).toBeGreaterThan(0);
    expect(after.solvency.distressedRaises).toBe(1);
    expect(after.solvency.status).toBe('active');
  });
});

describe('rival wind-down and exit', () => {
  it('announces a wind-down when a lab is insolvent with nowhere left to raise', () => {
    const result = runDay(insolventState(), []);

    const rival = result.state.rivals[0]!;
    expect(rival.solvency.status).toBe('windingDown');
    expect(rival.solvency.windDownStartedDay).toBe(91);
    expect(rival.solvency.exitDay).toBe(91 + RIVAL_WIND_DOWN_DAYS);
    expect(
      result.events.some((event) => event.kind === 'rivalWindDown'),
    ).toBe(true);
    expect(
      result.state.accrual.headlines.some((line) =>
        line.includes(rival.name),
      ),
    ).toBe(true);
  });

  it('leaves a solvent lab alone', () => {
    const healthy = makeRival({
      id: 'healthy',
      company: makeCompany({ cash: 40_000_000, gpus: 80, hype: 0 }),
      solvency: { status: 'active', distressedRaises: 0 },
    });
    const result = runDay(
      makeState({ quarter: 2, dayOfQuarter: 1, rivals: [healthy] }),
      [],
    );
    expect(result.state.rivals[0]!.solvency.status).toBe('active');
  });

  it('keeps trading through the wind-down, then exits on the announced day', () => {
    const start = insolventState();
    const winding = runDays(start, RIVAL_WIND_DOWN_DAYS);
    expect(winding.state.rivals[0]!.solvency.status).toBe('windingDown');
    // Still a going concern: it books another settled operating day.
    expect(winding.state.rivals[0]!.lastDayStats?.day).toBe(
      90 + RIVAL_WIND_DOWN_DAYS,
    );

    const exit = runDay(winding.state, []);
    const exited = exit.state.rivals[0]!;
    expect(exited.solvency.status).toBe('exited');
    expect(exited.solvency.exitDay).toBe(91 + RIVAL_WIND_DOWN_DAYS);
    expect(exit.events.some((event) => event.kind === 'rivalExit')).toBe(true);
  });

  it('fire-sells the fleet through the accrual helpers on the way out', () => {
    const start = insolventState();
    const beforeExit = runDays(start, RIVAL_WIND_DOWN_DAYS);
    const before = beforeExit.state.rivals[0]!;
    // Cycle 3 retune: the fleet is marked to the ONE shared compute market,
    // not to a private copy the rival used to carry.
    const marketPrice = beforeExit.state.gpuMarket.pricePerGpu;
    const expectedProceeds =
      before.company.gpus * marketPrice * RIVAL_FIRE_SALE_FRACTION;
    expect(expectedProceeds).toBeGreaterThan(0);

    const exit = runDay(beforeExit.state, []);
    const after = exit.state.rivals[0]!;

    expect(after.company.gpus).toBe(0);
    expect(after.company.rentedGpus).toBe(0);
    // Cash moved by exactly the fire-sale proceeds plus that day's operating
    // book — no untraced jump.
    expect(after.company.cash).toBeGreaterThan(before.company.cash);
    expect(after.company.cash).toBeCloseTo(
      before.company.cash + expectedProceeds,
      6,
    );
    // Nobody bought anything in this fixture, so the shelf never thinned and
    // the spot price never left its slack-market floor.
    expect(marketPrice).toBeLessThanOrEqual(GPU_PRICE);
  });

  it('keeps the player attribution trace exact across a quarter with an exit', () => {
    const start = insolventState({ dayOfQuarter: 60 });
    let current = start;
    let report;
    for (let i = 0; i < 31; i += 1) {
      const result = runDay(current, []);
      current = result.state;
      report = result.quarterReport ?? report;
    }
    expect(report).toBeDefined();
    expect(current.rivals[0]!.solvency.status).toBe('exited');
    for (const trace of report!.traces) {
      const sum = trace.contributions.reduce(
        (total, contribution) => total + contribution.amount,
        0,
      );
      expect(trace.before + sum).toBeCloseTo(trace.after, 4);
    }
  });

  it('stops acting and stops serving once it has exited', () => {
    const start = insolventState();
    const exit = runDays(start, RIVAL_WIND_DOWN_DAYS + 1);
    const settledDay = exit.state.rivals[0]!.lastDayStats?.day;

    const after = runDay(exit.state, []);
    expect(after.state.rivals[0]!.solvency.status).toBe('exited');
    // No new operating book, no actions, no row in the day's market.
    expect(after.state.rivals[0]!.lastDayStats?.day).toBe(settledDay);
    expect(
      after.actorActions.some((entry) => entry.actorId === 'doomed'),
    ).toBe(false);
    expect(
      after.dayStats.actorStats.some((row) => row.actorId === 'doomed'),
    ).toBe(false);
    expect(
      after.dayStats.shares.some((entry) => entry.actorId === 'doomed'),
    ).toBe(false);
  });

  it('hands the contested pool back to the labs still trading', () => {
    const start = insolventState({
      rivals: [
        doomedRival('frontier', 'doomed'),
        makeRival({
          id: 'survivor',
          strategy: 'cheap',
          name: 'CheapMind',
          modelName: 'CM-1',
          price: 3,
          company: makeCompany({ cash: 40_000_000, gpus: 120, hype: 0 }),
          solvency: { status: 'active', distressedRaises: 0 },
          decision: {
            policyId: 'cheap-policy-v2',
            cadenceDays: 5,
            nextDecisionDay: 9_999,
            modelCounter: 1,
            activeProgram: 'cheap',
            marketMemory: [],
          },
        }),
      ],
    });

    const beforeExit = runDays(start, RIVAL_WIND_DOWN_DAYS);
    const shareBefore = beforeExit.last.dayStats.shares.find(
      (entry) => entry.actorId === 'survivor',
    )!.share;
    expect(
      beforeExit.last.dayStats.shares.find(
        (entry) => entry.actorId === 'doomed',
      )!.share,
    ).toBeGreaterThan(0);

    const exit = runDay(beforeExit.state, []);
    const afterExit = runDay(exit.state, []);
    const shareAfter = afterExit.dayStats.shares.find(
      (entry) => entry.actorId === 'survivor',
    )!.share;

    expect(shareAfter).toBeGreaterThan(shareBefore);
  });
});

describe('what an exiting lab does with its weights', () => {
  it.each([
    ['open' as const, 'openWeights'],
    ['cheap' as const, 'openWeights'],
    ['frontier' as const, 'shelved'],
    ['enterprise' as const, 'shelved'],
  ])('%s labs leave their best model %s', (strategy, legacy) => {
    const start = insolventState({ rivals: [doomedRival(strategy)] });
    const exit = runDays(start, RIVAL_WIND_DOWN_DAYS + 1);
    expect(exit.state.rivals[0]!.solvency.legacy).toBe(legacy);
  });

  it('leaves open weights on the benchmark board and takes shelved models off it', () => {
    const openExit = runDays(
      insolventState({ rivals: [doomedRival('open')] }),
      RIVAL_WIND_DOWN_DAYS + 1,
    ).state;
    const shelvedExit = runDays(
      insolventState({ rivals: [doomedRival('frontier')] }),
      RIVAL_WIND_DOWN_DAYS + 1,
    ).state;

    expect(
      benchmarkLeaderboard(openExit).some((entry) => entry.lab === 'OpenForge'),
    ).toBe(true);
    expect(
      benchmarkLeaderboard(shelvedExit).some(
        (entry) => entry.lab === 'FrontierMax',
      ),
    ).toBe(false);
    // Nothing an exited lab shipped is for sale any more.
    expect(pricePerfLeaderboard(openExit)).toHaveLength(
      openExit.models.filter((model) => model.price > 0).length,
    );
    expect(
      pricePerfLeaderboard(shelvedExit).some(
        (entry) => entry.lab === 'FrontierMax',
      ),
    ).toBe(false);
  });

  it('promotes the player once a stronger rival shelves its work', () => {
    const start = insolventState({
      models: [makeModel({ stats: { capability: 50, knowledge: 50, alignment: 50, efficiency: 50, safety: 50 } })],
      rivals: [
        makeRival({
          ...doomedRival('frontier'),
          capability: 90,
        }),
      ],
    });
    expect(playerBenchmarkRank(start)).toBe(2);

    const exit = runDays(start, RIVAL_WIND_DOWN_DAYS + 1);
    expect(playerBenchmarkRank(exit.state)).toBe(1);
  });
});

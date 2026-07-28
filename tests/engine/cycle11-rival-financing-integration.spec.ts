import { describe, expect, it } from 'vitest';
import { DAYS_PER_QUARTER } from '../../src/engine/constants';
import { quarterlyOpex } from '../../src/engine/_economy';
import { runDay } from '../../src/engine/simulation';
import { normalizeRival } from '../../src/engine/state';
import type {
  QuarterFinanceLedger,
  ResearchState,
} from '../../src/engine/types';
import {
  makeCompany,
  makeLegacyRival,
  makeRival,
  makeState,
} from './fixtures';

const emptyLedger = (
  overrides: Partial<QuarterFinanceLedger> = {},
): QuarterFinanceLedger => ({
  quarter: 1,
  complete: true,
  revenue: 0,
  opex: 0,
  research: 0,
  rent: 0,
  dataLicenses: 0,
  ...overrides,
});

const research = (
  budgetPerQuarter: number,
): ResearchState => ({
  focusNodeId: 'scalingRecipes',
  queue: [],
  budgetPerQuarter,
  progress: {},
  unlocked: [],
  multipliers: {
    algoEfficiency: 1,
    inferenceThroughput: 1,
    dataQuality: 1,
    postTrainHeadroom: 0.25,
  },
});

describe('Cycle 11: quarter-backed autonomous rival financing', () => {
  it('closes only after D90, includes D90 once, and resets the next-quarter ledger', () => {
    const researchBudget = 900_000;
    const rentedGpus = 10;
    const ownedGpus = 120;
    const rival = makeRival({
      id: 'ledger-rival',
      hype: 0,
      company: makeCompany({
        cash: 40_000_000,
        gpus: ownedGpus,
        rentedGpus,
        hype: 0,
      }),
      research: research(researchBudget),
      dataSources: ['codeArchive'],
      decision: {
        policyId: 'quiet-finance-policy',
        cadenceDays: 90,
        nextDecisionDay: 999,
        modelCounter: 1,
        activeProgram: 'frontier',
        marketMemory: [],
      },
      finance: { current: emptyLedger() },
    });
    const start = makeState({
      dayOfQuarter: 89,
      rivals: [rival],
    });
    // Cycle 3: rent is billed at the shared market's live quote, not at the
    // reference constant. Both days here bill the opening slack-shelf rate.
    const rentRate = start.gpuMarket.rentPerQuarter;

    const d89 = runDay(start, []);
    expect(d89.quarterReport).toBeUndefined();
    expect(d89.state.rivals[0].finance.lastClosed).toBeUndefined();

    const d90 = runDay(d89.state, []);
    const closed = d90.state.rivals[0].finance.lastClosed;
    const rows = [d89, d90].map((day) =>
      day.dayStats.actorStats.find(
        (entry) => entry.actorId === rival.id,
      ),
    );
    expect(rows.every(Boolean)).toBe(true);
    expect(closed).toBeDefined();
    expect(closed).toMatchObject({
      quarter: 1,
      closedDay: 90,
      opex: (quarterlyOpex(ownedGpus) / DAYS_PER_QUARTER) * 2,
      research: (researchBudget / DAYS_PER_QUARTER) * 2,
      rent: ((rentedGpus * rentRate) / DAYS_PER_QUARTER) * 2,
      dataLicenses: (100_000 / DAYS_PER_QUARTER) * 2,
    });
    expect(closed?.revenue).toBeCloseTo(
      rows.reduce(
        (sum, row) => sum + (row?.revenueToday ?? 0),
        0,
      ),
      8,
    );
    expect(closed?.recurringCostsTotal).toBeCloseTo(
      rows.reduce(
        (sum, row) => sum + (row?.costToday ?? 0),
        0,
      ),
      8,
    );
    expect(d90.state.rivals[0].finance.current).toEqual(
      emptyLedger({ quarter: 2 }),
    );
    expect(
      d90.quarterReport?.actorFinance.find(
        (entry) => entry.actorId === rival.id,
      ),
    ).toEqual(
      expect.objectContaining({
        ...closed,
        actorKind: 'rival',
        strategyId: rival.strategy,
      }),
    );
  });

  it('uses the shared player settlement and excludes capex from recurring burn', () => {
    const researchBudget = 900_000;
    const state = makeState({
      dayOfQuarter: 90,
      company: makeCompany({
        cash: 25_000_000,
        gpus: 100,
        rentedGpus: 10,
        hype: 0,
      }),
      research: research(researchBudget),
      dataSources: ['codeArchive'],
    });
    // Cycle 3: rent is billed at the shared market's live quote.
    const rentRate = state.gpuMarket.rentPerQuarter;
    const result = runDay(state, [{ type: 'buyGpus', count: 1 }]);
    const finance = result.quarterReport?.actorFinance.find(
      (entry) => entry.actorId === 'player',
    );
    const player = result.dayStats.actorStats.find(
      (entry) => entry.actorId === 'player',
    );
    const cashTrace = result.quarterReport?.traces.find(
      (trace) => trace.metric === 'cash',
    );

    expect(finance).toBeDefined();
    expect(player).toBeDefined();
    expect(finance?.revenue).toBeCloseTo(
      player?.revenueToday ?? 0,
      8,
    );
    expect(finance?.opex).toBeGreaterThan(0);
    expect(finance?.research).toBeCloseTo(
      researchBudget / DAYS_PER_QUARTER,
      8,
    );
    expect(finance?.rent).toBeCloseTo(
      (10 * rentRate) / DAYS_PER_QUARTER,
      8,
    );
    expect(finance?.dataLicenses).toBeCloseTo(
      100_000 / DAYS_PER_QUARTER,
      8,
    );
    expect(finance?.recurringCostsTotal).toBeCloseTo(
      player?.costToday ?? 0,
      8,
    );
    expect(
      cashTrace?.contributions.some(
        (entry) =>
          entry.amount < 0 &&
          !['opex', 'research', 'rent', 'dataLicenses'].includes(
            entry.source,
          ),
      ),
      'the fixture must contain a capex cash movement',
    ).toBe(true);
    expect(finance?.netBurn).toBeCloseTo(
      Math.max(
        0,
        (player?.costToday ?? 0) - (player?.revenueToday ?? 0),
      ),
      8,
    );
  });

  it('generates a distressed offer at D90 and accepts it canonically no earlier than D91', () => {
    const rival = makeRival({
      id: 'distressed-rival',
      strategy: 'enterprise',
      hype: 0,
      company: makeCompany({
        cash: -100_000,
        gpus: 0,
        rentedGpus: 0,
        hype: 0,
        ownershipFraction: 1,
      }),
      decision: {
        policyId: 'distressed-policy',
        cadenceDays: 1,
        nextDecisionDay: 91,
        modelCounter: 1,
        activeProgram: 'enterprise',
        marketMemory: [],
      },
      finance: {
        current: emptyLedger({
          opex: 10_000_000,
        }),
      },
    });
    const d90 = runDay(
      makeState({
        dayOfQuarter: 90,
        rivals: [rival],
      }),
      [],
    );
    const afterClose = d90.state.rivals[0];
    const offer = afterClose.pendingOffer;

    expect(d90.actorActions).not.toContainEqual(
      expect.objectContaining({
        actorId: rival.id,
        action: { type: 'acceptFunding' },
      }),
    );
    expect(offer).toBeDefined();
    expect(afterClose.finance.lastClosed).toMatchObject({
      quarter: 1,
      closedDay: 90,
      realizedNet: expect.any(Number),
      offer,
    });

    const d91 = runDay(d90.state, []);
    const acceptance = d91.actorActions.find(
      (entry) =>
        entry.actorId === rival.id &&
        entry.action.type === 'acceptFunding',
    );
    const funded = d91.state.rivals[0];
    const decision = d91.rivalDecisions.find(
      (entry) => entry.actorId === rival.id,
    );

    expect(acceptance).toMatchObject({
      origin: 'rival',
      outcome: 'accepted',
      action: { type: 'acceptFunding' },
    });
    expect(funded.company.ownershipFraction).toBeCloseTo(0.85, 10);
    expect(funded.lastRoundValuation).toBe(offer?.valuation);
    expect(funded.pendingOffer).toBeUndefined();
    expect(funded.decision.capitalResponse).toMatchObject({
      outcome: 'accepted',
      evidenceQuarter: 1,
      evidenceDay: 90,
    });
    expect(decision).toMatchObject({
      fundingRuleId: 'cash-distress-accept',
      fundingEvidenceQuarter: 1,
      fundingEvidenceDay: 90,
    });
  });

  it('holds a healthy hype-driven offer while still exposing the judgment', () => {
    const offer = {
      amount: 15_000_000,
      equityFraction: 0.15,
      valuation: 100_000_000,
      downRound: false,
    };
    const rival = makeRival({
      id: 'healthy-rival',
      hype: 70,
      pendingOffer: offer,
      decision: {
        policyId: 'healthy-policy',
        cadenceDays: 7,
        nextDecisionDay: 91,
        modelCounter: 1,
        activeProgram: 'frontier',
        marketMemory: [],
      },
      finance: {
        current: emptyLedger({ quarter: 2 }),
        lastClosed: {
          quarter: 1,
          revenue: 8_000_000,
          opex: 0,
          research: 0,
          rent: 0,
          dataLicenses: 0,
          closedDay: 90,
          recurringCostsTotal: 3_000_000,
          realizedNet: 5_000_000,
          netBurn: 0,
          runwayQuarters: null,
          valuation: 100_000_000,
          cash: 40_000_000,
          ownershipFraction: 1,
          offer,
        },
      },
    });
    const result = runDay(
      makeState({
        quarter: 2,
        dayOfQuarter: 1,
        rivals: [rival],
      }),
      [],
    );

    expect(
      result.actorActions.some(
        (entry) =>
          entry.actorId === rival.id &&
          entry.action.type === 'acceptFunding',
      ),
    ).toBe(false);
    expect(result.state.rivals[0].pendingOffer).toEqual(offer);
    expect(result.state.rivals[0].company.ownershipFraction).toBe(1);
    expect(result.state.rivals[0].decision.capitalResponse).toMatchObject({
      outcome: 'held',
      ruleId: 'profitable-quarter-hold',
      evidenceQuarter: 1,
      evidenceDay: 90,
      runwayQuarters: null,
    });
  });

  it('does not turn a migrated mid-quarter partial book into funding evidence', () => {
    const normalized = normalizeRival(
      makeLegacyRival(),
      4,
      45,
    );
    const valuationBefore = normalized.company.valuation;

    expect(normalized.finance).toEqual({
      current: emptyLedger({
        quarter: 4,
        complete: false,
      }),
    });

    let state = makeState({
      quarter: 4,
      dayOfQuarter: 45,
      rivals: [normalized],
    });
    let q4Close = runDay(state, []);
    while (!q4Close.quarterReport) {
      q4Close = runDay(q4Close.state, []);
    }

    const afterPartialClose = q4Close.state.rivals[0];
    expect(afterPartialClose.company.valuation).toBe(
      valuationBefore,
    );
    expect(afterPartialClose.pendingOffer).toBeUndefined();
    expect(afterPartialClose.finance.lastClosed).toBeUndefined();
    expect(afterPartialClose.finance.current).toEqual(
      emptyLedger({ quarter: 5 }),
    );
    expect(
      q4Close.quarterReport.actorFinance.some(
        (entry) => entry.actorId === normalized.id,
      ),
    ).toBe(false);

    state = q4Close.state;
    let q5Close = runDay(state, []);
    while (!q5Close.quarterReport) {
      q5Close = runDay(q5Close.state, []);
    }

    expect(q5Close.state.rivals[0].finance.lastClosed).toMatchObject({
      quarter: 5,
      closedDay: 450,
    });
    expect(
      q5Close.quarterReport.actorFinance.some(
        (entry) => entry.actorId === normalized.id,
      ),
    ).toBe(true);
  });
});

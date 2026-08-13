import { describe, expect, it } from 'vitest';
import {
  DAYS_PER_QUARTER,
  ECOSYSTEM_WIN_THRESHOLD,
  GAME_LENGTH_QUARTERS,
  OPERATING_COLLAPSE_MIN_QUARTER,
  TRUST_RECOVERY_NO_OUTAGE,
  TRUST_WIN_THRESHOLD,
} from '../../src/engine/constants';
import {
  evaluateEnding,
  resolveEndingForDay,
  resolveEndingForDayResult,
} from '../../src/engine/endings';
import { runDay, runQuarter } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import { makeModel, makeRival, makeState } from './fixtures';

const ADOPTED = { marketShare: 0.08 };

describe('trust recovery', () => {
  it('rebuilds trust after a flawless serving quarter', () => {
    const state = makeState();
    state.company.trust = 40;
    const { state: next } = runQuarter(state, []);
    expect(next.company.trust).toBeCloseTo(40 + TRUST_RECOVERY_NO_OUTAGE, 6);
  });

  it('does not recover trust in a quarter with unserved demand', () => {
    const state = makeState({
      trainingRuns: [
        {
          id: 'run-1',
          kind: 'pretrain',
          modelId: 'mt',
          reservedGpus: 85,
          targetGpuDays: 1_000_000,
          investedGpuDays: 0,
        },
      ],
      models: [
        makeModel(),
        makeModel({ id: 'mt', name: 'Big', status: 'training', demandBase: 0 }),
      ],
    });
    state.company.trust = 40;
    const { state: next } = runQuarter(state, []);
    expect(next.company.trust).toBeLessThan(40);
  });

  it('caps trust at 100', () => {
    const state = makeState();
    state.company.trust = 99.5;
    const { state: next } = runQuarter(state, []);
    expect(next.company.trust).toBeLessThanOrEqual(100);
  });
});

describe('evaluateEnding', () => {
  it('bankruptcy trumps everything', () => {
    const state = makeState();
    state.company.cash = -1;
    expect(evaluateEnding(state, { marketShare: 0 }).primary).toBe('bankrupt');
  });

  it('crowns the frontier lab at benchmark rank 1', () => {
    const state = makeState({ rivals: [makeRival({ capability: 40 })] });
    const evaluation = evaluateEnding(state, ADOPTED); // player capability 50 beats 40
    expect(evaluation.achieved).toContain('frontierLab');
  });

  it('crowns the efficient utility at price/perf rank 1 even when behind on benchmarks', () => {
    const state = makeState({
      models: [makeModel({ price: 2 })], // 50/2 = 25
      rivals: [makeRival({ capability: 80, price: 25 })], // 3.2
    });
    const evaluation = evaluateEnding(state, ADOPTED);
    expect(evaluation.achieved).toContain('efficientUtility');
    expect(evaluation.achieved).not.toContain('frontierLab');
  });

  it('crowns the open ecosystem on adoption', () => {
    const state = makeState({ rivals: [makeRival({ capability: 99 })] });
    state.company.ecosystem = ECOSYSTEM_WIN_THRESHOLD;
    expect(evaluateEnding(state, ADOPTED).achieved).toContain('openEcosystem');
  });

  it('crowns an emergent trusted enterprise without requiring a prescribed build chain', () => {
    const state = makeState({
      models: [makeModel({ demandBase: 300_000 })],
      rivals: [makeRival({ capability: 99 })],
      // Licensed provenance is a useful enterprise lever, not an ending key.
      dataSources: [],
    });
    state.company.trust = TRUST_WIN_THRESHOLD;
    // run rate 300,000 * $10 = $3M > opex ($1.5M + 100 * $6k = $2.1M)
    expect(evaluateEnding(state, ADOPTED).achieved).toContain('trustedEnterprise');
  });

  it('denies the enterprise crown to an unprofitable high-trust lab', () => {
    const state = makeState({ rivals: [makeRival({ capability: 99 })] });
    state.company.trust = 90;
    // run rate 50,000 * $10 = $500k < $2.1M opex
    expect(evaluateEnding(state, ADOPTED).achieved).not.toContain('trustedEnterprise');
  });

  it('uses the settled subscription book as v0.6 enterprise run-rate evidence', () => {
    const state = createInitialState(606_990);
    state.company.trust = TRUST_WIN_THRESHOLD;
    for (const model of state.models) model.demandBase = 0;
    state.lastClosedFinance = {
      quarter: 12,
      closedDay: 1_080,
      revenue: 2_100_001,
      opex: 2_100_000,
      research: 0,
      rent: 0,
      dataLicenses: 0,
      recurringCostsTotal: 2_100_000,
      realizedNet: 1,
      netBurn: 0,
      runwayQuarters: null,
      valuation: state.company.valuation,
      cash: state.company.cash,
      ownershipFraction: state.company.ownershipFraction,
    };

    expect(evaluateEnding(state, ADOPTED).achieved).toContain(
      'trustedEnterprise',
    );
  });

  it('keeps the v0.5 enterprise crown on its exact legacy demand projection', () => {
    const state = makeState({
      models: [makeModel({ demandBase: 300_000 })],
      rivals: [makeRival({ capability: 99 })],
    });
    state.company.trust = TRUST_WIN_THRESHOLD;
    state.lastClosedFinance = {
      quarter: 12,
      closedDay: 1_080,
      revenue: 1,
      opex: 0,
      research: 0,
      rent: 0,
      dataLicenses: 0,
      recurringCostsTotal: 0,
      realizedNet: 1,
      netBurn: 0,
      runwayQuarters: null,
      valuation: state.company.valuation,
      cash: state.company.cash,
      ownershipFraction: state.company.ownershipFraction,
    };

    expect(evaluateEnding(state, ADOPTED).achieved).toContain(
      'trustedEnterprise',
    );
  });

  // Cycle 2: winning has to pay. A crown says "this is what a won run looks
  // like", so it cannot be handed to a lab whose last closed quarter lost
  // money — however big it got.
  describe('crowns require sound books', () => {
    function crowningState(realizedNet: number) {
      const state = makeState({ rivals: [makeRival({ capability: 40 })] });
      state.lastClosedFinance = {
        quarter: 12,
        closedDay: 1_080,
        revenue: 10_000_000,
        opex: 10_000_000 - realizedNet,
        research: 0,
        rent: 0,
        dataLicenses: 0,
        recurringCostsTotal: 10_000_000 - realizedNet,
        realizedNet,
        netBurn: Math.max(0, -realizedNet),
        runwayQuarters: realizedNet < 0 ? 2 : null,
        valuation: 50_000_000,
        cash: state.company.cash,
        ownershipFraction: 1,
      };
      return state;
    }

    it('grants the crown when the last closed quarter broke even or better', () => {
      expect(evaluateEnding(crowningState(0), ADOPTED).achieved).toContain(
        'frontierLab',
      );
      expect(
        evaluateEnding(crowningState(4_000_000), ADOPTED).achieved,
      ).toContain('frontierLab');
    });

    it('denies every crown to a lab whose last closed quarter bled', () => {
      const evaluation = evaluateEnding(crowningState(-1), ADOPTED);
      expect(evaluation.achieved).toEqual([]);
      expect(evaluation.primary).toBe('alsoRan');
    });

    it('does not invent a failure when no quarter has closed yet', () => {
      // No settled book is no evidence of bleeding, not evidence of it.
      const state = makeState({ rivals: [makeRival({ capability: 40 })] });
      expect(state.lastClosedFinance).toBeUndefined();
      expect(evaluateEnding(state, ADOPTED).achieved).toContain('frontierLab');
    });

    it('leaves the failure endings alone', () => {
      const irrelevant = crowningState(-1);
      irrelevant.quarter = 13;
      expect(evaluateEnding(irrelevant, { marketShare: 0 }).primary).toBe(
        'marketIrrelevance',
      );
      const broke = crowningState(5_000_000);
      broke.company.cash = -1;
      expect(evaluateEnding(broke, ADOPTED).primary).toBe('bankrupt');
    });
  });

  it('labels a surviving lab with no crown an also-ran', () => {
    // Rival must lead BOTH boards: capability 99 at $5 = 19.8 capability/$
    const state = makeState({ rivals: [makeRival({ capability: 99, price: 5 })] });
    const evaluation = evaluateEnding(state, ADOPTED);
    expect(evaluation.primary).toBe('alsoRan');
    expect(evaluation.achieved).toEqual([]);
  });
});

// The run-over policy is engine law, not a UI detail: every driver (the React
// tick loop and the headless autoplay harness) must stop a run on exactly the
// same day, or harness telemetry stops describing the game people play.
describe('resolveEndingForDay', () => {
  const MID_QUARTER = { marketShare: 0, quarterClosed: false };
  const QUARTER_CLOSE = { marketShare: 0, quarterClosed: true };

  function collapsingState(): ReturnType<typeof makeState> {
    // Quarter 7 in progress = six completed quarters, the collapse floor.
    const state = makeState({
      quarter: OPERATING_COLLAPSE_MIN_QUARTER + 1,
      models: [makeModel({ demandBase: 0 })],
      rivals: [makeRival({ capability: 99, price: 5 })],
    });
    state.company.trust = 20;
    return state;
  }

  it('ends a run the instant cash goes negative, mid-quarter', () => {
    const state = makeState();
    state.company.cash = -1;
    expect(resolveEndingForDay(state, MID_QUARTER)?.primary).toBe('bankrupt');
  });

  it('defers an operating collapse detected mid-quarter', () => {
    const state = collapsingState();
    expect(evaluateEnding(state, MID_QUARTER).primary).toBe('operatingCollapse');
    expect(resolveEndingForDay(state, MID_QUARTER)).toBeUndefined();
  });

  it('fires the deferred operating collapse when the quarter closes', () => {
    const state = collapsingState();
    const ending = resolveEndingForDay(state, QUARTER_CLOSE);
    expect(ending?.primary).toBe('operatingCollapse');
    expect(ending).toEqual(evaluateEnding(state, QUARTER_CLOSE));
  });

  it('keeps a solvent, non-collapsing lab running at a quarter close', () => {
    const state = makeState({ rivals: [makeRival({ capability: 99, price: 5 })] });
    expect(evaluateEnding(state, { marketShare: 0.08 }).primary).toBe('alsoRan');
    expect(
      resolveEndingForDay(state, { marketShare: 0.08, quarterClosed: true }),
    ).toBeUndefined();
  });

  it('withholds a crown earned before the final quarter', () => {
    const state = makeState({ quarter: 5, rivals: [makeRival({ capability: 40 })] });
    expect(evaluateEnding(state, { marketShare: 0.08 }).achieved).toContain(
      'frontierLab',
    );
    expect(
      resolveEndingForDay(state, { marketShare: 0.08, quarterClosed: true }),
    ).toBeUndefined();
  });

  it('ends the run once the game horizon is passed', () => {
    const state = makeState({
      quarter: GAME_LENGTH_QUARTERS + 1,
      rivals: [makeRival({ capability: 40 })],
    });
    const ending = resolveEndingForDay(state, {
      marketShare: 0.08,
      quarterClosed: true,
    });
    expect(ending?.achieved).toContain('frontierLab');
    // The horizon is terminal even if the caller has not closed books yet.
    expect(
      resolveEndingForDay(state, { marketShare: 0.08, quarterClosed: false }),
    ).toEqual(ending);
  });
});

describe('resolveEndingForDayResult', () => {
  it('reads share and quarter closure straight off a day result', () => {
    const state = makeState();
    state.company.cash = 1;
    const result = runDay(state, []);
    expect(result.state.company.cash).toBeLessThan(0);
    expect(resolveEndingForDayResult(result)?.primary).toBe('bankrupt');
  });

  it('leaves a quiet day open', () => {
    expect(resolveEndingForDayResult(runDay(makeState(), []))).toBeUndefined();
  });

  it('defers collapse to the day the quarter report lands', () => {
    const state = makeState({
      quarter: 6,
      dayOfQuarter: DAYS_PER_QUARTER - 1,
      models: [makeModel({ demandBase: 0 })],
      rivals: [makeRival({ capability: 99, price: 5 })],
    });
    state.company.trust = 20;

    const midQuarter = runDay(state, []);
    expect(midQuarter.quarterReport).toBeUndefined();
    expect(resolveEndingForDayResult(midQuarter)).toBeUndefined();

    const close = runDay(midQuarter.state, []);
    expect(close.quarterReport?.quarter).toBe(6);
    expect(resolveEndingForDayResult(close)?.primary).toBe('operatingCollapse');
  });
});

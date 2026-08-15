import { afterEach, describe, expect, it, vi } from 'vitest';
import { LEGACY_V06_RULESET_ID } from '../../src/engine/core/rules';
import { createInitialState } from '../../src/engine/state';
import { runDay } from '../../src/engine/simulation';
import { emptyDailyMarketSeries } from '../../src/ui/dailyMarketSeries';
import {
  V06_PERFORMANCE_BUDGETS,
  evaluateV06Performance,
  measureV06Performance,
  summarizeDayDurations,
  type V06PerformanceMeasurement,
} from '../../src/performance/v06Performance';
import {
  parseV06PerformanceCli,
  renderV06PerformanceCommand,
} from '../../src/performance/v06PerformanceCli';

function clock(...readings: number[]): { now(): number } {
  let index = 0;
  return {
    now(): number {
      const reading = readings[index];
      if (reading === undefined) {
        throw new Error(`performance clock exhausted at call ${index + 1}`);
      }
      index += 1;
      return reading;
    },
  };
}

function measurement(
  overrides: Partial<V06PerformanceMeasurement> = {},
): V06PerformanceMeasurement {
  return {
    rulesetId: 'v0.6.0',
    difficultyId: 'challenger',
    policyId: 'open',
    seed: 7,
    daysRequested: 1_080,
    daysExecuted: 1_080,
    endingDay: 1_080,
    dayDurationsMs: [1, 2, 3],
    meanDayMs: 2,
    p95DayMs: 3,
    totalRunMs: 4_000,
    cohortHighWaterMark: 256,
    lateAction: {
      day: 1_081,
      type: 'setDataPolicy',
      boundary: 'ui-store',
      outcome: 'accepted',
      durationMs: 5,
      retentionBefore: 'zero-retention',
      retentionAfter: 'opt-in-retention',
    },
    ...overrides,
  };
}

describe('v0.6 performance metric contracts', () => {
  it('uses an immutable arithmetic mean and nearest-rank p95', () => {
    const samples = Object.freeze([20, 1, 4, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12,
      13, 14, 15, 16, 17, 18, 19]);

    const summary = summarizeDayDurations(samples);

    expect(summary).toEqual({ meanMs: 10.5, p95Ms: 19 });
    expect(samples).toEqual([20, 1, 4, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12,
      13, 14, 15, 16, 17, 18, 19]);
  });

  it('enforces strict time budgets, an inclusive cohort cap, Node 26, and a complete horizon', () => {
    const result = evaluateV06Performance(
      measurement({
        meanDayMs: V06_PERFORMANCE_BUDGETS.meanDayMs,
        p95DayMs: V06_PERFORMANCE_BUDGETS.p95DayMs,
        totalRunMs: V06_PERFORMANCE_BUDGETS.totalRunMs,
        cohortHighWaterMark: V06_PERFORMANCE_BUDGETS.cohortHighWaterMark,
        lateAction: {
          day: 1_081,
          type: 'setDataPolicy',
          boundary: 'ui-store',
          outcome: 'accepted',
          durationMs: V06_PERFORMANCE_BUDGETS.lateActionMs,
          retentionBefore: 'zero-retention',
          retentionAfter: 'opt-in-retention',
        },
      }),
      { nodeMajor: 26 },
    );

    expect(result.passed).toBe(false);
    expect(result.violations.map((violation) => violation.gate)).toEqual([
      'mean-day-ms',
      'p95-day-ms',
      'total-run-ms',
      'late-action-ms',
    ]);
    expect(
      result.violations.some(
        (violation) => violation.gate === 'cohort-high-water-mark',
      ),
    ).toBe(false);

    const runtimeFailure = evaluateV06Performance(
      measurement({ daysExecuted: 1_079, endingDay: 1_079 }),
      { nodeMajor: 25 },
    );
    expect(runtimeFailure.violations.map((violation) => violation.gate)).toEqual(
      expect.arrayContaining(['complete-horizon', 'node-major']),
    );

    const noEffect = evaluateV06Performance(
      measurement({
        lateAction: {
          day: 1_081,
          type: 'setDataPolicy',
          boundary: 'ui-store',
          outcome: 'accepted',
          durationMs: 5,
          retentionBefore: 'zero-retention',
          retentionAfter: 'zero-retention',
        },
      }),
      { nodeMajor: 26 },
    );
    expect(noEffect.violations.map((violation) => violation.gate)).toContain(
      'late-action-effect',
    );
  });

  it('measures real engine days and one accepted late Users/Data canonical action through an injected clock', () => {
    const options = Object.freeze({
      seed: 7,
      policyId: 'open',
      difficultyId: 'challenger' as const,
      days: 2,
    });

    const result = measureV06Performance(
      options,
      clock(0, 1, 3, 4, 7, 10, 10.5, 11.5),
    );

    expect(options).toEqual({
      seed: 7,
      policyId: 'open',
      difficultyId: 'challenger',
      days: 2,
    });
    expect(result).toMatchObject({
      rulesetId: 'v0.6.0',
      difficultyId: 'challenger',
      policyId: 'open',
      seed: 7,
      daysRequested: 2,
      daysExecuted: 2,
      dayDurationsMs: [2, 0.5],
      meanDayMs: 1.25,
      p95DayMs: 2,
      totalRunMs: 11.5,
      lateAction: {
        day: 2,
        type: 'setDataPolicy',
        boundary: 'engine',
        outcome: 'accepted',
        durationMs: 3,
      },
    });
    expect(result.lateAction.retentionAfter).not.toBe(
      result.lateAction.retentionBefore,
    );
    expect(result.cohortHighWaterMark).toBeLessThanOrEqual(256);
    expect(Object.isFrozen(result)).toBe(true);
  });
});

class MemoryStorage implements Storage {
  readonly #values = new Map<string, string>();

  get length(): number {
    return this.#values.size;
  }

  clear(): void {
    this.#values.clear();
  }

  getItem(key: string): string | null {
    return this.#values.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.#values.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.#values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.#values.set(key, value);
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('v0.6 real Users/Data store action boundary', () => {
  it('includes synchronous state, receipt, save, and telemetry work without waiting for fetch', async () => {
    vi.resetModules();
    vi.stubGlobal('localStorage', new MemoryStorage());
    vi.stubGlobal('sessionStorage', new MemoryStorage());
    const fetchMock = vi.fn(async () => new Response(undefined, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    const state = createInitialState(60_602, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    state.quarter = 11;
    state.dayOfQuarter = 1;
    const lateDay = runDay(state, []);
    const quarterState = createInitialState(60_602, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    quarterState.quarter = 10;
    quarterState.dayOfQuarter = 90;
    const quarterClose = runDay(quarterState, []);
    const report = quarterClose.quarterReport;
    if (!report) throw new Error('Missing quarter-close fixture report.');
    const { measureV06StoreAction } = await import(
      '../../src/performance/v06StoreAction'
    );

    const result = measureV06StoreAction(
      state,
      { type: 'setDataPolicy', retention: 'zero-retention' },
      clock(100, 106),
      {
        reports: [report],
        history: [
          {
            quarter: report.quarter,
            cash: state.company.cash,
            revenue: 1,
            burn: 2,
            trust: state.company.trust,
            hype: state.company.hype,
            ecosystem: state.company.ecosystem,
            valuation: state.company.valuation,
            benchmarkRank: report.benchmarkRank,
            pricePerfRank: report.pricePerfRank,
          },
        ],
        lastDay: lateDay.dayStats,
        lastUserEconomy: lateDay.userEconomy,
        lastDataEconomy: lateDay.dataEconomy,
        dailySeries: Array.from({ length: 180 }, () => lateDay.dayStats),
        marketSeries: emptyDailyMarketSeries(),
        labEvents: [],
        notices: [],
        feed: [],
      },
    );

    expect(result).toMatchObject({
      boundary: 'ui-store',
      durationMs: 6,
      outcome: 'accepted',
      retentionBefore: 'opt-in-retention',
      retentionAfter: 'zero-retention',
    });
    expect(result.state).toBe(result.storeState);
    expect(result.lastReceipt).toMatchObject({
      actionType: 'setDataPolicy',
      title: 'Data policy updated',
    });
    expect(localStorage.getItem('agi-tycoon-save-v3')).not.toBeNull();
    expect(sessionStorage.getItem('agi-tycoon-telemetry-v1')).not.toBeNull();
    const saved = JSON.parse(localStorage.getItem('agi-tycoon-save-v3')!);
    expect(saved.presentation.reports).toHaveLength(1);
    expect(saved.presentation.history).toHaveLength(1);
    expect(saved.presentation.dailySeries).toHaveLength(180);
    expect(saved.presentation.lastUserEconomy.day).toBe(lateDay.dayStats.day);
    expect(saved.presentation.lastDataEconomy.day).toBe(lateDay.dayStats.day);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('v0.6 performance CLI contract', () => {
  it('defaults to one isolated complete maintained-policy run and renders its exact command', () => {
    const options = parseV06PerformanceCli([], {
      cwd: '/repo',
      measuredAt: '2026-08-12T18:00:00.000Z',
    });

    expect(options).toEqual({
      help: false,
      seed: 60_602,
      policyId: 'consumer-flywheel',
      difficultyId: 'challenger',
      days: 1_080,
      outFile:
        '/repo/telemetry/performance/v0.6.0-alpha.1-challenger-consumer-flywheel-seed60602.json',
      measuredAt: '2026-08-12T18:00:00.000Z',
    });
    expect(renderV06PerformanceCommand(options)).toBe(
      "npm run performance:v06 -- --seed 60602 --policy consumer-flywheel --difficulty challenger --out '/repo/telemetry/performance/v0.6.0-alpha.1-challenger-consumer-flywheel-seed60602.json'",
    );
  });

  it('rejects a partial horizon and non-maintained policy', () => {
    expect(() => parseV06PerformanceCli(['--days', '90'])).toThrow(
      '--days must be exactly 1080',
    );
    expect(() =>
      parseV06PerformanceCli(['--policy', 'compute-hungry']),
    ).toThrow('Unknown maintained policy');
  });
});

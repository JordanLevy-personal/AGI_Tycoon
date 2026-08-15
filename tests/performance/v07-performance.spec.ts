import { afterEach, describe, expect, it, vi } from 'vitest';
import { V07_RULESET_ID } from '../../src/engine/core/rules';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import { decodeTelemetryStorage } from '../../src/telemetry/storageCodec';
import { emptyDailyMarketSeries } from '../../src/ui/dailyMarketSeries';
import {
  V07_PERFORMANCE_BUDGETS,
  V07_PERFORMANCE_LATE_ACTION,
  evaluateV07Performance,
  measureV07Performance,
  summarizeV07DayDurations,
  type V07PerformanceMeasurement,
} from '../../src/performance/v07Performance';
import {
  parseV07PerformanceCli,
  renderV07PerformanceCommand,
} from '../../src/performance/v07PerformanceCli';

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
  overrides: Partial<V07PerformanceMeasurement> = {},
): V07PerformanceMeasurement {
  return {
    rulesetId: V07_RULESET_ID,
    difficultyId: 'challenger',
    policyId: 'consumer-flywheel',
    seed: 60_602,
    daysRequested: 1_080,
    daysExecuted: 1_080,
    endingDay: 1_080,
    dayDurationsMs: [1, 2, 3],
    meanDayMs: 2,
    p95DayMs: 3,
    totalRunMs: 4_000,
    cohortHighWaterMark: 256,
    lateAction: {
      day: 1_080,
      type: 'startResearchProgram',
      definitionId: 'architecture-recipes',
      boundary: 'ui-store',
      outcome: 'accepted',
      durationMs: 5,
      programCountBefore: 0,
      programCountAfter: 1,
      startedProgramId: 'player-research-000001',
    },
    ...overrides,
  };
}

describe('v0.7 performance metric contracts', () => {
  it('uses an immutable arithmetic mean and nearest-rank p95', () => {
    const samples = Object.freeze([
      20, 1, 4, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18,
      19,
    ]);

    const summary = summarizeV07DayDurations(samples);

    expect(summary).toEqual({ meanMs: 10.5, p95Ms: 19 });
    expect(samples).toEqual([
      20, 1, 4, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18,
      19,
    ]);
  });

  it('keeps strict timing, identity, horizon, cohort, and late-action gates', () => {
    expect(V07_PERFORMANCE_LATE_ACTION).toEqual({
      type: 'startResearchProgram',
      definitionId: 'architecture-recipes',
      cashBudgetPerDay: 25_000,
      computeBudgetPerDay: 4,
      requestedTalentCapacity: 2,
    });

    const result = evaluateV07Performance(
      measurement({
        meanDayMs: V07_PERFORMANCE_BUDGETS.meanDayMs,
        p95DayMs: V07_PERFORMANCE_BUDGETS.p95DayMs,
        totalRunMs: V07_PERFORMANCE_BUDGETS.totalRunMs,
        cohortHighWaterMark: V07_PERFORMANCE_BUDGETS.cohortHighWaterMark,
        lateAction: {
          day: 1_080,
          type: 'startResearchProgram',
          definitionId: 'architecture-recipes',
          boundary: 'ui-store',
          outcome: 'accepted',
          durationMs: V07_PERFORMANCE_BUDGETS.lateActionMs,
          programCountBefore: 0,
          programCountAfter: 1,
          startedProgramId: 'player-research-000001',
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

    const identityFailure = evaluateV07Performance(
      measurement({ rulesetId: 'v0.6.0' }),
      { nodeMajor: 26 },
    );
    expect(identityFailure.violations.map(({ gate }) => gate)).toContain(
      'ruleset-id',
    );

    const runtimeFailure = evaluateV07Performance(
      measurement({ daysExecuted: 1_079, endingDay: 1_079 }),
      { nodeMajor: 25 },
    );
    expect(runtimeFailure.violations.map(({ gate }) => gate)).toEqual(
      expect.arrayContaining(['complete-horizon', 'node-major']),
    );

    const noEffect = evaluateV07Performance(
      measurement({
        lateAction: {
          day: 1_080,
          type: 'startResearchProgram',
          definitionId: 'architecture-recipes',
          boundary: 'ui-store',
          outcome: 'accepted',
          durationMs: 5,
          programCountBefore: 0,
          programCountAfter: 0,
        },
      }),
      { nodeMajor: 26 },
    );
    expect(noEffect.violations.map(({ gate }) => gate)).toContain(
      'late-action-effect',
    );
  });

  it('measures explicit v0.7 days and one accepted late research action', () => {
    const options = Object.freeze({
      seed: 60_602,
      policyId: 'consumer-flywheel',
      difficultyId: 'challenger' as const,
      days: 2,
    });

    const result = measureV07Performance(
      options,
      clock(0, 1, 3, 4, 7, 10, 10.5, 11.5),
    );

    expect(options).toEqual({
      seed: 60_602,
      policyId: 'consumer-flywheel',
      difficultyId: 'challenger',
      days: 2,
    });
    expect(result).toMatchObject({
      rulesetId: V07_RULESET_ID,
      difficultyId: 'challenger',
      policyId: 'consumer-flywheel',
      seed: 60_602,
      daysRequested: 2,
      daysExecuted: 2,
      endingDay: null,
      dayDurationsMs: [2, 0.5],
      meanDayMs: 1.25,
      p95DayMs: 2,
      totalRunMs: 11.5,
      lateAction: {
        day: 2,
        type: 'startResearchProgram',
        definitionId: 'architecture-recipes',
        boundary: 'engine',
        outcome: 'accepted',
        durationMs: 3,
        programCountBefore: 0,
        programCountAfter: 1,
        startedProgramId: 'player-research-000001',
      },
    });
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

describe('v0.7 real Research store action boundary', () => {
  it('includes receipt, schema-five save, and telemetry work without waiting for fetch', async () => {
    vi.resetModules();
    vi.stubGlobal('localStorage', new MemoryStorage());
    vi.stubGlobal('sessionStorage', new MemoryStorage());
    const fetchMock = vi.fn(
      async () => new Response(undefined, { status: 204 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const state = createInitialState(60_702, { rulesetId: V07_RULESET_ID });
    state.quarter = 11;
    state.dayOfQuarter = 1;
    const lateDay = runDay(structuredClone(state), []);
    const lastResearchTalentFinance = lateDay.researchTalentFinance?.find(
      (record) => record.actorId === 'player' && record.research !== undefined,
    );
    const quarterState = createInitialState(60_702, {
      rulesetId: V07_RULESET_ID,
    });
    quarterState.quarter = 10;
    quarterState.dayOfQuarter = 90;
    const quarterClose = runDay(quarterState, []);
    const report = quarterClose.quarterReport;
    if (!report) throw new Error('Missing quarter-close fixture report.');
    const { measureV07StoreAction } = await import(
      '../../src/performance/v07StoreAction'
    );

    const result = measureV07StoreAction(
      state,
      V07_PERFORMANCE_LATE_ACTION,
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
        lastResearchTalentFinance,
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
      programCountBefore: 0,
      programCountAfter: 1,
      startedProgramId: 'player-research-000001',
    });
    expect(result.state).toBe(result.storeState);
    expect(result.lastReceipt).toMatchObject({
      actionType: 'startResearchProgram',
      title: 'Research program started',
    });
    expect(result.warnings).toEqual([]);
    expect(localStorage.getItem('agi-tycoon-save-v3')).not.toBeNull();
    const telemetryRaw = sessionStorage.getItem('agi-tycoon-telemetry-v1');
    expect(telemetryRaw).not.toBeNull();
    const saved = JSON.parse(localStorage.getItem('agi-tycoon-save-v3')!);
    expect(saved).toMatchObject({
      schemaVersion: 5,
      gameVersion: '0.7.0-alpha.1',
      state: {
        rulesetId: V07_RULESET_ID,
        research: {
          portfolio: {
            programs: [
              {
                id: 'player-research-000001',
                definitionId: 'architecture-recipes',
              },
            ],
          },
        },
      },
      presentation: { lastResearchTalentFinance },
    });
    const telemetry = decodeTelemetryStorage(telemetryRaw!) as {
      payload: {
        seed: number;
        rulesetId: string;
        difficultyId: string;
        eventMode: string;
        actions: Array<{
          day: number;
          actorId: string;
          origin: string;
          action: { type: string };
          status: string;
        }>;
      };
    };
    expect(telemetry.payload).toMatchObject({
      seed: state.seed,
      rulesetId: state.rulesetId,
      difficultyId: state.difficultyId,
      eventMode: state.eventsEnabled ? 'experimental' : 'off',
      actions: [
        {
          day: 901,
          actorId: 'player',
          origin: 'human',
          action: { type: 'startResearchProgram' },
          status: 'accepted',
        },
      ],
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('v0.7 performance CLI contract', () => {
  it('defaults to one isolated current-rules maintained-policy run', () => {
    const options = parseV07PerformanceCli([], {
      cwd: '/repo',
      measuredAt: '2026-08-15T08:00:00.000Z',
    });

    expect(options).toEqual({
      help: false,
      seed: 60_602,
      policyId: 'consumer-flywheel',
      difficultyId: 'challenger',
      days: 1_080,
      outFile:
        '/repo/telemetry/performance/v0.7.0-alpha.1-challenger-consumer-flywheel-seed60602.json',
      measuredAt: '2026-08-15T08:00:00.000Z',
    });
    expect(renderV07PerformanceCommand(options)).toBe(
      "npm run performance:v07 -- --seed 60602 --policy consumer-flywheel --difficulty challenger --out '/repo/telemetry/performance/v0.7.0-alpha.1-challenger-consumer-flywheel-seed60602.json'",
    );
  });

  it('rejects a partial horizon and non-maintained policy', () => {
    expect(() => parseV07PerformanceCli(['--days', '90'])).toThrow(
      '--days must be exactly 1080',
    );
    expect(() =>
      parseV07PerformanceCli(['--policy', 'compute-hungry']),
    ).toThrow('Unknown maintained policy');
  });
});

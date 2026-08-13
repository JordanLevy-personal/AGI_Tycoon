import { resolveEndingForDayResult } from '../engine/endings.js';
import {
  LEGACY_V06_RULESET_ID,
  type DifficultyId,
  type RulesetId,
} from '../engine/core/rules.js';
import { applyActions, runDay } from '../engine/simulation.js';
import { createInitialState, currentDay } from '../engine/state.js';
import type { DataRetention } from '../engine/data/contracts.js';
import type { DataEconomyDay } from '../engine/data/DataEconomySystem.js';
import type { UserEconomyDay } from '../engine/users/UserEconomySystem.js';
import type {
  ActorActionOutcome,
  DayStats,
  GameState,
  PlayerAction,
  QuarterReport,
} from '../engine/types.js';
import { decidesDaily, policyById } from '../harness/policies.js';
import {
  appendDailyMarketSeries,
  emptyDailyMarketSeries,
  type DailyMarketSeries,
} from '../ui/dailyMarketSeries.js';
import { collectLabEvents, type LabEvent } from '../ui/labEvents.js';
import { playerQuarterFinancials } from '../ui/quarterFinance.js';
import type { FeedItem, HistoryPoint } from '../ui/store.js';

export const V06_PERFORMANCE_BUDGETS = Object.freeze({
  days: 1_080,
  meanDayMs: 10,
  p95DayMs: 25,
  totalRunMs: 15_000,
  cohortHighWaterMark: 256,
  lateActionMs: 100,
  minimumLateActionDay: 900,
  nodeMajor: 26,
});

export interface PerformanceClock {
  now(): number;
}

export interface V06PerformanceOptions {
  readonly seed: number;
  readonly policyId: string;
  readonly difficultyId: DifficultyId;
  readonly days?: number;
}

export interface DayDurationSummary {
  readonly meanMs: number;
  readonly p95Ms: number;
}

export interface V06LateActionMeasurement {
  readonly day: number;
  readonly type: 'setDataPolicy';
  readonly boundary: 'engine' | 'ui-store';
  readonly outcome: ActorActionOutcome['outcome'];
  readonly durationMs: number;
  readonly retentionBefore: DataRetention;
  readonly retentionAfter: DataRetention;
}

export interface V06PerformanceMeasurement {
  readonly rulesetId: RulesetId;
  readonly difficultyId: DifficultyId;
  readonly policyId: string;
  readonly seed: number;
  readonly daysRequested: number;
  readonly daysExecuted: number;
  readonly endingDay: number | null;
  readonly dayDurationsMs: readonly number[];
  readonly meanDayMs: number;
  readonly p95DayMs: number;
  readonly totalRunMs: number;
  readonly cohortHighWaterMark: number;
  readonly lateAction: V06LateActionMeasurement;
}

export type V06PerformanceGate =
  | 'complete-horizon'
  | 'node-major'
  | 'mean-day-ms'
  | 'p95-day-ms'
  | 'total-run-ms'
  | 'cohort-high-water-mark'
  | 'late-action-day'
  | 'late-action-boundary'
  | 'late-action-outcome'
  | 'late-action-effect'
  | 'late-action-ms';

export interface V06PerformanceViolation {
  readonly gate: V06PerformanceGate;
  readonly observed: number | string;
  readonly operator: '<' | '<=' | '=' | '!=' | '>=';
  readonly limit: number | string;
}

export interface V06PerformanceEvaluation {
  readonly passed: boolean;
  readonly violations: readonly V06PerformanceViolation[];
}

export interface V06PerformanceRuntime {
  readonly nodeMajor: number;
}

export type V06MeasuredAction = Extract<
  PlayerAction,
  { type: 'setDataPolicy' }
>;

export interface V06LateActionResult {
  readonly state: GameState;
  readonly boundary: V06LateActionMeasurement['boundary'];
  readonly outcome: ActorActionOutcome['outcome'];
  readonly durationMs: number;
  readonly retentionBefore: DataRetention;
  readonly retentionAfter: DataRetention;
}

export interface V06LatePresentation {
  readonly reports: readonly QuarterReport[];
  readonly history: readonly HistoryPoint[];
  readonly lastDay?: DayStats;
  readonly lastUserEconomy?: UserEconomyDay;
  readonly lastDataEconomy?: DataEconomyDay;
  readonly dailySeries: readonly DayStats[];
  readonly marketSeries: DailyMarketSeries;
  readonly labEvents: readonly LabEvent[];
  readonly notices: readonly string[];
  readonly feed: readonly FeedItem[];
}

export interface V06LateActionRunner {
  measure(
    state: GameState,
    action: V06MeasuredAction,
    clock: PerformanceClock,
    presentation: V06LatePresentation,
  ): V06LateActionResult;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}

function elapsed(start: number, end: number): number {
  const duration = end - start;
  if (!Number.isFinite(duration) || duration < 0) {
    throw new Error('performance clock must return finite monotonic readings');
  }
  return duration;
}

export function summarizeDayDurations(
  samplesMs: readonly number[],
): DayDurationSummary {
  if (
    samplesMs.length === 0 ||
    samplesMs.some((sample) => !Number.isFinite(sample) || sample < 0)
  ) {
    throw new Error('day duration samples must be finite nonnegative values');
  }
  const sorted = [...samplesMs].sort((left, right) => left - right);
  const total = samplesMs.reduce((sum, sample) => sum + sample, 0);
  const p95Index = Math.ceil(sorted.length * 0.95) - 1;
  return Object.freeze({
    meanMs: total / samplesMs.length,
    p95Ms: sorted[p95Index]!,
  });
}

function playerRetention(state: GameState): DataRetention {
  const retention = state.dataEconomy.actors.find(
    (actor) => actor.actorId === 'player',
  )?.corpus.policy.retention;
  if (!retention) {
    throw new Error('current v0.6 state is missing the player data policy');
  }
  return retention;
}

function alternateRetention(current: DataRetention): DataRetention {
  return current === 'zero-retention'
    ? 'opt-in-retention'
    : 'zero-retention';
}

export const v06EngineActionRunner: V06LateActionRunner = Object.freeze({
  measure(
    state: GameState,
    action: V06MeasuredAction,
    clock: PerformanceClock,
    _presentation: V06LatePresentation,
  ): V06LateActionResult {
    const retentionBefore = playerRetention(state);
    const started = clock.now();
    const result = applyActions(state, [action]);
    const durationMs = elapsed(started, clock.now());
    return {
      state: result.state,
      boundary: 'engine',
      outcome: result.actorActions[0]?.outcome ?? 'rejected',
      durationMs,
      retentionBefore,
      retentionAfter: playerRetention(result.state),
    };
  },
});

export function measureV06Performance(
  options: V06PerformanceOptions,
  clock: PerformanceClock = globalThis.performance,
  lateActionRunner: V06LateActionRunner = v06EngineActionRunner,
): V06PerformanceMeasurement {
  const days = options.days ?? V06_PERFORMANCE_BUDGETS.days;
  if (!Number.isInteger(days) || days < 1) {
    throw new Error('performance measurement days must be a positive integer');
  }

  const runStarted = clock.now();
  const policy = policyById(options.policyId);
  const daily = decidesDaily(options.policyId);
  let state: GameState = createInitialState(options.seed, {
    rulesetId: LEGACY_V06_RULESET_ID,
    difficultyId: options.difficultyId,
    experimentalEvents: false,
  });
  let lastDay: DayStats | undefined;
  let endingDay: number | null = null;
  let daysExecuted = 0;
  let cohortHighWaterMark = state.userMarket.cohorts.length;
  const dayDurationsMs: number[] = [];
  let lateAction: V06LateActionMeasurement | undefined;
  const reports: QuarterReport[] = [];
  const history: HistoryPoint[] = [];
  const dailySeries: DayStats[] = [];
  let marketSeries = emptyDailyMarketSeries();
  const labEvents: LabEvent[] = [];
  const feed: FeedItem[] = [];
  let lastUserEconomy: UserEconomyDay | undefined;
  let lastDataEconomy: DataEconomyDay | undefined;

  const measureLateAction = (): void => {
    const retentionBefore = playerRetention(state);
    const action = {
      type: 'setDataPolicy' as const,
      retention: alternateRetention(retentionBefore),
    };
    const actionDay = currentDay(state);
    const actionResult = lateActionRunner.measure(state, action, clock, {
      reports,
      history,
      lastDay,
      lastUserEconomy,
      lastDataEconomy,
      dailySeries,
      marketSeries,
      labEvents,
      notices: [],
      feed,
    });
    state = actionResult.state;
    lateAction = {
      day: actionDay,
      type: action.type,
      boundary: actionResult.boundary,
      outcome: actionResult.outcome,
      durationMs: actionResult.durationMs,
      retentionBefore,
      retentionAfter: actionResult.retentionAfter,
    };
  };

  for (let index = 0; index < days; index += 1) {
    if (index === days - 1) {
      measureLateAction();
    }
    const actions =
      daily || state.dayOfQuarter === 1
        ? policy(state, state.quarter, lastDay)
        : [];
    const before = state;
    const dayStarted = clock.now();
    const result = runDay(state, actions);
    dayDurationsMs.push(elapsed(dayStarted, clock.now()));
    daysExecuted += 1;
    state = result.state;
    lastDay = result.dayStats;
    lastUserEconomy = result.userEconomy;
    lastDataEconomy = result.dataEconomy;
    dailySeries.push(result.dayStats);
    if (dailySeries.length > 180) dailySeries.shift();
    marketSeries = appendDailyMarketSeries(marketSeries, [result], 180);
    labEvents.push(
      ...collectLabEvents([
        {
          day: result.dayStats.day,
          before,
          after: result.state,
          actorActions: result.actorActions,
          events: result.events,
        },
      ]),
    );
    if (labEvents.length > 400) {
      labEvents.splice(0, labEvents.length - 400);
    }
    feed.push(
      ...result.events.map((event) => ({
        day: result.dayStats.day,
        ...event,
      })),
    );
    if (feed.length > 30) feed.splice(0, feed.length - 30);
    if (result.quarterReport) {
      reports.push(result.quarterReport);
      const financials = playerQuarterFinancials(result.quarterReport);
      history.push({
        quarter: result.quarterReport.quarter,
        cash: result.state.company.cash,
        revenue: financials.revenue,
        burn: financials.recurringCostsTotal,
        trust: result.state.company.trust,
        hype: result.state.company.hype,
        ecosystem: result.state.company.ecosystem,
        valuation: result.state.company.valuation,
        benchmarkRank: result.quarterReport.benchmarkRank,
        pricePerfRank: result.quarterReport.pricePerfRank,
      });
    }
    cohortHighWaterMark = Math.max(
      cohortHighWaterMark,
      state.userMarket.cohorts.length,
    );
    if (resolveEndingForDayResult(result)) {
      endingDay = result.dayStats.day;
      break;
    }
  }

  if (!lateAction) {
    measureLateAction();
  }
  if (!lateAction) {
    throw new Error('performance measurement did not execute its late action');
  }
  const totalRunMs = elapsed(runStarted, clock.now());
  const summary = summarizeDayDurations(dayDurationsMs);

  return deepFreeze({
    rulesetId: state.rulesetId,
    difficultyId: state.difficultyId,
    policyId: options.policyId,
    seed: options.seed,
    daysRequested: days,
    daysExecuted,
    endingDay,
    dayDurationsMs,
    meanDayMs: summary.meanMs,
    p95DayMs: summary.p95Ms,
    totalRunMs,
    cohortHighWaterMark,
    lateAction,
  });
}

export function evaluateV06Performance(
  measurement: V06PerformanceMeasurement,
  runtime: V06PerformanceRuntime,
): V06PerformanceEvaluation {
  const violations: V06PerformanceViolation[] = [];
  const add = (
    gate: V06PerformanceGate,
    observed: number | string,
    operator: V06PerformanceViolation['operator'],
    limit: number | string,
  ): void => {
    violations.push({ gate, observed, operator, limit });
  };

  if (
    measurement.daysRequested !== V06_PERFORMANCE_BUDGETS.days ||
    measurement.daysExecuted !== V06_PERFORMANCE_BUDGETS.days ||
    measurement.endingDay !== V06_PERFORMANCE_BUDGETS.days
  ) {
    add(
      'complete-horizon',
      `${measurement.daysExecuted}/${measurement.daysRequested}; ending ${String(measurement.endingDay)}`,
      '=',
      `${V06_PERFORMANCE_BUDGETS.days}/${V06_PERFORMANCE_BUDGETS.days}; ending ${V06_PERFORMANCE_BUDGETS.days}`,
    );
  }
  if (runtime.nodeMajor !== V06_PERFORMANCE_BUDGETS.nodeMajor) {
    add(
      'node-major',
      runtime.nodeMajor,
      '=',
      V06_PERFORMANCE_BUDGETS.nodeMajor,
    );
  }
  if (!(measurement.meanDayMs < V06_PERFORMANCE_BUDGETS.meanDayMs)) {
    add(
      'mean-day-ms',
      measurement.meanDayMs,
      '<',
      V06_PERFORMANCE_BUDGETS.meanDayMs,
    );
  }
  if (!(measurement.p95DayMs < V06_PERFORMANCE_BUDGETS.p95DayMs)) {
    add(
      'p95-day-ms',
      measurement.p95DayMs,
      '<',
      V06_PERFORMANCE_BUDGETS.p95DayMs,
    );
  }
  if (!(measurement.totalRunMs < V06_PERFORMANCE_BUDGETS.totalRunMs)) {
    add(
      'total-run-ms',
      measurement.totalRunMs,
      '<',
      V06_PERFORMANCE_BUDGETS.totalRunMs,
    );
  }
  if (
    !(
      measurement.cohortHighWaterMark <=
      V06_PERFORMANCE_BUDGETS.cohortHighWaterMark
    )
  ) {
    add(
      'cohort-high-water-mark',
      measurement.cohortHighWaterMark,
      '<=',
      V06_PERFORMANCE_BUDGETS.cohortHighWaterMark,
    );
  }
  if (!(measurement.lateAction.day >= V06_PERFORMANCE_BUDGETS.minimumLateActionDay)) {
    add(
      'late-action-day',
      measurement.lateAction.day,
      '>=',
      V06_PERFORMANCE_BUDGETS.minimumLateActionDay,
    );
  }
  if (measurement.lateAction.boundary !== 'ui-store') {
    add(
      'late-action-boundary',
      measurement.lateAction.boundary,
      '=',
      'ui-store',
    );
  }
  if (measurement.lateAction.outcome !== 'accepted') {
    add(
      'late-action-outcome',
      measurement.lateAction.outcome,
      '=',
      'accepted',
    );
  }
  if (
    measurement.lateAction.retentionAfter ===
    measurement.lateAction.retentionBefore
  ) {
    add(
      'late-action-effect',
      measurement.lateAction.retentionAfter,
      '!=',
      measurement.lateAction.retentionBefore,
    );
  }
  if (!(measurement.lateAction.durationMs < V06_PERFORMANCE_BUDGETS.lateActionMs)) {
    add(
      'late-action-ms',
      measurement.lateAction.durationMs,
      '<',
      V06_PERFORMANCE_BUDGETS.lateActionMs,
    );
  }

  return deepFreeze({ passed: violations.length === 0, violations });
}

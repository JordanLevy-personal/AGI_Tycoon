import { resolveEndingForDayResult } from '../engine/endings.js';
import {
  V07_RULESET_ID,
  type DifficultyId,
  type RulesetId,
} from '../engine/core/rules.js';
import { applyActions, runDay } from '../engine/simulation.js';
import { createInitialState, currentDay } from '../engine/state.js';
import type { DataEconomyDay } from '../engine/data/DataEconomySystem.js';
import type { UserEconomyDay } from '../engine/users/UserEconomySystem.js';
import type {
  ActorActionOutcome,
  ActorResearchTalentFinanceDay,
  DayStats,
  GameState,
  PlayerAction,
  QuarterReport,
} from '../engine/types.js';
import {
  decidesDaily,
  policyById,
} from '../harness/policies.js';
import { v07AutoplayResourceActions } from '../harness/autoplay.js';
import {
  appendDailyMarketSeries,
  emptyDailyMarketSeries,
  type DailyMarketSeries,
} from '../ui/dailyMarketSeries.js';
import { collectLabEvents, type LabEvent } from '../ui/labEvents.js';
import { playerQuarterFinancials } from '../ui/quarterFinance.js';
import type { FeedItem, HistoryPoint } from '../ui/store.js';

export const V07_PERFORMANCE_BUDGETS = Object.freeze({
  days: 1_080,
  meanDayMs: 10,
  p95DayMs: 25,
  totalRunMs: 15_000,
  cohortHighWaterMark: 256,
  lateActionMs: 100,
  minimumLateActionDay: 900,
  nodeMajor: 26,
});

export const V07_PERFORMANCE_LATE_ACTION = Object.freeze({
  type: 'startResearchProgram' as const,
  definitionId: 'architecture-recipes' as const,
  cashBudgetPerDay: 25_000,
  computeBudgetPerDay: 4,
  requestedTalentCapacity: 2,
});

export interface PerformanceClock {
  now(): number;
}

export interface V07PerformanceOptions {
  readonly seed: number;
  readonly policyId: string;
  readonly difficultyId: DifficultyId;
  readonly days?: number;
}

export interface V07DayDurationSummary {
  readonly meanMs: number;
  readonly p95Ms: number;
}

export type V07MeasuredAction = Extract<
  PlayerAction,
  { type: 'startResearchProgram' }
>;

export interface V07LateActionMeasurement {
  readonly day: number;
  readonly type: 'startResearchProgram';
  readonly definitionId: 'architecture-recipes';
  readonly boundary: 'engine' | 'ui-store';
  readonly outcome: ActorActionOutcome['outcome'];
  readonly durationMs: number;
  readonly programCountBefore: number;
  readonly programCountAfter: number;
  readonly startedProgramId?: string;
}

export interface V07PerformanceMeasurement {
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
  readonly lateAction: V07LateActionMeasurement;
}

export type V07PerformanceGate =
  | 'ruleset-id'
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

export interface V07PerformanceViolation {
  readonly gate: V07PerformanceGate;
  readonly observed: number | string;
  readonly operator: '<' | '<=' | '=' | '>=';
  readonly limit: number | string;
}

export interface V07PerformanceEvaluation {
  readonly passed: boolean;
  readonly violations: readonly V07PerformanceViolation[];
}

export interface V07PerformanceRuntime {
  readonly nodeMajor: number;
}

export interface V07LatePresentation {
  readonly reports: readonly QuarterReport[];
  readonly history: readonly HistoryPoint[];
  readonly lastDay?: DayStats;
  readonly lastUserEconomy?: UserEconomyDay;
  readonly lastDataEconomy?: DataEconomyDay;
  readonly lastResearchTalentFinance?: ActorResearchTalentFinanceDay;
  readonly dailySeries: readonly DayStats[];
  readonly marketSeries: DailyMarketSeries;
  readonly labEvents: readonly LabEvent[];
  readonly notices: readonly string[];
  readonly feed: readonly FeedItem[];
}

export interface V07LateActionResult {
  readonly state: GameState;
  readonly boundary: V07LateActionMeasurement['boundary'];
  readonly outcome: ActorActionOutcome['outcome'];
  readonly durationMs: number;
  readonly programCountBefore: number;
  readonly programCountAfter: number;
  readonly startedProgramId?: string;
}

export interface V07LateActionRunner {
  measure(
    state: GameState,
    action: V07MeasuredAction,
    clock: PerformanceClock,
    presentation: V07LatePresentation,
  ): V07LateActionResult;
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

export function summarizeV07DayDurations(
  samplesMs: readonly number[],
): V07DayDurationSummary {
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

function researchPrograms(state: Readonly<GameState>) {
  const programs = state.research.portfolio?.programs;
  if (!programs) {
    throw new Error('current v0.7 state is missing the research portfolio');
  }
  return programs;
}

function startedProgramId(
  before: Readonly<GameState>,
  after: Readonly<GameState>,
  definitionId: string,
): string | undefined {
  const previousIds = new Set(researchPrograms(before).map(({ id }) => id));
  return researchPrograms(after).find(
    (program) =>
      program.definitionId === definitionId && !previousIds.has(program.id),
  )?.id;
}

export const v07EngineActionRunner: V07LateActionRunner = Object.freeze({
  measure(
    state: GameState,
    action: V07MeasuredAction,
    clock: PerformanceClock,
    _presentation: V07LatePresentation,
  ): V07LateActionResult {
    const programCountBefore = researchPrograms(state).length;
    const started = clock.now();
    const result = applyActions(state, [action]);
    const durationMs = elapsed(started, clock.now());
    const newProgramId = startedProgramId(
      state,
      result.state,
      action.definitionId,
    );
    return {
      state: result.state,
      boundary: 'engine',
      outcome: result.actorActions[0]?.outcome ?? 'rejected',
      durationMs,
      programCountBefore,
      programCountAfter: researchPrograms(result.state).length,
      ...(newProgramId ? { startedProgramId: newProgramId } : {}),
    };
  },
});

function currentV07PolicyActions(
  state: Readonly<GameState>,
  policyId: string,
  policy: ReturnType<typeof policyById>,
  decidesEveryDay: boolean,
  lastDay: Readonly<DayStats> | undefined,
): PlayerAction[] {
  const scriptedActions =
    decidesEveryDay || state.dayOfQuarter === 1
      ? policy(state, state.quarter, lastDay)
      : [];
  const canonicalScriptedActions = scriptedActions.filter(
    ({ type }) =>
      type !== 'setResearchBudget' &&
      type !== 'setResearchFocus' &&
      type !== 'setResearchQueue',
  );
  return [
    ...canonicalScriptedActions,
    ...v07AutoplayResourceActions(state, policyId, {
      ...(lastDay ? { lastDay } : {}),
      plannedActions: canonicalScriptedActions,
    }),
  ];
}

function latestPlayerResearchSettlement(
  current: ActorResearchTalentFinanceDay | undefined,
  evidence: readonly ActorResearchTalentFinanceDay[],
): ActorResearchTalentFinanceDay | undefined {
  let latest = current;
  for (const record of evidence) {
    if (
      record.actorId !== 'player' ||
      record.actorKind !== 'player' ||
      !record.research ||
      (latest && record.day < latest.day)
    ) {
      continue;
    }
    latest = record;
  }
  return latest;
}

export function measureV07Performance(
  options: V07PerformanceOptions,
  clock: PerformanceClock = globalThis.performance,
  lateActionRunner: V07LateActionRunner = v07EngineActionRunner,
): V07PerformanceMeasurement {
  const days = options.days ?? V07_PERFORMANCE_BUDGETS.days;
  if (!Number.isInteger(days) || days < 1) {
    throw new Error('performance measurement days must be a positive integer');
  }

  const runStarted = clock.now();
  const policy = policyById(options.policyId);
  const decidesEveryDay = decidesDaily(options.policyId);
  let state: GameState = createInitialState(options.seed, {
    rulesetId: V07_RULESET_ID,
    difficultyId: options.difficultyId,
    experimentalEvents: false,
  });
  let lastDay: DayStats | undefined;
  let endingDay: number | null = null;
  let daysExecuted = 0;
  let cohortHighWaterMark = state.userMarket.cohorts.length;
  const dayDurationsMs: number[] = [];
  let lateAction: V07LateActionMeasurement | undefined;
  const reports: QuarterReport[] = [];
  const history: HistoryPoint[] = [];
  const dailySeries: DayStats[] = [];
  let marketSeries = emptyDailyMarketSeries();
  const labEvents: LabEvent[] = [];
  const feed: FeedItem[] = [];
  let lastUserEconomy: UserEconomyDay | undefined;
  let lastDataEconomy: DataEconomyDay | undefined;
  let lastResearchTalentFinance: ActorResearchTalentFinanceDay | undefined;

  const measureLateAction = (): void => {
    const actionDay = currentDay(state);
    const actionResult = lateActionRunner.measure(
      state,
      V07_PERFORMANCE_LATE_ACTION,
      clock,
      {
        reports,
        history,
        lastDay,
        lastUserEconomy,
        lastDataEconomy,
        lastResearchTalentFinance,
        dailySeries,
        marketSeries,
        labEvents,
        notices: [],
        feed,
      },
    );
    state = actionResult.state;
    lateAction = {
      day: actionDay,
      type: V07_PERFORMANCE_LATE_ACTION.type,
      definitionId: V07_PERFORMANCE_LATE_ACTION.definitionId,
      boundary: actionResult.boundary,
      outcome: actionResult.outcome,
      durationMs: actionResult.durationMs,
      programCountBefore: actionResult.programCountBefore,
      programCountAfter: actionResult.programCountAfter,
      ...(actionResult.startedProgramId
        ? { startedProgramId: actionResult.startedProgramId }
        : {}),
    };
  };

  for (let index = 0; index < days; index += 1) {
    if (index === days - 1) {
      measureLateAction();
    }
    const actions = currentV07PolicyActions(
      state,
      options.policyId,
      policy,
      decidesEveryDay,
      lastDay,
    );
    const before = state;
    const dayStarted = clock.now();
    const result = runDay(state, actions);
    dayDurationsMs.push(elapsed(dayStarted, clock.now()));
    daysExecuted += 1;
    state = result.state;
    lastDay = result.dayStats;
    lastUserEconomy = result.userEconomy;
    lastDataEconomy = result.dataEconomy;
    lastResearchTalentFinance = latestPlayerResearchSettlement(
      lastResearchTalentFinance,
      result.researchTalentFinance ?? [],
    );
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
  const summary = summarizeV07DayDurations(dayDurationsMs);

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

export function evaluateV07Performance(
  measurement: V07PerformanceMeasurement,
  runtime: V07PerformanceRuntime,
): V07PerformanceEvaluation {
  const violations: V07PerformanceViolation[] = [];
  const add = (
    gate: V07PerformanceGate,
    observed: number | string,
    operator: V07PerformanceViolation['operator'],
    limit: number | string,
  ): void => {
    violations.push({ gate, observed, operator, limit });
  };

  if (measurement.rulesetId !== V07_RULESET_ID) {
    add('ruleset-id', measurement.rulesetId, '=', V07_RULESET_ID);
  }
  if (
    measurement.daysRequested !== V07_PERFORMANCE_BUDGETS.days ||
    measurement.daysExecuted !== V07_PERFORMANCE_BUDGETS.days ||
    measurement.endingDay !== V07_PERFORMANCE_BUDGETS.days
  ) {
    add(
      'complete-horizon',
      `${measurement.daysExecuted}/${measurement.daysRequested}; ending ${String(measurement.endingDay)}`,
      '=',
      `${V07_PERFORMANCE_BUDGETS.days}/${V07_PERFORMANCE_BUDGETS.days}; ending ${V07_PERFORMANCE_BUDGETS.days}`,
    );
  }
  if (runtime.nodeMajor !== V07_PERFORMANCE_BUDGETS.nodeMajor) {
    add(
      'node-major',
      runtime.nodeMajor,
      '=',
      V07_PERFORMANCE_BUDGETS.nodeMajor,
    );
  }
  if (!(measurement.meanDayMs < V07_PERFORMANCE_BUDGETS.meanDayMs)) {
    add(
      'mean-day-ms',
      measurement.meanDayMs,
      '<',
      V07_PERFORMANCE_BUDGETS.meanDayMs,
    );
  }
  if (!(measurement.p95DayMs < V07_PERFORMANCE_BUDGETS.p95DayMs)) {
    add(
      'p95-day-ms',
      measurement.p95DayMs,
      '<',
      V07_PERFORMANCE_BUDGETS.p95DayMs,
    );
  }
  if (!(measurement.totalRunMs < V07_PERFORMANCE_BUDGETS.totalRunMs)) {
    add(
      'total-run-ms',
      measurement.totalRunMs,
      '<',
      V07_PERFORMANCE_BUDGETS.totalRunMs,
    );
  }
  if (
    !(
      measurement.cohortHighWaterMark <=
      V07_PERFORMANCE_BUDGETS.cohortHighWaterMark
    )
  ) {
    add(
      'cohort-high-water-mark',
      measurement.cohortHighWaterMark,
      '<=',
      V07_PERFORMANCE_BUDGETS.cohortHighWaterMark,
    );
  }
  if (
    !(
      measurement.lateAction.day >=
      V07_PERFORMANCE_BUDGETS.minimumLateActionDay
    )
  ) {
    add(
      'late-action-day',
      measurement.lateAction.day,
      '>=',
      V07_PERFORMANCE_BUDGETS.minimumLateActionDay,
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
    measurement.lateAction.definitionId !==
      V07_PERFORMANCE_LATE_ACTION.definitionId ||
    measurement.lateAction.programCountAfter !==
      measurement.lateAction.programCountBefore + 1 ||
    !measurement.lateAction.startedProgramId
  ) {
    add(
      'late-action-effect',
      `${measurement.lateAction.programCountBefore}->${measurement.lateAction.programCountAfter}; ${measurement.lateAction.startedProgramId ?? 'none'}`,
      '=',
      `+1 ${V07_PERFORMANCE_LATE_ACTION.definitionId} program`,
    );
  }
  if (
    !(
      measurement.lateAction.durationMs <
      V07_PERFORMANCE_BUDGETS.lateActionMs
    )
  ) {
    add(
      'late-action-ms',
      measurement.lateAction.durationMs,
      '<',
      V07_PERFORMANCE_BUDGETS.lateActionMs,
    );
  }

  return deepFreeze({ passed: violations.length === 0, violations });
}

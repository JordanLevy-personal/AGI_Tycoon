import type {
  ActorDayStats,
  ActorQuarterFinanceStats,
  EndingEvaluation,
  MarketShareEntry,
  PlayerAction,
  RivalStrategy,
} from '../engine/types';
import type { GuidanceFocus } from '../engine/guidance/types';
import {
  CURRENT_RULESET_ID,
  DEFAULT_DIFFICULTY_ID,
  type DifficultyId,
} from '../engine/core/rules';

export type EventMode = 'off' | 'experimental';

export interface GuidanceFocusChange {
  day: number;
  focus: GuidanceFocus;
}

export interface TelemetryCursor {
  days: number;
  actions: number;
  events: number;
  reports: number;
  rivalDecisions: number;
}

export interface TelemetryCheckpoint {
  runId: string;
  cursor: TelemetryCursor;
}

export interface TelemetryDayRecord {
  day: number;
  cash: number;
  revenueToday: number;
  costToday: number;
  netToday: number;
  degradation: number;
  gpusServing: number;
  freeGpus: number;
  reservedGpus: number;
  rentedGpus: number;
  hype: number;
  trust: number;
  marketShare: number;
  tam: number;
  /** Full per-lab competitive snapshot for rival/player comparison. */
  shares: MarketShareEntry[];
  /** Realized, directly comparable operating books for every live lab. */
  actorStats: ActorDayStats[];
}

export interface TelemetryActionOutcome {
  day: number;
  actorId: string;
  origin: 'human' | 'ai';
  action: PlayerAction;
  status: 'accepted' | 'rejected';
  reason?: string;
  warnings: string[];
}

export interface TelemetryEventRecord {
  day: number;
  kind: string;
  message: string;
}

export interface TelemetryReportRecord {
  quarter: number;
  actorFinance?: ActorQuarterFinanceStats[];
}

/** Why an autonomous rival selected or retained a strategic program. */
export interface TelemetryRivalDecisionRecord {
  day: number;
  actorId: string;
  coreStrategy: RivalStrategy;
  previousProgram: string;
  activeProgram: string;
  responseRuleId: string;
  evidenceDay?: number;
  operatingRuleId?: string;
  operatingEvidenceDay?: number;
  operatingRationale?: string;
  fundingRuleId?: string;
  fundingEvidenceDay?: number;
  fundingEvidenceQuarter?: number;
  fundingRunwayQuarters?: number;
  fundingRationale?: string;
  rationale: string;
}

export interface TelemetrySessionInput {
  runId: string;
  startedAt: string;
  seed: number;
  /** Optional only for source compatibility with pre-schema-2 callers. */
  rulesetId?: string;
  difficultyId?: DifficultyId;
  eventMode: EventMode;
  guidanceFocusHistory: GuidanceFocusChange[];
  days: TelemetryDayRecord[];
  actions: TelemetryActionOutcome[];
  events: TelemetryEventRecord[];
  reports: TelemetryReportRecord[];
  rivalDecisions: TelemetryRivalDecisionRecord[];
}

export interface TelemetryTerminalState {
  day: number;
  /** Last fully completed quarter, not the state's next-quarter cursor. */
  quarter: number;
  cash: number;
  valuation: number;
  marketShare: number;
  benchmarkRank: number;
  pricePerfRank: number;
  trust: number;
  ecosystem: number;
  ownershipFraction: number;
  achievedEndings: EndingEvaluation['achieved'];
  player: {
    cash: number;
    valuation: number;
    gpus: number;
    trust: number;
    hype: number;
    ecosystem: number;
    marketShare: number;
    ownershipFraction: number;
  };
  rivals: Array<{
    actorId: string;
    name: string;
    strategy: RivalStrategy;
    cash: number;
    gpus: number;
    rentedGpus: number;
    model: string;
    capability: number;
    price: number;
    trust: number;
    ecosystem: number;
    marketShare: number;
    dataSources: string[];
    researchUnlocked: string[];
  }>;
}

export interface TelemetryTerminalMetadata {
  ending?: EndingEvaluation;
  terminalState?: TelemetryTerminalState;
}

export interface TelemetryDeltaPayload {
  runId: string;
  startedAt: string;
  seed: number;
  rulesetId: string;
  difficultyId: DifficultyId;
  eventMode: EventMode;
  guidanceFocusHistory: GuidanceFocusChange[];
  days: TelemetryDayRecord[];
  actions: Array<TelemetryActionOutcome & { seq: number }>;
  events: TelemetryEventRecord[];
  reports: TelemetryReportRecord[];
  rivalDecisions: TelemetryRivalDecisionRecord[];
  ending?: TelemetryTerminalMetadata['ending'];
  terminalState?: TelemetryTerminalMetadata['terminalState'];
}

export interface TelemetryDelta {
  payload: TelemetryDeltaPayload;
  cursor: TelemetryCursor;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function emptyCursor(): TelemetryCursor {
  return {
    days: 0,
    actions: 0,
    events: 0,
    reports: 0,
    rivalDecisions: 0,
  };
}

function isCursor(value: unknown): value is TelemetryCursor {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<Record<keyof TelemetryCursor, unknown>>;
  return (
    ['days', 'actions', 'events', 'reports', 'rivalDecisions'] as const
  ).every((field) => {
    const count = candidate[field];
    return typeof count === 'number' && Number.isInteger(count) && count >= 0;
  });
}

export function createTelemetryCheckpoint(
  runId: string,
  cursor: TelemetryCursor,
): TelemetryCheckpoint {
  return {
    runId,
    cursor: clone(cursor),
  };
}

export function restoreTelemetryCursor(
  session: TelemetrySessionInput,
  checkpoint: unknown,
): TelemetryCursor {
  if (typeof checkpoint !== 'object' || checkpoint === null) return emptyCursor();
  const candidate = checkpoint as Partial<TelemetryCheckpoint>;
  if (candidate.runId !== session.runId || !isCursor(candidate.cursor)) {
    return emptyCursor();
  }
  return {
    days: Math.min(candidate.cursor.days, session.days.length),
    actions: Math.min(candidate.cursor.actions, session.actions.length),
    events: Math.min(candidate.cursor.events, session.events.length),
    reports: Math.min(candidate.cursor.reports, session.reports.length),
    rivalDecisions: Math.min(
      candidate.cursor.rivalDecisions,
      session.rivalDecisions.length,
    ),
  };
}

export function buildTelemetryDelta(
  session: TelemetrySessionInput,
  cursor: TelemetryCursor,
  terminal: TelemetryTerminalMetadata = {},
): TelemetryDelta {
  const payload: TelemetryDeltaPayload = {
    runId: session.runId,
    startedAt: session.startedAt,
    seed: session.seed,
    rulesetId: session.rulesetId ?? CURRENT_RULESET_ID,
    difficultyId: session.difficultyId ?? DEFAULT_DIFFICULTY_ID,
    eventMode: session.eventMode,
    guidanceFocusHistory: session.guidanceFocusHistory.map(clone),
    days: session.days.slice(cursor.days).map(clone),
    actions: session.actions.slice(cursor.actions).map((outcome, index) => ({
      ...clone(outcome),
      seq: cursor.actions + index,
    })),
    events: session.events.slice(cursor.events).map(clone),
    reports: session.reports.slice(cursor.reports).map(clone),
    rivalDecisions: session.rivalDecisions
      .slice(cursor.rivalDecisions)
      .map(clone),
  };

  if (terminal.ending !== undefined) {
    payload.ending = clone(terminal.ending);
  }
  if (terminal.terminalState !== undefined) {
    payload.terminalState = clone(terminal.terminalState);
  }

  return {
    payload,
    cursor: {
      days: session.days.length,
      actions: session.actions.length,
      events: session.events.length,
      reports: session.reports.length,
      rivalDecisions: session.rivalDecisions.length,
    },
  };
}

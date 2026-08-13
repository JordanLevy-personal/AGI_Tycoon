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
import type {
  SequencedTelemetryModelLabEvent,
  TelemetryModelLabEvent,
} from './modelLab.js';
import type {
  SequencedTelemetryModelPerceptionUpdate,
  TelemetryModelPerceptionUpdate,
} from './modelPerception.js';
import type {
  SequencedTelemetryCohortDailyState,
  SequencedTelemetryCorpusSliceState,
  SequencedTelemetryDataPolicyOutcome,
  SequencedTelemetrySyntheticSettlement,
  SequencedTelemetryUserFlow,
  TelemetryCohortDailyState,
  TelemetryCorpusSliceState,
  TelemetryDataPolicyOutcome,
  TelemetrySyntheticSettlement,
  TelemetryUserFlow,
} from './userData.js';
import type {
  SequencedTelemetryCapitalSnapshot,
  SequencedTelemetryFundingEvent,
  SequencedTelemetryIncumbentFinanceEvent,
  SequencedTelemetryIncumbentFinanceSnapshot,
  SequencedTelemetryResearchEffectApplication,
  SequencedTelemetryResearchProgramDay,
  SequencedTelemetryTalentDomainState,
  TelemetryCapitalSnapshot,
  TelemetryFundingEvent,
  TelemetryIncumbentFinanceEvent,
  TelemetryIncumbentFinanceSnapshot,
  TelemetryResearchEffectApplication,
  TelemetryResearchProgramDay,
  TelemetryTalentDomainState,
} from './researchTalentFinance.js';
import {
  isNormalizedUserDataTelemetry,
  type NormalizedTelemetryRow,
  type NormalizedUserDataDictionary,
} from './userDataNormalization.js';

export type {
  SequencedTelemetryModelLabEvent,
  TelemetryModelLabEvent,
} from './modelLab.js';
export type {
  SequencedTelemetryModelPerceptionUpdate,
  TelemetryModelPerceptionUpdate,
} from './modelPerception.js';
export type {
  SequencedTelemetryCohortDailyState,
  SequencedTelemetryCorpusSliceState,
  SequencedTelemetryDataPolicyOutcome,
  SequencedTelemetrySyntheticSettlement,
  SequencedTelemetryUserFlow,
  TelemetryCohortDailyState,
  TelemetryCorpusSliceState,
  TelemetryDataPolicyOutcome,
  TelemetrySyntheticSettlement,
  TelemetryUserFlow,
} from './userData.js';
export type {
  SequencedTelemetryCapitalSnapshot,
  SequencedTelemetryFundingEvent,
  SequencedTelemetryIncumbentFinanceEvent,
  SequencedTelemetryIncumbentFinanceSnapshot,
  SequencedTelemetryResearchEffectApplication,
  SequencedTelemetryResearchProgramDay,
  SequencedTelemetryTalentDomainState,
  TelemetryCapitalSnapshot,
  TelemetryFundingEvent,
  TelemetryIncumbentFinanceEvent,
  TelemetryIncumbentFinanceSnapshot,
  TelemetryResearchEffectApplication,
  TelemetryResearchProgramDay,
  TelemetryTalentDomainState,
} from './researchTalentFinance.js';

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
  /** Optional so schema-2 checkpoints remain resumable without migration. */
  modelLabEvents?: number;
  /** Optional so schema-2 checkpoints remain resumable without migration. */
  modelPerceptionUpdates?: number;
  /** Optional so schema-3 checkpoints remain resumable without migration. */
  cohortDailyStates?: number;
  /** Optional so schema-3 checkpoints remain resumable without migration. */
  userFlows?: number;
  /** Optional so schema-3 checkpoints remain resumable without migration. */
  dataPolicyOutcomes?: number;
  /** Optional so schema-3 checkpoints remain resumable without migration. */
  corpusSliceStates?: number;
  /** Optional so schema-3 checkpoints remain resumable without migration. */
  syntheticSettlements?: number;
  /** Optional so schema-4 checkpoints remain resumable without migration. */
  researchProgramDays?: number;
  /** Optional so schema-4 checkpoints remain resumable without migration. */
  researchEffectApplications?: number;
  /** Optional so schema-4 checkpoints remain resumable without migration. */
  talentDomainStates?: number;
  /** Optional so schema-4 checkpoints remain resumable without migration. */
  fundingEvents?: number;
  /** Optional so schema-4 checkpoints remain resumable without migration. */
  capitalSnapshots?: number;
  /** Optional so schema-4 checkpoints remain resumable without migration. */
  incumbentFinanceEvents?: number;
  /** Optional so schema-4 checkpoints remain resumable without migration. */
  incumbentFinanceSnapshots?: number;
}

export interface TelemetryCheckpoint {
  runId: string;
  cursor: TelemetryCursor;
  /** Last day accepted by the remote sink; absent on schema-2 checkpoints. */
  latestDay?: number;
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
  /** Absent on schema-2 sessions. Current sessions initialize this to `[]`. */
  modelLabEvents?: TelemetryModelLabEvent[];
  /** Absent on schema-2 sessions. Current sessions initialize this to `[]`. */
  modelPerceptionUpdates?: TelemetryModelPerceptionUpdate[];
  /** Absent on schema-3 sessions. Current sessions initialize this to `[]`. */
  cohortDailyStates?: Array<
    TelemetryCohortDailyState | NormalizedTelemetryRow
  >;
  /** Absent on schema-3 sessions. Current sessions initialize this to `[]`. */
  userFlows?: Array<TelemetryUserFlow | NormalizedTelemetryRow>;
  /** Absent on schema-3 sessions. Current sessions initialize this to `[]`. */
  dataPolicyOutcomes?: Array<
    TelemetryDataPolicyOutcome | NormalizedTelemetryRow
  >;
  /** Absent on schema-3 sessions. Current sessions initialize this to `[]`. */
  corpusSliceStates?: Array<
    TelemetryCorpusSliceState | NormalizedTelemetryRow
  >;
  /** Absent on schema-3 sessions. Current sessions initialize this to `[]`. */
  syntheticSettlements?: Array<
    TelemetrySyntheticSettlement | NormalizedTelemetryRow
  >;
  /** Absent on schema-4 sessions. Current sessions initialize this to `[]`. */
  researchProgramDays?: TelemetryResearchProgramDay[];
  /** Absent on schema-4 sessions. Current sessions initialize this to `[]`. */
  researchEffectApplications?: TelemetryResearchEffectApplication[];
  /** Absent on schema-4 sessions. Current sessions initialize this to `[]`. */
  talentDomainStates?: TelemetryTalentDomainState[];
  /** Absent on schema-4 sessions. Current sessions initialize this to `[]`. */
  fundingEvents?: TelemetryFundingEvent[];
  /** Absent on schema-4 sessions. Current sessions initialize this to `[]`. */
  capitalSnapshots?: TelemetryCapitalSnapshot[];
  /** Absent on schema-4 sessions. Current sessions initialize this to `[]`. */
  incumbentFinanceEvents?: TelemetryIncumbentFinanceEvent[];
  /** Absent on schema-4 sessions. Current sessions initialize this to `[]`. */
  incumbentFinanceSnapshots?: TelemetryIncumbentFinanceSnapshot[];
  /** Present only when the five schema-4 streams use normalized wire rows. */
  userDataEncoding?: 'normalized-v1';
  /** Lossless dimension and reason labels shared by normalized wire rows. */
  userDataDictionary?: NormalizedUserDataDictionary;
  /** Absolute sequence base for a compact tab-local recovery tail. Public
   * sessions omit it and therefore start every stream at zero. */
  recoveryBaseCursor?: TelemetryCursor;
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
  events: Array<TelemetryEventRecord & { seq: number }>;
  reports: TelemetryReportRecord[];
  rivalDecisions: TelemetryRivalDecisionRecord[];
  /** Absent when decoding or forwarding schema-2 telemetry. */
  modelLabEvents?: SequencedTelemetryModelLabEvent[];
  /** Absent when decoding or forwarding schema-2 telemetry. */
  modelPerceptionUpdates?: SequencedTelemetryModelPerceptionUpdate[];
  /** Absent when decoding or forwarding schema-3 telemetry. */
  cohortDailyStates?: Array<
    SequencedTelemetryCohortDailyState | NormalizedTelemetryRow
  >;
  /** Absent when decoding or forwarding schema-3 telemetry. */
  userFlows?: Array<SequencedTelemetryUserFlow | NormalizedTelemetryRow>;
  /** Absent when decoding or forwarding schema-3 telemetry. */
  dataPolicyOutcomes?: Array<
    SequencedTelemetryDataPolicyOutcome | NormalizedTelemetryRow
  >;
  /** Absent when decoding or forwarding schema-3 telemetry. */
  corpusSliceStates?: Array<
    SequencedTelemetryCorpusSliceState | NormalizedTelemetryRow
  >;
  /** Absent when decoding or forwarding schema-3 telemetry. */
  syntheticSettlements?: Array<
    SequencedTelemetrySyntheticSettlement | NormalizedTelemetryRow
  >;
  /** Absent when decoding or forwarding schema-4 telemetry. */
  researchProgramDays?: SequencedTelemetryResearchProgramDay[];
  /** Absent when decoding or forwarding schema-4 telemetry. */
  researchEffectApplications?: SequencedTelemetryResearchEffectApplication[];
  /** Absent when decoding or forwarding schema-4 telemetry. */
  talentDomainStates?: SequencedTelemetryTalentDomainState[];
  /** Absent when decoding or forwarding schema-4 telemetry. */
  fundingEvents?: SequencedTelemetryFundingEvent[];
  /** Absent when decoding or forwarding schema-4 telemetry. */
  capitalSnapshots?: SequencedTelemetryCapitalSnapshot[];
  /** Absent when decoding or forwarding schema-4 telemetry. */
  incumbentFinanceEvents?: SequencedTelemetryIncumbentFinanceEvent[];
  /** Absent when decoding or forwarding schema-4 telemetry. */
  incumbentFinanceSnapshots?: SequencedTelemetryIncumbentFinanceSnapshot[];
  /** Present only when the five schema-4 streams use normalized wire rows. */
  userDataEncoding?: 'normalized-v1';
  /** Lossless dimension and reason labels shared by normalized wire rows. */
  userDataDictionary?: NormalizedUserDataDictionary;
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
  const baseFieldsValid = (
    ['days', 'actions', 'events', 'reports', 'rivalDecisions'] as const
  ).every((field) => {
    const count = candidate[field];
    return typeof count === 'number' && Number.isInteger(count) && count >= 0;
  });
  const modelLabCount = candidate.modelLabEvents;
  const modelPerceptionCount = candidate.modelPerceptionUpdates;
  const userDataCounts = [
    candidate.cohortDailyStates,
    candidate.userFlows,
    candidate.dataPolicyOutcomes,
    candidate.corpusSliceStates,
    candidate.syntheticSettlements,
  ];
  const researchTalentFinanceCounts = [
    candidate.researchProgramDays,
    candidate.researchEffectApplications,
    candidate.talentDomainStates,
    candidate.fundingEvents,
    candidate.capitalSnapshots,
    candidate.incumbentFinanceEvents,
    candidate.incumbentFinanceSnapshots,
  ];
  return (
    baseFieldsValid &&
    (modelLabCount === undefined ||
      (typeof modelLabCount === 'number' &&
        Number.isInteger(modelLabCount) &&
        modelLabCount >= 0)) &&
    (modelPerceptionCount === undefined ||
      (typeof modelPerceptionCount === 'number' &&
        Number.isInteger(modelPerceptionCount) &&
        modelPerceptionCount >= 0)) &&
    [...userDataCounts, ...researchTalentFinanceCounts].every(
      (count) =>
        count === undefined ||
        (typeof count === 'number' && Number.isInteger(count) && count >= 0),
    )
  );
}

export function createTelemetryCheckpoint(
  runId: string,
  cursor: TelemetryCursor,
  latestDay?: number,
): TelemetryCheckpoint {
  return {
    runId,
    cursor: clone(cursor),
    ...(typeof latestDay === 'number' &&
    Number.isInteger(latestDay) &&
    latestDay > 0
      ? { latestDay }
      : {}),
  };
}

/** Read the remote high-water day without trusting another run's checkpoint. */
export function telemetryCheckpointLatestDay(
  runId: string,
  checkpoint: unknown,
): number {
  if (typeof checkpoint !== 'object' || checkpoint === null) return 0;
  const candidate = checkpoint as Partial<TelemetryCheckpoint>;
  return candidate.runId === runId &&
    typeof candidate.latestDay === 'number' &&
    Number.isInteger(candidate.latestDay) &&
    candidate.latestDay > 0
    ? candidate.latestDay
    : 0;
}

/** True when the remote sink accepted rows absent from this recovery copy. */
export function telemetryCheckpointExceedsSession(
  session: TelemetrySessionInput,
  checkpoint: unknown,
): boolean {
  if (typeof checkpoint !== 'object' || checkpoint === null) return false;
  const candidate = checkpoint as Partial<TelemetryCheckpoint>;
  if (candidate.runId !== session.runId || !isCursor(candidate.cursor)) {
    return false;
  }
  return (
    candidate.cursor.days >
      (session.recoveryBaseCursor?.days ?? 0) + session.days.length ||
    candidate.cursor.actions >
      (session.recoveryBaseCursor?.actions ?? 0) + session.actions.length ||
    candidate.cursor.events >
      (session.recoveryBaseCursor?.events ?? 0) + session.events.length ||
    candidate.cursor.reports >
      (session.recoveryBaseCursor?.reports ?? 0) + session.reports.length ||
    candidate.cursor.rivalDecisions >
      (session.recoveryBaseCursor?.rivalDecisions ?? 0) +
        session.rivalDecisions.length ||
    (candidate.cursor.modelLabEvents ?? 0) >
      (session.recoveryBaseCursor?.modelLabEvents ?? 0) +
        (session.modelLabEvents?.length ?? 0) ||
    (candidate.cursor.modelPerceptionUpdates ?? 0) >
      (session.recoveryBaseCursor?.modelPerceptionUpdates ?? 0) +
        (session.modelPerceptionUpdates?.length ?? 0) ||
    (candidate.cursor.cohortDailyStates ?? 0) >
      (session.recoveryBaseCursor?.cohortDailyStates ?? 0) +
        (session.cohortDailyStates?.length ?? 0) ||
    (candidate.cursor.userFlows ?? 0) >
      (session.recoveryBaseCursor?.userFlows ?? 0) +
        (session.userFlows?.length ?? 0) ||
    (candidate.cursor.dataPolicyOutcomes ?? 0) >
      (session.recoveryBaseCursor?.dataPolicyOutcomes ?? 0) +
        (session.dataPolicyOutcomes?.length ?? 0) ||
    (candidate.cursor.corpusSliceStates ?? 0) >
      (session.recoveryBaseCursor?.corpusSliceStates ?? 0) +
        (session.corpusSliceStates?.length ?? 0) ||
    (candidate.cursor.syntheticSettlements ?? 0) >
      (session.recoveryBaseCursor?.syntheticSettlements ?? 0) +
        (session.syntheticSettlements?.length ?? 0) ||
    (candidate.cursor.researchProgramDays ?? 0) >
      (session.recoveryBaseCursor?.researchProgramDays ?? 0) +
        (session.researchProgramDays?.length ?? 0) ||
    (candidate.cursor.researchEffectApplications ?? 0) >
      (session.recoveryBaseCursor?.researchEffectApplications ?? 0) +
        (session.researchEffectApplications?.length ?? 0) ||
    (candidate.cursor.talentDomainStates ?? 0) >
      (session.recoveryBaseCursor?.talentDomainStates ?? 0) +
        (session.talentDomainStates?.length ?? 0) ||
    (candidate.cursor.fundingEvents ?? 0) >
      (session.recoveryBaseCursor?.fundingEvents ?? 0) +
        (session.fundingEvents?.length ?? 0) ||
    (candidate.cursor.capitalSnapshots ?? 0) >
      (session.recoveryBaseCursor?.capitalSnapshots ?? 0) +
        (session.capitalSnapshots?.length ?? 0) ||
    (candidate.cursor.incumbentFinanceEvents ?? 0) >
      (session.recoveryBaseCursor?.incumbentFinanceEvents ?? 0) +
        (session.incumbentFinanceEvents?.length ?? 0) ||
    (candidate.cursor.incumbentFinanceSnapshots ?? 0) >
      (session.recoveryBaseCursor?.incumbentFinanceSnapshots ?? 0) +
        (session.incumbentFinanceSnapshots?.length ?? 0)
  );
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
  const base = session.recoveryBaseCursor ?? emptyCursor();
  const restored: TelemetryCursor = {
    days: Math.min(candidate.cursor.days, base.days + session.days.length),
    actions: Math.min(
      candidate.cursor.actions,
      base.actions + session.actions.length,
    ),
    events: Math.min(candidate.cursor.events, base.events + session.events.length),
    reports: Math.min(
      candidate.cursor.reports,
      base.reports + session.reports.length,
    ),
    rivalDecisions: Math.min(
      candidate.cursor.rivalDecisions,
      base.rivalDecisions + session.rivalDecisions.length,
    ),
  };
  if (session.modelLabEvents !== undefined) {
    restored.modelLabEvents = Math.min(
      candidate.cursor.modelLabEvents ?? 0,
      (base.modelLabEvents ?? 0) + session.modelLabEvents.length,
    );
  }
  if (session.modelPerceptionUpdates !== undefined) {
    restored.modelPerceptionUpdates = Math.min(
      candidate.cursor.modelPerceptionUpdates ?? 0,
      (base.modelPerceptionUpdates ?? 0) +
        session.modelPerceptionUpdates.length,
    );
  }
  if (session.cohortDailyStates !== undefined) {
    restored.cohortDailyStates = Math.min(
      candidate.cursor.cohortDailyStates ?? 0,
      (base.cohortDailyStates ?? 0) + session.cohortDailyStates.length,
    );
  }
  if (session.userFlows !== undefined) {
    restored.userFlows = Math.min(
      candidate.cursor.userFlows ?? 0,
      (base.userFlows ?? 0) + session.userFlows.length,
    );
  }
  if (session.dataPolicyOutcomes !== undefined) {
    restored.dataPolicyOutcomes = Math.min(
      candidate.cursor.dataPolicyOutcomes ?? 0,
      (base.dataPolicyOutcomes ?? 0) + session.dataPolicyOutcomes.length,
    );
  }
  if (session.corpusSliceStates !== undefined) {
    restored.corpusSliceStates = Math.min(
      candidate.cursor.corpusSliceStates ?? 0,
      (base.corpusSliceStates ?? 0) + session.corpusSliceStates.length,
    );
  }
  if (session.syntheticSettlements !== undefined) {
    restored.syntheticSettlements = Math.min(
      candidate.cursor.syntheticSettlements ?? 0,
      (base.syntheticSettlements ?? 0) + session.syntheticSettlements.length,
    );
  }
  if (session.researchProgramDays !== undefined) {
    restored.researchProgramDays = Math.min(
      candidate.cursor.researchProgramDays ?? 0,
      (base.researchProgramDays ?? 0) + session.researchProgramDays.length,
    );
  }
  if (session.researchEffectApplications !== undefined) {
    restored.researchEffectApplications = Math.min(
      candidate.cursor.researchEffectApplications ?? 0,
      (base.researchEffectApplications ?? 0) +
        session.researchEffectApplications.length,
    );
  }
  if (session.talentDomainStates !== undefined) {
    restored.talentDomainStates = Math.min(
      candidate.cursor.talentDomainStates ?? 0,
      (base.talentDomainStates ?? 0) + session.talentDomainStates.length,
    );
  }
  if (session.fundingEvents !== undefined) {
    restored.fundingEvents = Math.min(
      candidate.cursor.fundingEvents ?? 0,
      (base.fundingEvents ?? 0) + session.fundingEvents.length,
    );
  }
  if (session.capitalSnapshots !== undefined) {
    restored.capitalSnapshots = Math.min(
      candidate.cursor.capitalSnapshots ?? 0,
      (base.capitalSnapshots ?? 0) + session.capitalSnapshots.length,
    );
  }
  if (session.incumbentFinanceEvents !== undefined) {
    restored.incumbentFinanceEvents = Math.min(
      candidate.cursor.incumbentFinanceEvents ?? 0,
      (base.incumbentFinanceEvents ?? 0) +
        session.incumbentFinanceEvents.length,
    );
  }
  if (session.incumbentFinanceSnapshots !== undefined) {
    restored.incumbentFinanceSnapshots = Math.min(
      candidate.cursor.incumbentFinanceSnapshots ?? 0,
      (base.incumbentFinanceSnapshots ?? 0) +
        session.incumbentFinanceSnapshots.length,
    );
  }
  return restored;
}

export function buildTelemetryDelta(
  session: TelemetrySessionInput,
  cursor: TelemetryCursor,
  terminal: TelemetryTerminalMetadata = {},
): TelemetryDelta {
  const base = session.recoveryBaseCursor ?? emptyCursor();
  const localCursor: TelemetryCursor = {
    days: Math.max(0, cursor.days - base.days),
    actions: Math.max(0, cursor.actions - base.actions),
    events: Math.max(0, cursor.events - base.events),
    reports: Math.max(0, cursor.reports - base.reports),
    rivalDecisions: Math.max(
      0,
      cursor.rivalDecisions - base.rivalDecisions,
    ),
    modelLabEvents: Math.max(
      0,
      (cursor.modelLabEvents ?? 0) - (base.modelLabEvents ?? 0),
    ),
    modelPerceptionUpdates: Math.max(
      0,
      (cursor.modelPerceptionUpdates ?? 0) -
        (base.modelPerceptionUpdates ?? 0),
    ),
    cohortDailyStates: Math.max(
      0,
      (cursor.cohortDailyStates ?? 0) - (base.cohortDailyStates ?? 0),
    ),
    userFlows: Math.max(
      0,
      (cursor.userFlows ?? 0) - (base.userFlows ?? 0),
    ),
    dataPolicyOutcomes: Math.max(
      0,
      (cursor.dataPolicyOutcomes ?? 0) -
        (base.dataPolicyOutcomes ?? 0),
    ),
    corpusSliceStates: Math.max(
      0,
      (cursor.corpusSliceStates ?? 0) - (base.corpusSliceStates ?? 0),
    ),
    syntheticSettlements: Math.max(
      0,
      (cursor.syntheticSettlements ?? 0) -
        (base.syntheticSettlements ?? 0),
    ),
    researchProgramDays: Math.max(
      0,
      (cursor.researchProgramDays ?? 0) -
        (base.researchProgramDays ?? 0),
    ),
    researchEffectApplications: Math.max(
      0,
      (cursor.researchEffectApplications ?? 0) -
        (base.researchEffectApplications ?? 0),
    ),
    talentDomainStates: Math.max(
      0,
      (cursor.talentDomainStates ?? 0) - (base.talentDomainStates ?? 0),
    ),
    fundingEvents: Math.max(
      0,
      (cursor.fundingEvents ?? 0) - (base.fundingEvents ?? 0),
    ),
    capitalSnapshots: Math.max(
      0,
      (cursor.capitalSnapshots ?? 0) - (base.capitalSnapshots ?? 0),
    ),
    incumbentFinanceEvents: Math.max(
      0,
      (cursor.incumbentFinanceEvents ?? 0) -
        (base.incumbentFinanceEvents ?? 0),
    ),
    incumbentFinanceSnapshots: Math.max(
      0,
      (cursor.incumbentFinanceSnapshots ?? 0) -
        (base.incumbentFinanceSnapshots ?? 0),
    ),
  };
  // A recovery copy contains only the unsynced tail. Sequence numbers stay
  // absolute even when a caller starts at an empty public cursor after reload.
  const absoluteCursor: TelemetryCursor = {
    days: base.days + localCursor.days,
    actions: base.actions + localCursor.actions,
    events: base.events + localCursor.events,
    reports: base.reports + localCursor.reports,
    rivalDecisions: base.rivalDecisions + localCursor.rivalDecisions,
    modelLabEvents:
      (base.modelLabEvents ?? 0) + (localCursor.modelLabEvents ?? 0),
    modelPerceptionUpdates:
      (base.modelPerceptionUpdates ?? 0) +
      (localCursor.modelPerceptionUpdates ?? 0),
    cohortDailyStates:
      (base.cohortDailyStates ?? 0) +
      (localCursor.cohortDailyStates ?? 0),
    userFlows: (base.userFlows ?? 0) + (localCursor.userFlows ?? 0),
    dataPolicyOutcomes:
      (base.dataPolicyOutcomes ?? 0) +
      (localCursor.dataPolicyOutcomes ?? 0),
    corpusSliceStates:
      (base.corpusSliceStates ?? 0) +
      (localCursor.corpusSliceStates ?? 0),
    syntheticSettlements:
      (base.syntheticSettlements ?? 0) +
      (localCursor.syntheticSettlements ?? 0),
    researchProgramDays:
      (base.researchProgramDays ?? 0) +
      (localCursor.researchProgramDays ?? 0),
    researchEffectApplications:
      (base.researchEffectApplications ?? 0) +
      (localCursor.researchEffectApplications ?? 0),
    talentDomainStates:
      (base.talentDomainStates ?? 0) +
      (localCursor.talentDomainStates ?? 0),
    fundingEvents:
      (base.fundingEvents ?? 0) + (localCursor.fundingEvents ?? 0),
    capitalSnapshots:
      (base.capitalSnapshots ?? 0) + (localCursor.capitalSnapshots ?? 0),
    incumbentFinanceEvents:
      (base.incumbentFinanceEvents ?? 0) +
      (localCursor.incumbentFinanceEvents ?? 0),
    incumbentFinanceSnapshots:
      (base.incumbentFinanceSnapshots ?? 0) +
      (localCursor.incumbentFinanceSnapshots ?? 0),
  };
  const payload: TelemetryDeltaPayload = {
    runId: session.runId,
    startedAt: session.startedAt,
    seed: session.seed,
    rulesetId: session.rulesetId ?? CURRENT_RULESET_ID,
    difficultyId: session.difficultyId ?? DEFAULT_DIFFICULTY_ID,
    eventMode: session.eventMode,
    guidanceFocusHistory: session.guidanceFocusHistory.map(clone),
    days: session.days.slice(localCursor.days).map(clone),
    actions: session.actions.slice(localCursor.actions).map((outcome, index) => ({
      ...clone(outcome),
      seq: absoluteCursor.actions + index,
    })),
    events: session.events.slice(localCursor.events).map((event, index) => ({
      ...clone(event),
      seq: absoluteCursor.events + index,
    })),
    reports: session.reports.slice(localCursor.reports).map(clone),
    rivalDecisions: session.rivalDecisions
      .slice(localCursor.rivalDecisions)
      .map(clone),
  };

  if (session.modelLabEvents !== undefined) {
    const modelLabCursor = localCursor.modelLabEvents ?? 0;
    payload.modelLabEvents = session.modelLabEvents
      .slice(modelLabCursor)
      .map((event, index) => ({
        ...clone(event),
        seq: (absoluteCursor.modelLabEvents ?? 0) + index,
      }));
  }

  if (session.modelPerceptionUpdates !== undefined) {
    const perceptionCursor = localCursor.modelPerceptionUpdates ?? 0;
    payload.modelPerceptionUpdates = session.modelPerceptionUpdates
      .slice(perceptionCursor)
      .map((update, index) => ({
        ...clone(update),
        seq: (absoluteCursor.modelPerceptionUpdates ?? 0) + index,
      }));
  }

  if (isNormalizedUserDataTelemetry(session)) {
    payload.userDataEncoding = session.userDataEncoding;
    payload.userDataDictionary = clone(session.userDataDictionary);
    payload.cohortDailyStates = (session.cohortDailyStates as NormalizedTelemetryRow[])
      .slice(localCursor.cohortDailyStates ?? 0)
      .map(clone);
    payload.userFlows = (session.userFlows as NormalizedTelemetryRow[])
      .slice(localCursor.userFlows ?? 0)
      .map(clone);
    payload.dataPolicyOutcomes = (session.dataPolicyOutcomes as NormalizedTelemetryRow[])
      .slice(localCursor.dataPolicyOutcomes ?? 0)
      .map(clone);
    payload.corpusSliceStates = (session.corpusSliceStates as NormalizedTelemetryRow[])
      .slice(localCursor.corpusSliceStates ?? 0)
      .map(clone);
    payload.syntheticSettlements = (session.syntheticSettlements as NormalizedTelemetryRow[])
      .slice(localCursor.syntheticSettlements ?? 0)
      .map(clone);
  } else if (session.cohortDailyStates !== undefined) {
    const streamCursor = localCursor.cohortDailyStates ?? 0;
    payload.cohortDailyStates = session.cohortDailyStates
      .slice(streamCursor)
      .map((record, index) => ({
        ...clone(record),
        seq: (absoluteCursor.cohortDailyStates ?? 0) + index,
      }));
  }
  if (!isNormalizedUserDataTelemetry(session) && session.userFlows !== undefined) {
    const streamCursor = localCursor.userFlows ?? 0;
    payload.userFlows = session.userFlows
      .slice(streamCursor)
      .map((record, index) => ({
        ...clone(record),
        seq: (absoluteCursor.userFlows ?? 0) + index,
      }));
  }
  if (
    !isNormalizedUserDataTelemetry(session) &&
    session.dataPolicyOutcomes !== undefined
  ) {
    const streamCursor = localCursor.dataPolicyOutcomes ?? 0;
    payload.dataPolicyOutcomes = session.dataPolicyOutcomes
      .slice(streamCursor)
      .map((record, index) => ({
        ...clone(record),
        seq: (absoluteCursor.dataPolicyOutcomes ?? 0) + index,
      }));
  }
  if (
    !isNormalizedUserDataTelemetry(session) &&
    session.corpusSliceStates !== undefined
  ) {
    const streamCursor = localCursor.corpusSliceStates ?? 0;
    payload.corpusSliceStates = session.corpusSliceStates
      .slice(streamCursor)
      .map((record, index) => ({
        ...clone(record),
        seq: (absoluteCursor.corpusSliceStates ?? 0) + index,
      }));
  }
  if (
    !isNormalizedUserDataTelemetry(session) &&
    session.syntheticSettlements !== undefined
  ) {
    const streamCursor = localCursor.syntheticSettlements ?? 0;
    payload.syntheticSettlements = session.syntheticSettlements
      .slice(streamCursor)
      .map((record, index) => ({
        ...clone(record),
        seq: (absoluteCursor.syntheticSettlements ?? 0) + index,
      }));
  }
  const appendSequenced = <T extends object>(
    values: readonly T[] | undefined,
    localOffset: number,
    absoluteOffset: number,
  ): Array<T & { seq: number }> | undefined =>
    values?.slice(localOffset).map((record, index) => ({
      ...clone(record),
      seq: absoluteOffset + index,
    }));
  if (session.researchProgramDays !== undefined) {
    payload.researchProgramDays = appendSequenced(
      session.researchProgramDays,
      localCursor.researchProgramDays ?? 0,
      absoluteCursor.researchProgramDays ?? 0,
    );
  }
  if (session.researchEffectApplications !== undefined) {
    payload.researchEffectApplications = appendSequenced(
      session.researchEffectApplications,
      localCursor.researchEffectApplications ?? 0,
      absoluteCursor.researchEffectApplications ?? 0,
    );
  }
  if (session.talentDomainStates !== undefined) {
    payload.talentDomainStates = appendSequenced(
      session.talentDomainStates,
      localCursor.talentDomainStates ?? 0,
      absoluteCursor.talentDomainStates ?? 0,
    );
  }
  if (session.fundingEvents !== undefined) {
    payload.fundingEvents = appendSequenced(
      session.fundingEvents,
      localCursor.fundingEvents ?? 0,
      absoluteCursor.fundingEvents ?? 0,
    );
  }
  if (session.capitalSnapshots !== undefined) {
    payload.capitalSnapshots = appendSequenced(
      session.capitalSnapshots,
      localCursor.capitalSnapshots ?? 0,
      absoluteCursor.capitalSnapshots ?? 0,
    );
  }
  if (session.incumbentFinanceEvents !== undefined) {
    payload.incumbentFinanceEvents = appendSequenced(
      session.incumbentFinanceEvents,
      localCursor.incumbentFinanceEvents ?? 0,
      absoluteCursor.incumbentFinanceEvents ?? 0,
    );
  }
  if (session.incumbentFinanceSnapshots !== undefined) {
    payload.incumbentFinanceSnapshots = appendSequenced(
      session.incumbentFinanceSnapshots,
      localCursor.incumbentFinanceSnapshots ?? 0,
      absoluteCursor.incumbentFinanceSnapshots ?? 0,
    );
  }

  if (terminal.ending !== undefined) {
    payload.ending = clone(terminal.ending);
  }
  if (terminal.terminalState !== undefined) {
    payload.terminalState = clone(terminal.terminalState);
  }

  const nextCursor: TelemetryCursor = {
    days: base.days + session.days.length,
    actions: base.actions + session.actions.length,
    events: base.events + session.events.length,
    reports: base.reports + session.reports.length,
    rivalDecisions: base.rivalDecisions + session.rivalDecisions.length,
  };
  if (session.modelLabEvents !== undefined) {
    nextCursor.modelLabEvents =
      (base.modelLabEvents ?? 0) + session.modelLabEvents.length;
  }
  if (session.modelPerceptionUpdates !== undefined) {
    nextCursor.modelPerceptionUpdates =
      (base.modelPerceptionUpdates ?? 0) +
      session.modelPerceptionUpdates.length;
  }
  if (session.cohortDailyStates !== undefined) {
    nextCursor.cohortDailyStates =
      (base.cohortDailyStates ?? 0) + session.cohortDailyStates.length;
  }
  if (session.userFlows !== undefined) {
    nextCursor.userFlows = (base.userFlows ?? 0) + session.userFlows.length;
  }
  if (session.dataPolicyOutcomes !== undefined) {
    nextCursor.dataPolicyOutcomes =
      (base.dataPolicyOutcomes ?? 0) + session.dataPolicyOutcomes.length;
  }
  if (session.corpusSliceStates !== undefined) {
    nextCursor.corpusSliceStates =
      (base.corpusSliceStates ?? 0) + session.corpusSliceStates.length;
  }
  if (session.syntheticSettlements !== undefined) {
    nextCursor.syntheticSettlements =
      (base.syntheticSettlements ?? 0) +
      session.syntheticSettlements.length;
  }
  if (session.researchProgramDays !== undefined) {
    nextCursor.researchProgramDays =
      (base.researchProgramDays ?? 0) + session.researchProgramDays.length;
  }
  if (session.researchEffectApplications !== undefined) {
    nextCursor.researchEffectApplications =
      (base.researchEffectApplications ?? 0) +
      session.researchEffectApplications.length;
  }
  if (session.talentDomainStates !== undefined) {
    nextCursor.talentDomainStates =
      (base.talentDomainStates ?? 0) + session.talentDomainStates.length;
  }
  if (session.fundingEvents !== undefined) {
    nextCursor.fundingEvents =
      (base.fundingEvents ?? 0) + session.fundingEvents.length;
  }
  if (session.capitalSnapshots !== undefined) {
    nextCursor.capitalSnapshots =
      (base.capitalSnapshots ?? 0) + session.capitalSnapshots.length;
  }
  if (session.incumbentFinanceEvents !== undefined) {
    nextCursor.incumbentFinanceEvents =
      (base.incumbentFinanceEvents ?? 0) +
      session.incumbentFinanceEvents.length;
  }
  if (session.incumbentFinanceSnapshots !== undefined) {
    nextCursor.incumbentFinanceSnapshots =
      (base.incumbentFinanceSnapshots ?? 0) +
      session.incumbentFinanceSnapshots.length;
  }

  return {
    payload,
    cursor: nextCursor,
  };
}

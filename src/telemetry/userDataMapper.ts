import type { DataEconomyDay } from '../engine/data/DataEconomySystem.js';
import type { UserEconomyDay } from '../engine/users/UserEconomySystem.js';
import type {
  TelemetryCohortDailyState,
  TelemetryCorpusSliceState,
  TelemetryDataPolicyOutcome,
  TelemetrySyntheticSettlement,
  TelemetryUserFlow,
} from './userData.js';

export interface UserEconomyTelemetryStreams {
  readonly cohortDailyStates: readonly TelemetryCohortDailyState[];
  readonly userFlows: readonly TelemetryUserFlow[];
}

export interface DataEconomyTelemetryStreams {
  readonly dataPolicyOutcomes: readonly TelemetryDataPolicyOutcome[];
  readonly corpusSliceStates: readonly TelemetryCorpusSliceState[];
  readonly syntheticSettlements: readonly TelemetrySyntheticSettlement[];
}

function actorKind(actorId: string): 'player' | 'rival' {
  return actorId === 'player' ? 'player' : 'rival';
}

/** Convert the exact transient cohort settlement to stable schema-4 rows. */
export function mapUserEconomyDayToTelemetry(
  day: UserEconomyDay,
): UserEconomyTelemetryStreams {
  return {
    cohortDailyStates: day.cohorts.map((row) => ({
      day: row.day,
      actorId: row.actorId,
      actorKind: actorKind(row.actorId),
      cohortId: row.cohortId,
      segmentId: row.segmentId,
      modelId: row.modelId,
      subscriptionPlanId: row.subscriptionPlanId,
      usersBefore: row.usersBefore,
      usersAfter: row.usersAfter,
      activeToday: row.activeToday,
      active7d: row.active7d,
      active30d: row.active30d,
      requestedTokens: row.requestedTokens,
      servedTokens: row.servedTokens,
      relationshipBefore: { ...row.relationshipBefore },
      relationshipAfter: { ...row.relationshipAfter },
      retentionReasons: structuredClone(row.retentionReasons),
      loyaltyContributions: structuredClone(row.loyaltyContributions),
    })),
    userFlows: day.flows.map((row) => ({
      day: row.day,
      cohortId: row.cohortId,
      segmentId: row.segmentId,
      actorId: row.labId,
      modelId: row.modelId,
      subscriptionPlanId: row.subscriptionPlanId,
      usersBefore: row.usersBefore,
      acquiredUsers: row.acquiredUsers,
      switchedInUsers: row.switchedInUsers,
      switchedOutUsers: row.switchedOutUsers,
      churnedUsers: row.churnedUsers,
      usersAfter: row.usersAfter,
    })),
  };
}

/** Keep the UI adapter mechanical: engine outcomes already match schema 4. */
export function mapDataEconomyDayToTelemetry(
  day: DataEconomyDay,
): DataEconomyTelemetryStreams {
  return {
    dataPolicyOutcomes: structuredClone(day.dataPolicyOutcomes),
    corpusSliceStates: structuredClone(day.corpusSliceStates),
    syntheticSettlements: day.syntheticSettlements.map((row) => ({
      day: row.day,
      actorId: row.actorId,
      actorKind: row.actorKind,
      programId: row.programId,
      generatorModelId: row.generatorModelId,
      requestedCompute: row.requestedCompute,
      computeConsumed: row.computeConsumed,
      cashRequested: row.cashRequested,
      cashConsumed: row.cashConsumed,
      baseOutputTokensB: row.baseOutputTokensB,
      outputTokensB: row.outputTokensB,
      outputQuality: row.outputQuality,
      curationProgramId: row.curationProgramId,
      curationStrength: row.curationStrength,
      reasons: structuredClone(row.reasons),
    })),
  };
}

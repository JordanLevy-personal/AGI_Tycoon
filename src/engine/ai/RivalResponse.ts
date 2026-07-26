import type { RivalStrategy } from '../types';
import {
  completedQuarterEvidence,
  latestCompletedShareLoss,
  type RivalMarketMemory,
} from './RivalMarketMemory';

export interface RivalResponseConfig {
  shareLossThreshold: number;
  cooldownDays: number;
}

export interface RivalResponseState {
  /** Immutable company identity, retained through every temporary program. */
  coreStrategy: RivalStrategy;
  recoveryStrategy?: RivalStrategy;
  recoveryStartedDay?: number;
  recoveryUntilDay?: number;
  /** Prevents an expired response from retriggering on the same quarter. */
  lastEvaluatedEvidenceDay?: number;
}

export interface RivalResponseSelection {
  strategy: RivalStrategy;
  mode: 'core' | 'recovery';
  shareLoss?: number;
  evidenceDay?: number;
  rationale: string;
  state: RivalResponseState;
}

export interface RivalResponseInput {
  day: number;
  coreStrategy: RivalStrategy;
  recoveryPolicy: Readonly<Record<RivalStrategy, RivalStrategy>>;
  memory: RivalMarketMemory;
  state?: RivalResponseState;
  config?: RivalResponseConfig;
}

const DEFAULT_CONFIG: RivalResponseConfig = {
  shareLossThreshold: 0.2,
  cooldownDays: 90,
};

/**
 * Deterministic, substitutable program selector. It changes only the current
 * program; the rival's core identity and canonical action executor stay fixed.
 */
export function selectRivalResponse({
  day,
  coreStrategy,
  recoveryPolicy,
  memory,
  state,
  config = DEFAULT_CONFIG,
}: RivalResponseInput): RivalResponseSelection {
  const prior: RivalResponseState = {
    ...state,
    // The caller's stable identity wins over stale persisted state.
    coreStrategy,
  };
  const latestCompletedEvidenceDay = completedQuarterEvidence(
    memory,
    day,
  ).at(-1)?.day;
  const hasNewCompletedEvidence =
    latestCompletedEvidenceDay !== undefined &&
    latestCompletedEvidenceDay > (prior.lastEvaluatedEvidenceDay ?? 0);
  const consumedEvidenceDay =
    latestCompletedEvidenceDay === undefined
      ? prior.lastEvaluatedEvidenceDay
      : Math.max(
          prior.lastEvaluatedEvidenceDay ?? 0,
          latestCompletedEvidenceDay,
        );

  if (
    prior.recoveryStrategy &&
    prior.recoveryUntilDay !== undefined &&
    day < prior.recoveryUntilDay
  ) {
    return {
      strategy: prior.recoveryStrategy,
      mode: 'recovery',
      rationale: `${prior.recoveryStrategy} recovery remains inside its ${config.cooldownDays}-day commitment window.`,
      state: { ...prior },
    };
  }

  if (
    prior.recoveryStrategy &&
    prior.recoveryUntilDay !== undefined &&
    day >= prior.recoveryUntilDay
  ) {
    return {
      strategy: coreStrategy,
      mode: 'core',
      rationale: `${coreStrategy} returns to its core program after completing the recovery window.`,
      state: {
        coreStrategy,
        lastEvaluatedEvidenceDay: consumedEvidenceDay,
      },
      ...(hasNewCompletedEvidence
        ? { evidenceDay: latestCompletedEvidenceDay }
        : {}),
    };
  }

  const signal = latestCompletedShareLoss(memory, day);
  const evidenceIsNew =
    signal !== undefined &&
    signal.closed.day > (prior.lastEvaluatedEvidenceDay ?? 0);
  if (
    signal &&
    evidenceIsNew &&
    signal.shareLoss + Number.EPSILON >= config.shareLossThreshold
  ) {
    const recoveryStrategy = recoveryPolicy[coreStrategy];
    return {
      strategy: recoveryStrategy,
      mode: 'recovery',
      shareLoss: signal.shareLoss,
      evidenceDay: signal.closed.day,
      rationale: `Q${signal.quarter} share fell ${(signal.shareLoss * 100).toFixed(0)}%; ${coreStrategy} opens a temporary ${recoveryStrategy} recovery program.`,
      state: {
        coreStrategy,
        recoveryStrategy,
        recoveryStartedDay: day,
        recoveryUntilDay: day + config.cooldownDays,
        lastEvaluatedEvidenceDay: signal.closed.day,
      },
    };
  }

  return {
    strategy: coreStrategy,
    mode: 'core',
    ...(hasNewCompletedEvidence
      ? { evidenceDay: latestCompletedEvidenceDay }
      : {}),
    rationale: `${coreStrategy} retains its core program; completed market evidence does not justify a pivot.`,
    state: {
      coreStrategy,
      lastEvaluatedEvidenceDay: consumedEvidenceDay,
    },
  };
}

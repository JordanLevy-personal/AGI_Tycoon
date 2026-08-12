import type {
  EarnedPerceptionUpdate,
  PerceptionContributionSourceKind,
} from '../engine/models/EarnedPerceptionUpdater.js';

export type TelemetryModelPerceptionActorKind = 'player' | 'rival';

export interface TelemetryPerceptionVector {
  readonly reliability: number;
  readonly steerability: number;
  readonly priceFairness: number;
}

export interface TelemetryModelPerceptionContribution {
  readonly sourceKind: PerceptionContributionSourceKind;
  readonly sourceId: string;
  readonly message: string;
  readonly signal: number;
  readonly requestedDelta: TelemetryPerceptionVector;
  readonly appliedDelta: TelemetryPerceptionVector;
}

/** One settled model-perception change from a completed simulation day. */
export interface TelemetryModelPerceptionUpdate {
  readonly day: number;
  readonly actorId: string;
  readonly actorKind: TelemetryModelPerceptionActorKind;
  readonly modelId: string;
  readonly before: TelemetryPerceptionVector;
  readonly after: TelemetryPerceptionVector;
  readonly contributions: readonly TelemetryModelPerceptionContribution[];
}

export type SequencedTelemetryModelPerceptionUpdate =
  TelemetryModelPerceptionUpdate & {
    readonly seq: number;
  };

function vectorsMatch(
  left: TelemetryPerceptionVector,
  right: TelemetryPerceptionVector,
): boolean {
  return (
    left.reliability === right.reliability &&
    left.steerability === right.steerability &&
    left.priceFairness === right.priceFairness
  );
}

function vectorIsZero(vector: TelemetryPerceptionVector): boolean {
  return (
    vector.reliability === 0 &&
    vector.steerability === 0 &&
    vector.priceFairness === 0
  );
}

/** True only when settlement changed no perception value at all. */
export function isNoOpModelPerceptionUpdate(
  update: EarnedPerceptionUpdate,
): boolean {
  return (
    vectorsMatch(update.before, update.after) &&
    update.contributions.every((contribution) =>
      vectorIsZero(contribution.appliedDelta),
    )
  );
}

/** Map a transient engine result to the stable schema-3 telemetry wire. */
export function mapModelPerceptionUpdateToTelemetry(
  update: EarnedPerceptionUpdate,
): TelemetryModelPerceptionUpdate {
  return {
    day: update.day,
    actorId: update.subject.actorId,
    actorKind: update.subject.actorId === 'player' ? 'player' : 'rival',
    modelId: update.subject.modelId,
    before: { ...update.before },
    after: { ...update.after },
    contributions: update.contributions.map((contribution) => ({
      sourceKind: contribution.sourceKind,
      sourceId: contribution.sourceId,
      message: contribution.message,
      signal: contribution.signal,
      requestedDelta: { ...contribution.requestedDelta },
      appliedDelta: { ...contribution.appliedDelta },
    })),
  };
}

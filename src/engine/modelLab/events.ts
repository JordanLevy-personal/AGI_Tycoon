import type { ModelIdentity } from '../models/contracts.js';
import type {
  CapabilityRange,
  TrainingPlan,
} from '../training/contracts.js';
import type { TrainingCheckpoint } from '../training/TrainingCheckpointRecorder.js';
import type { TrainingRealization } from '../training/TrainingRealizer.js';

export type ModelLabActorKind = 'player' | 'rival';

export interface ModelLabEventBase {
  readonly day: number;
  readonly actorId: string;
  readonly actorKind: ModelLabActorKind;
  readonly trainingRunId: string;
  readonly runSequence: number;
}

export interface ModelLabPlanCreatedEvent extends ModelLabEventBase {
  readonly kind: 'plan-created';
  readonly plan: TrainingPlan;
  readonly allocationSharePercent: number;
}

export interface ModelLabCheckpointRecordedEvent extends ModelLabEventBase {
  readonly kind: 'checkpoint-recorded';
  readonly checkpoint: TrainingCheckpoint;
  readonly projection: CapabilityRange;
}

export interface ModelLabTrainingCompletedEvent extends ModelLabEventBase {
  readonly kind: 'training-completed';
  readonly modelId: string;
  readonly realization: TrainingRealization;
  readonly identity: ModelIdentity;
}

export interface ModelLabPosttrainingCompletedEvent
  extends ModelLabEventBase {
  readonly kind: 'posttraining-completed';
  readonly modelId: string;
  /** Complete detached identity after the benchmark update. */
  readonly identity: ModelIdentity;
}

/**
 * One transient model-laboratory outcome. The engine returns these records to
 * adapters. It never stores an event history on GameState.
 */
export type ModelLabDomainEvent =
  | ModelLabPlanCreatedEvent
  | ModelLabCheckpointRecordedEvent
  | ModelLabTrainingCompletedEvent
  | ModelLabPosttrainingCompletedEvent;

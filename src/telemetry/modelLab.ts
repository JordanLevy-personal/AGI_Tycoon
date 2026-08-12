import type {
  BenchmarkVector,
  BenchmarkWeights,
} from '../engine/training/contracts.js';
import type { ModelSegment } from '../engine/models/contracts.js';
import type { ModelLabDomainEvent } from '../engine/modelLab/events.js';

export type TelemetryModelLabActorKind = 'player' | 'rival';

export interface TelemetryModelLabEventBase {
  readonly day: number;
  readonly actorId: string;
  readonly actorKind: TelemetryModelLabActorKind;
  readonly trainingRunId: string;
  readonly runSequence: number;
}

export interface TelemetryModelLabDatasetSlice {
  readonly corpusId: string;
  readonly tokensB: number;
}

export interface TelemetryModelLabPlan {
  readonly planId: string;
  readonly architectureId: string;
  readonly parameterCountB: number;
  readonly tokenBudgetB: number;
  readonly computeBudgetGpuDays: number;
  readonly dataset: {
    readonly slices: readonly TelemetryModelLabDatasetSlice[];
    readonly totalTokensB: number;
    readonly syntheticShare: number;
  };
  readonly objectiveWeights: BenchmarkWeights;
  readonly allocationPolicyId: string;
}

export interface TelemetryTrainingPlanCreated
  extends TelemetryModelLabEventBase {
  readonly kind: 'training-plan-created';
  readonly plan: TelemetryModelLabPlan;
  readonly allocationSharePercent: number;
}

export interface TelemetryTrainingCheckpoint
  extends TelemetryModelLabEventBase {
  readonly kind: 'training-checkpoint';
  readonly checkpoint: {
    readonly progress: number;
    readonly investedGpuDays: number;
    readonly loss: number;
    readonly projectedBenchmarks: BenchmarkVector;
  };
  readonly projection: {
    readonly p10: BenchmarkVector;
    readonly p50: BenchmarkVector;
    readonly p90: BenchmarkVector;
    readonly confidence: number;
  };
}

export interface TelemetryModelTrait {
  readonly id: string;
  readonly strength: number;
  readonly segmentFactors: Readonly<Record<ModelSegment, number>>;
}

export interface TelemetryTrainingCompleted
  extends TelemetryModelLabEventBase {
  readonly kind: 'training-completed';
  readonly modelId: string;
  readonly realization: {
    readonly seed: number;
    readonly variationByBenchmark: BenchmarkVector;
  };
  readonly benchmarks: BenchmarkVector;
  readonly traits: readonly TelemetryModelTrait[];
  readonly earnedPerceptions: Readonly<
    Record<'reliability' | 'steerability' | 'priceFairness', number>
  >;
}

export interface TelemetryPosttrainingCompleted
  extends TelemetryModelLabEventBase {
  readonly kind: 'posttraining-completed';
  readonly modelId: string;
  readonly benchmarks: BenchmarkVector;
  readonly traits: readonly TelemetryModelTrait[];
  readonly earnedPerceptions: Readonly<
    Record<'reliability' | 'steerability' | 'priceFairness', number>
  >;
}

/** Stable external records for model-laboratory analysis and replay. */
export type TelemetryModelLabEvent =
  | TelemetryTrainingPlanCreated
  | TelemetryTrainingCheckpoint
  | TelemetryTrainingCompleted
  | TelemetryPosttrainingCompleted;

export type SequencedTelemetryModelLabEvent = TelemetryModelLabEvent & {
  readonly seq: number;
};

function commonFields(event: ModelLabDomainEvent): TelemetryModelLabEventBase {
  return {
    day: event.day,
    actorId: event.actorId,
    actorKind: event.actorKind,
    trainingRunId: event.trainingRunId,
    runSequence: event.runSequence,
  };
}

/** Map one engine-domain outcome to the stable schema-3 telemetry wire. */
export function mapModelLabEventToTelemetry(
  event: ModelLabDomainEvent,
): TelemetryModelLabEvent {
  const common = commonFields(event);
  switch (event.kind) {
    case 'plan-created':
      return {
        ...common,
        kind: 'training-plan-created',
        plan: {
          planId: event.plan.id,
          architectureId: event.plan.architectureId,
          parameterCountB: event.plan.parameterCountB,
          tokenBudgetB: event.plan.tokenBudgetB,
          computeBudgetGpuDays: event.plan.computeBudgetGpuDays,
          dataset: {
            slices: event.plan.dataset.slices.map((slice) => ({ ...slice })),
            totalTokensB: event.plan.dataset.totalTokensB,
            syntheticShare: event.plan.dataset.syntheticShare,
          },
          objectiveWeights: { ...event.plan.objectiveWeights },
          allocationPolicyId: event.plan.allocationPolicyId,
        },
        allocationSharePercent: event.allocationSharePercent,
      };
    case 'checkpoint-recorded':
      return {
        ...common,
        kind: 'training-checkpoint',
        checkpoint: {
          progress: event.checkpoint.progress,
          investedGpuDays: event.checkpoint.investedGpuDays,
          loss: event.checkpoint.loss,
          projectedBenchmarks: {
            ...event.checkpoint.projectedBenchmarks,
          },
        },
        projection: {
          p10: { ...event.projection.p10 },
          p50: { ...event.projection.p50 },
          p90: { ...event.projection.p90 },
          confidence: event.projection.confidence,
        },
      };
    case 'training-completed':
      return {
        ...common,
        kind: 'training-completed',
        modelId: event.modelId,
        realization: {
          seed: event.realization.seed,
          variationByBenchmark: {
            ...event.realization.variationByBenchmark,
          },
        },
        benchmarks: { ...event.identity.benchmarks },
        traits: event.identity.architectureTraits.map((trait) => ({
          id: trait.id,
          strength: trait.strength,
          segmentFactors: { ...trait.segmentFactors },
        })),
        earnedPerceptions: { ...event.identity.earnedPerceptions },
      };
    case 'posttraining-completed':
      return {
        ...common,
        kind: 'posttraining-completed',
        modelId: event.modelId,
        benchmarks: { ...event.identity.benchmarks },
        traits: event.identity.architectureTraits.map((trait) => ({
          id: trait.id,
          strength: trait.strength,
          segmentFactors: { ...trait.segmentFactors },
        })),
        earnedPerceptions: { ...event.identity.earnedPerceptions },
      };
  }
}

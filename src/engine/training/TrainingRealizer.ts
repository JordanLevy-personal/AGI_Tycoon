import { streamDraw } from '../rng.js';
import type { BenchmarkId, BenchmarkVector } from './contracts.js';
import type {
  CompletedTrainingCurve,
  TrainingCheckpoint,
  TrainingRunKey,
} from './TrainingCheckpointRecorder.js';

export interface TrainingRealizationRules {
  readonly maximumVariationFraction: number;
}

export interface TrainingRealization {
  readonly key: TrainingRunKey;
  readonly seed: number;
  readonly realizedBenchmarks: BenchmarkVector;
  readonly variationByBenchmark: BenchmarkVector;
  readonly curve: CompletedTrainingCurve;
}

export interface TrainingRealizer {
  realize(curve: CompletedTrainingCurve, seed: number): TrainingRealization;
}

const BENCHMARKS = [
  'knowledge',
  'reasoning',
  'coding',
  'alignment',
] as const satisfies readonly BenchmarkId[];

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function round(value: number): number {
  return Math.round(value * 1_000_000_000_000) / 1_000_000_000_000;
}

function cloneVector(vector: BenchmarkVector): BenchmarkVector {
  return Object.freeze({
    knowledge: vector.knowledge,
    reasoning: vector.reasoning,
    coding: vector.coding,
    alignment: vector.alignment,
  });
}

function cloneCheckpoint(checkpoint: TrainingCheckpoint): TrainingCheckpoint {
  return Object.freeze({
    progress: checkpoint.progress,
    investedGpuDays: checkpoint.investedGpuDays,
    loss: checkpoint.loss,
    projectedBenchmarks: cloneVector(checkpoint.projectedBenchmarks),
  });
}

function cloneCurve(curve: CompletedTrainingCurve): CompletedTrainingCurve {
  return Object.freeze({
    key: Object.freeze({ ...curve.key }),
    targetGpuDays: curve.targetGpuDays,
    initialLoss: curve.initialLoss,
    projectedFinalBenchmarks: cloneVector(curve.projectedFinalBenchmarks),
    investedGpuDays: curve.investedGpuDays,
    complete: true,
    checkpoints: Object.freeze(
      curve.checkpoints.map((checkpoint) => cloneCheckpoint(checkpoint)),
    ),
  });
}

function realizeCurve(
  curve: CompletedTrainingCurve,
  seed: number,
  maximumVariationFraction: number,
): TrainingRealization {
  const variation = Object.fromEntries(
    BENCHMARKS.map((benchmark, index) => {
      const draw = streamDraw(
        seed,
        `trainingRealization:${curve.key.actorId}:${benchmark}`,
        [curve.key.runSequence, index],
      );
      return [
        benchmark,
        round((draw * 2 - 1) * maximumVariationFraction),
      ];
    }),
  ) as Record<BenchmarkId, number>;
  const realized = Object.fromEntries(
    BENCHMARKS.map((benchmark) => [
      benchmark,
      round(
        curve.projectedFinalBenchmarks[benchmark] *
          (1 + variation[benchmark]),
      ),
    ]),
  ) as Record<BenchmarkId, number>;

  return Object.freeze({
    key: Object.freeze({ ...curve.key }),
    seed,
    realizedBenchmarks: cloneVector(realized),
    variationByBenchmark: cloneVector(variation),
    curve: cloneCurve(curve),
  });
}

/** Create the seeded bounded realizer for completed training evidence. */
export function createSeededTrainingRealizer(
  rules: TrainingRealizationRules,
): TrainingRealizer {
  const maximumVariationFraction = clamp(
    Number.isFinite(rules.maximumVariationFraction)
      ? rules.maximumVariationFraction
      : 0,
    0,
    1,
  );
  return Object.freeze({
    realize: (curve: CompletedTrainingCurve, seed: number) =>
      realizeCurve(curve, seed, maximumVariationFraction),
  });
}

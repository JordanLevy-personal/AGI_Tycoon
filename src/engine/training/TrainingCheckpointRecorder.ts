import type { BenchmarkId, BenchmarkVector } from './contracts.js';

export interface TrainingRunKey {
  readonly actorId: string;
  /** Durable per-actor sequence. It must not be derived from a display ID. */
  readonly runSequence: number;
}

export interface TrainingCheckpointRecorderRules {
  readonly progressThresholds: readonly number[];
  readonly maximumCheckpoints: number;
  readonly lossDecay: number;
}

export interface TrainingCheckpointStart {
  readonly key: TrainingRunKey;
  readonly targetGpuDays: number;
  readonly initialLoss: number;
  readonly projectedFinalBenchmarks: BenchmarkVector;
}

export interface TrainingCheckpoint {
  readonly progress: number;
  readonly investedGpuDays: number;
  readonly loss: number;
  readonly projectedBenchmarks: BenchmarkVector;
}

export interface TrainingCheckpointRecord extends TrainingCheckpointStart {
  readonly investedGpuDays: number;
  readonly complete: boolean;
  readonly checkpoints: readonly TrainingCheckpoint[];
}

export interface CompletedTrainingCurve extends TrainingCheckpointRecord {
  readonly complete: true;
}

export interface TrainingCheckpointRecorder {
  start(input: TrainingCheckpointStart): TrainingCheckpointRecord;
  record(
    current: TrainingCheckpointRecord,
    investedGpuDays: number,
  ): TrainingCheckpointRecord;
  complete(current: TrainingCheckpointRecord): CompletedTrainingCurve;
}

const BENCHMARKS = [
  'knowledge',
  'reasoning',
  'coding',
  'alignment',
] as const satisfies readonly BenchmarkId[];

const EPSILON = 1e-9;

function finiteNonNegative(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

function round(value: number): number {
  return Math.round(value * 1_000_000_000) / 1_000_000_000;
}

function freezeKey(key: TrainingRunKey): TrainingRunKey {
  return Object.freeze({
    actorId: key.actorId,
    runSequence: key.runSequence,
  });
}

function freezeVector(vector: BenchmarkVector): BenchmarkVector {
  return Object.freeze({
    knowledge: vector.knowledge,
    reasoning: vector.reasoning,
    coding: vector.coding,
    alignment: vector.alignment,
  });
}

function freezeCheckpoint(
  checkpoint: TrainingCheckpoint,
): TrainingCheckpoint {
  return Object.freeze({
    progress: checkpoint.progress,
    investedGpuDays: checkpoint.investedGpuDays,
    loss: checkpoint.loss,
    projectedBenchmarks: freezeVector(checkpoint.projectedBenchmarks),
  });
}

function freezeRecord(
  record: TrainingCheckpointRecord,
): TrainingCheckpointRecord {
  return Object.freeze({
    key: freezeKey(record.key),
    targetGpuDays: record.targetGpuDays,
    initialLoss: record.initialLoss,
    projectedFinalBenchmarks: freezeVector(record.projectedFinalBenchmarks),
    investedGpuDays: record.investedGpuDays,
    complete: record.complete,
    checkpoints: Object.freeze(
      record.checkpoints.map((checkpoint) => freezeCheckpoint(checkpoint)),
    ),
  });
}

function normalizeRules(
  rules: TrainingCheckpointRecorderRules,
): TrainingCheckpointRecorderRules {
  const maximum = Math.max(0, Math.floor(finiteNonNegative(rules.maximumCheckpoints)));
  const progressThresholds = [...new Set(rules.progressThresholds)]
    .filter(
      (threshold) =>
        Number.isFinite(threshold) && threshold > 0 && threshold <= 1,
    )
    .sort((left, right) => left - right)
    .slice(0, maximum);
  return Object.freeze({
    progressThresholds: Object.freeze(progressThresholds),
    maximumCheckpoints: maximum,
    lossDecay: finiteNonNegative(rules.lossDecay),
  });
}

function checkpointAt(
  start: TrainingCheckpointStart,
  progress: number,
  lossDecay: number,
): TrainingCheckpoint {
  const projectedBenchmarks = Object.fromEntries(
    BENCHMARKS.map((benchmark) => [
      benchmark,
      round(start.projectedFinalBenchmarks[benchmark] * Math.sqrt(progress)),
    ]),
  ) as Record<BenchmarkId, number>;
  return freezeCheckpoint({
    progress,
    investedGpuDays: round(start.targetGpuDays * progress),
    loss: round(start.initialLoss * Math.exp(-lossDecay * progress)),
    projectedBenchmarks,
  });
}

function startRecord(input: TrainingCheckpointStart): TrainingCheckpointRecord {
  return freezeRecord({
    key: input.key,
    targetGpuDays: finiteNonNegative(input.targetGpuDays),
    initialLoss: finiteNonNegative(input.initialLoss),
    projectedFinalBenchmarks: input.projectedFinalBenchmarks,
    investedGpuDays: 0,
    complete: false,
    checkpoints: [],
  });
}

function recordProgress(
  current: TrainingCheckpointRecord,
  investedGpuDays: number,
  rules: TrainingCheckpointRecorderRules,
): TrainingCheckpointRecord {
  const targetGpuDays = finiteNonNegative(current.targetGpuDays);
  const nextInvested = Math.max(
    finiteNonNegative(current.investedGpuDays),
    Math.min(targetGpuDays, finiteNonNegative(investedGpuDays)),
  );
  const progress =
    targetGpuDays > EPSILON ? nextInvested / targetGpuDays : 1;
  const recorded = new Set(
    current.checkpoints.map((checkpoint) => checkpoint.progress),
  );
  const newCheckpoints = rules.progressThresholds
    .filter(
      (threshold) =>
        threshold <= progress + EPSILON && !recorded.has(threshold),
    )
    .map((threshold) => checkpointAt(current, threshold, rules.lossDecay));
  const checkpoints = [...current.checkpoints, ...newCheckpoints]
    .sort((left, right) => left.progress - right.progress)
    .slice(0, rules.maximumCheckpoints);

  return freezeRecord({
    key: current.key,
    targetGpuDays,
    initialLoss: current.initialLoss,
    projectedFinalBenchmarks: current.projectedFinalBenchmarks,
    investedGpuDays: round(nextInvested),
    complete: nextInvested >= targetGpuDays - EPSILON,
    checkpoints,
  });
}

function completedCurve(
  current: TrainingCheckpointRecord,
): CompletedTrainingCurve {
  if (!current.complete) {
    throw new Error('A training curve cannot complete before its compute target.');
  }
  return freezeRecord(current) as CompletedTrainingCurve;
}

/** Create a progress-based recorder. Calls and wall-clock days do not matter. */
export function createTrainingCheckpointRecorder(
  rules: TrainingCheckpointRecorderRules,
): TrainingCheckpointRecorder {
  const snapshot = normalizeRules(rules);
  return Object.freeze({
    start: startRecord,
    record: (current: TrainingCheckpointRecord, investedGpuDays: number) =>
      recordProgress(current, investedGpuDays, snapshot),
    complete: completedCurve,
  });
}

import { describe, expect, it } from 'vitest';
import {
  createTrainingCheckpointRecorder,
  type CompletedTrainingCurve,
} from '../../../src/engine/training/TrainingCheckpointRecorder';
import {
  createSeededTrainingRealizer,
  type TrainingRealizationRules,
} from '../../../src/engine/training/TrainingRealizer';
import type { BenchmarkId } from '../../../src/engine/training/contracts';
import {
  BENCHMARK_IDS,
  deepFreeze,
  expectDeepFrozen,
} from './fixtures';

const CHECKPOINT_RULES = {
  progressThresholds: [0.1, 0.25, 0.5, 0.75, 1],
  maximumCheckpoints: 5,
  lossDecay: 3,
} as const;

const REALIZATION_RULES = {
  maximumVariationFraction: 0.05,
} as const satisfies TrainingRealizationRules;

function completeCurve(runSequence = 17): CompletedTrainingCurve {
  const recorder = createTrainingCheckpointRecorder(CHECKPOINT_RULES);
  const complete = recorder.record(
    recorder.start({
      key: { actorId: 'player', runSequence },
      targetGpuDays: 100,
      initialLoss: 4,
      projectedFinalBenchmarks: {
        knowledge: 80,
        reasoning: 75,
        coding: 70,
        alignment: 65,
      },
    }),
    100,
  );
  return recorder.complete(complete);
}

describe('v0.5 seeded TrainingRealizer contract', () => {
  it('replays the same realization for one seed and durable actor/run key', () => {
    const realizer = createSeededTrainingRealizer(REALIZATION_RULES);
    const curve = completeCurve();

    const first = realizer.realize(curve, 42);
    const replay = realizer.realize(structuredClone(curve), 42);

    expect(replay).toEqual(first);
    expect(first.key).toEqual({ actorId: 'player', runSequence: 17 });
  });

  it('uses the durable run sequence instead of a reusable display run ID', () => {
    const realizer = createSeededTrainingRealizer(REALIZATION_RULES);

    const firstRun = realizer.realize(completeCurve(17), 42);
    const nextRun = realizer.realize(completeCurve(18), 42);

    expect(nextRun.key.runSequence).toBe(18);
    expect(nextRun.realizedBenchmarks).not.toEqual(
      firstRun.realizedBenchmarks,
    );
  });

  it('lets another seed vary each result only inside the configured bound', () => {
    const realizer = createSeededTrainingRealizer(REALIZATION_RULES);
    const curve = completeCurve();
    const seed42 = realizer.realize(curve, 42);
    const seed43 = realizer.realize(curve, 43);

    expect(seed43.realizedBenchmarks).not.toEqual(seed42.realizedBenchmarks);
    for (const benchmark of BENCHMARK_IDS satisfies readonly BenchmarkId[]) {
      const projected = curve.projectedFinalBenchmarks[benchmark];
      for (const realization of [seed42, seed43]) {
        const relativeDifference = Math.abs(
          realization.realizedBenchmarks[benchmark] / projected - 1,
        );
        expect(relativeDifference).toBeLessThanOrEqual(
          REALIZATION_RULES.maximumVariationFraction + 1e-9,
        );
      }
    }
  });

  it('retains a detached fixed-size completed curve and deeply freezes output', () => {
    const curve = deepFreeze(completeCurve());
    const before = structuredClone(curve);

    const realization = createSeededTrainingRealizer(
      deepFreeze(structuredClone(REALIZATION_RULES)),
    ).realize(curve, 42);

    expect(curve).toEqual(before);
    expect(realization.curve).toEqual(curve);
    expect(realization.curve).not.toBe(curve);
    expect(realization.curve.checkpoints).toHaveLength(5);
    expectDeepFrozen(realization);
  });
});

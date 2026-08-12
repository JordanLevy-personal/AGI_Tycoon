import { describe, expect, it } from 'vitest';
import {
  createTrainingCheckpointRecorder,
  type TrainingCheckpointRecord,
  type TrainingCheckpointRecorderRules,
  type TrainingCheckpointStart,
} from '../../../src/engine/training/TrainingCheckpointRecorder';
import { deepFreeze, expectDeepFrozen } from './fixtures';

const RULES = {
  progressThresholds: [0.1, 0.25, 0.5, 0.75, 1],
  maximumCheckpoints: 5,
  lossDecay: 3,
} as const satisfies TrainingCheckpointRecorderRules;

function startInput(runSequence = 17): TrainingCheckpointStart {
  return {
    key: { actorId: 'player', runSequence },
    targetGpuDays: 100,
    initialLoss: 4,
    projectedFinalBenchmarks: {
      knowledge: 80,
      reasoning: 75,
      coding: 70,
      alignment: 65,
    },
  };
}

function recordThrough(
  investedGpuDays: readonly number[],
  runSequence = 17,
): TrainingCheckpointRecord {
  const recorder = createTrainingCheckpointRecorder(RULES);
  let record = recorder.start(startInput(runSequence));
  for (const invested of investedGpuDays) {
    record = recorder.record(record, invested);
  }
  return record;
}

describe('v0.5 TrainingCheckpointRecorder contract', () => {
  it('records one fixed-size checkpoint at each crossed progress threshold', () => {
    const recorder = createTrainingCheckpointRecorder(RULES);
    let record = recorder.start(startInput());

    record = recorder.record(record, 26);
    expect(record.checkpoints.map((entry) => entry.progress)).toEqual([
      0.1,
      0.25,
    ]);
    record = recorder.record(record, 76);
    expect(record.checkpoints.map((entry) => entry.progress)).toEqual([
      0.1,
      0.25,
      0.5,
      0.75,
    ]);
    record = recorder.record(record, 100);

    expect(record.complete).toBe(true);
    expect(record.checkpoints).toHaveLength(RULES.maximumCheckpoints);
    expect(record.checkpoints.map((entry) => entry.progress)).toEqual(
      RULES.progressThresholds,
    );
    expect(record.checkpoints.map((entry) => entry.investedGpuDays)).toEqual([
      10,
      25,
      50,
      75,
      100,
    ]);
  });

  it('derives the same ordered curve when allocation changes alter call cadence', () => {
    const steady = recordThrough([10, 25, 50, 75, 100]);
    const changingAllocation = recordThrough([7, 31, 32, 80, 100]);

    expect(changingAllocation.checkpoints).toEqual(steady.checkpoints);
    expect(changingAllocation.checkpoints.map((entry) => entry.progress)).toEqual(
      [...RULES.progressThresholds].sort((left, right) => left - right),
    );
  });

  it('continues identically after a save/reload clone of stored checkpoints', () => {
    const recorder = createTrainingCheckpointRecorder(RULES);
    const partial = recorder.record(recorder.start(startInput()), 52);
    const reloaded = structuredClone(partial);

    const uninterrupted = recorder.record(
      recorder.record(partial, 76),
      100,
    );
    const resumed = recorder.record(
      recorder.record(reloaded, 76),
      100,
    );

    expect(resumed).toEqual(uninterrupted);
    expect(resumed.key).toEqual({ actorId: 'player', runSequence: 17 });
  });

  it('does not mutate inputs and freezes every stored checkpoint record', () => {
    const rules = deepFreeze(structuredClone(RULES));
    const start = deepFreeze(startInput());
    const before = structuredClone({ rules, start });
    const recorder = createTrainingCheckpointRecorder(rules);

    const initial = recorder.start(start);
    const completed = recorder.record(initial, 100);

    expect({ rules, start }).toEqual(before);
    expect(initial.checkpoints).toEqual([]);
    expectDeepFrozen(initial);
    expectDeepFrozen(completed);
  });
});

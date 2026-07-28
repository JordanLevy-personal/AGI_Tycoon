import { describe, expect, it } from 'vitest';
import { trainingEta } from '../../src/ui/trainingEta';
import type { TrainingRun } from '../../src/engine/types';

function run(overrides: Partial<TrainingRun> = {}): TrainingRun {
  return {
    id: 'run-1',
    kind: 'pretrain',
    modelId: 'm1',
    reservedGpus: 40,
    targetGpuDays: 400,
    investedGpuDays: 120,
    ...overrides,
  };
}

describe('training run finish estimates', () => {
  it('divides the compute still owed by the GPUs actually feeding the run', () => {
    // 280 GPU-days left at 40 a day.
    const eta = trainingEta(run());

    expect(eta.remainingGpuDays).toBeCloseTo(280, 6);
    expect(eta.gpusToday).toBe(40);
    expect(eta.days).toBe(7);
    expect(eta.stalled).toBe(false);
    expect(eta.label).toContain('7d');
    expect(eta.label).toContain('40');
  });

  it('re-derives the moment the reservation changes', () => {
    expect(trainingEta(run({ reservedGpus: 70 })).days).toBe(4);
    expect(trainingEta(run({ reservedGpus: 20 })).days).toBe(14);
  });

  it('reads an auto run off what it actually received, not what it asked for', () => {
    const eta = trainingEta(
      run({ autoReserve: true, reservedGpus: 90, lastInvestedGpus: 35 }),
    );

    expect(eta.gpusToday).toBe(35);
    expect(eta.days).toBe(8);
  });

  it('calls a starved auto run stalled instead of infinite', () => {
    const eta = trainingEta(
      run({ autoReserve: true, reservedGpus: 90, lastInvestedGpus: 0 }),
    );

    expect(eta.stalled).toBe(true);
    expect(eta.days).toBeUndefined();
    expect(eta.label.toLowerCase()).toContain('stalled');
  });

  it('waits for a day before guessing at an auto run that has never run', () => {
    const eta = trainingEta(run({ autoReserve: true, reservedGpus: 90 }));

    expect(eta.days).toBeUndefined();
    expect(eta.stalled).toBe(false);
    expect(eta.label.toLowerCase()).toContain('awaiting');
  });

  it('never promises less than a day, and caps the last day at what is left', () => {
    // 5 GPU-days left, 40 GPUs reserved: the run can only absorb 5 today.
    const eta = trainingEta(run({ investedGpuDays: 395 }));

    expect(eta.gpusToday).toBe(5);
    expect(eta.days).toBe(1);
    expect(eta.label).toContain('1d');
  });

  it('reports a finished run as done rather than as a division', () => {
    const eta = trainingEta(run({ investedGpuDays: 400 }));

    expect(eta.remainingGpuDays).toBe(0);
    expect(eta.days).toBe(0);
    expect(eta.label.toLowerCase()).toContain('complete');
  });
});

import type { TrainingRun } from '../engine/types';
import { TRAINING_ALLOCATION_EPSILON } from '../engine/training/TrainingAllocator';
import { num } from './format';

/**
 * When a training run finishes, at the rate it is actually going.
 *
 * The pre-start form has always said "≈ N days at M GPUs"; the moment the run
 * started, that estimate vanished and the player was left dividing GPU-days in
 * their head against a reservation that may not be what the run is getting.
 *
 * The rate is the GPUs *feeding* the run, which is a different number for each
 * mode. A manual run holds its reservation, capped at the compute it can still
 * absorb — so the estimate re-derives the instant the player moves the slider.
 * An auto run holds whatever serving did not need, which is knowable only in
 * arrears: it reads what the run actually received on the last settled day.
 * An auto run that received nothing is stalled, and saying so is the point —
 * an infinity dressed up as a date would be a lie about a solvable problem.
 * A run held at a 0% share is paused, which the player fixes differently: more
 * GPUs would not help it.
 */

export interface TrainingEta {
  remainingGpuDays: number;
  /** GPUs feeding the run right now. */
  gpusToday: number;
  /** Days to completion; undefined when there is no honest number. */
  days?: number;
  stalled: boolean;
  label: string;
}

function _isPausedByShare(run: TrainingRun): boolean {
  return (
    run.plan !== undefined &&
    run.allocation !== undefined &&
    run.allocation.sharePercent <= TRAINING_ALLOCATION_EPSILON
  );
}

export function trainingEta(run: TrainingRun): TrainingEta {
  const remainingGpuDays = Math.max(0, run.targetGpuDays - run.investedGpuDays);

  if (remainingGpuDays <= 0) {
    return {
      remainingGpuDays: 0,
      gpusToday: 0,
      days: 0,
      stalled: false,
      label: 'complete',
    };
  }

  if (_isPausedByShare(run)) {
    return {
      remainingGpuDays,
      gpusToday: 0,
      stalled: true,
      label: '— paused at 0% share',
    };
  }

  if (run.autoReserve && run.lastInvestedGpus === undefined) {
    return {
      remainingGpuDays,
      gpusToday: 0,
      stalled: false,
      label: 'awaiting first settled day',
    };
  }

  const gpusToday = run.autoReserve
    ? (run.lastInvestedGpus ?? 0)
    : // The final day invests only what is still owed, so a 40-GPU reservation
      // on a run with 5 GPU-days left is feeding it 5.
      Math.min(Math.max(0, run.reservedGpus), remainingGpuDays);

  if (gpusToday <= 0) {
    return {
      remainingGpuDays,
      gpusToday: 0,
      stalled: true,
      label: '— stalled, no idle GPUs',
    };
  }

  const days = Math.max(1, Math.ceil(remainingGpuDays / gpusToday));
  return {
    remainingGpuDays,
    gpusToday,
    days,
    stalled: false,
    label: `≈ ${days}d at ${num(gpusToday)} GPUs`,
  };
}

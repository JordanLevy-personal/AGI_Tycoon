import {
  createWeightedIdleTrainingAllocator,
  TRAINING_ALLOCATION_EPSILON,
} from '../engine/training/TrainingAllocator';

export interface ActiveTrainingShare {
  readonly runId: string;
  readonly modelName: string;
  readonly sharePercent: number;
}

export interface ExistingRunSharePreview {
  readonly runId: string;
  readonly modelName: string;
  readonly before: number;
  readonly after: number;
}

export interface TrainingSharePlan {
  /** Share of idle GPUs that the new run asks for. */
  readonly sharePercent: number;
  /** What starting at that share does to each run already training. */
  readonly existingRuns: readonly ExistingRunSharePreview[];
  /** Runs that are training now and would stop at 0%. */
  readonly pausedModelNames: readonly string[];
}

export interface TrainingSharePlanInput {
  readonly activeRuns: readonly ActiveTrainingShare[];
  /** The player's own choice. Leave it out to split evenly. */
  readonly requestedSharePercent?: number;
}

const NEW_RUN_ID = '__new-training-run__';

function _isTraining(sharePercent: number): boolean {
  return sharePercent > TRAINING_ALLOCATION_EPSILON;
}

/** A run the player paused keeps its 0%, so it does not count toward the split. */
function _evenSharePercent(activeRuns: readonly ActiveTrainingShare[]): number {
  const trainingRuns = activeRuns.filter((run) => _isTraining(run.sharePercent));
  return Math.floor(100 / (trainingRuns.length + 1));
}

function _previewExistingRuns(
  activeRuns: readonly ActiveTrainingShare[],
  sharePercent: number,
): readonly ExistingRunSharePreview[] {
  // The start action uses this same allocator, so the preview cannot drift
  // from what the simulation does.
  const allocations = createWeightedIdleTrainingAllocator().setShare(
    activeRuns.map(({ runId, sharePercent: share }) => ({
      runId,
      sharePercent: share,
    })),
    NEW_RUN_ID,
    sharePercent,
  );
  const shareByRun = new Map(
    allocations.map((allocation) => [allocation.runId, allocation.sharePercent]),
  );
  return activeRuns.map((run) => ({
    runId: run.runId,
    modelName: run.modelName,
    before: run.sharePercent,
    after: shareByRun.get(run.runId) ?? 0,
  }));
}

/**
 * Choose the share for a new training run and show its effect on the others.
 *
 * Shares add up to 100%, so a new run takes its slice from the runs already
 * training. Asking for all of it leaves them with nothing.
 */
export function buildTrainingSharePlan(
  input: TrainingSharePlanInput,
): TrainingSharePlan {
  const sharePercent =
    input.requestedSharePercent ?? _evenSharePercent(input.activeRuns);
  const existingRuns = _previewExistingRuns(input.activeRuns, sharePercent);
  return {
    sharePercent,
    existingRuns,
    pausedModelNames: existingRuns
      .filter((run) => _isTraining(run.before) && !_isTraining(run.after))
      .map((run) => run.modelName),
  };
}

/** GPUs that training runs can share. Serving and research are fed first. */
export function assignableTrainingGpus(fleet: {
  readonly ownedGpus: number;
  readonly rentedGpus: number;
  readonly servingGpus: number;
  readonly researchGpus: number;
}): number {
  return Math.max(
    0,
    fleet.ownedGpus + fleet.rentedGpus - fleet.servingGpus - fleet.researchGpus,
  );
}

import { TRAINING_ALLOCATION_EPSILON } from '../engine/training/TrainingAllocator';

export interface ResearchTrainingConflictInput {
  readonly active: boolean;
  readonly configuredCompute: number;
  readonly minimumCompute: number;
  /** Missing until the program has been through a day. */
  readonly assignedCompute?: number;
  /** GPUs each training run received on the last day, paused runs included. */
  readonly trainingGpus: readonly number[];
}

const WAITING =
  'Training is using every idle GPU, so this program is waiting';

/**
 * Explain a research program that training has starved of GPUs.
 *
 * Training picks its GPUs before research does. A lone run can give some back
 * by lowering its share. With several runs, even paused ones, the others take
 * whatever one gives up.
 */
export function researchWaitingOnTraining({
  active,
  configuredCompute,
  minimumCompute,
  assignedCompute,
  trainingGpus,
}: ResearchTrainingConflictInput): string | undefined {
  const trainingUsesGpus = trainingGpus.some(
    (gpus) => gpus > TRAINING_ALLOCATION_EPSILON,
  );
  const starved =
    active &&
    configuredCompute >= minimumCompute &&
    assignedCompute !== undefined &&
    assignedCompute < minimumCompute;
  if (!starved || !trainingUsesGpus) return undefined;
  return trainingGpus.length === 1
    ? `${WAITING}. Lower the run’s share on Models & API, or let it finish.`
    : `${WAITING} until a run finishes.`;
}

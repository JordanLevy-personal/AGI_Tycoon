export interface TrainingAllocation {
  readonly runId: string;
  readonly sharePercent: number;
}

export interface TrainingWorkload {
  readonly runId: string;
  readonly remainingGpuDays: number;
}

export interface TrainingAllocationInput {
  readonly totalGpus: number;
  readonly servingRequiredGpus: number;
  readonly allocations: readonly TrainingAllocation[];
  readonly workloads: readonly TrainingWorkload[];
}

export interface TrainingAssignment {
  readonly runId: string;
  readonly assignedGpus: number;
}

export interface TrainingAllocationResult {
  readonly servingProtectedGpus: number;
  readonly assignableGpus: number;
  readonly assignedGpus: number;
  readonly idleGpus: number;
  readonly assignments: readonly TrainingAssignment[];
}

export interface TrainingAllocator {
  setShare(
    allocations: readonly TrainingAllocation[],
    runId: string,
    sharePercent: number,
  ): readonly TrainingAllocation[];
  assignDay(input: TrainingAllocationInput): TrainingAllocationResult;
}

/** Shared precision boundary for allocation and run completion. */
export const TRAINING_ALLOCATION_EPSILON = 1e-9;

function finiteNonNegative(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function round(value: number): number {
  return Math.round(value * 1_000_000_000) / 1_000_000_000;
}

function frozenAllocations(
  allocations: readonly TrainingAllocation[],
): readonly TrainingAllocation[] {
  return Object.freeze(
    [...allocations]
      .sort((left, right) => left.runId.localeCompare(right.runId))
      .map((allocation) => Object.freeze({ ...allocation })),
  );
}

function setShare(
  allocations: readonly TrainingAllocation[],
  runId: string,
  sharePercent: number,
): readonly TrainingAllocation[] {
  const desired = clamp(finiteNonNegative(sharePercent), 0, 100);
  const byId = new Map<string, number>();
  for (const allocation of allocations) {
    byId.set(
      allocation.runId,
      finiteNonNegative(allocation.sharePercent),
    );
  }
  if (!byId.has(runId)) {
    byId.set(runId, 0);
  }
  const otherIds = [...byId.keys()]
    .filter((candidate) => candidate !== runId)
    .sort((left, right) => left.localeCompare(right));
  const remaining = 100 - desired;
  const otherTotal = otherIds.reduce(
    (sum, candidate) => sum + (byId.get(candidate) ?? 0),
    0,
  );
  const next: TrainingAllocation[] = [
    { runId, sharePercent: round(desired) },
  ];
  for (const candidate of otherIds) {
    const current = byId.get(candidate) ?? 0;
    const proportional =
      otherTotal > TRAINING_ALLOCATION_EPSILON
        ? (remaining * current) / otherTotal
        : otherIds.length > 0
          ? remaining / otherIds.length
          : 0;
    next.push({ runId: candidate, sharePercent: round(proportional) });
  }

  const total = next.reduce(
    (sum, allocation) => sum + allocation.sharePercent,
    0,
  );
  if (total > 100 && next.length > 0) {
    const correctionIndex = next.findIndex(
      (allocation) => allocation.runId !== runId && allocation.sharePercent > 0,
    );
    const index = correctionIndex >= 0 ? correctionIndex : 0;
    next[index] = {
      ...next[index],
      sharePercent: round(Math.max(0, next[index].sharePercent - (total - 100))),
    };
  }
  return frozenAllocations(next);
}

type MutableRunAllocation = {
  runId: string;
  weight: number;
  capacity: number;
  assigned: number;
};

function canonicalRunAllocations(
  input: TrainingAllocationInput,
): MutableRunAllocation[] {
  const workloads = new Map(
    [...input.workloads]
      .sort((left, right) => left.runId.localeCompare(right.runId))
      .map((workload) => [
        workload.runId,
        finiteNonNegative(workload.remainingGpuDays),
      ]),
  );
  const weights = new Map<string, number>();
  for (const allocation of [...input.allocations].sort((left, right) =>
    left.runId.localeCompare(right.runId),
  )) {
    weights.set(
      allocation.runId,
      finiteNonNegative(allocation.sharePercent),
    );
  }
  const weightTotal = [...weights.values()].reduce(
    (sum, value) => sum + value,
    0,
  );
  const normalization = weightTotal > 100 ? 100 / weightTotal : 1;
  return [...weights.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([runId, weight]) => ({
      runId,
      weight: weight * normalization,
      capacity: workloads.get(runId) ?? 0,
      assigned: 0,
    }));
}

function distribute(
  runs: MutableRunAllocation[],
  poolGpus: number,
): void {
  let remainingPool = poolGpus;
  let active = runs.filter(
    (run) =>
      run.weight > TRAINING_ALLOCATION_EPSILON &&
      run.capacity > TRAINING_ALLOCATION_EPSILON,
  );

  while (
    remainingPool > TRAINING_ALLOCATION_EPSILON &&
    active.length > 0
  ) {
    const totalWeight = active.reduce((sum, run) => sum + run.weight, 0);
    if (totalWeight <= TRAINING_ALLOCATION_EPSILON) {
      break;
    }
    const poolAtStart = remainingPool;
    let distributed = 0;
    for (const run of active) {
      const ideal = (poolAtStart * run.weight) / totalWeight;
      const available = Math.max(0, run.capacity - run.assigned);
      const grant = Math.min(ideal, available);
      run.assigned += grant;
      distributed += grant;
    }
    remainingPool = Math.max(0, remainingPool - distributed);
    const nextActive = active.filter(
      (run) =>
        run.capacity - run.assigned > TRAINING_ALLOCATION_EPSILON,
    );
    if (
      nextActive.length === active.length ||
      distributed <= TRAINING_ALLOCATION_EPSILON
    ) {
      break;
    }
    active = nextActive;
  }
}

function assignDay(input: TrainingAllocationInput): TrainingAllocationResult {
  const totalGpus = finiteNonNegative(input.totalGpus);
  const servingProtectedGpus = Math.min(
    totalGpus,
    finiteNonNegative(input.servingRequiredGpus),
  );
  const assignableGpus = totalGpus - servingProtectedGpus;
  const runs = canonicalRunAllocations(input);
  const allocatedPercent = Math.min(
    100,
    runs.reduce((sum, run) => sum + run.weight, 0),
  );
  distribute(runs, assignableGpus * (allocatedPercent / 100));

  const assignments = Object.freeze(
    runs.map((run) =>
      Object.freeze({
        runId: run.runId,
        assignedGpus: round(run.assigned),
      }),
    ),
  );
  const assignedGpus = round(
    assignments.reduce((sum, assignment) => sum + assignment.assignedGpus, 0),
  );
  return Object.freeze({
    servingProtectedGpus: round(servingProtectedGpus),
    assignableGpus: round(assignableGpus),
    assignedGpus,
    idleGpus: round(Math.max(0, assignableGpus - assignedGpus)),
    assignments,
  });
}

/** Create the deterministic percentage allocator for idle serving capacity. */
export function createWeightedIdleTrainingAllocator(): TrainingAllocator {
  return Object.freeze({ setShare, assignDay });
}

import type {
  ResearchComputeAllocationInput,
  ResearchComputeAllocationResult,
  ResearchComputeAssignment,
  ResearchComputeRequest,
  ResearchProgram,
  ResearchProgramStatus,
} from './contracts.js';

const RESEARCH_PROGRAM_STATUSES: ReadonlySet<ResearchProgramStatus> = new Set([
  'planned',
  'active',
  'funding-limited',
  'compute-limited',
  'talent-limited',
  'complete',
]);

interface EligibleComputeRequest {
  readonly programId: string;
  readonly requestedCompute: number;
  readonly budgetedCompute: number;
  readonly budgetLimitedCompute: number;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function requireNonEmptyProgramId(programId: unknown): asserts programId is string {
  if (typeof programId !== 'string' || programId.trim().length === 0) {
    throw new Error('Research program ID must be non-empty.');
  }
}

function requireFiniteNonnegative(label: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be finite non-negative.`);
  }
}

function requireAvailableGpus(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(
      'Available GPUs must be a finite non-negative integer.',
    );
  }
}

function requireProgramStatus(
  programId: string,
  status: ResearchProgramStatus,
): void {
  if (!RESEARCH_PROGRAM_STATUSES.has(status)) {
    throw new Error(
      `Research program ${programId} has unknown status ${String(status)}.`,
    );
  }
}

function indexPrograms(
  programs: readonly ResearchProgram[],
): ReadonlyMap<string, ResearchProgram> {
  const programById = new Map<string, ResearchProgram>();
  for (const program of programs) {
    requireNonEmptyProgramId(program.id);
    requireFiniteNonnegative(
      `${program.id} compute budget`,
      program.computeBudgetPerDay,
    );
    if (typeof program.active !== 'boolean') {
      throw new Error(`Research program ${program.id} active must be boolean.`);
    }
    requireProgramStatus(program.id, program.status);
    if (programById.has(program.id)) {
      throw new Error(`Duplicate research program ${program.id}.`);
    }
    programById.set(program.id, program);
  }
  return programById;
}

function canonicalRequests(
  requests: readonly ResearchComputeRequest[],
  programById: ReadonlyMap<string, ResearchProgram>,
): readonly EligibleComputeRequest[] {
  const seenProgramIds = new Set<string>();
  const eligible: EligibleComputeRequest[] = [];

  for (const request of requests) {
    requireNonEmptyProgramId(request.programId);
    requireFiniteNonnegative(
      `${request.programId} requested compute`,
      request.requestedCompute,
    );
    if (seenProgramIds.has(request.programId)) {
      throw new Error(`Duplicate compute request for ${request.programId}.`);
    }
    seenProgramIds.add(request.programId);

    const program = programById.get(request.programId);
    if (!program) {
      throw new Error(`Unknown research program ${request.programId}.`);
    }
    if (!program.active || program.status === 'complete') continue;

    const budgetedCompute = Math.min(
      request.requestedCompute,
      program.computeBudgetPerDay,
    );
    eligible.push({
      programId: request.programId,
      requestedCompute: request.requestedCompute,
      budgetedCompute,
      budgetLimitedCompute: request.requestedCompute - budgetedCompute,
    });
  }

  return eligible.toSorted((left, right) =>
    compareText(left.programId, right.programId),
  );
}

function finiteTotal(
  rows: readonly EligibleComputeRequest[],
  field: keyof Pick<
    EligibleComputeRequest,
    'requestedCompute' | 'budgetedCompute' | 'budgetLimitedCompute'
  >,
): number {
  const total = rows.reduce((sum, row) => sum + row[field], 0);
  requireFiniteNonnegative(`Total ${field}`, total);
  return total;
}

function buildAssignments(
  requests: readonly EligibleComputeRequest[],
  availableGpus: number,
  budgetedCompute: number,
): readonly ResearchComputeAssignment[] {
  const targetAssignedCompute = Math.min(availableGpus, budgetedCompute);
  const scale =
    budgetedCompute === 0 ? 1 : targetAssignedCompute / budgetedCompute;
  let assignedSoFar = 0;
  let remainingBudgetedRows = requests.reduce(
    (count, request) => count + (request.budgetedCompute > 0 ? 1 : 0),
    0,
  );

  return requests.map((request) => {
    let assignedCompute = 0;
    if (request.budgetedCompute > 0) {
      remainingBudgetedRows -= 1;
      assignedCompute =
        remainingBudgetedRows === 0
          ? Math.max(
              0,
              Math.min(
                request.budgetedCompute,
                targetAssignedCompute - assignedSoFar,
              ),
            )
          : request.budgetedCompute * scale;
      assignedSoFar += assignedCompute;
    }

    return {
      programId: request.programId,
      requestedCompute: request.requestedCompute,
      budgetedCompute: request.budgetedCompute,
      budgetLimitedCompute: request.budgetLimitedCompute,
      assignedCompute,
    };
  });
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) {
    return value;
  }
  for (const child of Object.values(value as Record<string, unknown>)) {
    deepFreeze(child);
  }
  return Object.freeze(value);
}

/** Allocates one actor's unreserved GPUs without reading central game state. */
export function allocateResearchCompute(
  input: ResearchComputeAllocationInput,
): ResearchComputeAllocationResult {
  requireAvailableGpus(input.availableGpus);
  const programById = indexPrograms(input.programs);
  const requests = canonicalRequests(input.requests, programById);
  const requestedCompute = finiteTotal(requests, 'requestedCompute');
  const budgetedCompute = finiteTotal(requests, 'budgetedCompute');
  const budgetLimitedCompute = finiteTotal(requests, 'budgetLimitedCompute');
  const assignments = buildAssignments(
    requests,
    input.availableGpus,
    budgetedCompute,
  );
  const assignedCompute = assignments.reduce(
    (total, assignment) => total + assignment.assignedCompute,
    0,
  );

  return deepFreeze({
    assignments,
    availableGpus: input.availableGpus,
    requestedCompute,
    budgetedCompute,
    budgetLimitedCompute,
    assignedCompute,
    idleCompute: Math.max(0, input.availableGpus - assignedCompute),
    overcommittedCompute: Math.max(0, budgetedCompute - assignedCompute),
  });
}

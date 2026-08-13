import type { ResearchResourceAllocationReason } from './contracts.js';

export type ResearchCashAllocationReason = ResearchResourceAllocationReason;

export interface ResearchCashRequest {
  readonly programId: string;
  readonly requestedCash: number;
  readonly deliveredCompute: number;
  readonly minimumCompute: number;
}

export interface ResearchCashAllocationInput {
  readonly availableCash: number;
  readonly requests: readonly ResearchCashRequest[];
}

export interface ResearchCashAllocation {
  readonly programId: string;
  readonly requestedCash: number;
  readonly allocatedCash: number;
  readonly allocationReason?: ResearchCashAllocationReason;
}

export interface ResearchCashAllocationResult {
  readonly requestedCash: number;
  readonly availableCash: number;
  readonly allocatedCash: number;
  readonly allocations: readonly ResearchCashAllocation[];
}

/** Small policy boundary between configured program budgets and daily cash. */
export interface ResearchCashAllocator {
  allocate(input: ResearchCashAllocationInput): ResearchCashAllocationResult;
}

const RESOURCE_EPSILON = 1e-12;

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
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

function requireFiniteNonnegative(label: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be finite non-negative.`);
  }
}

function canonicalRequests(
  input: ResearchCashAllocationInput,
): readonly ResearchCashRequest[] {
  requireFiniteNonnegative('Available research cash', input.availableCash);
  const seen = new Set<string>();
  return input.requests
    .map((request) => {
      if (request.programId.trim().length === 0) {
        throw new Error('Research cash request program ID must be non-empty.');
      }
      if (seen.has(request.programId)) {
        throw new Error(
          `Duplicate research cash request for ${request.programId}.`,
        );
      }
      seen.add(request.programId);
      requireFiniteNonnegative(
        `${request.programId} requested research cash`,
        request.requestedCash,
      );
      requireFiniteNonnegative(
        `${request.programId} delivered research compute`,
        request.deliveredCompute,
      );
      requireFiniteNonnegative(
        `${request.programId} minimum research compute`,
        request.minimumCompute,
      );
      return { ...request };
    })
    .toSorted((left, right) => compareText(left.programId, right.programId));
}

function totalRequestedCash(requests: readonly ResearchCashRequest[]): number {
  const total = requests.reduce(
    (sum, request) => sum + request.requestedCash,
    0,
  );
  requireFiniteNonnegative('Total requested research cash', total);
  return total;
}

function configuredAllocations(
  requests: readonly ResearchCashRequest[],
  availableCash: number,
): readonly ResearchCashAllocation[] {
  const requestedCash = totalRequestedCash(requests);
  const targetAllocation = Math.min(requestedCash, availableCash);
  const scale = requestedCash === 0 ? 1 : targetAllocation / requestedCash;
  let allocatedSoFar = 0;
  let remainingPositiveRows = requests.reduce(
    (count, request) => count + (request.requestedCash > 0 ? 1 : 0),
    0,
  );

  return requests.map((request) => {
    let allocatedCash = 0;
    if (request.requestedCash > 0) {
      remainingPositiveRows -= 1;
      allocatedCash =
        remainingPositiveRows === 0
          ? Math.max(
              0,
              Math.min(
                request.requestedCash,
                targetAllocation - allocatedSoFar,
              ),
            )
          : request.requestedCash * scale;
      allocatedSoFar += allocatedCash;
    }
    requireFiniteNonnegative(
      `${request.programId} allocated research cash`,
      allocatedCash,
    );
    return {
      programId: request.programId,
      requestedCash: request.requestedCash,
      allocatedCash,
    };
  });
}

function result(
  requests: readonly ResearchCashRequest[],
  availableCash: number,
  allocations: readonly ResearchCashAllocation[],
): ResearchCashAllocationResult {
  const allocatedCash = allocations.reduce(
    (sum, allocation) => sum + allocation.allocatedCash,
    0,
  );
  requireFiniteNonnegative('Total allocated research cash', allocatedCash);
  if (allocatedCash > availableCash + RESOURCE_EPSILON) {
    throw new RangeError('Allocated research cash exceeds available cash.');
  }
  return deepFreeze({
    requestedCash: totalRequestedCash(requests),
    availableCash,
    allocatedCash,
    allocations: allocations.map((allocation) => ({ ...allocation })),
  });
}

/** Preserves the direct program-system law: every active plan shares cash. */
export class ConfiguredResearchCashAllocator implements ResearchCashAllocator {
  allocate(input: ResearchCashAllocationInput): ResearchCashAllocationResult {
    const requests = canonicalRequests(input);
    return result(
      requests,
      input.availableCash,
      configuredAllocations(requests, input.availableCash),
    );
  }
}

/** Protects cash when post-training, serving-protected compute cannot work. */
export class ComputeProtectedResearchCashAllocator
  implements ResearchCashAllocator
{
  readonly #configured = new ConfiguredResearchCashAllocator();

  allocate(input: ResearchCashAllocationInput): ResearchCashAllocationResult {
    const requests = canonicalRequests(input);
    const blocked = new Set(
      requests
        .filter(
          (request) =>
            request.requestedCash > 0 &&
            request.deliveredCompute + RESOURCE_EPSILON <
              request.minimumCompute,
        )
        .map((request) => request.programId),
    );
    const eligible = requests.filter(
      (request) => !blocked.has(request.programId),
    );
    const configured = this.#configured.allocate({
      availableCash: input.availableCash,
      requests: eligible,
    });
    const configuredByProgram = new Map(
      configured.allocations.map((allocation) => [
        allocation.programId,
        allocation,
      ]),
    );
    const allocations = requests.map((request): ResearchCashAllocation => {
      if (blocked.has(request.programId)) {
        return {
          programId: request.programId,
          requestedCash: request.requestedCash,
          allocatedCash: 0,
          allocationReason: 'compute-below-minimum',
        };
      }
      return configuredByProgram.get(request.programId)!;
    });
    return result(requests, input.availableCash, allocations);
  }
}

import {
  TALENT_DOMAINS,
  type TalentAllocationResult,
  type TalentAssignment,
  type TalentDomain,
  type TalentDomainAllocation,
  type TalentRequest,
  type TalentSupply,
} from './contracts.js';

const TALENT_DOMAIN_SET: ReadonlySet<TalentDomain> = new Set(TALENT_DOMAINS);

function requireFiniteNonnegative(label: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be finite non-negative.`);
  }
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function canonicalRequestKey(
  request: Pick<TalentRequest, 'domain' | 'programId'>,
): string {
  return `${request.domain}\0${request.programId}`;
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

/** Allocates normalized supply without knowing how that supply was produced. */
export function allocateTalent(
  supply: readonly TalentSupply[],
  requests: readonly TalentRequest[],
): TalentAllocationResult {
  const supplyByDomain = new Map<TalentDomain, TalentSupply>();
  for (const row of supply) {
    if (!TALENT_DOMAIN_SET.has(row.domain)) {
      throw new Error(`Unknown talent domain: ${String(row.domain)}.`);
    }
    requireFiniteNonnegative(`${row.domain} talent capacity`, row.capacity);
    requireFiniteNonnegative(`${row.domain} talent quality`, row.quality);
    if (supplyByDomain.has(row.domain)) {
      throw new Error(`Duplicate talent supply for ${row.domain}.`);
    }
    supplyByDomain.set(row.domain, row);
  }

  const canonicalRequests = requests
    .map((request) => {
      if (!TALENT_DOMAIN_SET.has(request.domain)) {
        throw new Error(`Unknown talent domain: ${String(request.domain)}.`);
      }
      if (request.programId.trim().length === 0) {
        throw new Error('Talent request program ID must be non-empty.');
      }
      requireFiniteNonnegative(
        `${request.programId} requested talent capacity`,
        request.requestedCapacity,
      );
      if (!supplyByDomain.has(request.domain)) {
        throw new Error(`Missing talent supply for ${request.domain}.`);
      }
      return request;
    })
    .toSorted((left, right) =>
      compareText(canonicalRequestKey(left), canonicalRequestKey(right)),
    );

  for (let index = 1; index < canonicalRequests.length; index += 1) {
    const previous = canonicalRequests[index - 1]!;
    const current = canonicalRequests[index]!;
    if (canonicalRequestKey(previous) === canonicalRequestKey(current)) {
      throw new Error(
        `Duplicate talent request for ${current.programId} in ${current.domain}.`,
      );
    }
  }

  const requestsByDomain = new Map<TalentDomain, TalentRequest[]>();
  for (const request of canonicalRequests) {
    const domainRequests = requestsByDomain.get(request.domain) ?? [];
    domainRequests.push(request);
    requestsByDomain.set(request.domain, domainRequests);
  }

  const assignments: TalentAssignment[] = [];
  const domains: TalentDomainAllocation[] = [];
  const canonicalSupply = [...supplyByDomain.values()].toSorted((left, right) =>
    compareText(left.domain, right.domain),
  );

  for (const row of canonicalSupply) {
    const domainRequests = requestsByDomain.get(row.domain) ?? [];
    const requestedCapacity = domainRequests.reduce(
      (total, request) => total + request.requestedCapacity,
      0,
    );
    requireFiniteNonnegative(
      `${row.domain} total requested talent capacity`,
      requestedCapacity,
    );
    const scale =
      requestedCapacity === 0
        ? 1
        : Math.min(1, row.capacity / requestedCapacity);
    const assignedCapacity = Math.min(row.capacity, requestedCapacity);

    let assignedSoFar = 0;
    for (const [index, request] of domainRequests.entries()) {
      const assigned =
        index === domainRequests.length - 1
          ? assignedCapacity - assignedSoFar
          : request.requestedCapacity * scale;
      assignments.push({
        programId: request.programId,
        domain: request.domain,
        requestedCapacity: request.requestedCapacity,
        assignedCapacity: assigned,
        quality: row.quality,
      });
      assignedSoFar += assigned;
    }
    domains.push({
      domain: row.domain,
      availableCapacity: row.capacity,
      requestedCapacity,
      assignedCapacity,
      idleCapacity: Math.max(0, row.capacity - assignedCapacity),
      overcommittedCapacity: Math.max(0, requestedCapacity - row.capacity),
    });
  }

  return deepFreeze({ assignments, domains });
}

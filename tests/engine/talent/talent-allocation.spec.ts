import { describe, expect, it } from 'vitest';
import { allocateTalent } from '../../../src/engine/talent/TalentAllocation';
import type {
  TalentRequest,
  TalentSupply,
} from '../../../src/engine/talent/contracts';

function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) {
    return value;
  }
  for (const key of Reflect.ownKeys(value)) {
    deepFreeze((value as Record<PropertyKey, unknown>)[key]);
  }
  return Object.freeze(value);
}

function expectDeepFrozen(value: unknown): void {
  if (typeof value !== 'object' || value === null) return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value as Record<string, unknown>)) {
    expectDeepFrozen(child);
  }
}

const SUPPLY: readonly TalentSupply[] = [
  { domain: 'alignment', capacity: 10, quality: 0.9 },
  { domain: 'data', capacity: 6, quality: 1.1 },
];

const REQUESTS: readonly TalentRequest[] = [
  { programId: 'program-b', domain: 'data', requestedCapacity: 6 },
  { programId: 'program-c', domain: 'alignment', requestedCapacity: 3 },
  { programId: 'program-a', domain: 'data', requestedCapacity: 4 },
];

describe('allocateTalent', () => {
  it('allocates overcommitted domains proportionally and reports exact idle capacity', () => {
    const supply = deepFreeze(structuredClone(SUPPLY));
    const requests = deepFreeze(structuredClone(REQUESTS));
    const supplyBefore = structuredClone(supply);
    const requestsBefore = structuredClone(requests);

    const result = allocateTalent(supply, requests);

    expect(result.assignments).toEqual([
      {
        programId: 'program-c',
        domain: 'alignment',
        requestedCapacity: 3,
        assignedCapacity: 3,
        quality: 0.9,
      },
      {
        programId: 'program-a',
        domain: 'data',
        requestedCapacity: 4,
        assignedCapacity: 2.4,
        quality: 1.1,
      },
      {
        programId: 'program-b',
        domain: 'data',
        requestedCapacity: 6,
        assignedCapacity: 3.6,
        quality: 1.1,
      },
    ]);
    expect(result.domains).toEqual([
      {
        domain: 'alignment',
        availableCapacity: 10,
        requestedCapacity: 3,
        assignedCapacity: 3,
        idleCapacity: 7,
        overcommittedCapacity: 0,
      },
      {
        domain: 'data',
        availableCapacity: 6,
        requestedCapacity: 10,
        assignedCapacity: 6,
        idleCapacity: 0,
        overcommittedCapacity: 4,
      },
    ]);
    expect(supply).toEqual(supplyBefore);
    expect(requests).toEqual(requestsBefore);
    expectDeepFrozen(result);
  });

  it('is input-order invariant and retains unused supply as visible idle capacity', () => {
    const forward = allocateTalent(SUPPLY, REQUESTS);
    const reversed = allocateTalent(
      [...SUPPLY].reverse(),
      [...REQUESTS].reverse(),
    );
    const noRequests = allocateTalent(SUPPLY, []);

    expect(reversed).toEqual(forward);
    expect(noRequests.assignments).toEqual([]);
    expect(noRequests.domains).toEqual([
      {
        domain: 'alignment',
        availableCapacity: 10,
        requestedCapacity: 0,
        assignedCapacity: 0,
        idleCapacity: 10,
        overcommittedCapacity: 0,
      },
      {
        domain: 'data',
        availableCapacity: 6,
        requestedCapacity: 0,
        assignedCapacity: 0,
        idleCapacity: 6,
        overcommittedCapacity: 0,
      },
    ]);
  });

  it('rejects duplicate identities, missing supply, and illegal numeric values', () => {
    expect(() =>
      allocateTalent(
        [...SUPPLY, { domain: 'data', capacity: 1, quality: 1 }],
        REQUESTS,
      ),
    ).toThrow(/duplicate talent supply.*data/i);
    expect(() =>
      allocateTalent(SUPPLY, [
        ...REQUESTS,
        { programId: 'program-a', domain: 'data', requestedCapacity: 1 },
      ]),
    ).toThrow(/duplicate talent request.*program-a.*data/i);
    expect(() =>
      allocateTalent(SUPPLY, [
        { programId: 'systems-work', domain: 'systems', requestedCapacity: 1 },
      ]),
    ).toThrow(/missing talent supply.*systems/i);
    expect(() =>
      allocateTalent(
        [{ domain: 'data', capacity: Number.NaN, quality: 1 }],
        [],
      ),
    ).toThrow(/finite non-negative/i);
    expect(() =>
      allocateTalent(
        [{ domain: 'data', capacity: 1, quality: -1 }],
        [],
      ),
    ).toThrow(/finite non-negative/i);
    expect(() =>
      allocateTalent(SUPPLY, [
        { programId: 'bad', domain: 'data', requestedCapacity: Infinity },
      ]),
    ).toThrow(/finite non-negative/i);
    expect(() =>
      allocateTalent(SUPPLY, [
        { programId: '   ', domain: 'data', requestedCapacity: 1 },
      ]),
    ).toThrow(/program id.*non-empty/i);
    expect(() =>
      allocateTalent(
        [
          {
            domain: 'unknown' as TalentSupply['domain'],
            capacity: 1,
            quality: 1,
          },
        ],
        [],
      ),
    ).toThrow(/unknown talent domain/i);
  });
});

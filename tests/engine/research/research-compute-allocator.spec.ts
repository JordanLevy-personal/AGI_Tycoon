import { describe, expect, it } from 'vitest';
import { allocateResearchCompute } from '../../../src/engine/research/ResearchComputeAllocator';
import type {
  ResearchComputeAllocationInput,
  ResearchComputeRequest,
  ResearchProgram,
} from '../../../src/engine/research/contracts';
import { deepFreeze, expectDeepFrozen } from '../training/fixtures';

function program(
  id: string,
  overrides: Partial<ResearchProgram> = {},
): ResearchProgram {
  return {
    id,
    definitionId: `${id}-definition`,
    definitionVersion: 1,
    createdDay: 1,
    cashBudgetPerDay: 100,
    computeBudgetPerDay: 10,
    requestedTalentCapacity: 5,
    progress: 0,
    active: true,
    status: 'active',
    ...overrides,
  };
}

const PROGRAMS: readonly ResearchProgram[] = [
  program('research-a', { computeBudgetPerDay: 8 }),
  program('research-complete', {
    active: true,
    status: 'complete',
    completedDay: 20,
    computeBudgetPerDay: 100,
  }),
  program('research-Z', {
    status: 'compute-limited',
    computeBudgetPerDay: 4,
  }),
  program('research-paused', {
    active: false,
    computeBudgetPerDay: 100,
  }),
];

const REQUESTS: readonly ResearchComputeRequest[] = [
  { programId: 'research-a', requestedCompute: 10 },
  { programId: 'research-complete', requestedCompute: 100 },
  { programId: 'research-Z', requestedCompute: 6 },
  { programId: 'research-paused', requestedCompute: 100 },
];

function input(
  overrides: Partial<ResearchComputeAllocationInput> = {},
): ResearchComputeAllocationInput {
  return {
    availableGpus: 9,
    programs: PROGRAMS,
    requests: REQUESTS,
    ...overrides,
  };
}

describe('allocateResearchCompute', () => {
  it('caps active requests by budget and allocates overcommitted GPUs proportionally', () => {
    const result = allocateResearchCompute(input());

    expect(result.assignments).toEqual([
      {
        programId: 'research-Z',
        requestedCompute: 6,
        budgetedCompute: 4,
        budgetLimitedCompute: 2,
        assignedCompute: 3,
      },
      {
        programId: 'research-a',
        requestedCompute: 10,
        budgetedCompute: 8,
        budgetLimitedCompute: 2,
        assignedCompute: 6,
      },
    ]);
    expect(result).toMatchObject({
      availableGpus: 9,
      requestedCompute: 16,
      budgetedCompute: 12,
      budgetLimitedCompute: 4,
      assignedCompute: 9,
      idleCompute: 0,
      overcommittedCompute: 3,
    });
    expect(result.availableGpus).toBe(
      result.assignedCompute + result.idleCompute,
    );
    expect(result.requestedCompute).toBe(
      result.budgetedCompute + result.budgetLimitedCompute,
    );
    expect(result.budgetedCompute).toBe(
      result.assignedCompute + result.overcommittedCompute,
    );
    expect(
      result.assignments.reduce(
        (total, assignment) => total + assignment.assignedCompute,
        0,
      ),
    ).toBe(result.assignedCompute);
    expect(
      result.assignments.some(
        (assignment) => assignment.programId === 'research-paused',
      ),
    ).toBe(false);
    expect(
      result.assignments.some(
        (assignment) => assignment.programId === 'research-complete',
      ),
    ).toBe(false);
  });

  it('is input-order independent, uses code-point order, and reports exact idle compute', () => {
    const forward = allocateResearchCompute(
      input({
        availableGpus: 20,
        programs: PROGRAMS,
        requests: REQUESTS,
      }),
    );
    const reversed = allocateResearchCompute(
      input({
        availableGpus: 20,
        programs: [...PROGRAMS].reverse(),
        requests: [...REQUESTS].reverse(),
      }),
    );

    expect(reversed).toEqual(forward);
    expect(forward.assignments.map((row) => row.programId)).toEqual([
      'research-Z',
      'research-a',
    ]);
    expect(forward.assignedCompute).toBe(12);
    expect(forward.idleCompute).toBe(8);
    expect(forward.overcommittedCompute).toBe(0);
    expect(forward.availableGpus).toBe(
      forward.assignedCompute + forward.idleCompute,
    );
    expect(forward.budgetedCompute).toBe(
      forward.assignedCompute + forward.overcommittedCompute,
    );
  });

  it('rejects malformed capacity, budgets, identities, and requests', () => {
    for (const availableGpus of [Number.NaN, Infinity, -1, 1.5]) {
      expect(() => allocateResearchCompute(input({ availableGpus }))).toThrow(
        /available GPUs.*finite non-negative integer/i,
      );
    }

    expect(() =>
      allocateResearchCompute(
        input({
          programs: [
            ...PROGRAMS,
            program('research-a', { computeBudgetPerDay: 1 }),
          ],
        }),
      ),
    ).toThrow(/duplicate research program.*research-a/i);
    expect(() =>
      allocateResearchCompute(
        input({
          requests: [
            ...REQUESTS,
            { programId: 'research-a', requestedCompute: 1 },
          ],
        }),
      ),
    ).toThrow(/duplicate compute request.*research-a/i);
    expect(() =>
      allocateResearchCompute(
        input({
          requests: [
            ...REQUESTS,
            { programId: 'research-unknown', requestedCompute: 1 },
          ],
        }),
      ),
    ).toThrow(/unknown research program.*research-unknown/i);
    expect(() =>
      allocateResearchCompute(
        input({
          programs: [program('   ')],
          requests: [],
        }),
      ),
    ).toThrow(/program ID.*non-empty/i);

    for (const computeBudgetPerDay of [Number.NaN, Infinity, -1]) {
      expect(() =>
        allocateResearchCompute(
          input({
            programs: [program('research-a', { computeBudgetPerDay })],
            requests: [
              { programId: 'research-a', requestedCompute: 1 },
            ],
          }),
        ),
      ).toThrow(/compute budget.*finite non-negative/i);
    }
    for (const requestedCompute of [Number.NaN, Infinity, -1]) {
      expect(() =>
        allocateResearchCompute(
          input({
            programs: [program('research-a')],
            requests: [{ programId: 'research-a', requestedCompute }],
          }),
        ),
      ).toThrow(/requested compute.*finite non-negative/i);
    }
  });

  it('does not mutate frozen sources and returns detached, deeply frozen evidence', () => {
    const source = deepFreeze(
      structuredClone(
        input({
          programs: [...PROGRAMS].reverse(),
          requests: [...REQUESTS].reverse(),
        }),
      ),
    );
    const before = structuredClone(source);
    const result = allocateResearchCompute(source);

    expect(source).toEqual(before);
    expect(result.assignments).not.toBe(source.requests);
    expect(result.assignments[0]).not.toBe(source.requests[0]);
    expectDeepFrozen(result);
  });
});

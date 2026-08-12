import { describe, expect, it } from 'vitest';
import {
  createWeightedIdleTrainingAllocator,
  type TrainingAllocation,
  type TrainingAllocationInput,
} from '../../../src/engine/training/TrainingAllocator';
import { deepFreeze, expectDeepFrozen } from './fixtures';

function allocations(
  entries: readonly [string, number][],
): readonly TrainingAllocation[] {
  return entries.map(([runId, sharePercent]) => ({ runId, sharePercent }));
}

function input(
  overrides: Partial<TrainingAllocationInput> = {},
): TrainingAllocationInput {
  return {
    totalGpus: 100,
    servingRequiredGpus: 0,
    allocations: allocations([
      ['run-a', 70],
      ['run-b', 30],
    ]),
    workloads: [
      { runId: 'run-a', remainingGpuDays: 1_000 },
      { runId: 'run-b', remainingGpuDays: 1_000 },
    ],
    ...overrides,
  };
}

function assignedByRun(
  result: ReturnType<
    ReturnType<typeof createWeightedIdleTrainingAllocator>['assignDay']
  >,
): Record<string, number> {
  return Object.fromEntries(
    result.assignments.map((entry) => [entry.runId, entry.assignedGpus]),
  );
}

describe('v0.5 weighted-idle TrainingAllocator contract', () => {
  it('assigns a 70/30 plan as 70/30 of the available daily capacity', () => {
    const result = createWeightedIdleTrainingAllocator().assignDay(input());

    expect(result.assignableGpus).toBe(100);
    expect(result.assignedGpus).toBe(100);
    expect(result.idleGpus).toBe(0);
    expect(assignedByRun(result)).toEqual({ 'run-a': 70, 'run-b': 30 });
  });

  it('raises one share to 80 and reduces every other share proportionally', () => {
    const allocator = createWeightedIdleTrainingAllocator();
    const next = allocator.setShare(
      allocations([
        ['run-a', 50],
        ['run-b', 30],
        ['run-c', 20],
      ]),
      'run-a',
      80,
    );

    expect(next).toEqual([
      { runId: 'run-a', sharePercent: 80 },
      { runId: 'run-b', sharePercent: 12 },
      { runId: 'run-c', sharePercent: 8 },
    ]);
    expect(next.reduce((sum, entry) => sum + entry.sharePercent, 0)).toBe(100);

    const overcommitted = allocator.setShare(
      allocations([
        ['run-a', 90],
        ['run-b', 90],
      ]),
      'run-a',
      80,
    );
    expect(
      overcommitted.reduce((sum, entry) => sum + entry.sharePercent, 0),
    ).toBeLessThanOrEqual(100);
  });

  it('protects serving and allocates percentages only from idle fleet capacity', () => {
    const result = createWeightedIdleTrainingAllocator().assignDay(
      input({ totalGpus: 100, servingRequiredGpus: 40 }),
    );

    expect(result.servingProtectedGpus).toBe(40);
    expect(result.assignableGpus).toBe(60);
    expect(result.assignedGpus).toBe(60);
    expect(assignedByRun(result)).toEqual({ 'run-a': 42, 'run-b': 18 });
  });

  it('redistributes a finishing run unused final-day share to unfinished runs', () => {
    const result = createWeightedIdleTrainingAllocator().assignDay(
      input({
        workloads: [
          { runId: 'run-a', remainingGpuDays: 20 },
          { runId: 'run-b', remainingGpuDays: 1_000 },
        ],
      }),
    );

    expect(assignedByRun(result)).toEqual({ 'run-a': 20, 'run-b': 80 });
    expect(result.assignedGpus).toBe(100);
    expect(result.idleGpus).toBe(0);
  });

  it('is independent of caller ordering and returns canonical run order', () => {
    const allocator = createWeightedIdleTrainingAllocator();
    const forward = allocator.assignDay(input());
    const reversed = allocator.assignDay(
      input({
        allocations: [...input().allocations].reverse(),
        workloads: [...input().workloads].reverse(),
      }),
    );

    expect(reversed).toEqual(forward);
    expect(forward.assignments.map((entry) => entry.runId)).toEqual([
      'run-a',
      'run-b',
    ]);
  });

  it('does not mutate inputs and returns deeply immutable allocations and evidence', () => {
    const allocator = createWeightedIdleTrainingAllocator();
    const frozenInput = deepFreeze(input());
    const frozenShares = deepFreeze(
      allocations([
        ['run-a', 60],
        ['run-b', 40],
      ]),
    );
    const before = structuredClone({ frozenInput, frozenShares });

    const assignment = allocator.assignDay(frozenInput);
    const rebalanced = allocator.setShare(frozenShares, 'run-a', 80);

    expect({ frozenInput, frozenShares }).toEqual(before);
    expectDeepFrozen(assignment);
    expectDeepFrozen(rebalanced);
  });
});

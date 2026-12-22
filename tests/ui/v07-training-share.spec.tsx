import {
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { V07_RULESET_ID } from '../../src/engine/core/rules';
import { applyActions, runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { TrainingPlan } from '../../src/engine/training/contracts';
import type { GameState, TrainingRun } from '../../src/engine/types';
import { TrainingAllocationPanel } from '../../src/ui/components/TrainingAllocationPanel';
import {
  TrainingShareField,
  type TrainingShareFieldProps,
} from '../../src/ui/components/TrainingShareField';
import { buildActiveTrainingView } from '../../src/ui/modelLaboratoryView';
import { trainingEta } from '../../src/ui/trainingEta';
import {
  assignableTrainingGpus,
  buildTrainingSharePlan,
  type ActiveTrainingShare,
} from '../../src/ui/trainingSharePlan';

type ElementProps = Record<string, unknown> & {
  readonly children?: ReactNode;
};

function findElement(
  node: ReactNode,
  predicate: (element: ReactElement<ElementProps>) => boolean,
): ReactElement<ElementProps> | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, predicate);
      if (found) return found;
    }
    return undefined;
  }
  if (!isValidElement(node)) return undefined;
  const element = node as ReactElement<ElementProps>;
  return predicate(element)
    ? element
    : findElement(element.props.children, predicate);
}

function active(
  runId: string,
  sharePercent: number,
): ActiveTrainingShare {
  return { runId, modelName: `Model ${runId}`, sharePercent };
}

function plan(id: string): TrainingPlan {
  return {
    id,
    architectureId: 'balanced-dense',
    parameterCountB: 10,
    tokenBudgetB: 200,
    computeBudgetGpuDays: 1_000,
    dataset: {
      slices: [{ corpusId: 'public-web', tokensB: 200 }],
      totalTokensB: 200,
      syntheticShare: 0,
    },
    objectiveWeights: {
      knowledge: 0.25,
      reasoning: 0.25,
      coding: 0.25,
      alignment: 0.25,
    },
    allocationPolicyId: 'weighted-idle',
  };
}

function richRuns(state: GameState): readonly TrainingRun[] {
  return state.trainingRuns.filter((run) => run.plan && run.allocation);
}

function activeShares(state: GameState): readonly ActiveTrainingShare[] {
  return richRuns(state).map((run) =>
    active(run.id, run.allocation!.sharePercent),
  );
}

function startWithDefaultShare(state: GameState, name: string): GameState {
  const result = applyActions(state, [
    {
      type: 'startPretrain',
      name,
      plan: plan(`plan-${name}`),
      initialAllocationSharePercent: buildTrainingSharePlan({
        activeRuns: activeShares(state),
      }).sharePercent,
    },
  ]);
  return result.state;
}

describe('v0.7 default share for a new training run', () => {
  it('gives a lone run every idle GPU', () => {
    expect(buildTrainingSharePlan({ activeRuns: [] })).toEqual({
      sharePercent: 100,
      existingRuns: [],
      pausedModelNames: [],
    });
  });

  it('splits idle GPUs evenly with the runs already training', () => {
    expect(
      buildTrainingSharePlan({ activeRuns: [active('a', 100)] }).sharePercent,
    ).toBe(50);
    expect(
      buildTrainingSharePlan({ activeRuns: [active('a', 50), active('b', 50)] })
        .sharePercent,
    ).toBe(33);
  });

  it('does not reserve a slice for a run the player already paused', () => {
    const share = buildTrainingSharePlan({
      activeRuns: [active('a', 100), active('b', 0)],
    });

    expect(share.sharePercent).toBe(50);
    expect(share.existingRuns.map(({ after }) => after)).toEqual([50, 0]);
    expect(share.pausedModelNames).toEqual([]);
  });

  it('previews what an override does to every existing run', () => {
    const share = buildTrainingSharePlan({
      activeRuns: [active('a', 60), active('b', 40)],
      requestedSharePercent: 50,
    });

    expect(share.sharePercent).toBe(50);
    expect(share.existingRuns).toEqual([
      { runId: 'a', modelName: 'Model a', before: 60, after: 30 },
      { runId: 'b', modelName: 'Model b', before: 40, after: 20 },
    ]);
  });

  it('names each run that an override would pause', () => {
    const share = buildTrainingSharePlan({
      activeRuns: [active('a', 100), active('b', 0)],
      requestedSharePercent: 100,
    });

    expect(share.pausedModelNames).toEqual(['Model a']);
  });

  it('keeps an earlier run training after a second one starts', () => {
    let state = createInitialState(70_742, { rulesetId: V07_RULESET_ID });
    state = startWithDefaultShare(state, 'First');
    const firstRunId = richRuns(state)[0]!.id;
    state = startWithDefaultShare(state, 'Second');
    expect(richRuns(state)).toHaveLength(2);

    state = runDay(state, []).state;

    const first = state.trainingRuns.find(({ id }) => id === firstRunId)!;
    const second = state.trainingRuns.find(({ id }) => id !== firstRunId)!;
    expect(first.lastInvestedGpus).toBeGreaterThan(0);
    expect(second.lastInvestedGpus).toBeCloseTo(first.lastInvestedGpus!, 6);
  });
});

describe('v0.7 GPUs open to training', () => {
  it('leaves out what serving uses and research has budgeted', () => {
    const fleet = { ownedGpus: 90, rentedGpus: 10, servingGpus: 12.5 };

    expect(assignableTrainingGpus({ ...fleet, researchGpus: 5 })).toBe(82.5);
    expect(assignableTrainingGpus({ ...fleet, researchGpus: 0 })).toBe(87.5);
  });

  it('never goes below zero', () => {
    expect(
      assignableTrainingGpus({
        ownedGpus: 10,
        rentedGpus: 0,
        servingGpus: 9,
        researchGpus: 5,
      }),
    ).toBe(0);
  });
});

describe('v0.7 training share control', () => {
  function field(
    overrides: Partial<TrainingShareFieldProps> = {},
  ): ReactElement<ElementProps> {
    return TrainingShareField({
      sharePlan: buildTrainingSharePlan({ activeRuns: [active('a', 100)] }),
      onChange: () => undefined,
      ...overrides,
    }) as ReactElement<ElementProps>;
  }

  it('stays out of the way when no other run is training', () => {
    expect(
      field({ sharePlan: buildTrainingSharePlan({ activeRuns: [] }) }),
    ).toBeNull();
  });

  it('shows the split before the player commits to it', () => {
    const html = renderToStaticMarkup(field());

    expect(html).toContain('Share of idle GPUs: 50%');
    expect(html).toContain('Model a: 100% → 50%');
    expect(html).not.toContain('will pause');
  });

  it('warns before a start pauses another run', () => {
    const html = renderToStaticMarkup(
      field({
        sharePlan: buildTrainingSharePlan({
          activeRuns: [active('a', 100)],
          requestedSharePercent: 100,
        }),
      }),
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain('Model a will pause until you give it a share.');
  });

  it('reports the share the player chose', () => {
    const chosen: number[] = [];
    const input = findElement(
      field({ onChange: (sharePercent) => chosen.push(sharePercent) }),
      (element) => element.type === 'input',
    );
    const onChange = input?.props.onChange as
      ((event: { target: { value: string } }) => void) | undefined;

    onChange?.({ target: { value: '70' } });

    expect(chosen).toEqual([70]);
  });
});

describe('v0.7 paused training runs', () => {
  function richRun(sharePercent: number): TrainingRun {
    return {
      id: 'run-1',
      kind: 'pretrain',
      modelId: 'm1',
      reservedGpus: 0,
      autoReserve: true,
      targetGpuDays: 1_000,
      investedGpuDays: 200,
      lastInvestedGpus: 0,
      plan: plan('paused'),
      allocation: { runId: 'run-1', sharePercent },
    };
  }

  function panel(sharePercent: number, assignedGpus: number): string {
    return renderToStaticMarkup(
      <TrainingAllocationPanel
        view={buildActiveTrainingView({
          assignableGpus: 123.456789,
          runs: [
            {
              runId: 'run-1',
              modelName: 'Atlas',
              sharePercent,
              assignedGpus,
              checkpointRecord: {
                trainingRunId: 'run-1',
                modelId: 'm1',
                planId: 'paused',
                targetGpuDays: 1_000,
                investedGpuDays: 333.3333333,
                initialLoss: 4,
                checkpoints: [],
              } as never,
            },
          ],
        })}
        onAction={() => undefined}
      />,
    );
  }

  it('blames the zero share, not a shortage of idle GPUs', () => {
    const eta = trainingEta(richRun(0));

    expect(eta.stalled).toBe(true);
    expect(eta.days).toBeUndefined();
    expect(eta.label).toBe('— paused at 0% share');
  });

  it('still reports a real GPU shortage when the run has a share', () => {
    expect(trainingEta(richRun(50)).label).toBe('— stalled, no idle GPUs');
  });

  it('tells the player how to resume a paused run', () => {
    expect(panel(0, 0)).toContain(
      'Paused at 0% share. Raise its share to resume training.',
    );
    expect(panel(50, 40)).not.toContain('Paused');
  });

  it('rounds shares, GPUs and progress for reading', () => {
    const html = panel(33.333333333, 41.152263);

    expect(html).toContain('Atlas: 33.3%');
    expect(html).toContain('41.2 GPUs assigned · 33.3% complete');
    expect(html).toContain(
      '123.5 GPUs are assignable after serving and research.',
    );
    expect(html).toContain('remaining: 66.7%');
  });
});

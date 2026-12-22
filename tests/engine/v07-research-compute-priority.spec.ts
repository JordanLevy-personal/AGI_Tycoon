import { describe, expect, it } from 'vitest';
import { V07_RULESET_ID } from '../../src/engine/core/rules';
import { applyActions, runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type {
  DayResult,
  GameState,
  PlayerAction,
} from '../../src/engine/types';

function startRun(name: string, sharePercent: number): PlayerAction {
  return {
    type: 'startPretrain',
    name,
    plan: {
      id: `plan-${name}`,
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
    },
    initialAllocationSharePercent: sharePercent,
  };
}

const START_RESEARCH: PlayerAction = {
  type: 'startResearchProgram',
  definitionId: 'architecture-recipes',
  cashBudgetPerDay: 30_000,
  computeBudgetPerDay: 5,
  requestedTalentCapacity: 10,
};

function stateAfter(
  actions: PlayerAction[],
  ownedGpus?: number,
): GameState {
  const state = createInitialState(70_745, { rulesetId: V07_RULESET_ID });
  if (ownedGpus !== undefined) state.company.gpus = ownedGpus;
  return applyActions(state, actions).state;
}

function researchGpus(day: DayResult): number {
  return day.researchTalentFinance!
    .find(({ actorId }) => actorId === 'player')!
    .research!.computeAllocation.assignedCompute;
}

function trainingGpus(day: DayResult): readonly number[] {
  return day.state.trainingRuns.map((run) => run.lastInvestedGpus ?? 0);
}

describe('v0.7 research GPU priority', () => {
  it('gives research its GPUs before a training run that wants them all', () => {
    const idle = trainingGpus(runDay(stateAfter([startRun('Solo', 100)]), []))[0]!;

    const day = runDay(
      stateAfter([START_RESEARCH, startRun('Solo', 100)]),
      [],
    );

    expect(researchGpus(day)).toBe(5);
    expect(trainingGpus(day)[0]).toBeCloseTo(idle - 5, 6);
    expect(day.state.research.portfolio!.programs[0]!.progress).toBeGreaterThan(0);
  });

  it('splits what research leaves between several runs', () => {
    const day = runDay(
      stateAfter([START_RESEARCH, startRun('A', 100), startRun('B', 50)]),
      [],
    );
    const [first, second] = trainingGpus(day);

    expect(researchGpus(day)).toBe(5);
    expect(first).toBeGreaterThan(0);
    expect(second).toBeCloseTo(first!, 6);
  });

  it('still serves customers before research', () => {
    const demand = runDay(stateAfter([]), []).dayStats.gpusServing;
    const fleet = Math.ceil(demand) + 1;

    const day = runDay(
      stateAfter([START_RESEARCH, startRun('Solo', 100)], fleet),
      [],
    );

    expect(day.dayStats.gpusServing).toBeCloseTo(demand, 6);
    expect(researchGpus(day)).toBe(Math.floor(fleet - demand));
    expect(trainingGpus(day)[0]).toBeCloseTo(0, 6);
  });

  it('holds nothing back for a paused program', () => {
    const started = stateAfter([START_RESEARCH, startRun('Solo', 100)]);
    const programId = started.research.portfolio!.programs[0]!.id;
    const idle = trainingGpus(runDay(stateAfter([startRun('Solo', 100)]), []))[0]!;

    const day = runDay(started, [
      { type: 'setResearchProgramActive', programId, active: false },
    ]);

    expect(researchGpus(day)).toBe(0);
    expect(trainingGpus(day)[0]).toBeCloseTo(idle, 6);
  });
});

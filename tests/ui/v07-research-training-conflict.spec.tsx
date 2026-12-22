import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { resolveRuleset, V07_RULESET_ID } from '../../src/engine/core/rules';
import { settleActorResearchTalentDay } from '../../src/engine/research/ActorResearchTalentDay';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../../src/engine/research/programCatalog';
import { applyActions, runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { GameState, PlayerAction } from '../../src/engine/types';
import { researchWaitingOnTraining } from '../../src/ui/researchTrainingConflict';
import { ResearchTabContent } from '../../src/ui/tabs/ResearchTab';

const LOWER_SHARE =
  'Training is using every idle GPU, so this program is waiting. Lower the run’s share on Models & API, or let it finish.';
const LET_RUN_FINISH =
  'Training is using every idle GPU, so this program is waiting until a run finishes.';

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

function renderAfterOneDay(actions: PlayerAction[]): string {
  const started = applyActions(
    createInitialState(70_743, { rulesetId: V07_RULESET_ID }),
    actions,
  ).state;
  const day = runDay(started, []);
  const state: GameState = day.state;
  return renderToStaticMarkup(
    <ResearchTabContent
      state={state}
      act={() => []}
      lastResearchTalentFinance={day.researchTalentFinance?.find(
        ({ actorId }) => actorId === 'player',
      )}
    />,
  ).replaceAll('&amp;', '&');
}

describe('v0.7 research waiting on training', () => {
  const blocked = {
    active: true,
    configuredCompute: 5,
    minimumCompute: 4,
    assignedCompute: 0,
    trainingGpus: [88],
  };

  it('names training as the reason and offers the way out for one run', () => {
    expect(researchWaitingOnTraining(blocked)).toBe(LOWER_SHARE);
  });

  it('does not suggest a share change that several runs would absorb', () => {
    expect(
      researchWaitingOnTraining({ ...blocked, trainingGpus: [44, 44] }),
    ).toBe(LET_RUN_FINISH);
    // A paused run picks up whatever share the training run gives back.
    expect(
      researchWaitingOnTraining({ ...blocked, trainingGpus: [0, 88] }),
    ).toBe(LET_RUN_FINISH);
  });

  it('stays quiet when training is not the cause', () => {
    const quiet = [
      { ...blocked, active: false },
      { ...blocked, assignedCompute: 5 },
      { ...blocked, assignedCompute: undefined },
      { ...blocked, trainingGpus: [] },
      { ...blocked, trainingGpus: [0] },
      { ...blocked, configuredCompute: 3 },
    ];

    expect(quiet.map(researchWaitingOnTraining)).toEqual(
      quiet.map(() => undefined),
    );
  });

  it('explains the wait on the research screen after a real day', () => {
    expect(
      renderAfterOneDay([START_RESEARCH, startRun('Solo', 100)]),
    ).toContain(LOWER_SHARE);
  });

  it('clears once the lone run leaves GPUs for research', () => {
    const html = renderAfterOneDay([START_RESEARCH, startRun('Solo', 90)]);

    expect(html).toContain('assigned 5 GPU today');
    expect(html).not.toContain('Training is using every idle GPU');
  });
});

describe('v0.7 understaffed research spending', () => {
  it('spends the whole cash budget without making progress', () => {
    const rules = resolveRuleset(V07_RULESET_ID, 'challenger');
    const state = applyActions(
      createInitialState(70_744, { rulesetId: V07_RULESET_ID }),
      [START_RESEARCH],
    ).state;
    const talent = structuredClone(state.company.talent!);
    talent.domains.find(({ domain }) => domain === 'architectures')!.headcount = 1;

    const day = settleActorResearchTalentDay({
      actorId: 'player',
      day: 2,
      availableCash: 1_000_000,
      availableResearchGpus: 50,
      portfolio: state.research.portfolio!,
      talent,
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      rules: {
        research: rules.research.fundedPrograms.settlement,
        hiring: rules.talent.hiring,
      },
    });

    expect(day.researchDay.settlements[0]!.cash.consumed).toBe(30_000);
    expect(day.portfolio.programs[0]!.progress).toBe(0);
  });
});

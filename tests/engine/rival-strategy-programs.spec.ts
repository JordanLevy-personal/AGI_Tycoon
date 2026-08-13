import { beforeAll, describe, expect, it } from 'vitest';
import { DAYS_PER_QUARTER } from '../../src/engine/constants';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type {
  ActorActionOutcome,
  GameState,
  PlayerAction,
  Rival,
} from '../../src/engine/types';

const RUN_QUARTERS = 12;
const RUN_DAYS = RUN_QUARTERS * DAYS_PER_QUARTER;
const PROGRAM_SEED = 20_260_726;
const RIVAL_CASES = createInitialState(PROGRAM_SEED).rivals.map((rival) => ({
  id: rival.id,
  name: rival.name,
}));

type StrategicFamily =
  | 'training'
  | 'portfolio'
  | 'commercial'
  | 'distribution'
  | 'compute'
  | 'research'
  | 'data'
  | 'capital'
  | 'talent';

type V07ActionType =
  | 'startResearchProgram'
  | 'setResearchProgramBudgets'
  | 'setResearchTalentAllocation'
  | 'setResearchProgramActive'
  | 'hireAggregateTalent'
  | 'startFundingRound';

type RivalTraceEntry = ActorActionOutcome & {
  day: number;
  quarter: number;
};

type RivalProgramRun = {
  initialRivals: Rival[];
  trace: RivalTraceEntry[];
  state: GameState;
};

type PretrainAction = Extract<PlayerAction, { type: 'startPretrain' }>;

/** Compare the same compute commitment across legacy and rich action shapes. */
function pretrainComputeBudget(action: PretrainAction): number {
  return 'plan' in action
    ? action.plan.computeBudgetGpuDays
    : action.targetGpuDays;
}

const STRATEGIC_FAMILY: Readonly<
  Record<PlayerAction['type'] | V07ActionType, StrategicFamily>
> = {
  startPretrain: 'training',
  startPosttrain: 'training',
  setTrainingReservation: 'training',
  setTrainingAutoReserve: 'training',
  setTrainingAllocation: 'training',
  distill: 'training',
  deploy: 'portfolio',
  deprecate: 'portfolio',
  setPrice: 'commercial',
  releaseOpenWeights: 'distribution',
  buyGpus: 'compute',
  setRentedGpus: 'compute',
  setAutoRent: 'compute',
  setResearchFocus: 'research',
  setResearchQueue: 'research',
  setResearchBudget: 'research',
  acquireDataSource: 'data',
  publishSubscriptionOffer: 'commercial',
  repriceSubscriptionOffer: 'commercial',
  setDataPolicy: 'data',
  startSyntheticDataProgram: 'data',
  adjustSyntheticDataProgram: 'data',
  stopSyntheticDataProgram: 'data',
  setCorpusSelection: 'data',
  acceptFunding: 'capital',
  startResearchProgram: 'research',
  setResearchProgramBudgets: 'research',
  setResearchTalentAllocation: 'research',
  setResearchProgramActive: 'research',
  hireAggregateTalent: 'talent',
  startFundingRound: 'capital',
};

function quarterForDay(day: number): number {
  return Math.floor((day - 1) / DAYS_PER_QUARTER) + 1;
}

function runRivalPrograms(
  seed: number,
  options: { playerCapability?: number; days?: number } = {},
): RivalProgramRun {
  let state = createInitialState(seed);
  if (options.playerCapability !== undefined) {
    state = {
      ...state,
      models: state.models.map((model, index) =>
        index === 0
          ? {
              ...model,
              baseCapability: options.playerCapability ?? model.baseCapability,
              stats: {
                ...model.stats,
                capability: options.playerCapability ?? model.stats.capability,
              },
            }
          : model,
      ),
    };
  }

  const initialRivals = state.rivals;
  const trace: RivalTraceEntry[] = [];
  const days = options.days ?? RUN_DAYS;

  for (let index = 0; index < days; index += 1) {
    const result = runDay(state, []);
    for (const entry of result.actorActions) {
      if (entry.origin !== 'rival') {
        continue;
      }
      trace.push({
        ...entry,
        day: result.dayStats.day,
        quarter: quarterForDay(result.dayStats.day),
      });
    }
    state = result.state;
  }

  return { initialRivals, trace, state };
}

function acceptedActions(run: RivalProgramRun, actorId: string): RivalTraceEntry[] {
  return run.trace.filter(
    (entry) => entry.actorId === actorId && entry.outcome === 'accepted',
  );
}

function longestQuarterLull(activeQuarters: ReadonlySet<number>): number {
  let current = 0;
  let longest = 0;
  for (let quarter = 1; quarter <= RUN_QUARTERS; quarter += 1) {
    if (activeQuarters.has(quarter)) {
      current = 0;
      continue;
    }
    current += 1;
    longest = Math.max(longest, current);
  }
  return longest;
}

function traceProjection(run: RivalProgramRun): unknown {
  return run.trace.map((entry) => ({
    day: entry.day,
    quarter: entry.quarter,
    actorId: entry.actorId,
    action: entry.action,
    outcome: entry.outcome,
    warnings: entry.warnings,
    reason: entry.reason,
  }));
}

describe('Cycle 2: sustained autonomous rival strategy programs', () => {
  let firstRun: RivalProgramRun;
  let replay: RivalProgramRun;

  beforeAll(
    () => {
      firstRun = runRivalPrograms(PROGRAM_SEED);
      replay = runRivalPrograms(PROGRAM_SEED);
    },
    45_000,
  );

  it.each(RIVAL_CASES)(
    '$name avoids a multi-quarter strategic lull without requiring action spam',
    ({ id, name }) => {
      const actions = acceptedActions(firstRun, id);
      const activeQuarters = new Set(actions.map((entry) => entry.quarter));

      expect(
        activeQuarters.size,
        `${name} acted in Q${[...activeQuarters].join(', Q') || 'none'}; a full-run agent should make effectful changes in at least half the quarters`,
      ).toBeGreaterThanOrEqual(6);
      expect(
        longestQuarterLull(activeQuarters),
        `${name} has a strategy-program lull longer than two quarters`,
      ).toBeLessThanOrEqual(2);
    },
  );

  it.each(RIVAL_CASES)(
    '$name uses at least four canonical action types spanning four strategic families',
    ({ id, name }) => {
      const actions = acceptedActions(firstRun, id);
      const actionTypes = new Set(actions.map((entry) => entry.action.type));
      const families = new Set(
        actions.map((entry) => STRATEGIC_FAMILY[entry.action.type]),
      );

      expect(
        actionTypes.size,
        `${name} only used ${[...actionTypes].join(', ') || 'no actions'}`,
      ).toBeGreaterThanOrEqual(4);
      expect(
        families.size,
        `${name} only covered ${[...families].join(', ') || 'no strategic families'}`,
      ).toBeGreaterThanOrEqual(4);
    },
  );

  it('never issues a rejected autonomous command during the complete run', () => {
    const rejected = firstRun.trace.filter((entry) => entry.outcome === 'rejected');
    expect(
      rejected,
      rejected
        .map(
          (entry) =>
            `D${entry.day} ${entry.actorId} ${entry.action.type}: ${entry.reason ?? entry.warnings.join('; ')}`,
        )
        .join('\n'),
    ).toEqual([]);
  });

  it('replays the exact same 1080-day autonomous action trace for the same seed', () => {
    expect(traceProjection(replay)).toEqual(traceProjection(firstRun));
  });

  it('starts the four programs on staggered days and scales training in response to a player leap', () => {
    const baseline = runRivalPrograms(PROGRAM_SEED, { days: DAYS_PER_QUARTER });
    const pressured = runRivalPrograms(PROGRAM_SEED, {
      days: DAYS_PER_QUARTER,
      playerCapability: 95,
    });
    const firstActionDays = baseline.initialRivals.map((rival) => {
      const first = acceptedActions(baseline, rival.id)[0];
      expect(first, `${rival.name} must begin its program during Q1`).toBeDefined();
      return first?.day;
    });

    expect(new Set(firstActionDays).size).toBe(baseline.initialRivals.length);

    for (const rival of baseline.initialRivals) {
      const baselineTraining = acceptedActions(baseline, rival.id).find(
        (entry) => entry.action.type === 'startPretrain',
      );
      const pressuredTraining = acceptedActions(pressured, rival.id).find(
        (entry) => entry.action.type === 'startPretrain',
      );
      expect(
        baselineTraining,
        `${rival.name} must establish a Q1 baseline training commitment`,
      ).toBeDefined();
      expect(
        pressuredTraining,
        `${rival.name} must answer a capability-95 player within one quarter`,
      ).toBeDefined();
      if (
        baselineTraining?.action.type !== 'startPretrain' ||
        pressuredTraining?.action.type !== 'startPretrain'
      ) {
        continue;
      }
      expect(
        pretrainComputeBudget(pressuredTraining.action),
        `${rival.name} should increase its compute-backed response to a large player lead`,
      ).toBeGreaterThan(pretrainComputeBudget(baselineTraining.action));
    }
  });
});

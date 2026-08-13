import { describe, expect, it } from 'vitest';
import { DAYS_PER_QUARTER, REFERENCE_PARAMS_B } from '../../src/engine/constants';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type {
  DayResult,
  GameState,
  PlayerAction,
  Rival,
  TrainingRun,
} from '../../src/engine/types';
import {
  makeLegacyRival,
  makeState,
  type AutonomousRivalFixture,
} from './fixtures';

type ActorActionTelemetry = {
  actorId: string;
  origin: 'player' | 'rival';
  action: PlayerAction;
  outcome: 'accepted' | 'rejected';
  warnings: string[];
  reason?: string;
};

type AutonomousRival = Rival & AutonomousRivalFixture;

type ObservedDay = {
  day: number;
  before: GameState;
  result: DayResult;
  actorActions: ActorActionTelemetry[];
};

type PretrainAction = Extract<PlayerAction, { type: 'startPretrain' }>;

type V07ActionType =
  | 'startResearchProgram'
  | 'setResearchProgramBudgets'
  | 'setResearchTalentAllocation'
  | 'setResearchProgramActive'
  | 'hireAggregateTalent'
  | 'startFundingRound';

function pretrainComputeBudget(action: PretrainAction): number {
  return 'plan' in action
    ? action.plan.computeBudgetGpuDays
    : action.targetGpuDays;
}

function pretrainParameterCount(action: PretrainAction): number {
  return 'plan' in action
    ? action.plan.parameterCountB
    : action.paramsB ?? REFERENCE_PARAMS_B;
}

function pretrainAllocation(action: PretrainAction): number {
  if (!('plan' in action)) return action.reservedGpus;
  return 'allocationSharePercent' in action
    ? action.allocationSharePercent
    : action.initialAllocationSharePercent;
}

const CANONICAL_ACTION_TYPES = new Set<PlayerAction['type'] | V07ActionType>([
  'startPretrain',
  'startPosttrain',
  'setTrainingReservation',
  'setTrainingAutoReserve',
  'setTrainingAllocation',
  'deploy',
  'setPrice',
  'deprecate',
  'releaseOpenWeights',
  'buyGpus',
  'setRentedGpus',
  'setAutoRent',
  'setResearchFocus',
  'setResearchQueue',
  'acquireDataSource',
  'publishSubscriptionOffer',
  'repriceSubscriptionOffer',
  'setDataPolicy',
  'startSyntheticDataProgram',
  'adjustSyntheticDataProgram',
  'stopSyntheticDataProgram',
  'setCorpusSelection',
  'setResearchBudget',
  'distill',
  'acceptFunding',
  'startResearchProgram',
  'setResearchProgramBudgets',
  'setResearchTalentAllocation',
  'setResearchProgramActive',
  'hireAggregateTalent',
  'startFundingRound',
]);

function actorActions(result: DayResult): ActorActionTelemetry[] {
  const value = (
    result as DayResult & {
      actorActions?: ActorActionTelemetry[];
    }
  ).actorActions;
  expect(
    Array.isArray(value),
    'runDay must return DayResult.actorActions telemetry for every canonical player and rival command',
  ).toBe(true);
  return value ?? [];
}

function autonomous(rival: Rival): AutonomousRival {
  const candidate = rival as AutonomousRival;
  expect(candidate.company, `${rival.id} must own a real company resource state`).toBeDefined();
  expect(candidate.models, `${rival.id} must own a real model portfolio`).toBeInstanceOf(Array);
  expect(candidate.trainingRuns, `${rival.id} must own a real training queue`).toBeInstanceOf(Array);
  expect(candidate.research, `${rival.id} must own research state`).toBeDefined();
  // Cycle 3 retune: a rival used to be asserted to *own* compute-market state.
  // It no longer may — there is one shared market on GameState, and a lab that
  // carried a private shelf could never be starved by anyone else's order.
  expect(
    (candidate as { gpuMarket?: unknown }).gpuMarket,
    `${rival.id} must not carry a private compute market`,
  ).toBeUndefined();
  expect(candidate.pendingGpuDeliveries, `${rival.id} must track compute deliveries`).toBeInstanceOf(Array);
  expect(candidate.dataSources, `${rival.id} must own data resources`).toBeInstanceOf(Array);
  expect(candidate.decision, `${rival.id} must carry deterministic policy scheduling state`).toBeDefined();
  return candidate;
}

function simulate(seed: number, days: number): { days: ObservedDay[]; state: GameState } {
  let state = createInitialState(seed);
  const observed: ObservedDay[] = [];

  for (let index = 0; index < days; index += 1) {
    const before = state;
    const result = runDay(state, []);
    observed.push({
      day: result.dayStats.day,
      before,
      result,
      actorActions: actorActions(result),
    });
    state = result.state;
  }

  return { days: observed, state };
}

function accepted(
  day: ObservedDay,
  actorId: string,
  type: PlayerAction['type'],
): ActorActionTelemetry[] {
  return day.actorActions.filter(
    (entry) =>
      entry.origin === 'rival' &&
      entry.actorId === actorId &&
      entry.outcome === 'accepted' &&
      entry.action.type === type,
  );
}

function expectCanonicalActionShape(entry: ActorActionTelemetry): void {
  expect(CANONICAL_ACTION_TYPES.has(entry.action.type), `${entry.action.type} must be a PlayerAction`).toBe(true);

  switch (entry.action.type) {
    case 'startPretrain':
      expect(entry.action.name.length).toBeGreaterThan(0);
      expect(pretrainComputeBudget(entry.action)).toBeGreaterThan(0);
      expect(pretrainAllocation(entry.action)).toBeGreaterThanOrEqual(0);
      break;
    case 'deploy':
    case 'setPrice':
      expect(entry.action.modelId.length).toBeGreaterThan(0);
      expect(entry.action.price).toBeGreaterThanOrEqual(0);
      break;
    case 'releaseOpenWeights':
      expect(entry.action.modelId.length).toBeGreaterThan(0);
      break;
    default:
      break;
  }
}

describe('Cycle 1: autonomous rivals share the canonical action surface', () => {
  it('initializes each rival with real resources and a staggered deterministic policy schedule', () => {
    const state = createInitialState(20260726);

    for (const rival of state.rivals) {
      const agent = autonomous(rival);
      expect(agent.company.cash).toBeGreaterThan(0);
      expect(agent.company.gpus + agent.company.rentedGpus).toBeGreaterThan(0);
      expect(agent.models.some((model) => model.status === 'serving')).toBe(true);
      expect(agent.trainingRuns).toEqual([]);
      expect(agent.decision.policyId).toContain(rival.strategy);
      expect(agent.decision.cadenceDays).toBeGreaterThan(0);
      expect(agent.decision.nextDecisionDay).toBeGreaterThanOrEqual(1);
      expect(agent.decision.modelCounter).toBeGreaterThanOrEqual(rival.modelVersion);
    }

    expect(new Set(state.rivals.map((rival) => autonomous(rival).decision.nextDecisionDay)).size).toBe(
      state.rivals.length,
    );
  });

  it('records accepted and rejected player commands plus rival commands with actor identity and outcome', () => {
    const initial = createInitialState(17);
    const result = runDay(initial, [
      { type: 'setPrice', modelId: 'nova-1', price: 9 },
      { type: 'deploy', modelId: 'not-a-real-model', price: 5 },
    ]);
    const entries = actorActions(result);

    const acceptedPlayer = entries.find(
      (entry) =>
        entry.origin === 'player' &&
        entry.actorId === 'player' &&
        entry.action.type === 'setPrice',
    );
    expect(acceptedPlayer?.outcome).toBe('accepted');
    expect(acceptedPlayer?.warnings).toEqual([]);

    const rejectedPlayer = entries.find(
      (entry) =>
        entry.origin === 'player' &&
        entry.actorId === 'player' &&
        entry.action.type === 'deploy' &&
        entry.action.modelId === 'not-a-real-model',
    );
    expect(rejectedPlayer?.outcome).toBe('rejected');
    expect(rejectedPlayer?.warnings.join(' ') || rejectedPlayer?.reason).toMatch(/not-a-real-model/);

    const rivalEntries = entries.filter((entry) => entry.origin === 'rival');
    expect(rivalEntries.length).toBeGreaterThan(0);
    for (const entry of rivalEntries) {
      expect(initial.rivals.map((rival) => rival.id)).toContain(entry.actorId);
      expect(['accepted', 'rejected']).toContain(entry.outcome);
      expect(entry.warnings).toBeInstanceOf(Array);
      expectCanonicalActionShape(entry);
    }
  });

  it('normalizes a legacy scalar rival into an autonomous company without a free stat bump', () => {
    const legacy = makeLegacyRival({
      id: 'legacy-frontier',
      modelName: 'FM-3',
      modelVersion: 3,
      capability: 61,
      price: 17,
      momentum: 0,
    });
    const result = runDay(makeState({ rivals: [legacy] }), []);
    const migrated = autonomous(result.state.rivals[0]);

    expect(migrated.capability).toBe(61);
    expect(migrated.price).toBe(17);
    expect(migrated.modelName).toBe('FM-3');
    expect(migrated.modelVersion).toBe(3);
    expect(migrated.models).toHaveLength(1);
    expect(migrated.models[0].name).toBe('FM-3');
    expect(migrated.models[0].stats.capability).toBe(61);
    expect(migrated.models[0].price).toBe(17);
    expect(migrated.decision.modelCounter).toBeGreaterThanOrEqual(3);
    actorActions(result);
  });
});

describe('Cycle 1: action-backed progression and distinct strategies', () => {
  it('cannot change published capability without an accepted compute-backed train then deploy sequence', () => {
    const timeline = simulate(20260726, DAYS_PER_QUARTER * 3);
    const sawAcceptedTraining = new Set<string>();
    let capabilityReleases = 0;

    for (const day of timeline.days) {
      for (const entry of day.actorActions) {
        if (
          entry.origin === 'rival' &&
          entry.outcome === 'accepted' &&
          entry.action.type === 'startPretrain'
        ) {
          sawAcceptedTraining.add(entry.actorId);
        }
      }

      for (const rival of day.result.state.rivals) {
        const before = day.before.rivals.find((candidate) => candidate.id === rival.id);
        expect(before).toBeDefined();
        if (!before || Math.abs(rival.capability - before.capability) < 1e-10) {
          continue;
        }

        capabilityReleases += 1;
        const deploy = accepted(day, rival.id, 'deploy').find(
          (entry) => entry.action.type === 'deploy',
        );
        expect(
          deploy,
          `${rival.name} changed capability on day ${day.day} without an accepted deploy PlayerAction`,
        ).toBeDefined();
        expect(
          sawAcceptedTraining.has(rival.id),
          `${rival.name} deployed before issuing an accepted compute-backed startPretrain`,
        ).toBe(true);
        if (!deploy || deploy.action.type !== 'deploy') {
          continue;
        }

        const deployed = autonomous(rival).models.find(
          (model) => model.id === deploy.action.modelId,
        );
        expect(
          deployed,
          `${rival.name} accepted deploy for ${deploy.action.modelId} but does not own that model`,
        ).toBeDefined();
        expect(deployed?.investedPretrainCompute).toBeGreaterThan(0);
        expect(['serving', 'openWeights']).toContain(deployed?.status);
        expect(deployed?.stats.capability).toBeCloseTo(rival.capability, 8);
        expect(deployed?.name).toBe(rival.modelName);
      }
    }

    expect(capabilityReleases, 'the frontier policy should complete at least one real training release').toBeGreaterThan(0);
  });

  it('changes compatibility release fields only on accepted deploy actions, never synchronized quarter timers', () => {
    const timeline = simulate(271828, DAYS_PER_QUARTER * 3);
    const releaseDays = new Map<number, string[]>();
    let acceptedDeploys = 0;

    for (const day of timeline.days) {
      for (const rival of day.result.state.rivals) {
        const before = day.before.rivals.find((candidate) => candidate.id === rival.id);
        if (!before) {
          continue;
        }

        const versionChanged =
          rival.modelVersion !== before.modelVersion ||
          rival.modelName !== before.modelName ||
          rival.lastReleaseQuarter !== before.lastReleaseQuarter;
        const deploys = accepted(day, rival.id, 'deploy');
        acceptedDeploys += deploys.length;
        expect(
          versionChanged,
          `${rival.name} accepted deploy must update its published release summary`,
        ).toBe(deploys.length > 0);

        if (versionChanged) {
          releaseDays.set(day.day, [...(releaseDays.get(day.day) ?? []), rival.id]);
        }
      }
    }

    expect(acceptedDeploys).toBeGreaterThan(0);
    const largestSimultaneousRelease = Math.max(
      0,
      ...[...releaseDays.values()].map((actors) => actors.length),
    );
    expect(
      largestSimultaneousRelease,
      'all rival releases must not fire together at a fixed quarter boundary',
    ).toBeLessThan(timeline.state.rivals.length);
  });

  it('makes frontier, cheap, and open policies visibly distinct on staggered cadences', () => {
    const timeline = simulate(314159, DAYS_PER_QUARTER * 3);
    const initial = timeline.days[0].before.rivals;
    const frontier = initial.find((rival) => rival.strategy === 'frontier');
    const cheap = initial.find((rival) => rival.strategy === 'cheap');
    const open = initial.find((rival) => rival.strategy === 'open');
    expect(frontier && cheap && open).toBeTruthy();
    if (!frontier || !cheap || !open) {
      return;
    }

    const frontierTrain = timeline.days.find(
      (day) => accepted(day, frontier.id, 'startPretrain').length > 0,
    );
    const frontierDeploy = timeline.days.find(
      (day) => accepted(day, frontier.id, 'deploy').length > 0,
    );
    // Re-pointed 2026-07-29 (balance pass 2), and the reason is the point.
    //
    // The cheap lab's signature used to be a `setPrice`, and the price it moved
    // was the *inherited* CM-1: a 10B model launched at $4 drifting down toward
    // its $1.60 doctrine anchor over the lab's first month, because the lab had
    // not shipped anything of its own yet. It ships now — a 2.75B model on day
    // 29 of the run — and a model deployed at its own anchor has no reanchoring
    // left to do, so the price action disappeared along with the reason it
    // existed. The signature that replaced it is the stronger one and the one
    // this cycle is about: the value lab is the lab that trains SMALL.
    const cheapSmallModel = timeline.days.find((day) =>
      accepted(day, cheap.id, 'startPretrain').some(
        (entry) =>
          entry.action.type === 'startPretrain' &&
          pretrainParameterCount(entry.action) < REFERENCE_PARAMS_B,
      ),
    );
    const openWeights = timeline.days.find(
      (day) => accepted(day, open.id, 'releaseOpenWeights').length > 0,
    );

    expect(frontierTrain, 'frontier policy must visibly start a canonical pretrain').toBeDefined();
    expect(frontierDeploy, 'frontier policy must visibly deploy its completed model').toBeDefined();
    expect(
      cheapSmallModel,
      'cheap policy must visibly train a sub-reference-size model',
    ).toBeDefined();
    expect(openWeights, 'open policy must visibly release serving weights').toBeDefined();
    expect(
      new Set([frontierTrain?.day, cheapSmallModel?.day, openWeights?.day]).size,
      'strategy-signature actions must not all fire on the same scripted day',
    ).toBe(3);
  });

  it('never starts another pretrain while that rival already has one active', () => {
    const timeline = simulate(161803, DAYS_PER_QUARTER * 3);
    let daysWithActiveTraining = 0;

    for (const day of timeline.days) {
      for (const rival of day.result.state.rivals) {
        const currentRuns = autonomous(rival).trainingRuns;
        const currentPretrains = currentRuns.filter((run) => run.kind === 'pretrain');
        const uniqueRunIds = new Set(currentRuns.map((run) => run.id));
        const uniqueModelIds = new Set(currentRuns.map((run) => run.modelId));
        expect(uniqueRunIds.size).toBe(currentRuns.length);
        expect(uniqueModelIds.size).toBe(currentRuns.length);
        expect(
          currentPretrains.length,
          `${rival.name} has duplicate active pretraining runs`,
        ).toBeLessThanOrEqual(1);
        if (currentPretrains.length > 0) {
          daysWithActiveTraining += 1;
        }

        const prior = day.before.rivals.find((candidate) => candidate.id === rival.id);
        const activeBefore = prior
          ? ((prior as AutonomousRival).trainingRuns ?? []).filter(
              (run: TrainingRun) => run.kind === 'pretrain',
            )
          : [];
        const startsToday = accepted(day, rival.id, 'startPretrain');
        if (startsToday.length > 0) {
          expect(
            activeBefore,
            `${rival.name} issued startPretrain while another pretrain was active`,
          ).toHaveLength(0);
          expect(startsToday).toHaveLength(1);
        }
      }
    }

    expect(daysWithActiveTraining, 'the scenario must exercise an in-flight rival training run').toBeGreaterThan(0);
  });

  it('replays the same rival decisions and outcomes exactly for the same seed', () => {
    const first = simulate(424242, DAYS_PER_QUARTER * 2);
    const second = simulate(424242, DAYS_PER_QUARTER * 2);
    const project = (run: { days: ObservedDay[]; state: GameState }) => ({
      actorActions: run.days.map((day) => ({ day: day.day, actions: day.actorActions })),
      rivals: run.state.rivals.map((rival) => ({
        id: rival.id,
        modelName: rival.modelName,
        modelVersion: rival.modelVersion,
        capability: rival.capability,
        price: rival.price,
        momentum: rival.momentum,
        company: autonomous(rival).company,
        models: autonomous(rival).models,
        trainingRuns: autonomous(rival).trainingRuns,
        decision: autonomous(rival).decision,
      })),
    });

    expect(project(first)).toEqual(project(second));
  });
});

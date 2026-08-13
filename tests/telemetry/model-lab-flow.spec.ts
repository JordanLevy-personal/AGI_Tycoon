import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyActions,
  applyRivalActions,
  runDay,
} from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type {
  GameState,
  PlayerAction,
} from '../../src/engine/types';
import type { TrainingPlan } from '../../src/engine/training/contracts';

class MemoryStorage implements Storage {
  readonly #values = new Map<string, string>();

  get length(): number {
    return this.#values.size;
  }

  clear(): void {
    this.#values.clear();
  }

  getItem(key: string): string | null {
    return this.#values.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.#values.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.#values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.#values.set(key, value);
  }
}

const TELEMETRY_KEY = 'agi-tycoon-telemetry-v1';
const TELEMETRY_CURSOR_KEY = 'agi-tycoon-telemetry-cursor-v1';

function balancedPlan(
  overrides: Partial<TrainingPlan> = {},
): TrainingPlan {
  return {
    id: 'telemetry-balanced',
    architectureId: 'balanced-dense',
    parameterCountB: 10,
    tokenBudgetB: 200,
    computeBudgetGpuDays: 100,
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
    ...overrides,
  };
}

function richStart(
  name: string,
  plan = balancedPlan(),
): PlayerAction {
  return {
    type: 'startPretrain',
    name,
    plan,
    allocationSharePercent: 100,
  };
}

function parityState(seed = 58_001): GameState {
  const state = createInitialState(seed);
  const rival = state.rivals[0];
  state.rivals = [rival];
  const retainedActorIds = new Set(['player', rival.id]);
  const retainedCohorts = state.userMarket.cohorts.filter((cohort) =>
    retainedActorIds.has(cohort.labId),
  );
  state.userMarket = {
    ...state.userMarket,
    segmentPopulations: state.userMarket.segmentPopulations.map((population) => {
      const retainedUsers = retainedCohorts
        .filter((cohort) => cohort.segmentId === population.segmentId)
        .reduce((sum, cohort) => sum + cohort.users, 0);
      return {
        ...population,
        unallocatedUsers: population.totalUsers - retainedUsers,
      };
    }),
    cohorts: retainedCohorts,
  };
  state.dataEconomy = {
    actors: state.dataEconomy.actors.filter((actor) =>
      retainedActorIds.has(actor.actorId),
    ),
  };
  state.company.gpus = 1_000;
  state.company.rentedGpus = 0;
  state.models[0].demandBase = 0;
  state.models[0].demandRamp = undefined;
  state.market.tamGrowthPerQuarter = 0;
  rival.company.gpus = 1_000;
  rival.company.rentedGpus = 0;
  rival.trainingRuns = [];
  rival.nextTrainingRunSequence = 1;
  rival.lastDayStats = undefined;
  rival.decision.nextDecisionDay = 10_000;
  return state;
}

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('localStorage', new MemoryStorage());
  vi.stubGlobal('sessionStorage', new MemoryStorage());
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(undefined, { status: 204 })),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.doUnmock('../../src/ui/tickBatch');
  vi.unstubAllGlobals();
});

describe('transient model-laboratory engine events', () => {
  it('emits accepted player and rival plans without adding history to GameState', () => {
    const source = parityState();
    const rivalId = source.rivals[0].id;
    const playerAction = richStart('Player Lab');
    const rivalAction = richStart('Rival Lab');

    const player = applyActions(source, [playerAction]);
    const rival = applyRivalActions(player.state, rivalId, [rivalAction]);

    expect(player.modelLabEvents).toEqual([
      expect.objectContaining({
        kind: 'plan-created',
        day: 1,
        actorId: 'player',
        actorKind: 'player',
        trainingRunId: player.state.trainingRuns[0].id,
        runSequence: 1,
        allocationSharePercent: 100,
        plan: playerAction.plan,
      }),
    ]);
    expect(player.modelLabEvents[0].plan).not.toBe(playerAction.plan);
    expect(rival.modelLabEvents).toEqual([
      expect.objectContaining({
        kind: 'plan-created',
        day: 1,
        actorId: rivalId,
        actorKind: 'rival',
        trainingRunId: rival.state.rivals[0].trainingRuns[0].id,
        runSequence: 1,
        allocationSharePercent: 100,
        plan: rivalAction.plan,
      }),
    ]);
    expect(Object.hasOwn(player.state, 'modelLabEvents')).toBe(false);
    expect(Object.hasOwn(rival.state, 'modelLabEvents')).toBe(false);
    expect(Object.hasOwn(rival.state.rivals[0], 'modelLabEvents')).toBe(false);
  });

  it('emits every new checkpoint and one completion for both actors', () => {
    const source = parityState(58_002);
    const rivalId = source.rivals[0].id;
    const playerStarted = applyActions(source, [
      richStart('Player Complete'),
    ]);
    const bothStarted = applyRivalActions(playerStarted.state, rivalId, [
      richStart('Rival Complete'),
    ]);

    const day = runDay(bothStarted.state, []);

    for (const [actorId, actorKind] of [
      ['player', 'player'],
      [rivalId, 'rival'],
    ] as const) {
      const events = day.modelLabEvents.filter(
        (event) => event.actorId === actorId,
      );
      expect(
        events
          .filter((event) => event.kind === 'checkpoint-recorded')
          .map((event) => event.checkpoint.progress),
      ).toEqual([0.1, 0.25, 0.5, 0.75, 1]);
      expect(events.at(-1)).toMatchObject({
        kind: 'training-completed',
        day: 1,
        actorId,
        actorKind,
        runSequence: 1,
        realization: {
          key: { actorId, runSequence: 1 },
          seed: source.seed,
        },
        identity: {
          provenance: { actorId, runSequence: 1 },
          earnedPerceptions: {
            reliability: 0,
            steerability: 0,
            priceFairness: 0,
          },
        },
      });
    }
    expect(day.state.trainingRuns).toHaveLength(0);
    expect(day.state.rivals[0].trainingRuns).toHaveLength(0);
    expect(Object.hasOwn(day.state, 'modelLabEvents')).toBe(false);
  });
});

describe('model-laboratory UI telemetry flow', () => {
  it('maps a rival domain event without changing its actor/run identity', async () => {
    const state = parityState(58_003);
    const rivalId = state.rivals[0].id;
    const result = applyRivalActions(state, rivalId, [richStart('Mapped Rival')]);
    const { mapModelLabEventToTelemetry } = await import(
      '../../src/telemetry/modelLab'
    );

    expect(mapModelLabEventToTelemetry(result.modelLabEvents[0])).toMatchObject({
      kind: 'training-plan-created',
      day: 1,
      actorId: rivalId,
      actorKind: 'rival',
      trainingRunId: result.state.rivals[0].trainingRuns[0].id,
      runSequence: 1,
      plan: {
        planId: 'telemetry-balanced',
        architectureId: 'balanced-dense',
        parameterCountB: 10,
        tokenBudgetB: 200,
        dataset: {
          slices: [{ corpusId: 'public-web', tokensB: 200 }],
        },
      },
      allocationSharePercent: 100,
    });
  });

  it('collects, exports, syncs, cursors, and reloads rich player/rival events', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(58_004);
    const fetchMock = vi.mocked(fetch);
    const closing = parityState(58_004);
    const rival = closing.rivals[0];
    closing.dayOfQuarter = 90;
    const rivalStarted = applyRivalActions(closing, rival.id, [
      richStart('UI Rival'),
    ]);
    const playerAction = richStart('UI Player');
    const bothStarted = applyActions(rivalStarted.state, [playerAction]);
    const completedDay = runDay(bothStarted.state, []);
    const bridgedDay = {
      ...completedDay,
      modelLabEvents: [
        ...rivalStarted.modelLabEvents,
        ...completedDay.modelLabEvents,
      ],
    };
    vi.doMock('../../src/ui/tickBatch', () => ({
      advanceTickBatch: vi.fn(() => ({
        results: [bridgedDay],
        final: bridgedDay,
        ending: undefined,
      })),
    }));
    const { useGame } = await import('../../src/ui/store');
    useGame.setState({
      state: rivalStarted.state,
      speed: 0,
      checkinOpen: false,
      ending: undefined,
    });

    useGame.getState().act(playerAction);
    useGame.getState().setSpeed(1);
    await vi.advanceTimersByTimeAsync(300);
    await Promise.resolve();
    useGame.getState().pause();

    const exported = JSON.parse(await useGame.getState().exportTelemetry()) as {
      payload: {
        modelLabEvents: Array<{
          seq: number;
          kind: string;
          actorId: string;
          actorKind: 'player' | 'rival';
          checkpoint?: { progress: number };
          plan?: { planId: string };
          benchmarks?: Record<string, number>;
          traits?: Array<{ id: string }>;
          earnedPerceptions?: Record<string, number>;
        }>;
      };
    };
    const records = exported.payload.modelLabEvents;

    expect(records[0]).toMatchObject({
      seq: 0,
      kind: 'training-plan-created',
      actorId: 'player',
      actorKind: 'player',
      plan: { planId: 'telemetry-balanced' },
    });
    expect(records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'training-plan-created',
          actorId: rival.id,
          actorKind: 'rival',
        }),
        expect.objectContaining({
          kind: 'training-checkpoint',
          actorId: 'player',
          checkpoint: expect.objectContaining({ progress: 1 }),
        }),
        expect.objectContaining({
          kind: 'training-completed',
          actorId: 'player',
          actorKind: 'player',
          benchmarks: expect.objectContaining({ knowledge: expect.any(Number) }),
          traits: expect.any(Array),
          earnedPerceptions: {
            reliability: 0,
            steerability: 0,
            priceFairness: 0,
          },
        }),
        expect.objectContaining({
          kind: 'training-completed',
          actorId: rival.id,
          actorKind: 'rival',
        }),
      ]),
    );
    expect(records.map((record) => record.seq)).toEqual(
      records.map((_, index) => index),
    );
    expect(Object.hasOwn(useGame.getState().state, 'modelLabEvents')).toBe(false);

    expect(fetchMock).toHaveBeenCalled();
    const sentRecords = fetchMock.mock.calls.flatMap(([, request]) => {
      const sent = JSON.parse(String(request?.body)) as {
        payload: { modelLabEvents?: unknown[] };
      };
      return sent.payload.modelLabEvents ?? [];
    });
    expect(sentRecords).toEqual(records);
    const checkpoint = JSON.parse(
      sessionStorage.getItem(TELEMETRY_CURSOR_KEY) ?? 'null',
    ) as { cursor: { modelLabEvents: number } };
    expect(checkpoint.cursor.modelLabEvents).toBe(records.length);

    const stored = JSON.parse(
      sessionStorage.getItem(TELEMETRY_KEY) ?? 'null',
    ) as {
      payload: {
        modelLabEvents: unknown[];
        recoveryBaseCursor: { modelLabEvents: number };
      };
    };
    expect(stored.payload.modelLabEvents).toEqual([]);
    expect(stored.payload.recoveryBaseCursor.modelLabEvents).toBe(
      records.length,
    );
    fetchMock.mockImplementation(async (_input, request) =>
      request?.method === 'GET'
        ? new Response(JSON.stringify(exported), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        : new Response(undefined, { status: 204 }),
    );
    vi.resetModules();
    const reloaded = await import('../../src/ui/store');
    expect(
      JSON.parse(await reloaded.useGame.getState().exportTelemetry()).payload
        .modelLabEvents,
    ).toEqual(records);
    const restoredCheckpoint = JSON.parse(
      sessionStorage.getItem(TELEMETRY_CURSOR_KEY) ?? 'null',
    ) as { cursor: { modelLabEvents: number } };
    expect(restoredCheckpoint.cursor.modelLabEvents).toBe(records.length);
  });

  it('treats a model-lab-only delta as syncable work', async () => {
    const { telemetryDeltaHasRecords } = await import('../../src/ui/store');

    expect(
      telemetryDeltaHasRecords({
        days: [],
        actions: [],
        events: [],
        reports: [],
        rivalDecisions: [],
        modelLabEvents: [{}],
      }),
    ).toBe(true);
  });
});

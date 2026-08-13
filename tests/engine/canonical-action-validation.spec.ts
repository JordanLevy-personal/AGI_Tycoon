import { describe, expect, it } from 'vitest';
import {
  applyActions,
  applyRivalActions,
} from '../../src/engine/simulation';
import type {
  GameState,
  PlayerAction,
  Rival,
  TrainingRun,
} from '../../src/engine/types';
import {
  makeCompany,
  makeModel,
  makeRival,
  makeState,
} from './fixtures';

const ACTOR_ID = 'validation-rival';
const MODEL_ID = 'serving-model';
const READY_MODEL_ID = 'ready-model';
const RUN_ID = 'training-run';

const trainingRun: TrainingRun = {
  id: RUN_ID,
  kind: 'pretrain',
  modelId: 'training-model',
  reservedGpus: 20,
  autoReserve: true,
  targetGpuDays: 1_000,
  investedGpuDays: 100,
};

function validationRival(): Rival {
  return makeRival({
    id: ACTOR_ID,
    company: makeCompany({
      cash: 25_000_000,
      gpus: 100,
      rentedGpus: 10,
    }),
    models: [
      makeModel({
        id: MODEL_ID,
        status: 'serving',
        price: 10,
      }),
      makeModel({
        id: READY_MODEL_ID,
        status: 'ready',
        price: 0,
      }),
    ],
    trainingRuns: [{ ...trainingRun }],
  });
}

function validationPlayer(): GameState {
  return makeState({
    company: makeCompany({
      cash: 25_000_000,
      gpus: 100,
      rentedGpus: 10,
    }),
    models: [
      makeModel({
        id: MODEL_ID,
        status: 'serving',
        price: 10,
      }),
      makeModel({
        id: READY_MODEL_ID,
        status: 'ready',
        price: 0,
      }),
    ],
    trainingRuns: [{ ...trainingRun }],
  });
}

function applyForBoth(action: PlayerAction) {
  const player = applyActions(validationPlayer(), [action]);
  const rival = applyRivalActions(
    makeState({ rivals: [validationRival()] }),
    ACTOR_ID,
    [action],
  );
  return {
    player,
    rival,
    rivalState: rival.state.rivals.find((candidate) => candidate.id === ACTOR_ID)!,
  };
}

function expectSharedRejection(
  action: PlayerAction,
  warning: string,
): ReturnType<typeof applyForBoth> {
  const result = applyForBoth(action);
  expect(result.player.warnings).toEqual([warning]);
  expect(result.rival.warnings).toEqual([warning]);
  expect(result.player.actorActions[0]).toMatchObject({
    actorId: 'player',
    origin: 'player',
    outcome: 'rejected',
    reason: warning,
  });
  expect(result.rival.actorActions[0]).toMatchObject({
    actorId: ACTOR_ID,
    origin: 'rival',
    outcome: 'rejected',
    reason: warning,
  });
  return result;
}

describe('canonical numeric action validation', () => {
  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rejects non-finite or non-positive deploy prices before mutating either actor: %s',
    (price) => {
      const result = expectSharedRejection(
        { type: 'deploy', modelId: READY_MODEL_ID, price },
        'deploy rejected: price must be a finite positive number',
      );
      expect(result.player.state.models[1]).toMatchObject({
        id: READY_MODEL_ID,
        status: 'ready',
        price: 0,
      });
      expect(result.player.state.models[1].releasedDay).toBeUndefined();
      expect(result.player.state.models[1].launchPrice).toBeUndefined();
      expect(result.rivalState.models[1]).toMatchObject({
        id: READY_MODEL_ID,
        status: 'ready',
        price: 0,
      });
      expect(result.rivalState.models[1].releasedDay).toBeUndefined();
      expect(result.rivalState.models[1].launchPrice).toBeUndefined();
    },
  );

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rejects non-finite or non-positive setPrice values for player and rival: %s',
    (price) => {
      const result = expectSharedRejection(
        { type: 'setPrice', modelId: MODEL_ID, price },
        'setPrice rejected: price must be a finite positive number',
      );
      expect(result.player.state.models[0].price).toBe(10);
      expect(result.rivalState.models[0].price).toBe(10);
    },
  );

  it.each([
    [-1, 'setRentedGpus rejected: count must be non-negative'],
    [1.5, 'setRentedGpus rejected: count must be a finite non-negative integer'],
    [Number.NaN, 'setRentedGpus rejected: count must be a finite non-negative integer'],
    [Number.POSITIVE_INFINITY, 'setRentedGpus rejected: count must be a finite non-negative integer'],
  ] as const)(
    'rejects invalid setRentedGpus counts for player and rival: %s',
    (count, warning) => {
      const result = expectSharedRejection(
        { type: 'setRentedGpus', count },
        warning,
      );
      expect(result.player.state.company.rentedGpus).toBe(10);
      expect(result.rivalState.company.rentedGpus).toBe(10);
    },
  );

  it.each([
    [0, 'buyGpus rejected: count must be positive'],
    [-1, 'buyGpus rejected: count must be positive'],
    [1.5, 'buyGpus rejected: count must be a finite positive integer'],
    [Number.NaN, 'buyGpus rejected: count must be a finite positive integer'],
    [Number.POSITIVE_INFINITY, 'buyGpus rejected: count must be a finite positive integer'],
  ] as const)(
    'rejects invalid buyGpus counts for player and rival: %s',
    (count, warning) => {
      const result = expectSharedRejection(
        { type: 'buyGpus', count },
        warning,
      );
      expect(result.player.state.pendingGpuDeliveries).toEqual([]);
      expect(result.rivalState.pendingGpuDeliveries).toEqual([]);
    },
  );

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects invalid setTrainingReservation values without changing the run: %s',
    (reservedGpus) => {
      const result = expectSharedRejection(
        { type: 'setTrainingReservation', runId: RUN_ID, reservedGpus },
        'setTrainingReservation rejected: reservation must be a finite non-negative integer',
      );
      expect(result.player.state.trainingRuns[0]).toMatchObject(trainingRun);
      expect(result.rivalState.trainingRuns[0]).toMatchObject(trainingRun);
    },
  );

  it('accepts boundary-valid numeric actions through both actor adapters', () => {
    const actions = [
      { type: 'setPrice', modelId: MODEL_ID, price: 0.01 },
      { type: 'setRentedGpus', count: 0 },
      { type: 'buyGpus', count: 1 },
      { type: 'setTrainingReservation', runId: RUN_ID, reservedGpus: 0 },
    ] satisfies PlayerAction[];

    for (const action of actions) {
      const result = applyForBoth(action);
      expect(result.player.actorActions[0].outcome).toBe('accepted');
      expect(result.rival.actorActions[0].outcome).toBe('accepted');
      expect(result.player.warnings).toEqual([]);
      expect(result.rival.warnings).toEqual([]);
    }
  });
});

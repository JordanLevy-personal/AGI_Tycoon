import { describe, expect, it } from 'vitest';
import {
  LEGACY_V06_RULESET_ID,
  V07_RULESET_ID,
} from '../../src/engine/core/rules';
import { applyActions, runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { PlayerAction } from '../../src/engine/types';
import type { TrainingPlan } from '../../src/engine/training/contracts';
import {
  canonicalStateHash,
  createSaveEnvelope,
  migrateSave,
} from '../../src/persistence/saveEnvelope';
import { GAME_VERSION, SAVE_SCHEMA_VERSION } from '../../src/version';
import legacyV04Fixture from '../fixtures/saves/v0.4.0-alpha.1.json';

function plan(): TrainingPlan {
  return {
    id: 'replay-plan',
    architectureId: 'balanced-dense',
    parameterCountB: 10,
    tokenBudgetB: 200,
    computeBudgetGpuDays: 500,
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

function action(): PlayerAction {
  return {
    type: 'startPretrain',
    name: 'Replay',
    plan: plan(),
    allocationSharePercent: 100,
  } as unknown as PlayerAction;
}

function advance(state: ReturnType<typeof createInitialState>, days: number) {
  let next = state;
  for (let day = 0; day < days; day += 1) {
    next = runDay(next, []).state;
  }
  return next;
}

describe('current save schema model-laboratory state', () => {
  it('publishes v0.7 with schema 5 and initializes durable actor sequences', () => {
    const state = createInitialState(53_001);

    expect(GAME_VERSION).toBe('0.7.0-alpha.1');
    expect(SAVE_SCHEMA_VERSION).toBe(5);
    expect(state.rulesetId).toBe(V07_RULESET_ID);
    expect(state.nextTrainingRunSequence).toBe(1);
    expect(state.rivals.every((rival) => rival.nextTrainingRunSequence === 1)).toBe(
      true,
    );
  });

  it('immutably migrates schema 2 and preserves its v0.4 ruleset identity', () => {
    const source = structuredClone(legacyV04Fixture);
    const before = structuredClone(source);

    const migrated = migrateSave(source);

    expect(source).toEqual(before);
    expect(migrated).toMatchObject({
      schemaVersion: SAVE_SCHEMA_VERSION,
      gameVersion: '0.4.0-alpha.1',
      state: {
        rulesetId: 'v0.4.0',
        difficultyId: 'frontier',
        nextTrainingRunSequence: 1,
      },
      presentation: source.presentation,
    });
    expect(
      migrated.state.rivals.every(
        (rival) => rival.nextTrainingRunSequence === 1,
      ),
    ).toBe(true);
  });

  it('round-trips and deterministically replays an active rich run', () => {
    const source = createInitialState(53_003);
    source.models[0].demandBase = 0;
    const started = applyActions(source, [action()]).state;
    const checkpoint = advance(started, 2);
    const envelope = createSaveEnvelope(
      checkpoint,
      { activeTab: 'models' },
      '2026-08-12T09:30:00.000Z',
    );
    const restored = migrateSave(JSON.parse(JSON.stringify(envelope))).state;
    const persisted = envelope.state;

    expect(restored.trainingRuns[0]).toEqual(checkpoint.trainingRuns[0]);
    expect(restored.trainingRuns[0]).not.toBe(checkpoint.trainingRuns[0]);
    expect(
      restored.trainingRuns[0].checkpointRecord?.checkpoints.map(
        (checkpoint) => checkpoint.progress,
      ),
    ).toEqual([0.1, 0.25]);
    expect(canonicalStateHash(advance(restored, 4))).toBe(
      canonicalStateHash(advance(persisted, 4)),
    );
  });

  it('rejects a legacy schema state without durable actor sequences', () => {
    const state = createInitialState(53_004, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    delete (state as Partial<typeof state>).nextTrainingRunSequence;

    expect(() =>
      migrateSave({
        schemaVersion: 3,
        gameVersion: GAME_VERSION,
        createdAtIso: '2026-08-12T10:00:00.000Z',
        state,
        presentation: {},
      }),
    ).toThrow(/training.*sequence|sequence.*training/i);
  });
});

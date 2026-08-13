import { describe, expect, it } from 'vitest';
import { resolveRuleset } from '../../src/engine/core/rules';
import type { ModelLabDomainEvent } from '../../src/engine/modelLab/events';
import { explainRichModelDemand } from '../../src/engine/modelLab/ModelLaboratory';
import type { ModelIdentity } from '../../src/engine/models/contracts';
import {
  applyActions,
  applyRivalActions,
  runDay,
} from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type {
  GameState,
  ModelEntity,
  PlayerAction,
} from '../../src/engine/types';
import type { TrainingPlan } from '../../src/engine/training/contracts';
import {
  canonicalStateHash,
  createSaveEnvelope,
  migrateSave,
} from '../../src/persistence/saveEnvelope';
import { mapModelLabEventToTelemetry } from '../../src/telemetry/modelLab';

const PLAYER_MODEL_NAME = 'Player Tune Target';
const RIVAL_MODEL_NAME = 'Rival Tune Target';

function balancedPlan(id: string): TrainingPlan {
  return {
    id,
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
  };
}

function richStart(name: string, planId: string): PlayerAction {
  return {
    type: 'startPretrain',
    name,
    plan: balancedPlan(planId),
    allocationSharePercent: 100,
  };
}

function quietParityState(): GameState {
  const state = createInitialState(505_301, { rulesetId: 'v0.5.0' });
  state.rivals = [state.rivals[0]];
  state.company.gpus = 100;
  state.company.rentedGpus = 0;
  state.models.forEach((model) => {
    model.status = 'deprecated';
    model.demandBase = 0;
    model.demandRamp = undefined;
  });

  const rival = state.rivals[0];
  rival.company.gpus = 100;
  rival.company.rentedGpus = 0;
  rival.models.forEach((model) => {
    model.status = 'deprecated';
    model.demandBase = 0;
    model.demandRamp = undefined;
  });
  rival.trainingRuns = [];
  rival.lastDayStats = undefined;
  rival.decision.nextDecisionDay = 10_000;
  rival.nextTrainingRunSequence = 1;
  return state;
}

function actorModel(
  state: GameState,
  actorId: string,
  modelName: string,
): ModelEntity {
  const models =
    actorId === 'player'
      ? state.models
      : state.rivals.find((rival) => rival.id === actorId)?.models;
  const model = models?.find((candidate) => candidate.name === modelName);
  if (!model) throw new Error(`Missing ${actorId} model ${modelName}.`);
  return model;
}

interface CompletedPosttrainingPair {
  readonly before: Readonly<Record<string, ModelIdentity>>;
  readonly result: ReturnType<typeof runDay>;
  readonly rivalId: string;
  readonly runIds: Readonly<Record<string, string>>;
}

function completePosttrainingPair(): CompletedPosttrainingPair {
  const source = quietParityState();
  const rivalId = source.rivals[0].id;
  const playerStarted = applyActions(source, [
    richStart(PLAYER_MODEL_NAME, 'player-tune-plan'),
  ]);
  const bothStarted = applyRivalActions(playerStarted.state, rivalId, [
    richStart(RIVAL_MODEL_NAME, 'rival-tune-plan'),
  ]);
  const pretrained = runDay(bothStarted.state, []);
  const playerModel = actorModel(
    pretrained.state,
    'player',
    PLAYER_MODEL_NAME,
  );
  const rivalModel = actorModel(
    pretrained.state,
    rivalId,
    RIVAL_MODEL_NAME,
  );
  if (!playerModel.identity || !rivalModel.identity) {
    throw new Error('Rich pretraining did not produce both identities.');
  }

  const before = {
    player: structuredClone(playerModel.identity),
    [rivalId]: structuredClone(rivalModel.identity),
  };
  const playerPosttrain = applyActions(pretrained.state, [
    {
      type: 'startPosttrain',
      modelId: playerModel.id,
      reservedGpus: 100,
      targetGpuDays: 50,
    },
  ]);
  const playerRun = playerPosttrain.state.trainingRuns.find(
    (run) => run.kind === 'posttrain' && run.modelId === playerModel.id,
  );
  const bothPosttraining = applyRivalActions(
    playerPosttrain.state,
    rivalId,
    [
      {
        type: 'startPosttrain',
        modelId: rivalModel.id,
        reservedGpus: 100,
        targetGpuDays: 50,
      },
    ],
  );
  const rivalRun = bothPosttraining.state.rivals[0].trainingRuns.find(
    (run) => run.kind === 'posttrain' && run.modelId === rivalModel.id,
  );
  if (!playerRun || !rivalRun) {
    throw new Error('Post-training did not start for both actors.');
  }

  return {
    before,
    result: runDay(bothPosttraining.state, []),
    rivalId,
    runIds: {
      player: playerRun.id,
      [rivalId]: rivalRun.id,
    },
  };
}

interface PosttrainingCompletedEvent {
  readonly kind: 'posttraining-completed';
  readonly day: number;
  readonly actorId: string;
  readonly actorKind: 'player' | 'rival';
  readonly trainingRunId: string;
  readonly runSequence: number;
  readonly modelId: string;
  readonly identity: ModelIdentity;
}

function posttrainingEvents(
  events: readonly ModelLabDomainEvent[],
): readonly PosttrainingCompletedEvent[] {
  return (events as readonly unknown[]).filter(
    (event): event is PosttrainingCompletedEvent =>
      typeof event === 'object' &&
      event !== null &&
      (event as { kind?: unknown }).kind === 'posttraining-completed',
  );
}

describe('v0.5 rich-model post-training identity boundary', () => {
  it('updates player and rival identities atomically while preserving origin evidence', () => {
    const completed = completePosttrainingPair();
    const rules = resolveRuleset(completed.result.state);

    for (const [actorId, modelName] of [
      ['player', PLAYER_MODEL_NAME],
      [completed.rivalId, RIVAL_MODEL_NAME],
    ] as const) {
      const before = completed.before[actorId];
      const model = actorModel(completed.result.state, actorId, modelName);
      expect(model.identity).toBeDefined();
      if (!model.identity) continue;

      expect.soft(model.identity.benchmarks).toEqual({
        knowledge: model.stats.knowledge,
        reasoning: before.benchmarks.reasoning,
        coding: before.benchmarks.coding,
        alignment: model.stats.alignment,
      });
      expect.soft(model.identity.compatibilityCapability).toBeCloseTo(
        model.stats.capability,
        12,
      );
      expect.soft(model.stats.capability).toBeCloseTo(
        (model.identity.benchmarks.knowledge +
          model.identity.benchmarks.alignment) /
          2,
        12,
      );
      expect.soft(model.demandExplanation).toEqual(
        explainRichModelDemand(model.identity, rules.modelLab),
      );

      expect(model.identity.provenance).toEqual(before.provenance);
      expect(model.identity.datasetEffects).toEqual(before.datasetEffects);
      expect(model.identity.architectureTraits).toEqual(
        before.architectureTraits,
      );
      expect(model.identity.earnedPerceptions).toEqual(
        before.earnedPerceptions,
      );

    }
  });

  it('emits a replayable identity snapshot and keeps it coherent through save reload', () => {
    const completed = completePosttrainingPair();
    const emitted = posttrainingEvents(completed.result.modelLabEvents);

    expect(emitted).toHaveLength(2);
    for (const [actorId, actorKind, modelName] of [
      ['player', 'player', PLAYER_MODEL_NAME],
      [completed.rivalId, 'rival', RIVAL_MODEL_NAME],
    ] as const) {
      const model = actorModel(completed.result.state, actorId, modelName);
      const event = emitted.find((candidate) => candidate.actorId === actorId);
      expect(event).toMatchObject({
        kind: 'posttraining-completed',
        day: 2,
        actorId,
        actorKind,
        trainingRunId: completed.runIds[actorId],
        runSequence: completed.before[actorId].provenance.runSequence,
        modelId: model.id,
        identity: model.identity,
      });
      if (!event) continue;

      const telemetry = mapModelLabEventToTelemetry(
        event as unknown as ModelLabDomainEvent,
      ) as unknown as {
        kind: string;
        actorId: string;
        modelId: string;
        benchmarks: ModelIdentity['benchmarks'];
      };
      expect(telemetry).toMatchObject({
        kind: 'posttraining-completed',
        actorId,
        modelId: model.id,
        benchmarks: model.identity?.benchmarks,
      });
      expect(
        (telemetry.benchmarks.knowledge + telemetry.benchmarks.alignment) / 2,
      ).toBeCloseTo(model.stats.capability, 12);
    }

    const envelope = createSaveEnvelope(
      completed.result.state,
      { activeTab: 'models' },
      '2026-08-12T12:00:00.000Z',
    );
    const persisted = envelope.state;
    const restored = migrateSave(
      JSON.parse(
        JSON.stringify(envelope),
      ),
    ).state;
    for (const [actorId, modelName] of [
      ['player', PLAYER_MODEL_NAME],
      [completed.rivalId, RIVAL_MODEL_NAME],
    ] as const) {
      const current = actorModel(completed.result.state, actorId, modelName);
      const replayed = actorModel(restored, actorId, modelName);
      expect(replayed.stats).toEqual(current.stats);
      expect(replayed.identity).toEqual(current.identity);
      expect(replayed.demandExplanation).toEqual(current.demandExplanation);
      expect(replayed.trainingRealization).toEqual(
        current.trainingRealization,
      );
    }

    expect(
      canonicalStateHash(runDay(restored, []).state),
    ).toBe(canonicalStateHash(runDay(persisted, []).state));
  });
});

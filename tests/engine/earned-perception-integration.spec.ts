import { describe, expect, it } from 'vitest';
import { capabilityFromCompute } from '../../src/engine/_scaling';
import { resolveRuleset } from '../../src/engine/core/rules';
import {
  completeModelLabRun,
  explainRichModelDemand,
  prepareModelLabRun,
  recordModelLabProgress,
} from '../../src/engine/modelLab/ModelLaboratory';
import type { EarnedPerceptionUpdate } from '../../src/engine/models/EarnedPerceptionUpdater';
import {
  applyActions,
  runDay,
} from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type {
  DayResult,
  ModelEntity,
} from '../../src/engine/types';
import type { TrainingPlan } from '../../src/engine/training/contracts';
import {
  canonicalStateHash,
  createSaveEnvelope,
  migrateSave,
} from '../../src/persistence/saveEnvelope';
import {
  makeCompany,
  makeModel,
  makeRival,
  makeState,
} from './fixtures';

type PerceptionDayResult = DayResult & {
  readonly modelPerceptionUpdates: readonly EarnedPerceptionUpdate[];
};

function plan(actorId: string): TrainingPlan {
  return {
    id: `perception-plan-${actorId}`,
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

function completedServingModel(
  actorId: string,
  modelId: string,
): ModelEntity {
  const rules = resolveRuleset({
    rulesetId: 'v0.5.0',
    difficultyId: 'challenger',
  });
  const trainingPlan = plan(actorId);
  const prepared = prepareModelLabRun({
    actorId,
    runSequence: 1,
    plan: trainingPlan,
    acquiredCorpusIds: [],
    actorOwnedCorpusEnabled: false,
    algorithmicEfficiency: 1,
    rulesetId: 'v0.5.0',
    seed: 505_201,
    rules: rules.modelLab,
    compatibilityScalingLaw: {
      estimate(input) {
        return capabilityFromCompute(
          input.computeBudgetGpuDays,
          input.algorithmicEfficiency,
          input.dataQuality,
          input.parameterCountB,
          rules.training,
        );
      },
    },
  });
  if (!prepared.ok) throw new Error(prepared.messages.join(' '));
  const record = recordModelLabProgress(
    prepared.checkpointRecord,
    trainingPlan.computeBudgetGpuDays,
    rules.modelLab,
  );
  const completed = completeModelLabRun({
    record,
    seed: 505_201,
    plan: prepared.plan,
    datasetEvidence: prepared.datasetEvidence,
    rulesetId: 'v0.5.0',
    rules: rules.modelLab,
  });

  return makeModel({
    id: modelId,
    name: `${actorId} Rich Model`,
    status: 'serving',
    stats: {
      capability: completed.identity.compatibilityCapability,
      knowledge: completed.identity.benchmarks.knowledge,
      alignment: completed.identity.benchmarks.alignment,
      efficiency: 50,
      safety: 50,
    },
    baseCapability: completed.identity.compatibilityCapability,
    investedPretrainCompute: trainingPlan.computeBudgetGpuDays,
    paramsB: trainingPlan.parameterCountB,
    price: 2,
    demandBase: 250_000,
    identity: completed.identity,
    demandExplanation: explainRichModelDemand(
      completed.identity,
      rules.modelLab,
    ),
    trainingRealization: completed.realization,
  });
}

function constrainedRichState() {
  const playerModel = completedServingModel('player', 'player-rich-model');
  const rivalModel = completedServingModel(
    'rival-perception',
    'rival-rich-model',
  );
  const rival = makeRival({
    id: 'rival-perception',
    name: 'Perception Rival',
    modelName: rivalModel.name,
    capability: rivalModel.stats.capability,
    price: rivalModel.price,
    company: makeCompany({ gpus: 0, rentedGpus: 0 }),
    models: [rivalModel],
    nextTrainingRunSequence: 2,
    decision: {
      policyId: 'perception-test',
      cadenceDays: 10,
      nextDecisionDay: 999,
      modelCounter: 1,
      activeProgram: 'frontier',
      marketMemory: [],
    },
  });
  return makeState({
    rulesetId: 'v0.5.0',
    company: makeCompany({ gpus: 0, rentedGpus: 0 }),
    models: [playerModel],
    nextTrainingRunSequence: 2,
    rivals: [rival],
  });
}

function modelForActor(
  result: DayResult,
  actorId: string,
): ModelEntity | undefined {
  if (actorId === 'player') return result.state.models[0];
  return result.state.rivals
    .find((rival) => rival.id === actorId)
    ?.models[0];
}

function expectReconciled(update: EarnedPerceptionUpdate): void {
  for (const perception of [
    'reliability',
    'steerability',
    'priceFairness',
  ] as const) {
    const after = update.contributions.reduce(
      (value, contribution) =>
        value + contribution.appliedDelta[perception],
      update.before[perception],
    );
    expect(update.after[perception]).toBeCloseTo(after, 12);
  }
}

describe('v0.5 live earned model perceptions', () => {
  it('updates completed player and rival identities from public settled evidence only', () => {
    const source = constrainedRichState();
    const before = structuredClone(source);

    const result = runDay(source, []) as PerceptionDayResult;

    expect(source).toEqual(before);
    expect(result.modelPerceptionUpdates).toHaveLength(2);
    expect(
      result.modelPerceptionUpdates.map((update) => update.subject.actorId),
    ).toEqual(['rival-perception', 'player']);
    for (const update of result.modelPerceptionUpdates) {
      expect(update.contributions.map((entry) => entry.sourceKind)).toEqual([
        'reliability',
        'value',
        'incidents',
      ]);
      expect(
        update.contributions.find((entry) => entry.sourceKind === 'incidents')
          ?.sourceId,
      ).toContain('service-shortfall');
      expect(update.contributions.some((entry) => entry.sourceKind === 'usage'))
        .toBe(false);
      expectReconciled(update);

      const model = modelForActor(result, update.subject.actorId);
      expect(model?.identity?.earnedPerceptions).toEqual(update.after);
      expect(model?.demandExplanation?.segments).toHaveLength(3);
      expect(
        model?.demandExplanation?.segments.every((segment) =>
          segment.terms.some((term) => term.sourceKind === 'perception'),
        ),
      ).toBe(true);
    }
    expect(JSON.stringify(result.modelPerceptionUpdates)).not.toContain(
      'activeUsers',
    );
    expect(result.state).not.toHaveProperty('modelPerceptionUpdates');
  });

  it('keeps updated identity and demand evidence through clone and save replay', () => {
    const settled = runDay(constrainedRichState(), []) as PerceptionDayResult;
    const cloned = applyActions(settled.state, []).state;
    const envelope = createSaveEnvelope(
      settled.state,
      { activeTab: 'models' },
      '2026-08-12T12:00:00.000Z',
    );
    const persisted = envelope.state;
    const restored = migrateSave(
      JSON.parse(
        JSON.stringify(envelope),
      ),
    ).state;

    expect(cloned.models[0].identity).toEqual(settled.state.models[0].identity);
    expect(cloned.models[0].identity).not.toBe(settled.state.models[0].identity);
    expect(cloned.models[0].demandExplanation).toEqual(
      settled.state.models[0].demandExplanation,
    );
    expect(restored.models[0].identity).toEqual(settled.state.models[0].identity);
    expect(restored.models[0].demandExplanation).toEqual(
      settled.state.models[0].demandExplanation,
    );
    expect(restored.rivals[0].models[0].identity).toEqual(
      settled.state.rivals[0].models[0].identity,
    );
    expect(restored.rivals[0].models[0].demandExplanation).toEqual(
      settled.state.rivals[0].models[0].demandExplanation,
    );

    const continued = runDay(persisted, []) as PerceptionDayResult;
    const replayed = runDay(restored, []) as PerceptionDayResult;
    expect(canonicalStateHash(replayed.state)).toBe(
      canonicalStateHash(continued.state),
    );
    expect(replayed.modelPerceptionUpdates).toEqual(
      continued.modelPerceptionUpdates,
    );
  });

  it('keeps the v0.4 legacy path free of rich perception state and work', () => {
    const legacy = createInitialState(505_202, { rulesetId: 'v0.4.0' });
    legacy.rivals = [];
    legacy.models[0].demandBase = 0;

    const result = runDay(legacy, []) as PerceptionDayResult;

    expect(resolveRuleset(result.state).modelLab.enabled).toBe(false);
    expect(result.modelPerceptionUpdates).toEqual([]);
    expect(result.state.models[0].identity).toBeUndefined();
    expect(result.state.models[0].demandExplanation).toBeUndefined();
    expect(result.state).not.toHaveProperty('modelPerceptionUpdates');
    expect(JSON.stringify(result)).not.toContain('activeUsers');
  });
});

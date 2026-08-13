import { describe, expect, it } from 'vitest';
import { V07_RULESET_ID } from '../../src/engine/core/rules';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../../src/engine/research/programCatalog';
import { applyActions } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { ResearchPortfolioState } from '../../src/engine/research/contracts';
import type { TrainingPlan } from '../../src/engine/training/contracts';
import type { ActorDataEconomyState, GameState } from '../../src/engine/types';
import { preparePlayerModelLabPreview } from '../../src/ui/modelLaboratoryPreparation';

function completedArchitecturePortfolio(): ResearchPortfolioState {
  const definition = V07_RESEARCH_PROGRAM_DEFINITIONS.find(
    ({ id }) => id === 'architecture-recipes',
  );
  if (!definition) throw new Error('Missing architecture research definition.');
  const programId = 'player-research-000001';
  return {
    programs: [
      {
        id: programId,
        definitionId: definition.id,
        definitionVersion: definition.version,
        createdDay: 1,
        cashBudgetPerDay: definition.usefulCashPerDay,
        computeBudgetPerDay: definition.usefulComputePerDay,
        requestedTalentCapacity: definition.talent.usefulCapacity,
        progress: definition.requiredWork,
        active: false,
        status: 'complete',
        completedDay: 1,
      },
    ],
    effectFacts: definition.effects.map((effect) => ({
      sourceProgramId: programId,
      completedDay: 1,
      effect: { ...effect },
    })),
    nextProgramSequence: 2,
  };
}

function selectedActorCorpus(actorId: string): ActorDataEconomyState {
  return {
    actorId,
    subscriptionPlans: [],
    subscriptionPriceChanges: [],
    corpus: {
      labId: actorId,
      policy: {
        id: `${actorId}-opt-in-retention`,
        retention: 'opt-in-retention',
      },
      slices: [
        {
          sourceId: 'fresh-user-feedback',
          provenance: 'user',
          domain: 'interaction',
          tokensB: 40,
          quality: 1.2,
          freshness: 1,
          consentQuality: 0.95,
        },
      ],
    },
    corpusSelection: {
      selectedSourceIds: ['fresh-user-feedback'],
      curationStrength: 0.5,
    },
    syntheticPrograms: [],
    nextSubscriptionPlanSequence: 1,
    nextSyntheticProgramSequence: 1,
    latestCorpusQuality: {
      labId: actorId,
      selectedSourceIds: ['fresh-user-feedback'],
      totalTokensB: 40,
      realTokensB: 40,
      syntheticTokensB: 0,
      usableTokensB: 40,
      baseQuality: 1.2,
      usableQuality: 1.2,
      freshness: 1,
      consentQuality: 0.95,
      collapseRisk: 0,
      reasons: [],
    },
  };
}

function plan(): TrainingPlan {
  return {
    id: 'player-owned-corpus-preview',
    architectureId: 'balanced-dense',
    parameterCountB: 10,
    tokenBudgetB: 40,
    computeBudgetGpuDays: 1_000,
    dataset: {
      slices: [{ corpusId: 'fresh-user-feedback', tokensB: 40 }],
      totalTokensB: 40,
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

function v07State(): GameState {
  const state = createInitialState(70_741, { rulesetId: V07_RULESET_ID });
  const playerIndex = state.dataEconomy.actors.findIndex(
    ({ actorId }) => actorId === 'player',
  );
  if (playerIndex < 0) throw new Error('Missing player data economy.');
  state.dataEconomy.actors[playerIndex] = selectedActorCorpus('player');
  state.research.portfolio = completedArchitecturePortfolio();
  return state;
}

describe('v0.7 Models preview canonical preparation', () => {
  it('uses selected actor-owned corpus and the exact completed research effects used by the accepted action', () => {
    const state = v07State();
    const selectedPlan = plan();
    const preview = preparePlayerModelLabPreview(state, selectedPlan);
    if (!preview.ok) throw new Error(preview.messages.join(' '));

    const action = applyActions(state, [
      {
        type: 'startPretrain',
        name: 'Preview Parity',
        plan: selectedPlan,
        initialAllocationSharePercent: 100,
      },
    ]);
    const run = action.state.trainingRuns.find(
      ({ plan: durablePlan }) => durablePlan?.id === selectedPlan.id,
    );
    if (!run) {
      throw new Error(action.state.accrual.warnings.join(' '));
    }

    expect(preview.datasetEvidence.selection.slices).toEqual([
      { corpusId: 'fresh-user-feedback', tokensB: 40 },
    ]);
    expect(
      preview.projection.researchEffectTraces?.map(({ effectId }) => effectId),
    ).toContain('models.architecture-quality');
    expect(preview.datasetEvidence).toEqual(run.datasetEvidence);
    expect(preview.projection).toEqual(run.projection);
  });

  it('keeps the v0.6 preview on its existing compatibility preparation', () => {
    const state = createInitialState(60_741);
    const selectedPlan: TrainingPlan = {
      ...plan(),
      id: 'legacy-preview',
      tokenBudgetB: 200,
      dataset: {
        slices: [{ corpusId: 'public-web', tokensB: 200 }],
        totalTokensB: 200,
        syntheticShare: 0,
      },
    };
    const preview = preparePlayerModelLabPreview(state, selectedPlan);
    if (!preview.ok) throw new Error(preview.messages.join(' '));

    expect(preview.projection.researchEffectTraces).toBeUndefined();
    expect(preview.datasetEvidence.selection.slices).toEqual([
      { corpusId: 'public-web', tokensB: 200 },
    ]);
  });
});

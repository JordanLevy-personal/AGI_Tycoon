import { capabilityFromCompute } from '../engine/_scaling';
import { resolveRuleset } from '../engine/core/rules';
import {
  prepareModelLabRun,
  type PrepareModelLabRunResult,
} from '../engine/modelLab/ModelLaboratory';
import { ProgramResearchEffectReader } from '../engine/research/ResearchEffectReader.js';
import type { TrainingPlan } from '../engine/training/contracts';
import type { GameState } from '../engine/types';

export function isPlayerFundedDistillationUnlocked(
  state: Readonly<GameState>,
): boolean {
  const rules = resolveRuleset(state);
  return (
    rules.research.mode === 'funded-programs' &&
    state.research.portfolio !== undefined &&
    new ProgramResearchEffectReader(state.research.portfolio).isUnlocked(
      'feature.distillation',
    )
  );
}

/**
 * Builds the player preview through the same resolved, actor-owned resources
 * that the canonical startPretrain action uses.
 */
export function preparePlayerModelLabPreview(
  state: Readonly<GameState>,
  plan: Readonly<TrainingPlan>,
): PrepareModelLabRunResult {
  const rules = resolveRuleset(state);
  const actorOwnedCorpusEnabled =
    rules.users.enabled && rules.dataEconomy.enabled;
  const actorData = actorOwnedCorpusEnabled
    ? state.dataEconomy.actors.find(({ actorId }) => actorId === 'player')
    : undefined;
  const researchEffects =
    rules.research.mode === 'funded-programs' && state.research.portfolio
      ? new ProgramResearchEffectReader(state.research.portfolio)
      : undefined;

  return prepareModelLabRun({
    actorId: 'player',
    runSequence: state.nextTrainingRunSequence ?? 1,
    plan,
    acquiredCorpusIds: state.dataSources,
    actorData,
    acquiredSourceModelLabCorpusIds:
      rules.dataEconomy.acquiredSourceModelLabCorpusIds,
    actorOwnedCorpusEnabled,
    algorithmicEfficiency: state.research.multipliers.algoEfficiency,
    rulesetId: state.rulesetId,
    seed: state.seed,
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
    researchEffects,
  });
}

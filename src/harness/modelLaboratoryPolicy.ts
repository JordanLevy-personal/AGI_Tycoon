import { resolveRuleset } from '../engine/core/rules';
import {
  MODEL_LAB_CORPUS_CATALOG,
  resolveOwnedModelLabCorpusIds,
} from '../engine/modelLab/catalogs';
import type {
  BenchmarkWeights,
  TrainingPlan,
} from '../engine/training/contracts';
import type { GameState, PlayerAction } from '../engine/types';

export type HarnessModelLabStrategy =
  | 'frontier'
  | 'cheap'
  | 'open'
  | 'enterprise'
  | 'mediocre';

type LegacyStartAction = Extract<
  PlayerAction,
  { type: 'startPretrain'; targetGpuDays: number }
>;

type RichStartAction = Extract<
  PlayerAction,
  {
    type: 'startPretrain';
    plan: TrainingPlan;
    allocationSharePercent: number;
  }
>;

const ARCHITECTURE_BY_STRATEGY: Readonly<
  Record<HarnessModelLabStrategy, string>
> = Object.freeze({
  frontier: 'balanced-dense',
  cheap: 'efficient-moe',
  open: 'developer-transformer',
  enterprise: 'audited-dense',
  mediocre: 'balanced-dense',
});

const BALANCED_OBJECTIVES: BenchmarkWeights = Object.freeze({
  knowledge: 0.25,
  reasoning: 0.25,
  coding: 0.25,
  alignment: 0.25,
});

const FRONTIER_OBJECTIVES: BenchmarkWeights = Object.freeze({
  knowledge: 0.35,
  reasoning: 0.35,
  coding: 0.2,
  alignment: 0.1,
});

const OBJECTIVES_BY_STRATEGY: Readonly<
  Record<HarnessModelLabStrategy, BenchmarkWeights>
> = Object.freeze({
  frontier: FRONTIER_OBJECTIVES,
  cheap: Object.freeze({
    knowledge: 0.2,
    reasoning: 0.2,
    coding: 0.25,
    alignment: 0.35,
  }),
  open: Object.freeze({
    knowledge: 0.2,
    reasoning: 0.3,
    coding: 0.4,
    alignment: 0.1,
  }),
  enterprise: Object.freeze({
    knowledge: 0.15,
    reasoning: 0.2,
    coding: 0.1,
    alignment: 0.55,
  }),
  mediocre: BALANCED_OBJECTIVES,
});

const CORPUS_PRIORITY_BY_STRATEGY: Readonly<
  Record<HarnessModelLabStrategy, readonly string[]>
> = Object.freeze({
  frontier: Object.freeze([
    'scientific-literature',
    'refined-web',
    'public-web',
  ]),
  cheap: Object.freeze([
    'conversation-mix',
    'refined-web',
    'public-web',
  ]),
  open: Object.freeze([
    'licensed-code',
    'scientific-literature',
    'refined-web',
    'public-web',
  ]),
  enterprise: Object.freeze([
    'publisher-text',
    'conversation-mix',
    'public-web',
  ]),
  mediocre: Object.freeze(['public-web']),
});

const RICH_DEPLOYMENT_PRICE_BY_STRATEGY: Readonly<
  Partial<Record<HarnessModelLabStrategy, number>>
> = Object.freeze({
  frontier: 48,
  cheap: 1.8,
});

const FRONTIER_FIRST_MODEL_GPU_DAYS = 29_000;

function isLegacyStartAction(
  action: PlayerAction,
): action is LegacyStartAction {
  return action.type === 'startPretrain' && 'targetGpuDays' in action;
}

function round(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function selectedCorpusId(
  state: GameState,
  strategy: HarnessModelLabStrategy,
): string {
  const owned = new Set(resolveOwnedModelLabCorpusIds(state.dataSources));
  return (
    CORPUS_PRIORITY_BY_STRATEGY[strategy].find((corpusId) =>
      owned.has(corpusId),
    ) ?? 'public-web'
  );
}

function createRichStartAction(
  state: GameState,
  action: LegacyStartAction,
  strategy: HarnessModelLabStrategy,
  runSequence: number,
  projectedRentedGpus: number,
  projectedActiveRuns: number,
): RichStartAction {
  const rules = resolveRuleset(state);
  const allocationPolicyId = rules.modelLab.allocationPolicyIds[0];
  if (!rules.modelLab.enabled || !allocationPolicyId) {
    throw new Error('The current harness rules need an enabled allocation policy.');
  }

  const corpusId = selectedCorpusId(state, strategy);
  const corpus = MODEL_LAB_CORPUS_CATALOG.find(
    (entry) => entry.id === corpusId,
  );
  if (!corpus) {
    throw new Error(`The harness corpus ${corpusId} is not in the model-lab catalog.`);
  }

  const computeRules = rules.modelLab.estimator.computeOptimal;
  const effectiveGpuDays =
    strategy === 'frontier' && action.name === 'Titan'
      ? FRONTIER_FIRST_MODEL_GPU_DAYS
      : action.targetGpuDays;
  const computeScale = Math.sqrt(
    effectiveGpuDays /
      Math.max(1, computeRules.referenceComputeBudgetGpuDays),
  );
  const tokenBudgetB = Math.max(
    0.000001,
    round(computeRules.referenceTokenBudgetB * computeScale),
  );
  const selectedTokensB = Math.min(tokenBudgetB, corpus.availableTokensB);
  const parameterCountB =
    strategy === 'frontier'
      ? Math.max(
          0.000001,
          round(computeRules.referenceParameterCountB * computeScale),
        )
      : strategy === 'cheap'
        ? 5
        : strategy === 'enterprise'
          ? 8
        : (action.paramsB ?? rules.training.referenceParamsB);
  const plan: TrainingPlan = Object.freeze({
    id: `player-plan-${runSequence}`,
    architectureId: ARCHITECTURE_BY_STRATEGY[strategy],
    parameterCountB,
    tokenBudgetB,
    computeBudgetGpuDays: effectiveGpuDays,
    dataset: Object.freeze({
      slices: Object.freeze([
        Object.freeze({ corpusId, tokensB: selectedTokensB }),
      ]),
      totalTokensB: selectedTokensB,
      syntheticShare: 0,
    }),
    objectiveWeights: OBJECTIVES_BY_STRATEGY[strategy],
    allocationPolicyId,
  });

  const projectedFleet = Math.max(
    1,
    state.company.gpus +
      projectedRentedGpus +
      Math.max(0, action.rentGpusForRun ?? 0),
  );
  const allocationSharePercent =
    (strategy === 'frontier' || strategy === 'cheap') &&
    projectedActiveRuns === 0
      ? 100
      : Math.min(
          100,
          Math.max(0, round((action.reservedGpus / projectedFleet) * 100)),
        );

  return Object.freeze({
    type: 'startPretrain',
    name: action.name,
    plan,
    allocationSharePercent,
    ...(action.posttrainGpuDays === undefined
      ? {}
      : { posttrainGpuDays: action.posttrainGpuDays }),
    ...(action.rentGpusForRun === undefined
      ? {}
      : { rentGpusForRun: action.rentGpusForRun }),
  });
}

/** Keep legacy price calibration on legacy rules and apply rich-model prices
 * only when the shared model-laboratory contract is active. */
export function harnessModelDeploymentPrice(
  state: GameState,
  strategy: HarnessModelLabStrategy,
  legacyPrice: number,
): number {
  if (!resolveRuleset(state).modelLab.enabled) {
    return legacyPrice;
  }
  return RICH_DEPLOYMENT_PRICE_BY_STRATEGY[strategy] ?? legacyPrice;
}

/**
 * Translate scripted legacy starts at the harness boundary only.
 *
 * A legacy ruleset receives the original action array and object identities.
 * Current rules receive immutable rich plans. The adapter reads explicit state
 * and earlier rental commands, and never changes either input.
 */
export function adaptHarnessModelLabActions(
  state: GameState,
  actions: PlayerAction[],
  strategy: HarnessModelLabStrategy,
): PlayerAction[] {
  const rules = resolveRuleset(state);
  if (!rules.modelLab.enabled) {
    return actions;
  }

  let runSequence = state.nextTrainingRunSequence ?? 1;
  let projectedRentedGpus = state.company.rentedGpus;
  let projectedActiveRuns = state.trainingRuns.length;
  return actions.map((action) => {
    if (action.type === 'setRentedGpus') {
      projectedRentedGpus = Math.max(0, action.count);
      return action;
    }
    if (!isLegacyStartAction(action)) {
      return action;
    }
    const rich = createRichStartAction(
      state,
      action,
      strategy,
      runSequence,
      projectedRentedGpus,
      projectedActiveRuns,
    );
    runSequence += 1;
    projectedActiveRuns += 1;
    projectedRentedGpus += Math.max(0, action.rentGpusForRun ?? 0);
    return rich;
  });
}

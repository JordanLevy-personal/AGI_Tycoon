import { GAME_LENGTH_QUARTERS } from '../../src/engine/constants';
import { runQuarter } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { GameState, PlayerAction } from '../../src/engine/types';

// Scripted strategies for the balance harness. Each plays a straightforward,
// human-plausible version of one strategic identity — if a scripted policy
// can win, a thinking player can too.

export type Policy = (state: GameState, quarter: number) => PlayerAction[];

export interface PlaythroughQuarter {
  quarter: number;
  cash: number;
  trust: number;
  hype: number;
  ecosystem: number;
  benchmarkRank: number;
  pricePerfRank: number;
  revenue: number;
}

export function playGame(
  policy: Policy,
  quarters = GAME_LENGTH_QUARTERS,
): { state: GameState; log: PlaythroughQuarter[] } {
  let state = createInitialState(7);
  state = { ...state, eventsEnabled: false }; // deterministic balance check
  const log: PlaythroughQuarter[] = [];
  for (let q = 1; q <= quarters; q++) {
    const result = runQuarter(state, policy(state, q));
    state = result.state;
    const cashTrace = result.report.traces.find((t) => t.metric === 'cash');
    const revenue =
      cashTrace?.contributions
        .filter((c) => c.source.startsWith('serving:'))
        .reduce((a, c) => a + c.amount, 0) ?? 0;
    log.push({
      quarter: q,
      cash: state.company.cash,
      trust: state.company.trust,
      hype: state.company.hype,
      ecosystem: state.company.ecosystem,
      benchmarkRank: result.report.benchmarkRank,
      pricePerfRank: result.report.pricePerfRank,
      revenue,
    });
    if (state.company.cash < 0) break;
  }
  return { state, log };
}

function _continueResearch(state: GameState, chain: string[]): PlayerAction[] {
  if (state.research.focusNodeId) return [];
  const next = chain.find((id) => !state.research.unlocked.includes(id));
  return next ? [{ type: 'setResearchFocus', nodeId: next }] : [];
}

function _acceptAnyOffer(state: GameState): PlayerAction[] {
  return state.pendingOffer ? [{ type: 'acceptFunding' }] : [];
}

/** Chase SOTA: one huge pretrain, efficiency research, fund the burn. */
export const frontierPolicy: Policy = (state, quarter) => {
  const actions: PlayerAction[] = [..._acceptAnyOffer(state)];
  if (quarter === 1) {
    actions.push(
      { type: 'buyCompute', units: 100 },
      { type: 'setResearchCompute', units: 15 },
      { type: 'setResearchFocus', nodeId: 'scalingRecipes' },
      { type: 'startPretrain', name: 'Titan', targetCompute: 1450, computePerQuarter: 145 },
    );
  } else {
    actions.push(..._continueResearch(state, ['scalingRecipes', 'syntheticData', 'moe']));
  }
  const titan = state.models.find((m) => m.name === 'Titan' && m.status === 'ready');
  if (titan) {
    actions.push({ type: 'deploy', modelId: titan.id, price: 15, allocatedCompute: 80 });
  }
  return actions;
};

/** Win capability-per-dollar: modest base model, distill a cheap serving model. */
export const cheapPolicy: Policy = (state, quarter) => {
  const actions: PlayerAction[] = [..._acceptAnyOffer(state)];
  if (quarter === 1) {
    actions.push(
      { type: 'buyCompute', units: 60 },
      { type: 'setResearchCompute', units: 25 },
      { type: 'setResearchFocus', nodeId: 'quantization' },
      { type: 'startPretrain', name: 'Base', targetCompute: 600, computePerQuarter: 75 },
    );
  } else if (state.research.unlocked.includes('distillation')) {
    // Research done: free those compute units for the distill run.
    if (state.research.computePerQuarter > 0) {
      actions.push({ type: 'setResearchCompute', units: 0 });
    }
  } else {
    actions.push(..._continueResearch(state, ['quantization', 'rlhfStack', 'distillation']));
  }
  const base = state.models.find((m) => m.name === 'Base');
  if (base?.status === 'ready') {
    actions.push({ type: 'deploy', modelId: base.id, price: 3, allocatedCompute: 50 });
  }
  const canDistill =
    state.research.unlocked.includes('distillation') &&
    base &&
    (base.status === 'serving' || base.status === 'ready') &&
    !state.models.some((m) => m.name === 'Mini') &&
    !state.trainingRuns.some((r) => r.kind === 'distill');
  if (canDistill) {
    actions.push({ type: 'distill', sourceModelId: base.id, name: 'Mini' });
  }
  const mini = state.models.find((m) => m.name === 'Mini' && m.status === 'ready');
  if (mini) {
    actions.push({ type: 'deploy', modelId: mini.id, price: 1.2, allocatedCompute: 20 });
  }
  return actions;
};

/** Give the weights away: train a solid model, open it, open the old one too. */
export const openPolicy: Policy = (state, quarter) => {
  const actions: PlayerAction[] = [..._acceptAnyOffer(state)];
  if (quarter === 1) {
    actions.push(
      { type: 'buyCompute', units: 55 },
      { type: 'setResearchCompute', units: 15 },
      { type: 'setResearchFocus', nodeId: 'scalingRecipes' },
      { type: 'startPretrain', name: 'Libre', targetCompute: 700, computePerQuarter: 100 },
    );
  } else {
    actions.push(..._continueResearch(state, ['scalingRecipes', 'syntheticData']));
  }
  const libre = state.models.find((m) => m.name === 'Libre');
  if (libre?.status === 'ready') {
    actions.push({ type: 'deploy', modelId: libre.id, price: 8, allocatedCompute: 60 });
  }
  if (libre?.status === 'serving') {
    actions.push({ type: 'releaseOpenWeights', modelId: libre.id });
  }
  const nova = state.models.find((m) => m.id === 'nova-1');
  if (libre?.status === 'openWeights' && nova?.status === 'serving') {
    actions.push({ type: 'releaseOpenWeights', modelId: 'nova-1' });
  }
  return actions;
};

/** Never drop a request: modest second model, generous allocation, premium price. */
export const enterprisePolicy: Policy = (state, quarter) => {
  const actions: PlayerAction[] = [];
  if (quarter === 1) {
    actions.push(
      { type: 'setPrice', modelId: 'nova-1', price: 14 },
      { type: 'startPretrain', name: 'Steady', targetCompute: 400, computePerQuarter: 50 },
    );
  }
  const steady = state.models.find((m) => m.name === 'Steady');
  if (steady?.status === 'ready') {
    actions.push(
      { type: 'deploy', modelId: steady.id, price: 14, allocatedCompute: 30 },
      { type: 'setAllocation', modelId: 'nova-1', allocatedCompute: 60 },
    );
  }
  return actions;
};

/** Degenerate: starve inference to train a monster. Should collapse. */
export const starveInferencePolicy: Policy = (state, quarter) => {
  if (quarter === 1) {
    return [
      { type: 'setAllocation', modelId: 'nova-1', allocatedCompute: 5 },
      { type: 'startPretrain', name: 'Moloch', targetCompute: 1140, computePerQuarter: 95 },
    ];
  }
  return [];
};

/** Degenerate: do nothing at all. Should drift into irrelevance. */
export const doNothingPolicy: Policy = () => [];

import {
  DAYS_PER_QUARTER,
  GAME_LENGTH_QUARTERS,
  PRICE_ELASTICITY,
  REFERENCE_PRICE,
  RESEARCH_DOLLARS_PER_POINT,
  TOKENS_PER_GPU_QUARTER,
} from '../engine/constants';
import { runDay } from '../engine/simulation';
import { createInitialState } from '../engine/state';
import type { GameState, PlayerAction } from '../engine/types';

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
  marketShare: number;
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
    let result = runDay(state, policy(state, q));
    while (!result.quarterReport) {
      result = runDay(result.state, []);
    }
    state = result.state;
    const cashTrace = result.quarterReport.traces.find((t) => t.metric === 'cash');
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
      benchmarkRank: result.quarterReport.benchmarkRank,
      pricePerfRank: result.quarterReport.pricePerfRank,
      marketShare: result.dayStats.marketShare,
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

function _researchBudget(pointsPerQuarter: number): PlayerAction {
  return {
    type: 'setResearchBudget',
    dollarsPerQuarter: pointsPerQuarter * RESEARCH_DOLLARS_PER_POINT,
  };
}

/** Chase SOTA: one huge pretrain, efficiency research, fund the burn, and
 * maintain enough rented capacity to serve while the frontier run advances. */
export const frontierPolicy: Policy = (state, quarter) => {
  const actions: PlayerAction[] = [..._acceptAnyOffer(state)];
  if (quarter === 1) {
    actions.push(
      { type: 'buyGpus', count: 100 },
      { type: 'setRentedGpus', count: 150 },
      _researchBudget(15),
      { type: 'setResearchFocus', nodeId: 'scalingRecipes' },
      { type: 'startPretrain', name: 'Titan', targetGpuDays: 40_000, reservedGpus: 145 },
    );
  } else {
    actions.push(..._continueResearch(state, ['scalingRecipes', 'syntheticData', 'moe']));
    // GPUs bought in Q1 arrive after the lead time; push the reservation
    // back up once the fleet can support it.
    const titanRun = state.trainingRuns[0];
    if (titanRun && titanRun.reservedGpus < 145) {
      actions.push({ type: 'setTrainingReservation', runId: titanRun.id, reservedGpus: 145 });
    }
  }
  const titan = state.models.find((m) => m.name === 'Titan' && m.status === 'ready');
  if (titan) {
    actions.push({ type: 'deploy', modelId: titan.id, price: 15 });
  }
  return actions;
};

/** Win capability-per-dollar: modest base model, distill a cheap serving model. */
export const cheapPolicy: Policy = (state, quarter) => {
  const actions: PlayerAction[] = [..._acceptAnyOffer(state)];
  if (quarter === 1) {
    actions.push(
      { type: 'buyGpus', count: 60 },
      _researchBudget(25),
      { type: 'setResearchFocus', nodeId: 'quantization' },
      { type: 'startPretrain', name: 'Base', targetGpuDays: 600, reservedGpus: 75 },
    );
  } else if (state.research.unlocked.includes('distillation')) {
    if (state.research.budgetPerQuarter > 0) {
      actions.push({ type: 'setResearchBudget', dollarsPerQuarter: 0 });
    }
  } else {
    actions.push(..._continueResearch(state, ['quantization', 'rlhfStack', 'distillation']));
  }
  const base = state.models.find((m) => m.name === 'Base');
  if (base?.status === 'ready') {
    actions.push({ type: 'deploy', modelId: base.id, price: 3 });
  }
  const canDistill =
    state.research.unlocked.includes('distillation') &&
    base &&
    (base.status === 'serving' || base.status === 'ready') &&
    !state.models.some((m) => m.name === 'Mini') &&
    !state.trainingRuns.some((r) => r.kind === 'distill');
  if (canDistill) {
    actions.push({ type: 'distill', sourceModelId: base.id, name: 'Mini', reservedGpus: 60 });
  }
  const mini = state.models.find((m) => m.name === 'Mini' && m.status === 'ready');
  if (mini) {
    actions.push({ type: 'deploy', modelId: mini.id, price: 1.2 });
  }
  return actions;
};

/** Give the weights away: train a solid model, open it, open the old one too. */
export const openPolicy: Policy = (state, quarter) => {
  const actions: PlayerAction[] = [..._acceptAnyOffer(state)];
  if (quarter === 1) {
    actions.push(
      { type: 'buyGpus', count: 55 },
      _researchBudget(15),
      { type: 'setResearchFocus', nodeId: 'scalingRecipes' },
      { type: 'startPretrain', name: 'Libre', targetGpuDays: 700, reservedGpus: 100 },
    );
  } else {
    actions.push(..._continueResearch(state, ['scalingRecipes', 'syntheticData']));
  }
  const libre = state.models.find((m) => m.name === 'Libre');
  if (libre?.status === 'ready') {
    actions.push({ type: 'deploy', modelId: libre.id, price: 8 });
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

/** Reliability first: keep serving capacity ~40% ahead of elastic demand,
 * counting GPUs already on order — the TAM tailwind never outruns the fleet. */
function _capacityTopUp(state: GameState): PlayerAction[] {
  const perGpuDay = TOKENS_PER_GPU_QUARTER / DAYS_PER_QUARTER;
  const demandPerDay = state.models
    .filter((m) => m.status === 'serving')
    .reduce(
      (sum, m) =>
        sum +
        (m.demandBase / DAYS_PER_QUARTER) *
          (REFERENCE_PRICE / Math.max(m.price, 0.01)) ** PRICE_ELASTICITY,
      0,
    );
  const incoming = state.pendingGpuDeliveries.reduce((sum, d) => sum + d.count, 0);
  const target = Math.ceil((demandPerDay / perGpuDay) * 1.4);
  const shortfall = target - state.company.gpus - incoming;
  return shortfall > 0 ? [{ type: 'buyGpus', count: shortfall }] : [];
}

/** Never drop a request: modest second model, generous allocation, premium price. */
export const enterprisePolicy: Policy = (state, quarter) => {
  const actions: PlayerAction[] = [..._capacityTopUp(state)];
  if (quarter === 1) {
    actions.push(
      { type: 'setPrice', modelId: 'nova-1', price: 14 },
      { type: 'startPretrain', name: 'Steady', targetGpuDays: 400, reservedGpus: 50 },
    );
  }
  const steady = state.models.find((m) => m.name === 'Steady');
  if (steady?.status === 'ready') {
    actions.push({ type: 'deploy', modelId: steady.id, price: 14 });
  }
  return actions;
};

/** The failure gradient: one competent model, shipped early, then nothing.
 * A fixed fleet, no research, no second run, no price move — the lab keeps
 * the lights on while the market grows past it. Survives; earns nothing. */
export const mediocrePolicy: Policy = (state, quarter) => {
  const actions: PlayerAction[] = [..._acceptAnyOffer(state)];
  if (quarter === 1) {
    actions.push(
      { type: 'startPretrain', name: 'Adequate', targetGpuDays: 900, reservedGpus: 40 },
    );
  }
  const successor = state.models.find((m) => m.name === 'Adequate');
  if (successor?.status === 'ready') {
    actions.push({ type: 'deploy', modelId: successor.id, price: 6 });
  }
  return actions;
};

/** Degenerate: starve inference to train a monster. Should collapse. */
export const starveInferencePolicy: Policy = (_state, quarter) => {
  if (quarter === 1) {
    return [
      { type: 'startPretrain', name: 'Moloch', targetGpuDays: 1_000_000, reservedGpus: 95 },
    ];
  }
  return [];
};

/** Degenerate: do nothing at all. Should drift into irrelevance. */
export const doNothingPolicy: Policy = () => [];

/** Every policy the headless harness can drive, keyed by its CLI id. */
export const POLICIES: Record<string, Policy> = {
  frontier: frontierPolicy,
  cheap: cheapPolicy,
  open: openPolicy,
  enterprise: enterprisePolicy,
  mediocre: mediocrePolicy,
  'starve-inference': starveInferencePolicy,
  'do-nothing': doNothingPolicy,
};

export const POLICY_IDS = Object.keys(POLICIES);

export function policyById(id: string): Policy {
  const policy = POLICIES[id];
  if (!policy) {
    throw new Error(
      `unknown policy "${id}" (known: ${POLICY_IDS.join(', ')})`,
    );
  }
  return policy;
}

import {
  GAME_LENGTH_QUARTERS,
  RESEARCH_DOLLARS_PER_POINT,
} from '../engine/constants';
import {
  LEGACY_V06_RULESET_ID,
  V07_RULESET_ID,
  resolveRuleset,
} from '../engine/core/rules';

import { runDay } from '../engine/simulation';
import { createInitialState, currentDay } from '../engine/state';
import type { DayStats, GameState, PlayerAction } from '../engine/types';
import {
  adaptHarnessModelLabActions,
  harnessModelDeploymentPrice,
} from './modelLaboratoryPolicy';

// Scripted strategies for the balance harness. Each plays a straightforward,
// human-plausible version of one strategic identity — if a scripted policy
// can win, a thinking player can too.

/**
 * A scripted identity. `lastDay` is the most recent settled day's own
 * dashboard — the same numbers a player reads before deciding — and is absent
 * only on the very first tick. Since Cycle 1 it is the *only* honest capacity
 * signal: `demandBase` is what the market would ask for uncontested, and a
 * contested, TAM-capped market rarely gives you all of it.
 */
export type Policy = (
  state: GameState,
  quarter: number,
  lastDay?: DayStats,
) => PlayerAction[];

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
  // This small quarter-driven harness freezes the historical v0.6 strategy
  // regression. Current v0.7 certification uses runAutoplay, whose daily
  // resource hook composes research, talent, and finance actions.
  let state = createInitialState(7, {
    rulesetId: LEGACY_V06_RULESET_ID,
  });
  state = { ...state, eventsEnabled: false }; // deterministic balance check
  const log: PlaythroughQuarter[] = [];
  let lastDay: DayStats | undefined;
  for (let q = 1; q <= quarters; q++) {
    let result = runDay(state, policy(state, q, lastDay));
    while (!result.quarterReport) {
      result = runDay(result.state, []);
    }
    lastDay = result.dayStats;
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

/** Rent only the racks a training burst still needs after the settled serving
 * book and today's owned/rented fleet are protected. */
function _trainingBurstRentals(
  state: GameState,
  lastDay: DayStats | undefined,
  reservedGpus: number,
): number {
  const servingNeed = lastDay
    ? Math.ceil(
        lastDay.gpusServing /
          Math.max(0.05, 1 - lastDay.degradation),
      )
    : 0;
  return Math.max(
    0,
    reservedGpus +
      servingNeed -
      state.company.gpus -
      state.company.rentedGpus,
  );
}

/**
 * Rent for bursts, own for the long haul.
 *
 * That is the compute market's own advice (see `GPU_RENT_PER_QUARTER`), and
 * Cycle 2 makes ignoring it fatal: a TAM-capped market will not pay for a
 * training fleet you keep through eight quarters of serving. Every identity
 * hands rented capacity back the moment no run needs it.
 */
function _releaseIdleRentals(state: GameState): PlayerAction[] {
  if (state.company.rentedGpus <= 0 || state.trainingRuns.length > 0) {
    return [];
  }
  return [{ type: 'setRentedGpus', count: 0 }];
}

/** Has this lab already built (or started building) a model by this name? */
function _hasModel(state: GameState, name: string): boolean {
  return state.models.some((model) => model.name === name);
}

/**
 * Buy owned capacity only when the book you are actually being handed has
 * outgrown the fleet, with `headroom` to spare. Sizing to `demandBase` — what
 * the market would ask for if nobody else existed — is how a lab ends up
 * paying opex on a fleet twice the size of the one it serves with.
 */
function _ownCapacityTopUp(
  state: GameState,
  lastDay: DayStats | undefined,
  headroom: number,
): PlayerAction[] {
  if (!lastDay) {
    return [];
  }
  if (
    resolveRuleset(state).finance.mode === 'startup-rounds' &&
    state.gpuMarket.producer.queue.some(
      (order) => order.buyerId === 'player',
    )
  ) {
    return [];
  }
  const busyGpus = lastDay.gpusServing / Math.max(0.05, 1 - lastDay.degradation);
  // Compute market v2: capacity you have already committed to is now in two
  // places — shipped and on the road, or still standing in the producer's
  // queue. A policy that counted only the first would re-order the same racks
  // every quarter it waited for them.
  const inTransit = state.pendingGpuDeliveries.reduce((sum, d) => sum + d.count, 0);
  const onOrder = state.gpuMarket.producer.queue
    .filter((order) => order.buyerId === 'player')
    .reduce((sum, order) => sum + order.units, 0);
  const shortfall =
    Math.ceil(busyGpus * headroom) - state.company.gpus - inTransit - onOrder;
  return shortfall > 0 ? [{ type: 'buyGpus', count: shortfall }] : [];
}

/** Chase SOTA: one huge pretrain, efficiency research, fund the burn, and rent
 * the training fleet for exactly as long as a run needs it. A frontier lab
 * that stops shipping stops being a frontier lab, so a successor goes on the
 * board mid-game and lands before the final quarter's books close. */
export const frontierPolicy: Policy = (state, quarter, lastDay) => {
  const currentUserData = _currentUserDataActions(state);
  const actions: PlayerAction[] = [
    ..._frontierCommercialActions(state, quarter),
    ..._acceptAnyOffer(state),
  ];
  const richModelLab = resolveRuleset(state).modelLab.enabled;
  if (quarter === 1) {
    // Current cohort demand stays within the opening 100 racks through Q12.
    // The 110-rack build rental already keeps Titan's 145-rack plan on
    // schedule, so a current-rules lab does not buy 50 permanently idle racks.
    // Tagged legacy runs keep the exact historical purchase and action order.
    if (!currentUserData) {
      actions.push({ type: 'buyGpus', count: richModelLab ? 50 : 100 });
    }
    actions.push(
      { type: 'setRentedGpus', count: FRONTIER_BUILD_RENTALS },
      // Nova-1 is capability 30 and it is the only thing this lab has to sell
      // for the next three quarters. At the reference price it sells nothing:
      // since balance pass 2 the professional segments buy on capability, so a
      // weak model's only remaining customer is the price-hungry massMarket,
      // and it has to be priced for them. See FRONTIER_BUILD_PRICE.
      { type: 'setPrice', modelId: 'nova-1', price: FRONTIER_BUILD_PRICE },
      _researchBudget(15),
      { type: 'setResearchFocus', nodeId: 'scalingRecipes' },
      { type: 'startPretrain', name: 'Titan', targetGpuDays: TITAN_GPU_DAYS, reservedGpus: 145 },
    );
  } else {
    actions.push(..._continueResearch(state, ['scalingRecipes', 'syntheticData', 'moe']));
    // GPUs bought in Q1 arrive after the lead time; push the reservation
    // back up once the fleet can support it.
    const titanRun = state.trainingRuns[0];
    if (titanRun && !titanRun.plan && titanRun.reservedGpus < 145) {
      actions.push({ type: 'setTrainingReservation', runId: titanRun.id, reservedGpus: 145 });
    }
    // The successor is paid for with a rental burst, so the owned fleet keeps
    // serving customers throughout instead of funding the run.
    if (
      quarter >= FRONTIER_SUCCESSOR_QUARTER &&
      !_hasModel(state, 'Titan-2') &&
      state.trainingRuns.length === 0
    ) {
      actions.push({
        type: 'startPretrain',
        name: 'Titan-2',
        targetGpuDays: 45_000,
        reservedGpus: 150,
        rentGpusForRun: _trainingBurstRentals(state, lastDay, 150),
      });
    }
    const titan2 = state.models.find((model) => model.name === 'Titan-2');
    const titan2Run = titan2
      ? state.trainingRuns.find((run) => run.modelId === titan2.id)
      : undefined;
    if (richModelLab && titan2Run && lastDay) {
      const servingNeed = Math.ceil(
        lastDay.gpusServing / Math.max(0.05, 1 - lastDay.degradation),
      );
      const requiredRentals = Math.max(
        0,
        FRONTIER_SUCCESSOR_TARGET_GPUS + servingNeed - state.company.gpus,
      );
      if (requiredRentals !== state.company.rentedGpus) {
        actions.push({ type: 'setRentedGpus', count: requiredRentals });
      }
    }
    actions.push(..._releaseIdleRentals(state));
    if (
      richModelLab &&
      titan2 &&
      (titan2.status === 'ready' || titan2.status === 'serving') &&
      !titan2Run
    ) {
      actions.push(..._ownCapacityTopUp(state, lastDay, 1));
    }
  }
  for (const name of ['Titan', 'Titan-2']) {
    const model = state.models.find((m) => m.name === name && m.status === 'ready');
    const launchQuarter =
      name === 'Titan'
        ? FRONTIER_FIRST_LAUNCH_QUARTER
        : FRONTIER_SUCCESSOR_LAUNCH_QUARTER;
    if (model && (!richModelLab || quarter >= launchQuarter)) {
      actions.push({
        type: 'deploy',
        modelId: model.id,
        price: currentUserData
          ? FRONTIER_V06_API_PRICE
          : harnessModelDeploymentPrice(state, 'frontier', FRONTIER_PRICE),
      });
      const nova = state.models.find(
        (candidate) => candidate.id === 'nova-1' && candidate.status === 'serving',
      );
      if (richModelLab && name === 'Titan' && nova) {
        actions.push({ type: 'deprecate', modelId: nova.id });
      }
    }
  }
  return adaptHarnessModelLabActions(state, actions, 'frontier');
};

/** Late enough that Titan is serving and paying for it, early enough that the
 * successor's rental burst is over before the Q12 books close. */
const FRONTIER_SUCCESSOR_QUARTER = 5;
const FRONTIER_FIRST_LAUNCH_QUARTER = 4;
const FRONTIER_SUCCESSOR_LAUNCH_QUARTER = 10;
const FRONTIER_SUCCESSOR_TARGET_GPUS = 150;

/**
 * Racks rented through the Titan build.
 *
 * 150 -> 110 in balance pass 2. Titan reserves 145 and the owned fleet is 100
 * until the Q1 order lands, so 110 already covers the run with racks to spare
 * for the book; the other 40 were three quarters of rent ($750K a quarter)
 * against a book this lab does not have yet. That was survivable while its
 * opening model still sold to enterprises; it is not survivable now that the
 * professional segments buy on capability and Nova-1 is capability 30.
 */
const FRONTIER_BUILD_RENTALS = 110;

/**
 * Titan's legacy compute budget.
 *
 * 40,000 -> 34,000 in balance pass 2. On 145 reserved racks that is 234 days
 * instead of 276 — the difference between a first model that goes on sale at
 * the start of Q4 and one that goes on sale at the start of Q5. It costs 1.4
 * capability points (90.6 rather than 92.0), and it buys the quarter in which
 * this lab is actually the best thing on the board: FrontierMax passes 90.6 in
 * Q5 and takes the lead back, and Titan-2 answers in Q9. A frontier lab that
 * holds a finished model for a quarter to make it 1.4 points better has
 * misunderstood which of those two things the market pays for.
 *
 * The v0.5 harness adapter converts the first rich Titan plan to a
 * compute-optimal 29,000 GPU-day plan with weighted idle allocation. This
 * constant stays exact for v0.4 replay compatibility.
 */
const TITAN_GPU_DAYS = 34_000;

/** What Nova-1 sells for while Titan trains. massMarket elasticity is 1.8, so
 * a 40% cut is roughly 2.7x the appeal there — the difference between a token
 * book worth having through the build and one worth nothing. */
const FRONTIER_BUILD_PRICE = 6;

/**
 * What Titan sells for.
 *
 * $15 -> $22 in balance pass 2. Enterprise elasticity is 0.5 now, so a 47%
 * price rise costs a capability-95 model 17% of its enterprise appeal and 29%
 * of its developer appeal — and it is not remotely capacity-constrained at
 * either price, so the extra margin lands whole. The competing frontier lab
 * lists at $45; $22 is still the value end of the frontier, which is the point
 * of being the player.
 */
const FRONTIER_PRICE = 22;

/**
 * Win capability-per-dollar without distillation.
 *
 * Until 2026-07-28 this identity was a distillation script: train a big
 * teacher, spend a tenth of its compute on a quarter-sized student, sell the
 * student for $1.75. Distillation is parked (constants.ts
 * DISTILLATION_ENABLED), so the cheap lab now buys the same thing the honest
 * way — it *trains* small.
 *
 * A 2.5B model serves four tokens per GPU for every one a 10B model serves,
 * which was always where the cheap identity's margin came from; the difference
 * is that the parameter discount now costs capability instead of being free.
 * The scaling law charges (paramsB/10)^0.5 inside the log, so a quarter-sized
 * model gives up 6 capability points against the same compute — recoverable by
 * spending more compute, which is exactly the tradeoff a value lab should be
 * making. The research chain answers the other half: throughput research is
 * what lets one GPU carry the volume a $2 price tag brings in.
 */
const CHEAP_RESEARCH = [
  'quantization',
  'speculativeDecoding',
  'scalingRecipes',
  'moe',
];

/** A quarter of the reference size: the serving economics distillation used to
 * hand out for a tenth of the compute, now paid for at the training desk. */
const CHEAP_PARAMS_B = 2.5;

/**
 * The price the whole identity rests on. One tier now, not a $7 teacher over a
 * $1.75 student: a small model has nothing to be the premium half of.
 *
 * $2.50 -> $2.10 in balance pass 2, and the reason is on the price/performance
 * board rather than in the bank. CheapMind now trains small too (2.75B) and
 * climbs to capability 72 instead of stalling at 62, which puts it at 37 points
 * per dollar; this identity's Base-2 lands at 83.5, so $2.50 was 33 and *second
 * place*. A value lab that has been beaten on capability per dollar and does
 * not answer is not playing its own game. $2.10 is 40 points per dollar — clear
 * of CheapMind's ceiling with room for the seed spread, and the volume the
 * elastic massMarket returns for the cut covers most of the revenue.
 */
const CHEAP_PRICE = 2.1;

export const cheapPolicy: Policy = (state, quarter, lastDay) => {
  const actions: PlayerAction[] = [
    ..._cheapCommercialActions(state),
    ..._acceptAnyOffer(state),
  ];
  if (quarter === 1) {
    actions.push(
      // Throughput first: it compounds over every token the low price sells.
      _researchBudget(40),
      { type: 'setResearchFocus', nodeId: 'quantization' },
      {
        type: 'startPretrain',
        name: 'Base',
        targetGpuDays: 16_000,
        reservedGpus: 90,
        paramsB: CHEAP_PARAMS_B,
        // Rent the run, keep the owned fleet on customers.
        rentGpusForRun: 60,
      },
    );
  } else if (CHEAP_RESEARCH.every((id) => state.research.unlocked.includes(id))) {
    if (state.research.budgetPerQuarter > 0) {
      actions.push({ type: 'setResearchBudget', dollarsPerQuarter: 0 });
    }
  } else {
    actions.push(..._continueResearch(state, CHEAP_RESEARCH));
  }
  // A second generation, on the same clock the other three identities use.
  // One Q1 model and eleven quarters of coasting was survivable while
  // CheapMind was giving half its book away; against a competitor that serves
  // all of it, a value lab that never ships again is not a value lab.
  if (
    quarter >= CHEAP_SUCCESSOR_QUARTER &&
    !_hasModel(state, 'Base-2') &&
    state.trainingRuns.length === 0
  ) {
    actions.push({
      type: 'startPretrain',
      name: 'Base-2',
      targetGpuDays: 30_000,
      reservedGpus: 90,
      paramsB: CHEAP_PARAMS_B,
      rentGpusForRun: 90,
    });
  }
  for (const name of ['Base', 'Base-2']) {
    const model = state.models.find((m) => m.name === name);
    if (model?.status === 'ready') {
      actions.push({
        type: 'deploy',
        modelId: model.id,
        price: harnessModelDeploymentPrice(state, 'cheap', CHEAP_PRICE),
      });
    }
  }
  if (quarter > 1) {
    actions.push(
      ..._ownCapacityTopUp(state, lastDay, 1.15),
      ..._releaseIdleRentals(state),
    );
  }
  return adaptHarnessModelLabActions(state, actions, 'cheap');
};

/** Late enough that Base has paid for itself and the throughput chain is
 * unlocked, early enough that the successor is selling before the final books
 * close. */
const CHEAP_SUCCESSOR_QUARTER = 6;

/** Give the weights away: train a model worth having, open it, and open the
 * old one too. An open lab lives on the ecosystem its releases compound, so it
 * ships a second generation rather than opening one Q1 model and coasting. */
export const openPolicy: Policy = (state, quarter, lastDay) => {
  const actions: PlayerAction[] = [..._acceptAnyOffer(state)];
  if (quarter === 1) {
    actions.push(
      _researchBudget(15),
      { type: 'setResearchFocus', nodeId: 'scalingRecipes' },
      {
        type: 'startPretrain',
        name: 'Libre',
        targetGpuDays: 5_000,
        reservedGpus: 90,
        rentGpusForRun: 60,
      },
    );
  } else {
    actions.push(..._continueResearch(state, ['scalingRecipes', 'syntheticData']));
    if (
      quarter >= OPEN_SUCCESSOR_QUARTER &&
      !_hasModel(state, 'Libre-2') &&
      state.trainingRuns.length === 0
    ) {
      actions.push({
        type: 'startPretrain',
        name: 'Libre-2',
        targetGpuDays: 20_000,
        reservedGpus: 120,
        rentGpusForRun: 120,
      });
    }
    actions.push(
      ..._ownCapacityTopUp(state, lastDay, 1.15),
      ..._releaseIdleRentals(state),
    );
  }
  for (const name of ['Libre', 'Libre-2']) {
    const model = state.models.find((m) => m.name === name);
    if (model?.status === 'ready') {
      actions.push({ type: 'deploy', modelId: model.id, price: OPEN_PRICE });
      actions.push(..._openSupportContractActions(state, model.id));
    }
    if (model?.status === 'serving') {
      actions.push({ type: 'releaseOpenWeights', modelId: model.id });
    }
  }
  const libre = state.models.find((m) => m.name === 'Libre');
  const nova = state.models.find((m) => m.id === 'nova-1');
  if (libre?.status === 'openWeights' && nova?.status === 'serving') {
    actions.push({ type: 'releaseOpenWeights', modelId: 'nova-1' });
  }
  return adaptHarnessModelLabActions(state, actions, 'open');
};

/** Late enough that Libre's ecosystem has compounded, early enough that the
 * successor is open and earning before the final books close. */
const OPEN_SUCCESSOR_QUARTER = 5;

/**
 * What the open lab charges for API access to weights it gives away.
 *
 * $8 -> $11 in balance pass 2. This identity runs its API book 15% degraded —
 * more demand than fleet — so price is pure margin here, and at capability 86
 * against enterprise elasticity 0.5 the rise costs 15% of the appeal it cannot
 * serve anyway. At $8 the crown turned on a rounding error: seed 3 closed Q12
 * at -$673/day and lost `openEcosystem` on the sound-books gate with ecosystem
 * 96 out of a required 40.
 */
const OPEN_PRICE = 11;

/** Never drop a request: premium price, a reliability-grade model, and enough
 * owned capacity to serve every token the market actually hands over — with
 * headroom, because an outage costs this identity more than a GPU does. */
export const enterprisePolicy: Policy = (state, quarter, lastDay) => {
  const enterprisePrice = _currentUserDataActions(state)
    ? ENTERPRISE_V06_API_PRICE
    : ENTERPRISE_PRICE;
  const actions: PlayerAction[] = [
    ..._enterpriseCommercialActions(state, quarter),
    ..._acceptAnyOffer(state),
  ];
  if (quarter === 1) {
    actions.push(
      { type: 'setPrice', modelId: 'nova-1', price: enterprisePrice },
      {
        type: 'startPretrain',
        name: 'Steady',
        targetGpuDays: 4_000,
        reservedGpus: 90,
        rentGpusForRun: 60,
      },
    );
  } else {
    if (
      quarter >= ENTERPRISE_SUCCESSOR_QUARTER &&
      !_hasModel(state, 'Steady-2') &&
      state.trainingRuns.length === 0
    ) {
      actions.push({
        type: 'startPretrain',
        name: 'Steady-2',
        targetGpuDays: 15_000,
        reservedGpus: 110,
        rentGpusForRun: 110,
      });
    }
    actions.push(
      ..._ownCapacityTopUp(state, lastDay, ENTERPRISE_CAPACITY_HEADROOM),
      ..._releaseIdleRentals(state),
    );
  }
  for (const name of ['Steady', 'Steady-2']) {
    const model = state.models.find((m) => m.name === name && m.status === 'ready');
    if (model) {
      actions.push({ type: 'deploy', modelId: model.id, price: enterprisePrice });
      actions.push(..._enterpriseContractActions(state, model.id));
    }
  }
  return adaptHarnessModelLabActions(state, actions, 'enterprise');
};

/** One reliability-grade generation is a product; two is a platform. */
const ENTERPRISE_SUCCESSOR_QUARTER = 5;

/**
 * Fleet this identity keeps against the book it is actually handed.
 *
 * 1.8 -> 2.2 in balance pass 2. The whole doctrine is "never drop a request",
 * and at 1.8 it was still shedding about 5% of its book to capacity — which is
 * survivable for revenue and not survivable for the crown, because trust is
 * rebuilt at 2 points a quarter and the bar is exactly 70. Seed 8 closed Q12 at
 * trust 69.98 with $35K/day and 19% share and took `alsoRan`. A lab whose
 * product is reliability buys the racks.
 */
const ENTERPRISE_CAPACITY_HEADROOM = 1.8;

/**
 * What the reliability lab charges.
 *
 * $14 -> $16 in balance pass 2, and it is the *reliability* fix, not a greed
 * one. At $14 this identity was handed more book than its fleet could carry and
 * shed about 5% of it every day; trust rebuilds at 2 points a quarter against a
 * bar of exactly 70, and seed 8 closed Q12 at 69.98 and took `alsoRan` with
 * $35K/day in the bank. Buying the racks instead costs $60K each and bankrupted
 * a seed. Enterprise elasticity is 0.5 now, so a 14% rise costs 6% of the
 * appeal it could not serve anyway — the book shrinks to the fleet, the outages
 * stop, and the margin goes up. Charging what a reliable product is worth is
 * the enterprise doctrine, not a departure from it. Measured across seeds 1-8:
 * $14 = 22% share, $38K/day, one seed short of the trust bar; $16 = 10.4%
 * share, $14.3K/day, trust pinned at its 72 ceiling on every seed; $20 = 6.2%
 * share and $5.3K/day on metered API revenue alone. Current v0.6 uses that
 * $20 reliability signal with the aggregate contract below; the API-only
 * result was not a complete enterprise business.
 */
const ENTERPRISE_PRICE = 16;

function _playerDataEconomy(state: GameState) {
  return state.dataEconomy.actors.find((actor) => actor.actorId === 'player');
}

function _currentUserDataActions(state: GameState): boolean {
  const rules = resolveRuleset(state);
  return rules.users.enabled && rules.dataEconomy.enabled;
}

interface PaidApiPackageTerms {
  readonly pricePerMonth: number;
  readonly includedTokens: number;
  readonly overagePrice: number;
  readonly dataPolicyId: string;
}

/** Publish one successor for each current paid API slot in a segment. Existing
 * cohorts keep their accepted plan; this only changes the offer for new or
 * switching users. */
function _repricePaidApiSegment(
  state: GameState,
  segmentId: 'developers' | 'massMarket',
  terms: PaidApiPackageTerms,
): PlayerAction[] {
  const actor = _playerDataEconomy(state);
  if (!actor) return [];
  const day = currentDay(state);
  const superseded = new Set(
    actor.subscriptionPriceChanges.map(
      (fact) => fact.previousSubscriptionPlanId,
    ),
  );
  return actor.subscriptionPlans
    .filter(
      (plan) =>
        plan.kind === 'paid-api' &&
        plan.segmentId === segmentId &&
        !superseded.has(plan.id) &&
        plan.startsDay <= day &&
        plan.expiresDay >= day &&
        (plan.pricePerMonth !== terms.pricePerMonth ||
          plan.includedTokens !== terms.includedTokens ||
          plan.overagePrice !== terms.overagePrice ||
          plan.dataPolicyId !== terms.dataPolicyId),
    )
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((plan) => ({
      type: 'repriceSubscriptionOffer' as const,
      subscriptionPlanId: plan.id,
      pricePerMonth: terms.pricePerMonth,
      includedTokens: terms.includedTokens,
      overagePrice: terms.overagePrice,
      durationDays: Math.max(1, plan.expiresDay - day + 1),
      dataPolicyId: terms.dataPolicyId,
    }));
}

const FRONTIER_PROFESSIONAL_PACKAGE: PaidApiPackageTerms = {
  // The rich frontier adapter lists at $48/M. On the finite v0.6 market that
  // leaves a rank-one lab below the 3% material-adoption boundary. A committed
  // professional tier and the metered fallback now form one $30/M price
  // ladder: still premium, but large enough to fund the frontier fleet.
  pricePerMonth: 3_600,
  includedTokens: 120_000_000,
  overagePrice: 0,
  dataPolicyId: 'player-opt-in-retention',
};

const FRONTIER_V06_API_PRICE = 30;

/** Frontier keeps its Q1 launch-price action authoritative, then publishes a
 * premium professional package at the next normal quarterly review. */
function _frontierCommercialActions(
  state: GameState,
  quarter: number,
): PlayerAction[] {
  if (!_currentUserDataActions(state) || quarter < 2) return [];
  return _repricePaidApiSegment(
    state,
    'developers',
    FRONTIER_PROFESSIONAL_PACKAGE,
  );
}

const CHEAP_V06_CONSUMER_PACKAGE: PaidApiPackageTerms = {
  // Keep the exact $52 / 28M value rate while selling a package large enough
  // for this high-volume utility business to cover its fixed platform cost.
  pricePerMonth: 140,
  includedTokens: 75_384_615,
  overagePrice: 0,
  dataPolicyId: 'player-opt-in-retention',
};

const CHEAP_V07_CONSUMER_PACKAGE: PaidApiPackageTerms = {
  // The v0.7 utility plan commits more high-volume usage at the same public
  // effective rate. Price and allowance scale together, so demand does not.
  pricePerMonth: 300,
  includedTokens: 161_538_461,
  overagePrice: 0,
  dataPolicyId: 'player-opt-in-retention',
};

/** The efficient lab sells a prepaid high-usage consumer package near the
 * effective token price of its metered API. */
function _cheapCommercialActions(state: GameState): PlayerAction[] {
  if (!_currentUserDataActions(state)) return [];
  return _repricePaidApiSegment(
    state,
    'massMarket',
    resolveRuleset(state).id === V07_RULESET_ID
      ? CHEAP_V07_CONSUMER_PACKAGE
      : CHEAP_V06_CONSUMER_PACKAGE,
  );
}

const ENTERPRISE_V06_API_PRICE = 20;

interface CommercialContractTerms {
  readonly pricePerMonth: number;
  readonly includedTokens: number;
  readonly overagePrice: number;
  readonly durationDays: number;
  readonly dataPolicyId: string;
}

const ENTERPRISE_V06_CONTRACT: CommercialContractTerms = {
  pricePerMonth: 600_000,
  includedTokens: 74_832_962_138,
  overagePrice: 8,
  durationDays: 540,
  dataPolicyId: 'player-zero-retention',
};

const ENTERPRISE_V07_CONTRACT: CommercialContractTerms = {
  // A larger reliability agreement, not a demand subsidy. Price and included
  // usage rise together, preserving the v0.6 public effective rate.
  pricePerMonth: 900_000,
  includedTokens: 112_249_443_207,
  overagePrice: 8,
  durationDays: 540,
  dataPolicyId: 'player-zero-retention',
};

const OPEN_V06_SUPPORT_CONTRACT: CommercialContractTerms = {
  pricePerMonth: 300_000,
  includedTokens: 27_272_727_273,
  overagePrice: 0,
  durationDays: 540,
  dataPolicyId: 'player-opt-in-retention',
};

const OPEN_V07_SUPPORT_CONTRACT: CommercialContractTerms = {
  // v0.7 sells a larger managed-support commitment at the same $11/M public
  // rate. This changes contract scale without changing allocation appeal.
  pricePerMonth: 900_000,
  includedTokens: 81_818_181_819,
  overagePrice: 0,
  durationDays: 540,
  dataPolicyId: 'player-opt-in-retention',
};

function _versionedContractTerms(
  state: GameState,
  legacy: CommercialContractTerms,
  v07: CommercialContractTerms,
): CommercialContractTerms {
  return resolveRuleset(state).id === V07_RULESET_ID ? v07 : legacy;
}

/** Open weights keep the ordinary hosted API entirely metered at $11/M. Each
 * shipped generation can also sell one finite enterprise support contract at
 * that same effective rate. This is the open-source business model's second
 * revenue stream, not a prepaid replacement for its public API. */
function _openSupportContractActions(
  state: GameState,
  modelId: string,
): PlayerAction[] {
  if (!_currentUserDataActions(state)) return [];
  const actor = _playerDataEconomy(state);
  const alreadyPublished = actor?.subscriptionPlans.some(
    (plan) =>
      plan.modelId === modelId &&
      plan.segmentId === 'enterprise' &&
      plan.kind === 'enterprise-contract',
  );
  if (alreadyPublished) return [];
  const terms = _versionedContractTerms(
    state,
    OPEN_V06_SUPPORT_CONTRACT,
    OPEN_V07_SUPPORT_CONTRACT,
  );
  return [
    {
      type: 'publishSubscriptionOffer',
      modelId,
      segmentId: 'enterprise',
      kind: 'enterprise-contract',
      ...terms,
    },
  ];
}

/** Adopt zero retention through canonical policy and successor-plan actions.
 * The base enterprise policy waits until Q2 so its Q1 public API price change
 * remains the only commercial change in that slot on launch day. The privacy
 * wrapper below combines both terms in one legal Q1 successor instead. */
function _enterpriseCommercialActions(
  state: GameState,
  quarter: number,
): PlayerAction[] {
  if (!_currentUserDataActions(state) || quarter < 2) return [];
  const actor = _playerDataEconomy(state);
  if (!actor) return [];
  const policyId = 'player-zero-retention';
  const actions: PlayerAction[] = [];
  if (actor.corpus.policy.retention !== 'zero-retention') {
    actions.push({ type: 'setDataPolicy', retention: 'zero-retention' });
  }
  const day = currentDay(state);
  const superseded = new Set(
    actor.subscriptionPriceChanges.map(
      (fact) => fact.previousSubscriptionPlanId,
    ),
  );
  for (const plan of [...actor.subscriptionPlans].sort((left, right) =>
    left.id.localeCompare(right.id),
  )) {
    if (
      plan.kind !== 'paid-api' ||
      plan.dataPolicyId === policyId ||
      superseded.has(plan.id) ||
      plan.startsDay > day ||
      plan.expiresDay < day
    ) {
      continue;
    }
    actions.push({
      type: 'repriceSubscriptionOffer',
      subscriptionPlanId: plan.id,
      pricePerMonth: plan.pricePerMonth,
      includedTokens: plan.includedTokens,
      overagePrice: plan.overagePrice,
      durationDays: Math.max(1, plan.expiresDay - day + 1),
      dataPolicyId: policyId,
    });
  }
  return actions;
}

/** Publish one aggregate contract when each enterprise model enters service.
 * Accepted cohorts keep their prior model contract until it expires. The
 * deploy action is deliberately queued first. */
function _enterpriseContractActions(
  state: GameState,
  modelId: string,
): PlayerAction[] {
  if (!_currentUserDataActions(state)) return [];
  const actor = _playerDataEconomy(state);
  const alreadyPublished = actor?.subscriptionPlans.some(
    (plan) =>
      plan.modelId === modelId &&
      plan.segmentId === 'enterprise' &&
      plan.kind === 'enterprise-contract',
  );
  if (alreadyPublished) return [];
  const terms = _versionedContractTerms(
    state,
    ENTERPRISE_V06_CONTRACT,
    ENTERPRISE_V07_CONTRACT,
  );
  return [
    {
      type: 'publishSubscriptionOffer',
      modelId,
      segmentId: 'enterprise',
      kind: 'enterprise-contract',
      ...terms,
    },
  ];
}

/** Privacy-first enterprise path for the v0.6 product checkpoint. It keeps
 * the proven reliability playbook, then makes the zero-retention promise and
 * finite contract from Q1 through the same canonical actions a human uses.
 * The base enterprise identity adopts that retention policy later. On Q1,
 * each Nova
 * paid-API slot gets one successor carrying both $20/M and zero retention; the
 * inherited setPrice would attempt a second same-day successor, so this wrapper
 * alone omits that one price action. */
export const privacyEnterprisePolicy: Policy = (state, quarter, lastDay) => {
  const inheritedActions = enterprisePolicy(state, quarter, lastDay);
  if (!_currentUserDataActions(state)) return inheritedActions;
  const actions =
    quarter === 1
      ? inheritedActions.filter(
          (action) =>
            action.type !== 'setPrice' || action.modelId !== 'nova-1',
        )
      : inheritedActions;
  const actor = _playerDataEconomy(state);
  const policyId = 'player-zero-retention';
  const userDataActions: PlayerAction[] = [];
  if (quarter === 1) {
    if (actor?.corpus.policy.retention !== 'zero-retention') {
      userDataActions.push({
        type: 'setDataPolicy',
        retention: 'zero-retention',
      });
    }
    const day = currentDay(state);
    const superseded = new Set(
      actor?.subscriptionPriceChanges.map(
        (fact) => fact.previousSubscriptionPlanId,
      ) ?? [],
    );
    for (const plan of [...(actor?.subscriptionPlans ?? [])].sort(
      (left, right) => left.id.localeCompare(right.id),
    )) {
      if (
        plan.modelId !== 'nova-1' ||
        plan.kind !== 'paid-api' ||
        superseded.has(plan.id) ||
        plan.startsDay > day ||
        plan.expiresDay < day ||
        (plan.dataPolicyId === policyId &&
          plan.overagePrice === ENTERPRISE_V06_API_PRICE)
      ) {
        continue;
      }
      userDataActions.push({
        type: 'repriceSubscriptionOffer',
        subscriptionPlanId: plan.id,
        pricePerMonth: plan.pricePerMonth,
        includedTokens: plan.includedTokens,
        overagePrice: ENTERPRISE_V06_API_PRICE,
        durationDays: Math.max(1, plan.expiresDay - day + 1),
        dataPolicyId: policyId,
      });
    }
  }
  const enterpriseOffer: Extract<
    PlayerAction,
    { type: 'publishSubscriptionOffer' }
  > = {
      type: 'publishSubscriptionOffer',
      modelId: 'nova-1',
      segmentId: 'enterprise',
      kind: 'enterprise-contract',
      pricePerMonth: 999,
      includedTokens: 5_000_000,
      overagePrice: 8,
      durationDays: 10_000,
      dataPolicyId: policyId,
    };
  const hasEnterpriseOffer = actor?.subscriptionPlans.some(
    (plan) =>
      plan.modelId === enterpriseOffer.modelId &&
      plan.segmentId === enterpriseOffer.segmentId &&
      plan.kind === enterpriseOffer.kind &&
      plan.dataPolicyId === policyId,
  );
  if (!hasEnterpriseOffer) userDataActions.push(enterpriseOffer);
  return [...userDataActions, ...actions];
};

/** Free-tier consumer flywheel for the v0.6 product checkpoint. It keeps the
 * proven efficient-model playbook while explicitly paying compute and cash
 * for a consent-visible user/synthetic data loop. */
export const consumerFlywheelPolicy: Policy = (state, quarter, lastDay) => {
  const actions = cheapPolicy(state, quarter, lastDay);
  if (!_currentUserDataActions(state)) return actions;
  const actor = _playerDataEconomy(state);
  const policyId = 'player-standard-retention';
  const userDataActions: PlayerAction[] = [];
  if (actor?.corpus.policy.retention !== 'standard-retention') {
    userDataActions.push({
      type: 'setDataPolicy',
      retention: 'standard-retention',
    });
  }
  const hasFreeTier = actor?.subscriptionPlans.some(
    (plan) =>
      plan.modelId === 'nova-1' &&
      plan.segmentId === 'massMarket' &&
      plan.kind === 'free-tier',
  );
  if (!hasFreeTier) {
    userDataActions.push({
      type: 'publishSubscriptionOffer',
      modelId: 'nova-1',
      segmentId: 'massMarket',
      kind: 'free-tier',
      pricePerMonth: 0,
      includedTokens: 10_000_000,
      overagePrice: 0,
      durationDays: 10_000,
      dataPolicyId: policyId,
    });
  }
  if ((actor?.syntheticPrograms.length ?? 0) === 0) {
    userDataActions.push({
      type: 'startSyntheticDataProgram',
      generatorModelId: 'nova-1',
      computePerDay: 4,
      cashPerDay: 1_600,
      curationProgramId: 'human-review',
    });
  }
  const selectedSourceIds = [...(actor?.corpus.slices ?? [])]
    .map((slice) => slice.sourceId)
    .sort((left, right) => left.localeCompare(right));
  if (
    selectedSourceIds.length > 0 &&
    (actor?.corpusSelection.curationStrength !== 0.7 ||
      actor.corpusSelection.selectedSourceIds.join('\u0000') !==
        selectedSourceIds.join('\u0000'))
  ) {
    userDataActions.push({
      type: 'setCorpusSelection',
      selectedSourceIds,
      curationStrength: 0.7,
    });
  }
  return [...userDataActions, ...actions];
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
  return adaptHarnessModelLabActions(state, actions, 'mediocre');
};

/**
 * Degenerate: starve inference to train a monster. Should collapse.
 *
 * The reservation is the whole fleet, not 95 of 100 racks. That five-rack
 * remainder used to be a rounding detail; against rivals who now serve their
 * whole book it became a business — the starving lab's demand shrank until five
 * GPUs covered all of it, degradation went to zero, and trust settled at 42
 * against a collapse bar of 40. A policy called "starve inference" that quietly
 * runs a small profitable service is not the control this gradient needs.
 */
export const starveInferencePolicy: Policy = (state, quarter) => {
  if (quarter === 1) {
    return [
      {
        type: 'startPretrain',
        name: 'Moloch',
        targetGpuDays: 1_000_000,
        reservedGpus: state.company.gpus + state.company.rentedGpus,
      },
    ];
  }
  return [];
};

/** Degenerate: do nothing at all. The ruleset decides the visible failure. */
export const doNothingPolicy: Policy = () => [];

/** Every policy the headless harness can drive, keyed by its CLI id. */
export const POLICIES: Record<string, Policy> = {
  frontier: frontierPolicy,
  cheap: cheapPolicy,
  open: openPolicy,
  enterprise: enterprisePolicy,
  'privacy-enterprise': privacyEnterprisePolicy,
  'consumer-flywheel': consumerFlywheelPolicy,
  mediocre: mediocrePolicy,
  'starve-inference': starveInferencePolicy,
  'do-nothing': doNothingPolicy,
};

export const POLICY_IDS = Object.keys(POLICIES);

// ---------------------------------------------------------------------------
// Probes
//
// A probe is NOT an identity. It does not claim an ending, it is not part of
// the balance gate, and nothing about its cash or crown means anything. It is
// a shaped playthrough that puts one specific engine behaviour under a light,
// so an instrument can be pointed at it.
// ---------------------------------------------------------------------------

/** Days a finished model sits on the shelf before the slow deployer ships it. */
export const SLOW_DEPLOYER_HOLD_DAYS = 10;

/**
 * Trains a frontier model, holds it READY for ten days, then deploys.
 *
 * The probe for the bench-at-ready class of bug: while the model is held, the
 * lab has changed nothing customers can see, so its demand must not move by
 * more than the announcement is worth. Before the fix this run raised a
 * demand-jump anomaly on the day the model landed. See
 * tests/harness/anomaly.spec.ts.
 *
 * It carries per-run memory (when each model became ready), so it is
 * registered as a factory rather than a singleton — one fresh closure per run
 * keeps a seed sweep deterministic.
 */
export function createSlowDeployerPolicy(): Policy {
  const readySince = new Map<string, number>();

  return (state, quarter) => {
    const day = currentDay(state);
    const actions: PlayerAction[] = [..._acceptAnyOffer(state)];

    if (quarter === 1 && state.dayOfQuarter === 1) {
      actions.push(
        { type: 'buyGpus', count: 100 },
        { type: 'setRentedGpus', count: 150 },
        _researchBudget(15),
        { type: 'setResearchFocus', nodeId: 'scalingRecipes' },
        { type: 'startPretrain', name: 'Tortoise', targetGpuDays: 40_000, reservedGpus: 145 },
      );
    }

    for (const model of state.models) {
      if (model.status !== 'ready') {
        readySince.delete(model.id);
        continue;
      }
      const since = readySince.get(model.id) ?? day;
      readySince.set(model.id, since);
      if (day - since >= SLOW_DEPLOYER_HOLD_DAYS) {
        actions.push({ type: 'deploy', modelId: model.id, price: 15 });
      }
    }

    if (state.dayOfQuarter === 1) {
      actions.push(..._releaseIdleRentals(state));
    }
    return adaptHarnessModelLabActions(state, actions, 'frontier');
  };
}

/** What the compute-hungry probe tries to have on order at all times. */
export const COMPUTE_HUNGRY_ORDER_UNITS = 200;

/**
 * Buys compute as fast as the market will let it, from day one.
 *
 * The probe for "is compute actually scarce?" (Jordan, 2026-07-28: "compute
 * seems very abundant... there never got to be a waitlist based on the amount
 * available"). The scripted identities are polite about capacity — they size
 * to a book they are already being handed, which in the opening quarters is
 * small — so they can leave the producer's queue empty for a year and tell you
 * nothing about whether it *could* have filled.
 *
 * This one behaves like a player who has decided compute is the constraint:
 * two hundred units on the table the moment the previous order clears, held up
 * for the whole run. Since one open order per lab, that is exactly one queue
 * position at a time — so what it measures is how long the market makes an
 * eager buyer wait, which is the question.
 *
 * It is a probe, not an identity: it will run itself out of cash and its
 * ending means nothing.
 */
export function createComputeHungryPolicy(): Policy {
  return (state) => {
    const actions: PlayerAction[] = [..._acceptAnyOffer(state)];
    if (state.quarter === 1 && state.dayOfQuarter === 1) {
      actions.push(_researchBudget(10), {
        type: 'startPretrain',
        name: 'Glutton',
        targetGpuDays: 20_000,
        reservedGpus: 80,
      });
    }
    const model = state.models.find((m) => m.name === 'Glutton' && m.status === 'ready');
    if (model) {
      actions.push({ type: 'deploy', modelId: model.id, price: 12 });
    }
    // One position at a time; re-queue the day it clears, as big as half the
    // cash on hand will carry, so the probe keeps buying instead of committing
    // suicide on day one and then telling you nothing for eleven quarters.
    const open = state.gpuMarket.producer.queue.some(
      (order) => order.buyerId === 'player',
    );
    const affordable = Math.floor(
      (state.company.cash * 0.25) / Math.max(1, state.gpuMarket.pricePerGpu),
    );
    const units = Math.min(COMPUTE_HUNGRY_ORDER_UNITS, affordable);
    if (!open && units >= 25) {
      actions.push({ type: 'buyGpus', count: units });
    }
    return adaptHarnessModelLabActions(state, actions, 'frontier');
  };
}

/** Probes, keyed by CLI id. Factories, because a probe may keep memory. */
export const PROBE_POLICY_FACTORIES: Record<string, () => Policy> = {
  'slow-deployer': createSlowDeployerPolicy,
  'compute-hungry': createComputeHungryPolicy,
};

export const PROBE_POLICY_IDS = Object.keys(PROBE_POLICY_FACTORIES);

/** Probes need a finer clock than the once-a-quarter board meeting the
 * scripted identities run on: a ten-day hold cannot be timed on a 90-day
 * cadence. Identities keep the quarterly cadence the balance suite uses, so
 * their runs stay bit-identical. */
export function decidesDaily(policyId: string): boolean {
  return PROBE_POLICY_IDS.includes(policyId);
}

export function policyById(id: string): Policy {
  const policy = POLICIES[id];
  if (policy) {
    return policy;
  }
  const factory = PROBE_POLICY_FACTORIES[id];
  if (factory) {
    return factory();
  }
  throw new Error(
    `unknown policy "${id}" (known: ${[...POLICY_IDS, ...PROBE_POLICY_IDS].join(', ')})`,
  );
}

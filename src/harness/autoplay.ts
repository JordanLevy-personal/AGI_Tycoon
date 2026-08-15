import { hyperscalerUtilization } from '../engine/_hyperscalers';
import {
  benchmarkLeaderboard,
  playerBenchmarkRank,
  playerPricePerfRank,
} from '../engine/_market';
import { producerBacklogUnits, quotedEtaDays } from '../engine/_producer';
import {
  DAYS_PER_QUARTER,
  GAME_LENGTH_QUARTERS,
  GPU_SHIPPING_FLOOR_DAYS,
  RIVAL_SERVE_FLOOR_SHARE,
} from '../engine/constants';
import { resolveEndingForDayResult } from '../engine/endings';
import { runwayQuartersFromDailyNet } from '../engine/_funding';
import { DISTRESSED_RUNWAY_QUARTERS } from '../engine/ai/RivalFundingResponse';
import {
  CURRENT_RULESET_ID,
  DEFAULT_DIFFICULTY_ID,
  LEGACY_V06_RULESET_ID,
  V07_RULESET_ID,
  resolveRuleset,
  type DifficultyId,
  type RulesetId,
} from '../engine/core/rules';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../engine/research/programCatalog';
import { runDay } from '../engine/simulation';
import { createInitialState, currentDay } from '../engine/state';
import { planV07ResearchTalentFinance } from '../engine/strategy/ActorResearchTalentFinancePolicy';
import {
  createV07FundingOfferSelector,
  v07ResourceProfileForHarnessPolicy,
} from '../engine/strategy/V07ResourceDoctrines';
import type { DataRetention } from '../engine/data/contracts';
import type {
  DayResult,
  DayStats,
  CrownEndingId,
  EndingEvaluation,
  EndingId,
  GameState,
  QuarterReport,
  RivalLifecycleStatus,
  RivalStrategy,
  PlayerAction,
  Segment,
} from '../engine/types';
import {
  ANOMALY_HISTORY_DAYS,
  scanDayForAnomalies,
  type Anomaly,
} from './anomalies';
import { decidesDaily, POLICY_IDS, policyById } from './policies';
import {
  createV07AutoplayEvidenceCollector,
  type V07AutoplayReleaseEvidence,
} from './v07AutoplayEvidence';

// Headless autoplay: the measuring stick for balance work. Every run goes
// through the real `runDay` and the engine's own run-over policy, so a harness
// ending is the ending a player would have seen on that day.

export const AUTOPLAY_POLICY_IDS = POLICY_IDS;

export const DEFAULT_AUTOPLAY_DAYS = GAME_LENGTH_QUARTERS * DAYS_PER_QUARTER;

export interface AutoplayOptions {
  seed: number;
  policyId: string;
  /** Economic opening and pressure preset for this matrix cell. */
  difficultyId?: DifficultyId;
  /** Frozen economic-law version. New probes use the current ruleset. */
  rulesetId?: RulesetId;
  /** Hard cap on simulated days; the engine usually ends the run first. */
  days?: number;
  /** Deal in the experimental event deck. Off by default: it is the only
   * seeded randomness in the engine, so the base game is fully deterministic
   * and a seed sweep without it measures nothing. */
  eventsEnabled?: boolean;
}

export interface AutoplayConfig {
  days: number;
  eventsEnabled: boolean;
  rulesetId: RulesetId;
  difficultyId: DifficultyId;
}

export interface AutoplayQuarterSample {
  quarter: number;
  day: number;
  cash: number;
  /** Mean serving revenue and net per day across the quarter just closed. */
  revenuePerDay: number;
  netPerDay: number;
  benchmarkRank: number;
  pricePerfRank: number;
  /** Diagnostic: share of the tokens the market *asked* the player for. */
  marketShareRequested: number;
  /** Canonical: share of tokens the player actually *served*. */
  marketShareServed: number;
  bestCapability: number;
  rivalCapabilities: Record<string, number>;
  /** Who actually held the benchmark lead when the books closed. `benchmarkRank`
   * says whether it was the player; this says who it was when it was not. */
  benchLeaderLab: string;
  /** Balance pass 2: the player's share of DELIVERED tokens inside each
   * customer segment. One aggregate share cannot answer "do enterprises pay up
   * for the frontier?" — that question is a per-segment one, and the elasticity
   * rebalance is judged on it. */
  segmentShareServed: Record<Segment, number>;
}

export interface AutoplayRivalSummary {
  id: string;
  name: string;
  strategy: RivalStrategy;
  capability: number;
  price: number;
  cash: number;
  /** Cycle 2: rivals can lose. `exited` labs stopped trading on `exitDay`. */
  status: RivalLifecycleStatus;
  exitDay?: number;
}

export interface AutoplayFinalSummary {
  day: number;
  quarter: number;
  cash: number;
  valuation: number;
  trust: number;
  hype: number;
  ecosystem: number;
  ownershipFraction: number;
  benchmarkRank: number;
  pricePerfRank: number;
  marketShareRequested: number;
  marketShareServed: number;
  bestCapability: number;
  revenuePerDay: number;
  netPerDay: number;
  /** Quarters the player closed at benchmark rank 1. The number "I just always
   * go frontier" is really about: a crown that is decided in Q4 and never
   * contested again is a different game from one re-won every quarter. */
  quartersAtRank1: number;
  rivals: AutoplayRivalSummary[];
}

/**
 * Daily v0.7 resource decisions are separate from the legacy quarterly
 * identity clock. This lets a lab accept a published offer before it expires
 * without changing any v0.6 policy cadence.
 */
export interface V07AutoplayResourceActionContext {
  readonly lastDay?: Readonly<DayStats>;
  readonly plannedActions?: readonly PlayerAction[];
}

function startsTrainingWork(action: PlayerAction): boolean {
  return (
    action.type === 'startPretrain' ||
    action.type === 'startPosttrain' ||
    action.type === 'distill'
  );
}

function settledPlayerRequestedGpus(lastDay: Readonly<DayStats>): number {
  const player = lastDay.actorStats.find(
    (actor) => actor.actorId === 'player',
  );
  if (
    player?.gpusRequested !== undefined &&
    Number.isFinite(player.gpusRequested)
  ) {
    return Math.max(0, player.gpusRequested);
  }
  const degradation = Math.min(
    1,
    Math.max(0, player?.degradation ?? lastDay.degradation),
  );
  const gpusServing = Math.max(
    0,
    player?.gpusServing ?? lastDay.gpusServing,
  );
  return Math.ceil(gpusServing / Math.max(0.05, 1 - degradation));
}

function projectedRentedGpus(
  state: Readonly<GameState>,
  plannedActions: readonly PlayerAction[] | undefined,
): number {
  return (plannedActions ?? []).reduce(
    (projected, action) =>
      action.type === 'setRentedGpus' &&
      Number.isInteger(action.count) &&
      action.count >= 0
        ? action.count
        : projected,
    state.company.rentedGpus,
  );
}

/**
 * Add research capacity only after the policy's serving and training work.
 * Training keeps its canonical priority; the harness uses later no-training
 * windows instead of silently slowing a model run to force a completion.
 */
function v07ResearchComputeRentalAction(
  state: Readonly<GameState>,
  context: V07AutoplayResourceActionContext,
  resourceActions: readonly PlayerAction[],
): PlayerAction | undefined {
  const portfolio = state.research.portfolio;
  const lastDay = context.lastDay;
  if (
    portfolio === undefined ||
    lastDay === undefined ||
    state.trainingRuns.length > 0 ||
    context.plannedActions?.some(startsTrainingWork)
  ) {
    return undefined;
  }
  const activeCompute = portfolio.programs
    .filter((program) => program.active && program.completedDay === undefined)
    .reduce((sum, program) => sum + program.computeBudgetPerDay, 0);
  const startingCompute = resourceActions.reduce(
    (sum, action) =>
      action.type === 'startResearchProgram'
        ? sum + action.computeBudgetPerDay
        : sum,
    0,
  );
  const requestedResearchCompute = activeCompute + startingCompute;
  if (requestedResearchCompute <= 0) return undefined;

  const servingRequired = settledPlayerRequestedGpus(lastDay);
  const desiredRentedGpus = Math.max(
    state.company.autoRentedGpus ?? 0,
    Math.ceil(
      Math.max(
        0,
        servingRequired + requestedResearchCompute - state.company.gpus,
      ),
    ),
  );
  const projectedRentals = projectedRentedGpus(
    state,
    context.plannedActions,
  );
  return desiredRentedGpus > projectedRentals
    ? { type: 'setRentedGpus', count: desiredRentedGpus }
    : undefined;
}

export function v07AutoplayResourceActions(
  state: Readonly<GameState>,
  policyId: string,
  context: V07AutoplayResourceActionContext = {},
): readonly PlayerAction[] {
  const profile = v07ResourceProfileForHarnessPolicy(policyId);
  if (profile === undefined) return [];
  const rules = resolveRuleset(state);
  if (
    rules.research.mode !== 'funded-programs' ||
    rules.talent.mode !== 'aggregate' ||
    rules.finance.mode !== 'startup-rounds' ||
    state.research.portfolio === undefined ||
    state.company.talent === undefined ||
    state.company.capital === undefined
  ) {
    return [];
  }
  const resourceActions = planV07ResearchTalentFinance(
    {
      actorId: 'player',
      day: currentDay(state),
      quarter: state.quarter,
      cash: state.company.cash,
      ...(state.lastClosedFinance
        ? { lastClosedFinance: state.lastClosedFinance }
        : {}),
      daysPerQuarter: rules.research.daysPerQuarter,
      cashReceiptLeadDays:
        rules.finance.startupRounds.preparationDays + 1,
      portfolio: state.research.portfolio,
      talent: state.company.talent,
      capital: state.company.capital,
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      programHorizon: {
        finalDay: GAME_LENGTH_QUARTERS * rules.research.daysPerQuarter,
        settlementRules: rules.research.fundedPrograms.settlement,
      },
      limits: {
        ...rules.research.fundedPrograms.limits,
        maximumPendingHires: rules.talent.hiring.maximumPendingHires,
        maximumHeadcountPerDomain:
          rules.talent.hiring.maximumHeadcountPerDomain,
      },
    },
    profile.doctrine,
    createV07FundingOfferSelector(profile),
  );
  const researchComputeRental = v07ResearchComputeRentalAction(
    state,
    context,
    resourceActions,
  );
  return researchComputeRental === undefined
    ? resourceActions
    : [...resourceActions, researchComputeRental];
}

function policyActionsForRules(
  state: Readonly<GameState>,
  actions: readonly PlayerAction[],
): PlayerAction[] {
  if (resolveRuleset(state).research.mode !== 'funded-programs') {
    return [...actions];
  }
  return actions.filter(
    ({ type }) =>
      type !== 'setResearchBudget' &&
      type !== 'setResearchFocus' &&
      type !== 'setResearchQueue',
  );
}

/** What the one shared compute market did over the run. The shape of the
 * spot-price curve and the worst queue wait are how you judge whether the
 * market feels alive or merely noisy.
 *
 * Compute market v2 re-reads three of these: `maxLeadTimeDays` is the deepest
 * queue wait a *new* order would have been quoted (derived, not a dial),
 * `minAvailableSupply` is the thinnest the hyperscalers' free racks ever got,
 * and `shelfShortDays` counts days a *rental* was clamped — purchases cannot
 * be clamped any more, because a backorder is never refused. */
export interface AutoplayComputeSummary {
  spotPriceStart: number;
  spotPricePeak: number;
  spotPriceEnd: number;
  /** Worst queue wait quoted to a new order, in days. */
  maxLeadTimeDays: number;
  /** Thinnest the hyperscalers' free capacity ever got, in units. */
  minAvailableSupply: number;
  /** Days on which a rental was clamped by the pools. */
  shelfShortDays: number;
  /** Peak cheapest live rental quote, $/GPU/quarter. */
  peakRentPerQuarter: number;
  /** Deepest the producer's order book ever got, in units. */
  peakBacklogUnits: number;
  /** Producer capacity at the start and end of the run, units/quarter. */
  productionStart: number;
  productionEnd: number;
  /** Racks the hyperscalers owned at the start and end. */
  hyperscalerFleetStart: number;
  hyperscalerFleetEnd: number;
  /** Peak hyperscaler utilization, 0..1. */
  peakHyperscalerUtilization: number;
  /** The player's own orders: how many, and the longest wait one of them
   * actually took from order day to the day the racks came online. */
  playerOrders: number;
  maxPlayerWaitDays: number;
  /** Quarter by quarter, what the queue actually looked like. */
  scarcityByQuarter: ScarcityQuarterSample[];
  /** Every order a *rival lab* placed — the demand side the queue was missing
   * while rivals only ever rented. Hyperscaler standing orders are not here:
   * those are the pools, and they have their own line in the report. */
  rivalOrders: RivalGpuOrderSample[];
}

/** One rival's committed backorder, as it looked on the day it was signed. */
export interface RivalGpuOrderSample {
  lab: string;
  strategy: string;
  units: number;
  day: number;
  quarter: number;
  pricePerUnit: number;
  /** The ETA the queue quoted it on the day it joined. */
  etaDays: number;
}

/** Units a mid-size order asks for. The number the "is the queue a presence?"
 * question is asked in: small enough that a lab might buy it in Q1, big enough
 * that a market with any pressure in it should make you wait. */
export const MID_SIZE_ORDER_UNITS = 100;

/**
 * One quarter of the producer's queue, read from outside.
 *
 * A peak backlog over twelve quarters says nothing about whether compute felt
 * scarce in Q1 — a run can spend its first year with an empty book and still
 * post a deep one in Q9. `nonemptyShare` is the honest headline: the fraction
 * of days a player looking at the Compute tab would have seen anybody standing
 * in the queue at all.
 */
export interface ScarcityQuarterSample {
  quarter: number;
  /** Fraction of the quarter's days with a nonempty producer queue, 0..1. */
  nonemptyShare: number;
  /** Median backlog depth across the quarter, in units. */
  medianBacklogUnits: number;
  /** Median ETA a fresh `MID_SIZE_ORDER_UNITS` order would have been quoted. */
  medianQuoteDays: number;
  /** Median number of orders — anybody's — standing in the queue. */
  medianQueueLength: number;
}

/**
 * How one rival lab actually operated over a whole run.
 *
 * Written for two questions that a per-quarter median cannot answer. First,
 * Jordan's: "CheapMind spends all its compute on training and serves nobody" —
 * which is a count of *days*, not a quarterly average, and needs the lab's cash
 * beside it to tell a starving operator from a broke one. Second, this cycle's
 * own: are rivals really renting and buying, or is the mechanism merely present?
 */
export interface RivalOperationsSample {
  lab: string;
  strategy: RivalStrategy;
  /** Days the market asked this lab for a book worth measuring. */
  daysWithDemand: number;
  /** ...of which it delivered essentially nothing. */
  daysZeroServed: number;
  /** ...of which it delivered less than the serve-first floor. */
  daysBelowServeFloor: number;
  /** ...of which it was NOT cash-strapped, which is the class that is a bug. */
  daysBelowFloorWithHealthyCash: number;
  /** Mean share of its requested book actually delivered, across the run. */
  meanServedShare: number;
  peakAutoRentedGpus: number;
  meanAutoRentedGpus: number;
  /** Days auto-rent was holding at least one rack. */
  daysAutoRenting: number;
  peakRentedGpus: number;
  ownedGpusStart: number;
  ownedGpusEnd: number;
  ordersPlaced: number;
  unitsOrdered: number;
  /** Balance pass 2: every distinct model size this lab actually trained, in
   * billions of parameters, ascending. Before this cycle the answer for every
   * lab in every run was exactly `[10]`. */
  modelParamsB: number[];
  /** Mean net per day across the run — the margin-compression read. */
  meanNetPerDay: number;
  /** The flagship's list price at the end of the run. */
  endPrice: number;
}

export interface AutoplayRun {
  config: AutoplayConfig;
  seed: number;
  policy: string;
  /** Undefined only if the day cap ran out before the engine ended the run. */
  ending?: EndingEvaluation;
  endingDay: number | null;
  quarters: AutoplayQuarterSample[];
  final: AutoplayFinalSummary;
  compute: AutoplayComputeSummary;
  /** One row per rival lab: how it served, rented and bought over the run. */
  rivalOperations: RivalOperationsSample[];
  /** Settled player-side user and data evidence. This keeps the v0.6
   * privacy/flywheel checkpoint inside the same immutable run artifact as the
   * financial and market outcome. */
  userData: AutoplayUserDataSummary;
  /** Every day the run could not explain to itself. Empty is the goal. */
  anomalies: Anomaly[];
  /** Compact release-gate evidence. Exact v0.6 artifacts omit this key. */
  releaseEvidence?: V07AutoplayReleaseEvidence;
}

export interface AutoplayUserDataSummary {
  retention: DataRetention;
  users: number;
  activeToday: number;
  active7d: number;
  active30d: number;
  acquiredUsers: number;
  switchedInUsers: number;
  switchedOutUsers: number;
  churnedUsers: number;
  corpusTokensB: number;
  usableCorpusTokensB: number;
  usableCorpusQuality: number;
  collapseRisk: number;
  retainedUserTokensB: number;
  syntheticComputeConsumed: number;
  syntheticCashConsumed: number;
  syntheticOutputTokensB: number;
}

interface AutoplayUserDataReadings {
  acquiredUsers: number;
  switchedInUsers: number;
  switchedOutUsers: number;
  churnedUsers: number;
  retainedUserTokensB: number;
  syntheticComputeConsumed: number;
  syntheticCashConsumed: number;
  syntheticOutputTokensB: number;
}

export function runAutoplay(options: AutoplayOptions): AutoplayRun {
  const days = options.days ?? DEFAULT_AUTOPLAY_DAYS;
  const eventsEnabled = options.eventsEnabled ?? false;
  const rulesetId = options.rulesetId ?? CURRENT_RULESET_ID;
  const difficultyId = options.difficultyId ?? DEFAULT_DIFFICULTY_ID;
  const policy = policyById(options.policyId);
  let state: GameState = {
    ...createInitialState(options.seed, {
      experimentalEvents: eventsEnabled,
      rulesetId,
      difficultyId,
    }),
    eventsEnabled,
  };
  const releaseEvidenceCollector =
    rulesetId === V07_RULESET_ID
      ? createV07AutoplayEvidenceCollector(state)
      : undefined;

  const quarters: AutoplayQuarterSample[] = [];
  const compute: AutoplayComputeSummary = {
    spotPriceStart: state.gpuMarket.pricePerGpu,
    spotPricePeak: state.gpuMarket.pricePerGpu,
    spotPriceEnd: state.gpuMarket.pricePerGpu,
    maxLeadTimeDays: state.gpuMarket.leadTimeDays,
    minAvailableSupply: state.gpuMarket.availableSupply,
    shelfShortDays: 0,
    peakRentPerQuarter: state.gpuMarket.rentPerQuarter,
    peakBacklogUnits: 0,
    productionStart: state.gpuMarket.producer.productionPerQuarter,
    productionEnd: state.gpuMarket.producer.productionPerQuarter,
    hyperscalerFleetStart: _hyperscalerFleet(state),
    hyperscalerFleetEnd: _hyperscalerFleet(state),
    peakHyperscalerUtilization: 0,
    playerOrders: 0,
    maxPlayerWaitDays: 0,
    scarcityByQuarter: [],
    rivalOrders: [],
  };
  const scarcity = new Map<number, ScarcityDayReadings>();
  const rivalOps = new Map<string, RivalOperationsReadings>();
  // Order day per live player order, so a delivery can be dated back to when
  // it was actually committed to.
  const playerOrderDays = new Map<string, number>();
  const pending = { revenue: 0, net: 0, days: 0 };
  const anomalies: Anomaly[] = [];
  const userDataReadings: AutoplayUserDataReadings = {
    acquiredUsers: 0,
    switchedInUsers: 0,
    switchedOutUsers: 0,
    churnedUsers: 0,
    retainedUserTokensB: 0,
    syntheticComputeConsumed: 0,
    syntheticCashConsumed: 0,
    syntheticOutputTokensB: 0,
  };
  // Newest first, one launch ramp deep — all a detector is allowed to see.
  const recent: DayResult[] = [];
  let ending: EndingEvaluation | undefined;
  let endingDay: number | null = null;
  let last: DayResult | undefined;
  const daily = decidesDaily(options.policyId);

  for (let day = 1; day <= days; day += 1) {
    // Scripted identities decide once per quarter, exactly like the balance
    // suite. Probes may ask for a daily clock; see `decidesDaily`.
    const scriptedActions =
      daily || state.dayOfQuarter === 1
        ? policy(state, state.quarter, last?.dayStats)
        : [];
    const canonicalScriptedActions = policyActionsForRules(
      state,
      scriptedActions,
    );
    const actions = [
      ...canonicalScriptedActions,
      ...v07AutoplayResourceActions(state, options.policyId, {
        ...(last ? { lastDay: last.dayStats } : {}),
        plannedActions: canonicalScriptedActions,
      }),
    ];
    const result = runDay(state, actions);
    releaseEvidenceCollector?.recordDay(result);
    anomalies.push(
      ...scanDayForAnomalies({
        day: result.dayStats.day,
        today: result,
        history: recent,
      }),
    );
    recent.unshift(result);
    recent.length = Math.min(recent.length, ANOMALY_HISTORY_DAYS);
    last = result;
    pending.revenue += result.dayStats.revenueToday;
    pending.net += result.dayStats.netToday;
    pending.days += 1;
    _sampleUserData(userDataReadings, result);

    if (result.quarterReport) {
      quarters.push(
        _quarterSample(result, result.quarterReport, {
          revenuePerDay: pending.revenue / pending.days,
          netPerDay: pending.net / pending.days,
        }),
      );
      pending.revenue = 0;
      pending.net = 0;
      pending.days = 0;
    }

    _trackPlayerOrders(compute, playerOrderDays, state, result);
    _trackRivalOrders(compute, state, result);
    _sampleRivalOperations(rivalOps, result);
    _sampleScarcity(scarcity, state.quarter, result);
    state = result.state;
    _sampleComputeMarket(compute, result);
    ending = resolveEndingForDayResult(result);
    if (ending) {
      endingDay = result.dayStats.day;
      break;
    }
  }

  if (!last) {
    throw new Error('runAutoplay requires a positive day budget');
  }
  compute.scarcityByQuarter = _summariseScarcity(scarcity);

  return {
    config: { days, eventsEnabled, rulesetId, difficultyId },
    seed: options.seed,
    policy: options.policyId,
    ending,
    endingDay,
    quarters,
    final: _finalSummary(last, quarters, pending),
    compute,
    rivalOperations: _summariseRivalOperations(rivalOps, compute),
    userData: _summariseUserData(last, userDataReadings),
    anomalies,
    ...(releaseEvidenceCollector
      ? { releaseEvidence: releaseEvidenceCollector.finish(last) }
      : {}),
  };
}

function _sampleUserData(
  readings: AutoplayUserDataReadings,
  result: DayResult,
): void {
  for (const flow of result.userEconomy?.flows ?? []) {
    if (flow.labId !== 'player') continue;
    readings.acquiredUsers += flow.acquiredUsers;
    readings.switchedInUsers += flow.switchedInUsers;
    readings.switchedOutUsers += flow.switchedOutUsers;
    readings.churnedUsers += flow.churnedUsers;
  }
  for (const row of result.dataEconomy?.dataPolicyOutcomes ?? []) {
    if (row.actorId === 'player') {
      readings.retainedUserTokensB += row.corpusTokensB;
    }
  }
  for (const row of result.dataEconomy?.syntheticSettlements ?? []) {
    if (row.actorId !== 'player') continue;
    readings.syntheticComputeConsumed += row.computeConsumed;
    readings.syntheticCashConsumed += row.cashConsumed;
    readings.syntheticOutputTokensB += row.outputTokensB;
  }
}

function _summariseUserData(
  last: DayResult,
  readings: AutoplayUserDataReadings,
): AutoplayUserDataSummary {
  const actor = last.state.dataEconomy.actors.find(
    (candidate) => candidate.actorId === 'player',
  );
  const actorDay = last.userEconomy?.actorSummaries.find(
    (candidate) => candidate.actorId === 'player',
  );
  const users = last.state.userMarket.cohorts
    .filter((cohort) => cohort.labId === 'player')
    .reduce((total, cohort) => total + cohort.users, 0);
  const corpusTokensB = actor?.corpus.slices.reduce(
    (total, slice) => total + slice.tokensB,
    0,
  ) ?? 0;
  return {
    retention: actor?.corpus.policy.retention ?? 'zero-retention',
    users,
    activeToday: actorDay?.activeToday ?? 0,
    active7d: actorDay?.active7d ?? 0,
    active30d: actorDay?.active30d ?? 0,
    acquiredUsers: readings.acquiredUsers,
    switchedInUsers: readings.switchedInUsers,
    switchedOutUsers: readings.switchedOutUsers,
    churnedUsers: readings.churnedUsers,
    corpusTokensB,
    usableCorpusTokensB: actor?.latestCorpusQuality?.usableTokensB ?? 0,
    usableCorpusQuality: actor?.latestCorpusQuality?.usableQuality ?? 0,
    collapseRisk: actor?.latestCorpusQuality?.collapseRisk ?? 0,
    retainedUserTokensB: readings.retainedUserTokensB,
    syntheticComputeConsumed: readings.syntheticComputeConsumed,
    syntheticCashConsumed: readings.syntheticCashConsumed,
    syntheticOutputTokensB: readings.syntheticOutputTokensB,
  };
}

interface RivalOperationsReadings {
  lab: string;
  strategy: RivalStrategy;
  daysWithDemand: number;
  daysZeroServed: number;
  daysBelowServeFloor: number;
  daysBelowFloorWithHealthyCash: number;
  servedShareTotal: number;
  peakAutoRentedGpus: number;
  autoRentedTotal: number;
  daysAutoRenting: number;
  peakRentedGpus: number;
  ownedGpusStart: number;
  ownedGpusEnd: number;
  days: number;
  modelParamsB: Set<number>;
  netTotal: number;
  endPrice: number;
}

/** A book this thin is rounding error, in M tokens/day. Shared with the
 * anomaly detector's own floor for the same reason: a lab with nothing to sell
 * is not a lab refusing to serve. */
const RIVAL_DEMAND_FLOOR = 1;

/**
 * One day of every rival's operating record.
 *
 * The serving numbers come off the settled `actorStats` row; the compute
 * numbers come off the rival's own company, because `autoRentedGpus` is the
 * only place that says how many of today's racks auto-rent is responsible for
 * — which is the question "do rivals actually use auto-rent?" is asking.
 */
function _sampleRivalOperations(
  byLab: Map<string, RivalOperationsReadings>,
  result: DayResult,
): void {
  for (const rival of result.state.rivals) {
    const row = result.dayStats.actorStats.find(
      (entry) => entry.actorId === rival.id,
    );
    const readings = byLab.get(rival.id) ?? {
      lab: rival.name,
      strategy: rival.strategy,
      daysWithDemand: 0,
      daysZeroServed: 0,
      daysBelowServeFloor: 0,
      daysBelowFloorWithHealthyCash: 0,
      servedShareTotal: 0,
      peakAutoRentedGpus: 0,
      autoRentedTotal: 0,
      daysAutoRenting: 0,
      peakRentedGpus: 0,
      ownedGpusStart: rival.company.gpus,
      ownedGpusEnd: rival.company.gpus,
      days: 0,
      modelParamsB: new Set<number>(),
      netTotal: 0,
      endPrice: rival.price,
    };
    readings.days += 1;
    readings.ownedGpusEnd = rival.company.gpus;
    readings.endPrice = rival.price;
    for (const model of rival.models ?? []) {
      readings.modelParamsB.add(Math.round(model.paramsB * 100) / 100);
    }
    const autoRented = rival.company.autoRentedGpus ?? 0;
    readings.autoRentedTotal += autoRented;
    readings.peakAutoRentedGpus = Math.max(readings.peakAutoRentedGpus, autoRented);
    readings.peakRentedGpus = Math.max(
      readings.peakRentedGpus,
      rival.company.rentedGpus,
    );
    if (autoRented > 0) {
      readings.daysAutoRenting += 1;
    }
    if (row) {
      readings.netTotal += row.netToday;
    }
    if (row && row.demandTokens > RIVAL_DEMAND_FLOOR) {
      const share = row.servedTokens / row.demandTokens;
      readings.daysWithDemand += 1;
      readings.servedShareTotal += share;
      if (share < 0.05) readings.daysZeroServed += 1;
      if (share < RIVAL_SERVE_FLOOR_SHARE) {
        readings.daysBelowServeFloor += 1;
        const runway = runwayQuartersFromDailyNet(row.cash, row.netToday);
        if (runway === null || runway >= DISTRESSED_RUNWAY_QUARTERS) {
          readings.daysBelowFloorWithHealthyCash += 1;
        }
      }
    }
    byLab.set(rival.id, readings);
  }
}

function _summariseRivalOperations(
  byLab: Map<string, RivalOperationsReadings>,
  compute: AutoplayComputeSummary,
): RivalOperationsSample[] {
  return [...byLab.values()].map((readings) => {
    const orders = compute.rivalOrders.filter(
      (order) => order.lab === readings.lab,
    );
    return {
      lab: readings.lab,
      strategy: readings.strategy,
      daysWithDemand: readings.daysWithDemand,
      daysZeroServed: readings.daysZeroServed,
      daysBelowServeFloor: readings.daysBelowServeFloor,
      daysBelowFloorWithHealthyCash: readings.daysBelowFloorWithHealthyCash,
      meanServedShare:
        readings.daysWithDemand > 0
          ? readings.servedShareTotal / readings.daysWithDemand
          : 0,
      peakAutoRentedGpus: readings.peakAutoRentedGpus,
      meanAutoRentedGpus:
        readings.days > 0 ? readings.autoRentedTotal / readings.days : 0,
      daysAutoRenting: readings.daysAutoRenting,
      peakRentedGpus: readings.peakRentedGpus,
      ownedGpusStart: readings.ownedGpusStart,
      ownedGpusEnd: readings.ownedGpusEnd,
      ordersPlaced: orders.length,
      unitsOrdered: orders.reduce((sum, order) => sum + order.units, 0),
      modelParamsB: [...readings.modelParamsB].sort((left, right) => left - right),
      meanNetPerDay:
        readings.days > 0 ? readings.netTotal / readings.days : 0,
      endPrice: readings.endPrice,
    };
  });
}

function _hyperscalerFleet(state: GameState): number {
  return state.hyperscalers.reduce((sum, host) => sum + host.fleet, 0);
}

interface ScarcityDayReadings {
  nonempty: number;
  days: number;
  backlog: number[];
  quotes: number[];
  lengths: number[];
}

/**
 * One day's reading of the queue, filed under the quarter it happened in.
 *
 * Read at the close of the day, so it is the book the *next* morning's player
 * would be looking at, and the quote is what that player would be offered for
 * a mid-size order — the two numbers Jordan's "compute seems very abundant"
 * has to be answered in.
 */
function _sampleScarcity(
  byQuarter: Map<number, ScarcityDayReadings>,
  quarter: number,
  result: DayResult,
): void {
  const producer = result.state.gpuMarket.producer;
  const readings = byQuarter.get(quarter) ?? {
    nonempty: 0,
    days: 0,
    backlog: [],
    quotes: [],
    lengths: [],
  };
  readings.days += 1;
  if (producer.queue.length > 0) {
    readings.nonempty += 1;
  }
  readings.backlog.push(producerBacklogUnits(producer));
  readings.quotes.push(quotedEtaDays(producer, MID_SIZE_ORDER_UNITS));
  readings.lengths.push(producer.queue.length);
  byQuarter.set(quarter, readings);
}

function _summariseScarcity(
  byQuarter: Map<number, ScarcityDayReadings>,
): ScarcityQuarterSample[] {
  return [...byQuarter.entries()]
    .sort(([left], [right]) => left - right)
    .map(([quarter, readings]) => ({
      quarter,
      nonemptyShare: readings.days > 0 ? readings.nonempty / readings.days : 0,
      medianBacklogUnits: _median(readings.backlog),
      medianQuoteDays: _median(readings.quotes),
      medianQueueLength: _median(readings.lengths),
    }));
}

function _sampleComputeMarket(
  compute: AutoplayComputeSummary,
  result: DayResult,
): void {
  const market = result.state.gpuMarket;
  compute.spotPricePeak = Math.max(compute.spotPricePeak, market.pricePerGpu);
  compute.spotPriceEnd = market.pricePerGpu;
  compute.maxLeadTimeDays = Math.max(compute.maxLeadTimeDays, market.leadTimeDays);
  compute.minAvailableSupply = Math.min(
    compute.minAvailableSupply,
    market.availableSupply,
  );
  compute.peakRentPerQuarter = Math.max(
    compute.peakRentPerQuarter,
    market.rentPerQuarter,
  );
  compute.peakBacklogUnits = Math.max(
    compute.peakBacklogUnits,
    producerBacklogUnits(market.producer),
  );
  compute.productionEnd = market.producer.productionPerQuarter;
  compute.hyperscalerFleetEnd = _hyperscalerFleet(result.state);
  for (const host of result.state.hyperscalers) {
    compute.peakHyperscalerUtilization = Math.max(
      compute.peakHyperscalerUtilization,
      hyperscalerUtilization(host),
    );
  }
  if (
    result.state.accrual.warnings.some((warning) =>
      warning.includes('hyperscalers'),
    )
  ) {
    compute.shelfShortDays += 1;
  }
}

/**
 * The player-not-starved gate, measured rather than asserted: how long the
 * player's own committed orders actually took from the day the cash left to
 * the day the racks came online.
 */
function _trackPlayerOrders(
  compute: AutoplayComputeSummary,
  orderDays: Map<string, number>,
  before: GameState,
  result: DayResult,
): void {
  const previous = new Set(
    before.gpuMarket.producer.queue.map((order) => order.id),
  );
  for (const order of result.state.gpuMarket.producer.queue) {
    if (order.buyerId === 'player' && !previous.has(order.id)) {
      orderDays.set(order.id, order.orderedOnDay);
      compute.playerOrders += 1;
    }
  }
  const stillQueued = new Set(
    result.state.gpuMarket.producer.queue.map((order) => order.id),
  );
  for (const order of before.gpuMarket.producer.queue) {
    if (order.buyerId !== 'player' || stillQueued.has(order.id)) continue;
    const placed = orderDays.get(order.id) ?? order.orderedOnDay;
    orderDays.delete(order.id);
    // Shipped today; the racks come online after the shipping floor.
    compute.maxPlayerWaitDays = Math.max(
      compute.maxPlayerWaitDays,
      result.dayStats.day + GPU_SHIPPING_FLOOR_DAYS - placed,
    );
  }
}

/**
 * The other half of the queue: what the rival labs committed to.
 *
 * Read the same way the player's orders are — an id that was not in the book
 * yesterday and is today — so a lab that ordered, waited and ordered again
 * appears as two commitments rather than one running total.
 */
function _trackRivalOrders(
  compute: AutoplayComputeSummary,
  before: GameState,
  result: DayResult,
): void {
  const previous = new Set(
    before.gpuMarket.producer.queue.map((order) => order.id),
  );
  for (const order of result.state.gpuMarket.producer.queue) {
    if (order.buyerKind !== 'lab' || order.buyerId === 'player') continue;
    if (previous.has(order.id)) continue;
    const rival = result.state.rivals.find((entry) => entry.id === order.buyerId);
    compute.rivalOrders.push({
      lab: rival?.name ?? order.buyerId,
      strategy: rival?.strategy ?? 'unknown',
      units: order.units,
      day: order.orderedOnDay,
      quarter: Math.floor((order.orderedOnDay - 1) / DAYS_PER_QUARTER) + 1,
      pricePerUnit: order.pricePerUnit,
      etaDays: order.etaDays,
    });
  }
}

// ---------------------------------------------------------------------------
// Sampling
// ---------------------------------------------------------------------------

function _quarterSample(
  result: DayResult,
  report: QuarterReport,
  rates: { revenuePerDay: number; netPerDay: number },
): AutoplayQuarterSample {
  return {
    quarter: report.quarter,
    day: result.dayStats.day,
    cash: result.state.company.cash,
    revenuePerDay: rates.revenuePerDay,
    netPerDay: rates.netPerDay,
    benchmarkRank: report.benchmarkRank,
    pricePerfRank: report.pricePerfRank,
    marketShareRequested: _requestedShare(result.dayStats),
    marketShareServed: result.dayStats.marketShare,
    bestCapability: _bestCapability(result.state),
    rivalCapabilities: _rivalCapabilities(result.state),
    benchLeaderLab: benchmarkLeaderboard(result.state)[0]?.lab ?? 'nobody',
    segmentShareServed: _segmentShareServed(result.dayStats),
  };
}

/** The player's share of delivered tokens inside each segment, from the same
 * settled actor rows `marketShare` is computed off. */
function _segmentShareServed(stats: DayStats): Record<Segment, number> {
  const share = { developers: 0, enterprise: 0, massMarket: 0 };
  for (const segment of Object.keys(share) as Segment[]) {
    let total = 0;
    let player = 0;
    for (const actor of stats.actorStats) {
      const served = actor.segmentServed?.[segment] ?? 0;
      total += served;
      if (actor.actorKind === 'player') player += served;
    }
    share[segment] = total > 0 ? player / total : 0;
  }
  return share;
}

function _finalSummary(
  last: DayResult,
  quarters: AutoplayQuarterSample[],
  pending: { revenue: number; net: number; days: number },
): AutoplayFinalSummary {
  const state = last.state;
  const trailing = quarters.at(-1);
  return {
    day: last.dayStats.day,
    quarter: Math.max(0, state.quarter - 1),
    cash: state.company.cash,
    valuation: state.company.valuation,
    trust: state.company.trust,
    hype: state.company.hype,
    ecosystem: state.company.ecosystem,
    ownershipFraction: state.company.ownershipFraction,
    benchmarkRank: playerBenchmarkRank(state),
    pricePerfRank: playerPricePerfRank(state),
    marketShareRequested: _requestedShare(last.dayStats),
    marketShareServed: last.dayStats.marketShare,
    bestCapability: _bestCapability(state),
    // A run that stopped mid-quarter reports its partial average; one that
    // stopped on a quarter close reports the quarter that just closed.
    revenuePerDay:
      pending.days > 0
        ? pending.revenue / pending.days
        : (trailing?.revenuePerDay ?? 0),
    netPerDay:
      pending.days > 0 ? pending.net / pending.days : (trailing?.netPerDay ?? 0),
    quartersAtRank1: quarters.filter((sample) => sample.benchmarkRank === 1)
      .length,
    rivals: state.rivals.map((rival) => ({
      id: rival.id,
      name: rival.name,
      strategy: rival.strategy,
      capability: rival.capability,
      price: rival.price,
      cash: rival.company?.cash ?? 0,
      status: rival.solvency?.status ?? 'active',
      ...(rival.solvency?.status === 'exited' && rival.solvency.exitDay !== undefined
        ? { exitDay: rival.solvency.exitDay }
        : {}),
    })),
  };
}

/** Diagnostic mirror of `dayStats.marketShare`, on requested tokens instead of
 * served ones. A lab that asks for far more than it delivers shows up as a gap
 * between the two columns. */
function _requestedShare(stats: DayStats): number {
  const total = stats.actorStats.reduce(
    (sum, actor) => sum + actor.demandTokens,
    0,
  );
  if (total <= 0) return 0;
  const player = stats.actorStats
    .filter((actor) => actor.actorKind === 'player')
    .reduce((sum, actor) => sum + actor.demandTokens, 0);
  return player / total;
}

function _bestCapability(state: GameState): number {
  return state.models.reduce(
    (best, model) => Math.max(best, model.stats.capability),
    0,
  );
}

function _rivalCapabilities(state: GameState): Record<string, number> {
  const capabilities: Record<string, number> = {};
  for (const rival of state.rivals) {
    capabilities[rival.name] = rival.capability;
  }
  return capabilities;
}

// ---------------------------------------------------------------------------
// Aggregate report
// ---------------------------------------------------------------------------

export interface AutoplayReportMeta {
  runstamp: string;
  /** Optional free-text label, e.g. the git revision under test. */
  label?: string;
}

/** Ending columns in a fixed order so two reports diff line-for-line. */
const ENDING_ORDER: EndingId[] = [
  'frontierLab',
  'efficientUtility',
  'openEcosystem',
  'trustedEnterprise',
  'alsoRan',
  'operatingCollapse',
  'marketIrrelevance',
  'bankrupt',
];

/** Crowns are memberships, not mutually exclusive result labels. Keep them in
 * engine precedence order so archived reports remain easy to diff. */
const CROWN_ORDER: CrownEndingId[] = [
  'frontierLab',
  'efficientUtility',
  'openEcosystem',
  'trustedEnterprise',
];

/** Maintained identity policies have an explicit crown that their balance
 * contract exercises. Controls and probes have no crown target. */
const CORE_POLICY_CROWN_TARGET: Readonly<
  Partial<Record<string, CrownEndingId>>
> = {
  frontier: 'frontierLab',
  cheap: 'efficientUtility',
  open: 'openEcosystem',
  enterprise: 'trustedEnterprise',
};

/** Frozen v0.6 comparison policies extend a core identity with a user/data
 * stance, so both retain the base identity target in archived reports. */
const LEGACY_V06_POLICY_CROWN_TARGET: Readonly<
  Partial<Record<string, CrownEndingId>>
> = {
  ...CORE_POLICY_CROWN_TARGET,
  'privacy-enterprise': 'trustedEnterprise',
  'consumer-flywheel': 'efficientUtility',
};

/** v0.7 keeps the privacy comparison attached to enterprise trust. The
 * consumer flywheel is a viable comparison outcome, not a scripted crown. */
const V07_POLICY_CROWN_TARGET: Readonly<
  Partial<Record<string, CrownEndingId>>
> = {
  ...CORE_POLICY_CROWN_TARGET,
  'privacy-enterprise': 'trustedEnterprise',
};

const RANK_GLYPHS = ['█', '▇', '▅', '▃', '▁'];

export function renderAutoplayReport(
  runs: AutoplayRun[],
  meta: AutoplayReportMeta,
): string {
  const rulesetIds = [
    ...new Set(
      runs.map((run) => run.config.rulesetId ?? LEGACY_V06_RULESET_ID),
    ),
  ].sort();
  if (rulesetIds.length !== 1) {
    throw new Error(
      `Autoplay report requires exactly one ruleset; received: ${
        rulesetIds.join(', ') || 'none'
      }.`,
    );
  }
  const rulesetId = rulesetIds[0];
  const difficulties = [
    ...new Set(runs.map((run) => run.config.difficultyId)),
  ];
  const sourcePolicies = _policyOrder(runs);
  const groupedRuns =
    difficulties.length > 1
      ? runs.map((run) => ({
          ...run,
          policy: `${run.config.difficultyId}/${run.policy}`,
          rivalOperations: run.rivalOperations.map((operation) => ({
            ...operation,
            lab: `${run.config.difficultyId}/${operation.lab}`,
          })),
        }))
      : runs;
  const policies = _policyOrder(groupedRuns);
  const seedCount = _seedCount(runs);
  const dimensions =
    difficulties.length > 1
      ? `${difficulties.length} difficulties x ${sourcePolicies.length} ${_plural(sourcePolicies.length, 'policy', 'policies')} x ${seedCount} ${_plural(seedCount, 'seed', 'seeds')}`
      : `${policies.length} ${_plural(policies.length, 'policy', 'policies')} x ${seedCount} ${_plural(seedCount, 'seed', 'seeds')}`;
  const lines: string[] = [
    '# Autoplay report',
    '',
    `- runstamp: ${meta.runstamp}`,
    `- ruleset: ${rulesetId}`,
    ...(meta.label ? [`- label: ${meta.label}`] : []),
    `- runs: ${runs.length} (${dimensions})`,
    `- seeds: ${_seeds(runs).join(', ')}`,
    `- horizon: ${runs[0]?.config.days ?? DEFAULT_AUTOPLAY_DAYS} days, event cards ${
      runs.some((run) => run.config.eventsEnabled) ? 'on' : 'off'
    }`,
    '',
  ];
  lines.push(..._anomaliesSection(groupedRuns, policies));
  lines.push(..._headlineEndingsSection(groupedRuns, policies));
  lines.push(..._achievedCrownsSection(groupedRuns, policies, rulesetId));
  lines.push(..._outcomesSection(groupedRuns, policies));
  lines.push(..._userDataSection(groupedRuns, policies));
  lines.push(..._segmentShareSection(groupedRuns, policies));
  lines.push(..._seedSpreadSection(groupedRuns, policies));
  lines.push(..._computeSection(groupedRuns, policies));
  lines.push(..._rivalOrdersSection(groupedRuns, policies));
  lines.push(..._rivalOperationsSection(groupedRuns));
  lines.push(..._exitsSection(groupedRuns));
  lines.push(..._trajectorySection(groupedRuns, policies));
  lines.push(..._benchLeadSection(groupedRuns, policies));
  return `${lines.join('\n')}\n`;
}

/** The first section, because it is the one that means someone should stop and
 * look. A clean sweep says so in one line and gets out of the way. */
const ANOMALY_EXAMPLES = 8;

/** A run written before detectors existed has no `anomalies` key; a report
 * over archived telemetry should still render. */
function _anomaliesOf(run: AutoplayRun): readonly Anomaly[] {
  return run.anomalies ?? [];
}

function _anomaliesSection(runs: AutoplayRun[], policies: string[]): string[] {
  const total = runs.reduce((sum, run) => sum + _anomaliesOf(run).length, 0);
  if (total === 0) {
    return [
      '## Anomalies',
      '',
      `No day in ${runs.length} runs moved a number the run could not account for.`,
      '',
    ];
  }

  const rows = policies.flatMap((policy) =>
    runs
      .filter((run) => run.policy === policy && _anomaliesOf(run).length > 0)
      .map((run) =>
        _row([
          policy,
          String(run.seed),
          String(_anomaliesOf(run).length),
          [...new Set(_anomaliesOf(run).map((entry) => entry.detector))].join(', '),
        ]),
      ),
  );
  const examples = runs
    .flatMap((run) =>
      _anomaliesOf(run).map((entry) => ({ run, entry })),
    )
    .slice(0, ANOMALY_EXAMPLES)
    .map(
      ({ run, entry }) =>
        `- \`${run.policy}\` seed ${run.seed} day ${entry.day} — **${entry.detector}**: ${entry.summary}` +
        (entry.candidateCauses.length > 0
          ? ` _(leads: ${entry.candidateCauses.join('; ')})_`
          : ''),
    );

  return [
    '## Anomalies',
    '',
    `${total} across ${runs.filter((run) => _anomaliesOf(run).length > 0).length} of ${runs.length} runs.`,
    '',
    _row(['policy', 'seed', 'count', 'detectors']),
    _row(['---', '---:', '---:', '---']),
    ...rows,
    '',
    `First ${Math.min(ANOMALY_EXAMPLES, total)}:`,
    '',
    ...examples,
    '',
  ];
}

function _headlineEndingsSection(
  runs: AutoplayRun[],
  policies: string[],
): string[] {
  const observed = ENDING_ORDER.filter((ending) =>
    runs.some((run) => run.ending?.primary === ending),
  );
  const unfinished = runs.some((run) => run.ending === undefined);
  const columns = [...observed, ...(unfinished ? ['unfinished'] : [])];
  const rows = policies.map((policy) => {
    const mine = runs.filter((run) => run.policy === policy);
    const cells = columns.map((column) =>
      String(
        mine.filter((run) => (run.ending?.primary ?? 'unfinished') === column)
          .length,
      ),
    );
    return _row([policy, String(mine.length), ...cells]);
  });
  return [
    '## Headline endings',
    '',
    'One headline is selected per run. Crown headlines follow engine precedence and are not an exclusive list of crowns earned.',
    '',
    _row(['policy', 'runs', ...columns]),
    _row(['---', '---:', ...columns.map(() => '---:')]),
    ...rows,
    '',
  ];
}

function _achievedCrownsSection(
  runs: AutoplayRun[],
  policies: string[],
  rulesetId: string,
): string[] {
  const rows = policies.map((policy) => {
    const mine = runs.filter((run) => run.policy === policy);
    const target = _targetCrown(policy, rulesetId);
    const targetCount = target
      ? mine.filter((run) => run.ending?.achieved?.includes(target)).length
      : undefined;
    return _row([
      policy,
      String(mine.length),
      target ?? '-',
      targetCount === undefined
        ? '-'
        : `${targetCount}/${mine.length} (${_percent(targetCount / mine.length)})`,
      ...CROWN_ORDER.map((crown) =>
        String(
          mine.filter((run) => run.ending?.achieved?.includes(crown)).length,
        ),
      ),
    ]);
  });
  return [
    '## Achieved crowns',
    '',
    'A run can earn more than one crown. Counts use `ending.achieved`; target achievement does not depend on which crown became the headline.',
    '',
    _row([
      'policy',
      'runs',
      'target crown',
      'target achieved',
      ...CROWN_ORDER,
    ]),
    _row(['---', '---:', '---', '---:', ...CROWN_ORDER.map(() => '---:')]),
    ...rows,
    '',
  ];
}

function _targetCrown(
  policy: string,
  rulesetId: string,
): CrownEndingId | undefined {
  const policyId = policy.includes('/') ? policy.split('/', 2)[1]! : policy;
  const targets =
    rulesetId === V07_RULESET_ID
      ? V07_POLICY_CROWN_TARGET
      : LEGACY_V06_POLICY_CROWN_TARGET;
  return targets[policyId];
}

function _outcomesSection(runs: AutoplayRun[], policies: string[]): string[] {
  const rows = policies.map((policy) => {
    const mine = runs.filter((run) => run.policy === policy);
    return _row([
      policy,
      _number(_median(mine.map((run) => run.endingDay ?? run.final.day)), 0),
      _money(_median(mine.map((run) => run.final.netPerDay))),
      _percent(_median(mine.map((run) => run.final.marketShareRequested))),
      _percent(_median(mine.map((run) => run.final.marketShareServed))),
      _money(_median(mine.map((run) => run.final.cash))),
      _number(_median(mine.map((run) => run.final.benchmarkRank)), 1),
    ]);
  });
  return [
    '## Outcomes',
    '',
    _row([
      'policy',
      'median ending day',
      'median net/day',
      'median share (requested)',
      'median share (served)',
      'median final cash',
      'median final bench rank',
    ]),
    _row(['---', '---:', '---:', '---:', '---:', '---:', '---:']),
    ...rows,
    '',
  ];
}

function _userDataOf(run: AutoplayRun): AutoplayUserDataSummary {
  return run.userData ?? {
    retention: 'zero-retention',
    users: 0,
    activeToday: 0,
    active7d: 0,
    active30d: 0,
    acquiredUsers: 0,
    switchedInUsers: 0,
    switchedOutUsers: 0,
    churnedUsers: 0,
    corpusTokensB: 0,
    usableCorpusTokensB: 0,
    usableCorpusQuality: 0,
    collapseRisk: 0,
    retainedUserTokensB: 0,
    syntheticComputeConsumed: 0,
    syntheticCashConsumed: 0,
    syntheticOutputTokensB: 0,
  };
}

function _userDataSection(runs: AutoplayRun[], policies: string[]): string[] {
  const rows = policies.map((policy) => {
    const mine = runs.filter((run) => run.policy === policy);
    const data = mine.map(_userDataOf);
    const retentions = [...new Set(data.map((entry) => entry.retention))];
    return _row([
      policy,
      retentions.length === 1 ? retentions[0]! : 'mixed',
      _number(_median(data.map((entry) => entry.active30d)), 0),
      _number(_median(data.map((entry) => entry.corpusTokensB)), 6),
      _number(_median(data.map((entry) => entry.retainedUserTokensB)), 6),
      _number(_median(data.map((entry) => entry.usableCorpusQuality)), 3),
      _percent(_median(data.map((entry) => entry.collapseRisk))),
      _number(_median(data.map((entry) => entry.syntheticOutputTokensB)), 6),
      _money(_median(data.map((entry) => entry.syntheticCashConsumed))),
    ]);
  });
  return [
    '## Users and data',
    '',
    _row([
      'policy',
      'retention',
      'median MAU',
      'median corpus tokens (B)',
      'median retained user tokens (B)',
      'median usable quality',
      'median collapse risk',
      'median synthetic output (B)',
      'median synthetic spend',
    ]),
    _row(['---', '---', '---:', '---:', '---:', '---:', '---:', '---:', '---:']),
    ...rows,
    '',
  ];
}

/** Cycle 3: seeds finally matter, so a single median hides the story. Min and
 * max across the seed sweep are the honest picture of a policy's spread. */
function _seedSpreadSection(runs: AutoplayRun[], policies: string[]): string[] {
  const rows = policies.map((policy) => {
    const cash = runs
      .filter((run) => run.policy === policy)
      .map((run) => run.final.cash);
    const min = Math.min(...cash);
    const max = Math.max(...cash);
    const median = _median(cash);
    return _row([
      policy,
      _money(min),
      _money(median),
      _money(max),
      median === 0 ? '-' : `${(((max - min) / Math.abs(median)) * 100).toFixed(1)}%`,
    ]);
  });
  return [
    '## Seed spread (final cash)',
    '',
    _row(['policy', 'min', 'median', 'max', 'spread / median']),
    _row(['---', '---:', '---:', '---:', '---:']),
    ...rows,
    '',
  ];
}

/** What the one shared compute market did. */
function _computeSection(runs: AutoplayRun[], policies: string[]): string[] {
  const rows = policies.map((policy) => {
    const mine = runs.filter((run) => run.policy === policy);
    return _row([
      policy,
      _money(_median(mine.map((run) => run.compute.spotPriceStart))),
      _money(_median(mine.map((run) => run.compute.spotPricePeak))),
      _money(_median(mine.map((run) => run.compute.spotPriceEnd))),
      _number(Math.max(...mine.map((run) => run.compute.maxLeadTimeDays)), 0),
      _number(Math.max(...mine.map((run) => run.compute.peakBacklogUnits)), 0),
      _number(Math.min(...mine.map((run) => run.compute.minAvailableSupply)), 0),
      _money(_median(mine.map((run) => run.compute.peakRentPerQuarter))),
      _number(Math.max(...mine.map((run) => run.compute.shelfShortDays)), 0),
    ]);
  });
  const producerRows = policies.map((policy) => {
    const mine = runs.filter((run) => run.policy === policy);
    return _row([
      policy,
      _number(_median(mine.map((run) => run.compute.productionStart)), 0),
      _number(_median(mine.map((run) => run.compute.productionEnd)), 0),
      _number(_median(mine.map((run) => run.compute.hyperscalerFleetStart)), 0),
      _number(_median(mine.map((run) => run.compute.hyperscalerFleetEnd)), 0),
      _percent(_median(mine.map((run) => run.compute.peakHyperscalerUtilization))),
      _number(_median(mine.map((run) => run.compute.playerOrders)), 0),
      _number(Math.max(...mine.map((run) => run.compute.maxPlayerWaitDays)), 0),
    ]);
  });
  return [
    '## Shared compute market',
    '',
    'Spot price is a median across seeds; queue wait, deepest backlog, thinnest rentable capacity and short days are worst-case.',
    '',
    _row([
      'policy',
      'spot start',
      'spot peak',
      'spot end',
      'max queue (d)',
      'peak backlog',
      'min rentable',
      'peak rent/qtr',
      'short days',
    ]),
    _row(['---', '---:', '---:', '---:', '---:', '---:', '---:', '---:', '---:']),
    ...rows,
    '',
    '### Producer, pools, and the player not being starved',
    '',
    'Worst-case player wait is order day to racks online, across seeds — the gate.',
    '',
    _row([
      'policy',
      'prod start/qtr',
      'prod end/qtr',
      'pool fleet start',
      'pool fleet end',
      'peak pool util',
      'player orders',
      'worst wait (d)',
    ]),
    _row(['---', '---:', '---:', '---:', '---:', '---:', '---:', '---:']),
    ...producerRows,
    '',
    ..._earlyScarcitySection(runs, policies),
  ];
}

/** Quarters the "compute constrained EARLY" direction is judged over. */
const EARLY_QUARTERS = 4;

/**
 * Is the queue a presence, or a thing that happens to other people?
 *
 * A peak backlog posted in Q9 does not answer that. This reads the first four
 * quarters one at a time: how often anybody was standing in the queue, how
 * deep it was, and what a hundred units would have been quoted — the number a
 * player is actually looking at when they decide how many to order.
 */
function _earlyScarcitySection(runs: AutoplayRun[], policies: string[]): string[] {
  const quarters = Array.from({ length: EARLY_QUARTERS }, (_, index) => index + 1);
  // Tolerant of a run written by an older harness: a telemetry JSON from
  // before this section existed still has to render a report.
  const sampleAt = (run: AutoplayRun, quarter: number) =>
    (run.compute.scarcityByQuarter ?? []).find((sample) => sample.quarter === quarter);

  const section = (
    title: string,
    read: (sample: ScarcityQuarterSample) => number,
    format: (value: number) => string,
  ): string[] => {
    const rows = policies.map((policy) => {
      const mine = runs.filter((run) => run.policy === policy);
      return _row([
        policy,
        ...quarters.map((quarter) => {
          const values = mine.flatMap((run) => {
            const sample = sampleAt(run, quarter);
            return sample ? [read(sample)] : [];
          });
          return values.length === 0 ? '-' : format(_median(values));
        }),
      ]);
    });
    return [
      title,
      '',
      _row(['policy', ...quarters.map((quarter) => `Q${quarter}`)]),
      _row(['---', ...quarters.map(() => '---:')]),
      ...rows,
      '',
    ];
  };

  return [
    '### Early scarcity — is the queue a presence?',
    '',
    `Medians across seeds, first ${EARLY_QUARTERS} quarters. The quote is what a ` +
      `fresh ${MID_SIZE_ORDER_UNITS}-unit order would have been told that day; the ` +
      `floor is ${GPU_SHIPPING_FLOOR_DAYS} days of shipping plus your own build time, ` +
      'so anything near it means nobody was ahead of you.',
    '',
    ...section('**Days with anybody in the queue**', (s) => s.nonemptyShare, _percent),
    ...section('**Backlog depth (units)**', (s) => s.medianBacklogUnits, (value) =>
      _number(value, 0),
    ),
    ...section(
      `**Quote for ${MID_SIZE_ORDER_UNITS} units (days)**`,
      (s) => s.medianQuoteDays,
      (value) => _number(value, 0),
    ),
    ...section('**Orders standing in the queue**', (s) => s.medianQueueLength, (value) =>
      _number(value, 1),
    ),
  ];
}

/**
 * The demand side of the queue: rivals buying, not just renting.
 *
 * Before this cycle the answer was a single number — zero — and it was the
 * documented reason the producer's book emptied out after Q2 on the identities
 * that rent lightly. Orders per quarter is the honest read: a market where a
 * lab commits capital twice a year is a market with somebody in front of you.
 */
function _rivalOrdersSection(runs: AutoplayRun[], policies: string[]): string[] {
  const ordersOf = (run: AutoplayRun) => run.compute.rivalOrders ?? [];
  const total = runs.reduce((sum, run) => sum + ordersOf(run).length, 0);
  if (total === 0) {
    return [
      '## Rival GPU orders',
      '',
      'No rival lab committed to a GPU order in any run — they only rented.',
      '',
    ];
  }
  const rows = policies.map((policy) => {
    const mine = runs.filter((run) => run.policy === policy);
    const orders = mine.flatMap(ordersOf);
    const byLab = new Map<string, number>();
    for (const order of orders) {
      byLab.set(order.lab, (byLab.get(order.lab) ?? 0) + 1);
    }
    return _row([
      policy,
      _number(_median(mine.map((run) => ordersOf(run).length)), 1),
      _number(_median(orders.map((order) => order.units)), 0),
      _number(Math.max(...orders.map((order) => order.units), 0), 0),
      _number(_median(orders.map((order) => order.day)), 0),
      [...byLab.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([lab, count]) => `${lab} x${count}`)
        .join(', ') || '-',
    ]);
  });
  return [
    '## Rival GPU orders',
    '',
    _row([
      'policy',
      'median orders/run',
      'median units',
      'largest order',
      'median order day',
      'who bought',
    ]),
    _row(['---', '---:', '---:', '---:', '---:', '---']),
    ...rows,
    '',
  ];
}

/**
 * Did the rivals actually operate, or merely exist?
 *
 * Pooled across every run, one row per lab. The two columns that matter are
 * `zero-served days` — Jordan's bug report, as a count — and `auto-rented`,
 * which is the whole claim that rivals use the player's own rental mechanism
 * rather than having one described for them in a design document.
 */
function _rivalOperationsSection(runs: AutoplayRun[]): string[] {
  const byLab = new Map<string, RivalOperationsSample[]>();
  for (const run of runs) {
    for (const sample of run.rivalOperations ?? []) {
      byLab.set(sample.lab, [...(byLab.get(sample.lab) ?? []), sample]);
    }
  }
  if (byLab.size === 0) {
    return [];
  }
  const rows = [...byLab.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([lab, samples]) =>
      _row([
        lab,
        samples[0]!.strategy,
        _percent(_median(samples.map((entry) => entry.meanServedShare))),
        _number(_median(samples.map((entry) => entry.daysZeroServed)), 0),
        _number(
          _median(samples.map((entry) => entry.daysBelowFloorWithHealthyCash)),
          0,
        ),
        _number(_median(samples.map((entry) => entry.daysAutoRenting)), 0),
        _number(_median(samples.map((entry) => entry.peakAutoRentedGpus)), 0),
        _number(_median(samples.map((entry) => entry.ownedGpusStart)), 0),
        _number(_median(samples.map((entry) => entry.ownedGpusEnd)), 0),
        _number(_median(samples.map((entry) => entry.ordersPlaced)), 1),
      ]),
    );
  return [
    '## Rival operations',
    '',
    `Medians across every run. "Starved" counts days a lab delivered under ` +
      `${(RIVAL_SERVE_FLOOR_SHARE * 100).toFixed(0)}% of its book while NOT ` +
      `cash-strapped — the class that is a bug rather than a market.`,
    '',
    _row([
      'lab',
      'doctrine',
      'mean served',
      'zero-served days',
      'starved days',
      'days auto-renting',
      'peak auto-rented',
      'owned start',
      'owned end',
      'orders',
    ]),
    _row(['---', '---', '---:', '---:', '---:', '---:', '---:', '---:', '---:', '---:']),
    ...rows,
    '',
    ..._rivalPortfolioSection(byLab),
  ];
}

/**
 * What each rival lab actually built and what it charged for it.
 *
 * The two numbers balance pass 2 is judged on from the rivals' side: model
 * sizes (before this cycle every lab in every run trained exactly one size,
 * 10B, because `TrainingProfile` never named one) and margin. A field where
 * competitors strengthen is a field where net per day compresses.
 */
function _rivalPortfolioSection(
  byLab: Map<string, RivalOperationsSample[]>,
): string[] {
  const rows = [...byLab.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([lab, samples]) => {
      const sizes = [
        ...new Set(samples.flatMap((entry) => entry.modelParamsB ?? [])),
      ].sort((left, right) => left - right);
      return _row([
        lab,
        samples[0]!.strategy,
        sizes.length === 0
          ? '-'
          : `${sizes.length} distinct: ${sizes[0]}B - ${sizes.at(-1)}B (median ${_median(sizes)}B)`,
        _number(_median(samples.map((entry) => entry.endPrice ?? 0)), 2),
        _money(_median(samples.map((entry) => entry.meanNetPerDay ?? 0))),
      ]);
    });
  return [
    '### Rival portfolios — model sizes, price and margin',
    '',
    'Sizes are every distinct parameter count the lab trained, pooled across ' +
      'runs; price is the flagship at the close; margin is mean net per day.',
    '',
    _row(['lab', 'doctrine', 'model sizes trained', 'end price', 'mean net/day']),
    _row(['---', '---', '---', '---:', '---:']),
    ...rows,
    '',
  ];
}

/**
 * Does the frontier actually sell to the people who should buy it?
 *
 * One aggregate share cannot answer ranked problem #10. The elasticity
 * rebalance is a claim about *segments* — that enterprises and developers pay
 * up for capability while the massMarket keeps shopping on price — and this is
 * the table that either shows it or does not.
 */
function _segmentShareSection(runs: AutoplayRun[], policies: string[]): string[] {
  const segments: Segment[] = ['developers', 'enterprise', 'massMarket'];
  const rows = policies.map((policy) => {
    const finals = runs
      .filter((run) => run.policy === policy)
      .flatMap((run) => {
        const last = run.quarters.at(-1)?.segmentShareServed;
        return last ? [last] : [];
      });
    return _row([
      policy,
      ...segments.map((segment) =>
        finals.length === 0
          ? '-'
          : _percent(_median(finals.map((entry) => entry[segment]))),
      ),
    ]);
  });
  return [
    '## Player share by segment (final quarter)',
    '',
    'Median share of DELIVERED tokens inside each segment at the last quarter ' +
      'close. Capability should buy developers and enterprise; price should buy ' +
      'the massMarket.',
    '',
    _row(['policy', ...segments]),
    _row(['---', ...segments.map(() => '---:')]),
    ...rows,
    '',
  ];
}

/**
 * Who held the benchmark lead, and for how long the player held it.
 *
 * A crown decided in Q4 and never contested again reads identically to a
 * hard-won one in the endings table, which is why "I just always go frontier"
 * survived every balance gate this project has. This section is the baseline
 * snapshot that difficulty work will be judged against.
 */
function _benchLeadSection(runs: AutoplayRun[], policies: string[]): string[] {
  const rows = policies.map((policy) => {
    const mine = runs.filter((run) => run.policy === policy);
    const leaders = new Map<string, number>();
    for (const run of mine) {
      for (const sample of run.quarters) {
        const lab = sample.benchLeaderLab ?? '-';
        leaders.set(lab, (leaders.get(lab) ?? 0) + 1);
      }
    }
    return _row([
      policy,
      _number(
        _median(
          mine.map(
            (run) =>
              run.final.quartersAtRank1 ??
              run.quarters.filter((sample) => sample.benchmarkRank === 1).length,
          ),
        ),
        1,
      ),
      _number(_median(mine.map((run) => _firstRank1Quarter(run))), 1),
      [...leaders.entries()]
        .sort(([, left], [, right]) => right - left)
        .map(([lab, count]) => `${lab} ${count}`)
        .join(', ') || '-',
    ]);
  });
  return [
    '## Who held the bench lead',
    '',
    'Quarter closes only. "Lead changes" counts every quarter whose leader ' +
      'differs from the quarter before it, across all seeds of a policy.',
    '',
    _row([
      'policy',
      'median quarters at #1',
      'median first quarter at #1',
      'quarter closes by leader',
    ]),
    _row(['---', '---:', '---:', '---']),
    ...rows,
    '',
    `Lead changes across all runs: ${runs.reduce(
      (sum, run) => sum + _leadChanges(run),
      0,
    )}`,
    '',
    // The difficulty question in one number. A lead the player takes and never
    // has to defend is a crown decided in Q4; a lead taken back is a game.
    `Quarters a RIVAL took the lead off the player: ${runs.reduce(
      (sum, run) => sum + _leadTakesFromPlayer(run),
      0,
    )}`,
    '',
  ];
}

const PLAYER_LEADERBOARD_LAB = 'You';

/** Quarter closes where the player held the bench lead at the previous close
 * and a rival holds it at this one. */
function _leadTakesFromPlayer(run: AutoplayRun): number {
  let takes = 0;
  for (let index = 1; index < run.quarters.length; index += 1) {
    const before = run.quarters[index - 1]!.benchLeaderLab;
    const now = run.quarters[index]!.benchLeaderLab;
    if (before === PLAYER_LEADERBOARD_LAB && now !== PLAYER_LEADERBOARD_LAB) {
      takes += 1;
    }
  }
  return takes;
}

/** The quarter the player first closed at rank 1; the horizon if never. */
function _firstRank1Quarter(run: AutoplayRun): number {
  const found = run.quarters.find((sample) => sample.benchmarkRank === 1);
  return found ? found.quarter : (run.quarters.length + 1);
}

function _leadChanges(run: AutoplayRun): number {
  let changes = 0;
  for (let index = 1; index < run.quarters.length; index += 1) {
    if (run.quarters[index]!.benchLeaderLab !== run.quarters[index - 1]!.benchLeaderLab) {
      changes += 1;
    }
  }
  return changes;
}

/** Cycle 2: which rivals ran out of investors, in which run, and when. Exits
 * should be possible but not routine against competent play. */
function _exitsSection(runs: AutoplayRun[]): string[] {
  const rows = runs.flatMap((run) =>
    run.final.rivals
      .filter((rival) => rival.status !== 'active')
      .map((rival) =>
        _row([
          run.policy,
          String(run.seed),
          rival.name,
          rival.strategy,
          rival.status,
          rival.exitDay === undefined ? '-' : String(rival.exitDay),
        ]),
      ),
  );
  if (rows.length === 0) {
    return ['## Rival exits', '', 'No rival left the market in any run.', ''];
  }
  return [
    '## Rival exits',
    '',
    _row(['policy', 'seed', 'lab', 'strategy', 'status', 'exit day']),
    _row(['---', '---:', '---', '---', '---', '---:']),
    ...rows,
    '',
  ];
}

function _trajectorySection(runs: AutoplayRun[], policies: string[]): string[] {
  const maxQuarter = runs.reduce(
    (max, run) => Math.max(max, run.quarters.length),
    0,
  );
  const quarterIndices = Array.from({ length: maxQuarter }, (_, i) => i + 1);
  const rows = policies.map((policy) => {
    const mine = runs.filter((run) => run.policy === policy);
    const medians = quarterIndices.map((quarter) =>
      _median(
        mine
          .map((run) => run.quarters[quarter - 1]?.benchmarkRank)
          .filter((rank): rank is number => rank !== undefined),
      ),
    );
    return _row([
      policy,
      ...medians.map((rank) => (Number.isNaN(rank) ? '-' : _number(rank, 1))),
      medians.map(_rankGlyph).join(''),
    ]);
  });
  return [
    '## Bench rank trajectory',
    '',
    'Median player benchmark rank at each quarter close (1 = best).',
    '',
    _row(['policy', ...quarterIndices.map((q) => `Q${q}`), 'trend']),
    _row(['---', ...quarterIndices.map(() => '---:'), '---']),
    ...rows,
    '',
  ];
}

function _policyOrder(runs: AutoplayRun[]): string[] {
  const seen = [...new Set(runs.map((run) => run.policy))];
  return seen.sort((a, b) => {
    const [leftDifficulty, leftPolicy = a] = a.includes('/')
      ? a.split('/', 2)
      : ['', a];
    const [rightDifficulty, rightPolicy = b] = b.includes('/')
      ? b.split('/', 2)
      : ['', b];
    const difficultyOrder = ['founder', 'challenger', 'frontier'];
    const leftDifficultyIndex = difficultyOrder.indexOf(leftDifficulty ?? '');
    const rightDifficultyIndex = difficultyOrder.indexOf(rightDifficulty ?? '');
    if (leftDifficultyIndex !== rightDifficultyIndex) {
      if (leftDifficultyIndex < 0) return 1;
      if (rightDifficultyIndex < 0) return -1;
      return leftDifficultyIndex - rightDifficultyIndex;
    }
    const left = POLICY_IDS.indexOf(leftPolicy);
    const right = POLICY_IDS.indexOf(rightPolicy);
    if (left === right) return a.localeCompare(b);
    if (left < 0) return 1;
    if (right < 0) return -1;
    return left - right;
  });
}

function _plural(count: number, singular: string, plural: string): string {
  return count === 1 ? singular : plural;
}

function _seeds(runs: AutoplayRun[]): number[] {
  return [...new Set(runs.map((run) => run.seed))].sort((a, b) => a - b);
}

function _seedCount(runs: AutoplayRun[]): number {
  return _seeds(runs).length;
}

function _row(cells: string[]): string {
  return `| ${cells.join(' | ')} |`;
}

function _median(values: number[]): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function _rankGlyph(rank: number): string {
  if (Number.isNaN(rank)) return ' ';
  const index = Math.min(RANK_GLYPHS.length - 1, Math.max(0, Math.round(rank) - 1));
  return RANK_GLYPHS[index]!;
}

function _number(value: number, digits: number): string {
  return Number.isNaN(value) ? '-' : value.toFixed(digits);
}

function _percent(value: number): string {
  return Number.isNaN(value) ? '-' : `${(value * 100).toFixed(1)}%`;
}

function _money(value: number): string {
  if (Number.isNaN(value)) return '-';
  const sign = value < 0 ? '-' : '';
  const magnitude = Math.abs(value);
  if (magnitude >= 1e9) return `${sign}$${(magnitude / 1e9).toFixed(2)}B`;
  if (magnitude >= 1e6) return `${sign}$${(magnitude / 1e6).toFixed(2)}M`;
  if (magnitude >= 1e3) return `${sign}$${(magnitude / 1e3).toFixed(1)}k`;
  return `${sign}$${magnitude.toFixed(0)}`;
}

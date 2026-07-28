import { hyperscalerUtilization } from '../engine/_hyperscalers';
import { playerBenchmarkRank, playerPricePerfRank } from '../engine/_market';
import { producerBacklogUnits, quotedEtaDays } from '../engine/_producer';
import {
  DAYS_PER_QUARTER,
  GAME_LENGTH_QUARTERS,
  GPU_SHIPPING_FLOOR_DAYS,
} from '../engine/constants';
import { resolveEndingForDayResult } from '../engine/endings';
import { runDay } from '../engine/simulation';
import { createInitialState } from '../engine/state';
import type {
  DayResult,
  DayStats,
  EndingEvaluation,
  EndingId,
  GameState,
  QuarterReport,
  RivalLifecycleStatus,
  RivalStrategy,
} from '../engine/types';
import {
  ANOMALY_HISTORY_DAYS,
  scanDayForAnomalies,
  type Anomaly,
} from './anomalies';
import { decidesDaily, POLICY_IDS, policyById } from './policies';

// Headless autoplay: the measuring stick for balance work. Every run goes
// through the real `runDay` and the engine's own run-over policy, so a harness
// ending is the ending a player would have seen on that day.

export const AUTOPLAY_POLICY_IDS = POLICY_IDS;

export const DEFAULT_AUTOPLAY_DAYS = GAME_LENGTH_QUARTERS * DAYS_PER_QUARTER;

export interface AutoplayOptions {
  seed: number;
  policyId: string;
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
  rivals: AutoplayRivalSummary[];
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
  /** Every day the run could not explain to itself. Empty is the goal. */
  anomalies: Anomaly[];
}

export function runAutoplay(options: AutoplayOptions): AutoplayRun {
  const days = options.days ?? DEFAULT_AUTOPLAY_DAYS;
  const eventsEnabled = options.eventsEnabled ?? false;
  const policy = policyById(options.policyId);
  let state: GameState = {
    ...createInitialState(options.seed, { experimentalEvents: eventsEnabled }),
    eventsEnabled,
  };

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
  };
  const scarcity = new Map<number, ScarcityDayReadings>();
  // Order day per live player order, so a delivery can be dated back to when
  // it was actually committed to.
  const playerOrderDays = new Map<string, number>();
  const pending = { revenue: 0, net: 0, days: 0 };
  const anomalies: Anomaly[] = [];
  // Newest first, one launch ramp deep — all a detector is allowed to see.
  const recent: DayResult[] = [];
  let ending: EndingEvaluation | undefined;
  let endingDay: number | null = null;
  let last: DayResult | undefined;
  const daily = decidesDaily(options.policyId);

  for (let day = 1; day <= days; day += 1) {
    // Scripted identities decide once per quarter, exactly like the balance
    // suite. Probes may ask for a daily clock; see `decidesDaily`.
    const actions =
      daily || state.dayOfQuarter === 1
        ? policy(state, state.quarter, last?.dayStats)
        : [];
    const result = runDay(state, actions);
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
    config: { days, eventsEnabled },
    seed: options.seed,
    policy: options.policyId,
    ending,
    endingDay,
    quarters,
    final: _finalSummary(last, quarters, pending),
    compute,
    anomalies,
  };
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
  };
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

const RANK_GLYPHS = ['█', '▇', '▅', '▃', '▁'];

export function renderAutoplayReport(
  runs: AutoplayRun[],
  meta: AutoplayReportMeta,
): string {
  const policies = _policyOrder(runs);
  const lines: string[] = [
    '# Autoplay report',
    '',
    `- runstamp: ${meta.runstamp}`,
    ...(meta.label ? [`- label: ${meta.label}`] : []),
    `- runs: ${runs.length} (${policies.length} policies x ${_seedCount(runs)} seeds)`,
    `- seeds: ${_seeds(runs).join(', ')}`,
    `- horizon: ${runs[0]?.config.days ?? DEFAULT_AUTOPLAY_DAYS} days, event cards ${
      runs.some((run) => run.config.eventsEnabled) ? 'on' : 'off'
    }`,
    '',
  ];
  lines.push(..._anomaliesSection(runs, policies));
  lines.push(..._endingsSection(runs, policies));
  lines.push(..._outcomesSection(runs, policies));
  lines.push(..._seedSpreadSection(runs, policies));
  lines.push(..._computeSection(runs, policies));
  lines.push(..._exitsSection(runs));
  lines.push(..._trajectorySection(runs, policies));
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

function _endingsSection(runs: AutoplayRun[], policies: string[]): string[] {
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
    '## Endings',
    '',
    _row(['policy', 'runs', ...columns]),
    _row(['---', '---:', ...columns.map(() => '---:')]),
    ...rows,
    '',
  ];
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
    const left = POLICY_IDS.indexOf(a);
    const right = POLICY_IDS.indexOf(b);
    if (left === right) return a.localeCompare(b);
    if (left < 0) return 1;
    if (right < 0) return -1;
    return left - right;
  });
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

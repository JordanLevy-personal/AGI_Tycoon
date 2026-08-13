import type {
  DayStats,
  GameState,
  GpuDelivery,
  ModelEntity,
  ModelStatus,
  Rival,
  RivalLifecycleStatus,
  RivalStrategy,
} from '../engine/types';
import { money, num, pct, price, tokens } from './format';
import {
  buildIncumbentFinanceView,
  type IncumbentFinanceView,
} from './incumbentFinanceView';
import { labEventsForActor, type LabEvent } from './labEvents';
import { buildMarketBoard, type MarketBoardRow } from './marketBoard';
import type { RowTone } from './vitalsDrilldown';

/**
 * A lab, opened up.
 *
 * Rival cards on the Market tab already said a lot about four labs and nothing
 * about the fifth, and every other surface that printed a lab name printed dead
 * text. This is the one page behind every one of those names, built the same
 * way for the player as for a rival — asymmetry here would be a claim that the
 * player is a different kind of thing from a competitor, which is exactly the
 * claim the rival-agency work spent four cycles refuting.
 *
 * Everything is visible for now. When the espionage / competitive-intel track
 * lands, gating goes here — at the builder, once — so no surface can leak what
 * the profile decided to withhold. See `docs/ideas.md`.
 */

export interface LabProfileStat {
  key: string;
  label: string;
  value: string;
  note?: string;
  tone?: RowTone;
}

export interface LabModelRow {
  key: string;
  name: string;
  status: ModelStatus;
  statusLabel: string;
  /** Absolute day the model went on sale; undefined if it never has. */
  releasedDay?: number;
  releasedLabel: string;
  capability: number;
  knowledge: number;
  alignment: number;
  paramsB: number;
  price: number;
  priceLabel: string;
  /** Capability per dollar of list price; undefined when nothing is charged,
   * because a free model has no value FOR MONEY, not an infinite one. */
  capabilityPerDollar?: number;
  capabilityPerDollarLabel: string;
  launchPrice?: number;
  launchLabel: string;
  /** For sale right now, paid or open. */
  live: boolean;
}

export interface LabProgramDecision {
  key: 'market' | 'operating' | 'capital';
  title: string;
  summary: string;
  evidence: string;
}

export interface LabProgramCard {
  core: RivalStrategy;
  active: RivalStrategy;
  /** Running a program that is not its own doctrine — a temporary response. */
  responding: boolean;
  rationale: string;
  nextDecisionDay: number;
  decisions: LabProgramDecision[];
}

export interface LabProfile {
  actorId: string;
  lab: string;
  isPlayer: boolean;
  color: string;
  doctrine: string;
  blurb: string;
  status: RivalLifecycleStatus;
  statusNote?: string;
  overview: LabProfileStat[];
  market: LabProfileStat[];
  program?: LabProgramCard;
  models: LabModelRow[];
  events: LabEvent[];
}

export interface LabProfileInput {
  state: GameState;
  actorId: string;
  lastDay?: DayStats;
  dailySeries?: readonly DayStats[];
  events?: readonly LabEvent[];
}

const DOCTRINE_BLURB: Record<RivalStrategy, string> = {
  frontier: 'outspends everyone',
  cheap: 'undercuts everyone',
  open: 'gives it away',
  enterprise: 'sells trust',
};

const STATUS_LABEL: Record<ModelStatus, string> = {
  training: 'training',
  ready: 'ready to deploy',
  serving: 'serving',
  openWeights: 'open weights',
  deprecated: 'deprecated',
};

const LIVE: ReadonlySet<ModelStatus> = new Set<ModelStatus>(['serving', 'openWeights']);

export function buildLabProfile(input: LabProfileInput): LabProfile | undefined {
  const { state, actorId } = input;
  const rival = state.rivals.find((candidate) => candidate.id === actorId);
  if (actorId !== 'player' && !rival) return undefined;

  const board = buildMarketBoard(state, input.lastDay, input.dailySeries ?? []);
  const row = board.find((entry) => entry.actorId === actorId);
  if (!row) return undefined;

  return {
    actorId,
    lab: row.lab,
    isPlayer: row.isPlayer,
    color: row.color,
    doctrine: rival ? rival.strategy.toUpperCase() : 'YOUR LAB',
    blurb: rival ? DOCTRINE_BLURB[rival.strategy] : 'the lab you are running',
    status: row.status,
    statusNote: _statusNote(rival),
    overview: rival ? _rivalOverview(rival, input) : _playerOverview(state, input),
    market: _market(row, input.lastDay),
    program: rival ? _program(rival) : undefined,
    models: _models(rival ? rival.models : state.models),
    // Newest first: a profile is a feed to be read, not an axis to be plotted.
    events: labEventsForActor(input.events ?? [], actorId).sort(
      (a, b) => b.day - a.day,
    ),
  };
}

// --- Overview ---------------------------------------------------------------

function _playerOverview(state: GameState, input: LabProfileInput): LabProfileStat[] {
  const actor = input.lastDay?.actorStats?.find((entry) => entry.actorId === 'player');
  const finance = state.lastClosedFinance;

  return [
    _fleetStat(state.company.gpus, state.company.rentedGpus, state.pendingGpuDeliveries),
    _stat('cash', 'CASH', money(state.company.cash)),
    _stat(
      'valuation',
      'VALUATION',
      money(input.lastDay?.valuation ?? state.company.valuation),
      'live mark',
    ),
    _stat('founder', 'FOUNDER', pct(state.company.ownershipFraction), 'still yours'),
    _stat('hype', 'HYPE', num(state.company.hype)),
    _stat('ecosystem', 'ECOSYSTEM', num(state.company.ecosystem)),
    _stat('sentiment', 'SENTIMENT', num(actor?.sentiment ?? state.company.sentiment)),
    _momentumStat(actor?.momentum ?? state.company.momentum),
    _runwayStat(finance?.runwayQuarters, finance?.quarter),
    _stat('assets', 'ASSETS', `${state.dataSources.length} data`, `${state.research.unlocked.length} R&D`),
  ];
}

function _rivalOverview(rival: Rival, input: LabProfileInput): LabProfileStat[] {
  const actor = input.lastDay?.actorStats?.find((entry) => entry.actorId === rival.id);
  const finance = rival.finance?.lastClosed;
  const incumbentFinance = rival.company.incumbentFinance
    ? buildIncumbentFinanceView(rival.company.incumbentFinance)
    : undefined;

  return [
    _fleetStat(rival.company.gpus, rival.company.rentedGpus, rival.pendingGpuDeliveries),
    _stat('cash', 'CASH', money(rival.company.cash)),
    _stat('valuation', 'VALUATION', money(rival.company.valuation), 'last close'),
    ...(incumbentFinance
      ? _incumbentFinanceStats(incumbentFinance)
      : [_stat('founder', 'FOUNDER', pct(rival.company.ownershipFraction), 'undiluted')]),
    _stat('hype', 'HYPE', num(rival.company.hype)),
    _stat('ecosystem', 'ECOSYSTEM', num(rival.company.ecosystem)),
    _stat('sentiment', 'SENTIMENT', num(actor?.sentiment ?? rival.company.sentiment)),
    _momentumStat(actor?.momentum ?? rival.company.momentum),
    ...(incumbentFinance
      ? []
      : [_runwayStat(finance?.runwayQuarters, finance?.quarter)]),
    _stat(
      'assets',
      'ASSETS',
      `${rival.dataSources.length} data`,
      `${rival.research.unlocked.length} R&D`,
    ),
  ];
}

function _incumbentFinanceStats(
  finance: IncumbentFinanceView,
): LabProfileStat[] {
  const request = finance.pendingBudgetRequest;
  const commitment = finance.latestCommitment;

  return [
    _stat('stage', 'STAGE', finance.stageLabel, undefined, 'pos'),
    _stat(
      'budgetApproved',
      'BUDGET APPROVED',
      finance.capitalBudget.approvedLabel,
    ),
    _stat(
      'budgetCommitted',
      'BUDGET COMMITTED',
      finance.capitalBudget.committedLabel,
    ),
    _stat(
      'budgetAvailable',
      'BUDGET AVAILABLE',
      finance.capitalBudget.availableLabel,
    ),
    _stat(
      'budgetRequest',
      'BUDGET REQUEST',
      request?.amountLabel ?? 'none',
      request?.decisionLabel ?? 'no pending budget request',
      request ? 'warn' : 'dim',
    ),
    _stat(
      'obligations',
      'OBLIGATIONS',
      finance.obligations.amountPerDayLabel,
      'public-company operating cost',
    ),
    _stat(
      'latestCommitment',
      'LATEST COMMITMENT',
      commitment?.amountLabel ?? 'none',
      commitment
        ? `${commitment.programId} · ${commitment.committedDayLabel}`
        : 'no program commitments',
      commitment ? undefined : 'dim',
    ),
  ];
}

function _fleetStat(
  owned: number,
  rented: number,
  pending: readonly GpuDelivery[] = [],
): LabProfileStat {
  const inTransit = pending.reduce((sum, delivery) => sum + delivery.count, 0);
  const note = [`${num(owned)} owned`, `${num(rented)} rented`]
    .concat(inTransit > 0 ? [`${num(inTransit)} in transit`] : [])
    .join(' · ');

  return _stat('gpus', 'GPUS', num(owned + rented + inTransit), note);
}

function _momentumStat(momentum: number): LabProfileStat {
  return {
    key: 'momentum',
    label: 'MOMENTUM',
    value: `${momentum >= 0 ? '+' : ''}${momentum.toFixed(2)}`,
    tone: momentum > 0 ? 'pos' : momentum < 0 ? 'neg' : 'dim',
  };
}

function _runwayStat(
  runwayQuarters: number | null | undefined,
  quarter?: number,
): LabProfileStat {
  if (runwayQuarters === undefined) {
    return _stat('runway', 'RUNWAY', '--', 'no closed quarter yet', 'dim');
  }
  if (runwayQuarters === null) {
    return _stat('runway', 'RUNWAY', 'not burning', `Q${quarter} books`, 'pos');
  }
  return _stat(
    'runway',
    'RUNWAY',
    `${runwayQuarters.toFixed(1)} qtrs`,
    `Q${quarter} books`,
    runwayQuarters < 2 ? 'neg' : runwayQuarters < 4 ? 'warn' : 'dim',
  );
}

// --- The Market tab's own columns, for one lab ------------------------------

function _market(row: MarketBoardRow, lastDay?: DayStats): LabProfileStat[] {
  const actor = lastDay?.actorStats?.find((entry) => entry.actorId === row.actorId);

  return [
    _stat('flagship', 'FLAGSHIP', row.model, 'best model for sale'),
    _stat('capability', 'CAPABILITY', num(row.capability)),
    _stat('price', 'PRICE', price(row.price), 'per 1M tokens'),
    _stat('perDollar', 'CAP / $', row.capabilityPerDollar.toFixed(2), 'capability per dollar'),
    _stat('share', 'SHARE', `${(row.share * 100).toFixed(1)}%`, 'of tokens delivered today'),
    _stat('served', 'SERVED', `${tokens(row.servedTokens)}`, 'delivered today'),
    _stat('revenue', 'REV / DAY', money(row.revenuePerDay)),
    _stat('trust', 'TRUST', num(row.trust)),
    _stat(
      'uptime',
      'UPTIME',
      pct(row.uptime),
      '30d delivered / requested',
      row.uptime < 0.9 ? 'neg' : row.uptime < 0.99 ? 'warn' : 'pos',
    ),
    _stat(
      'degradation',
      'DEGRADED',
      actor ? pct(actor.degradation) : '--',
      'of today’s book unserved',
      actor && actor.degradation > 0 ? 'warn' : 'dim',
    ),
  ];
}

// --- The live program card --------------------------------------------------

function _program(rival: Rival): LabProgramCard {
  const decision = rival.decision;
  const decisions: LabProgramDecision[] = [];

  if (decision.marketResponse) {
    decisions.push({
      key: 'market',
      title: `MARKET RESPONSE · evidence D${decision.marketResponse.evidenceDay}`,
      summary: decision.marketResponse.summary,
      evidence: decision.marketResponse.evidence,
    });
  }
  if (decision.operatingResponse) {
    decisions.push({
      key: 'operating',
      title: `OPERATING RESPONSE · evidence D${decision.operatingResponse.evidenceDay}`,
      summary: decision.operatingResponse.summary,
      evidence: decision.operatingResponse.evidence,
    });
  }
  if (decision.capitalResponse) {
    const capital = decision.capitalResponse;
    decisions.push({
      key: 'capital',
      title: `CAPITAL · ${capital.outcome.toUpperCase()}${
        capital.evidenceQuarter !== undefined ? ` · evidence Q${capital.evidenceQuarter}` : ''
      }`,
      summary: capital.summary,
      evidence: capital.evidence,
    });
  }

  return {
    core: rival.strategy,
    active: decision.activeProgram,
    responding: decision.activeProgram !== rival.strategy,
    rationale: decision.lastRationale ?? 'Assessing the opening market.',
    nextDecisionDay: decision.nextDecisionDay,
    decisions,
  };
}

// --- The catalogue ----------------------------------------------------------

/**
 * Newest first. A model still in training has no launch day and is the newest
 * thing the lab has, so it sorts above everything that has already shipped.
 */
function _models(models: readonly ModelEntity[]): LabModelRow[] {
  return [...models]
    .sort((a, b) => (b.releasedDay ?? Number.POSITIVE_INFINITY) - (a.releasedDay ?? Number.POSITIVE_INFINITY))
    .map((model) => ({
      key: model.id,
      name: model.name,
      status: model.status,
      statusLabel: STATUS_LABEL[model.status],
      releasedDay: model.releasedDay,
      releasedLabel: _releasedLabel(model.releasedDay),
      capability: model.stats.capability,
      knowledge: model.stats.knowledge,
      alignment: model.stats.alignment,
      paramsB: model.paramsB,
      price: model.price,
      priceLabel: price(model.price),
      capabilityPerDollar: _perDollar(model),
      capabilityPerDollarLabel:
        _perDollar(model)?.toFixed(2) ?? '—',
      launchPrice: model.launchPrice,
      launchLabel:
        model.launchPrice === undefined
          ? '—'
          : `${price(model.launchPrice)} at launch`,
      live: LIVE.has(model.status),
    }));
}

/** The board's own column, per model. Two decimals, to match it exactly. */
function _perDollar(model: ModelEntity): number | undefined {
  return model.price > 0 ? model.stats.capability / model.price : undefined;
}

/** Day 0 is "already on sale when the run opened", not a day anybody played. */
function _releasedLabel(releasedDay: number | undefined): string {
  if (releasedDay === undefined) return '—';
  return releasedDay <= 0 ? 'at launch' : `D${releasedDay}`;
}

// --- Shared -----------------------------------------------------------------

function _statusNote(rival?: Rival): string | undefined {
  const solvency = rival?.solvency;
  if (!solvency || solvency.status === 'active') return undefined;
  if (solvency.status === 'windingDown') {
    return `winding down since D${solvency.windDownStartedDay ?? '?'} — stops trading D${
      solvency.exitDay ?? '?'
    }`;
  }
  return `left the market D${solvency.exitDay ?? '?'} — weights ${
    solvency.legacy === 'openWeights' ? 'opened' : 'shelved'
  }`;
}

function _stat(
  key: string,
  label: string,
  value: string,
  note?: string,
  tone?: RowTone,
): LabProfileStat {
  return { key, label, value, note, tone };
}

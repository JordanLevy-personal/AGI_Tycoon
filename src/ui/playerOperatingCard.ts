import { DAYS_PER_QUARTER, SEGMENTS } from '../engine/constants';
import { findDataSource } from '../engine/data/dataSources';
import type { GuidanceFocus } from '../engine/guidance/types';
import { playerLabName } from '../engine/state';
import type {
  ActorDayStats,
  DayStats,
  GameState,
  ModelEntity,
  QuarterReport,
  Segment,
} from '../engine/types';
import { playerQuarterFinancials } from './quarterFinance';
import { buildUptime } from './uptime';

/**
 * Your lab, on the rival card's shape.
 *
 * The Market tab's rival cards answer "what is FrontierMax doing" line by
 * line, and answered "how does that compare to me" nowhere — the player had to
 * hold four cards in their head and diff them against the dashboard. This is
 * the same card, for the player, so the comparison is a matter of reading
 * across rather than remembering.
 *
 * Every number here already exists somewhere canonical: today's per-actor book
 * for operations, the shared uptime window for delivery, the quarter-finance
 * selector for runway. This projects them; it does not recompute them.
 */
export interface PlayerOperatingCard {
  actorId: 'player';
  lab: string;
  /** Reads where a rival's personality line reads. */
  tagline: string;
  /** The guidance focus, shown where a rival shows its program. */
  focusChip: string;
  flagship: PlayerCardFlagship;
  /** Absent until a day has been booked or projected. */
  share?: number;
  strongestSegment?: { segment: Segment; share: number };
  trust: number;
  trustDelta?: number;
  trustTone: 'pos' | 'neg' | 'dim';
  trustReason: string;
  /** Trailing delivered-over-requested, 0..1, over the shared window. */
  uptime?: number;
  ecosystem: number;
  cash: number;
  /** Owned + rented, matching the rival card's fleet line. */
  fleet: number;
  dataCount: number;
  researchCount: number;
  /** Today's daily mark, falling back to the last realized close. */
  valuation: number;
  ownershipFraction: number;
  /** `null` means the last closed quarter was not burning. */
  runwayQuarters?: number | null;
  operations?: PlayerCardOperations;
  /** Owned data source names, ' · ' joined; empty when the lab owns none. */
  dataProgram: string;
  capital?: PlayerCardCapital;
}

export interface PlayerCardFlagship {
  model: string;
  capability: number;
  price: number;
}

export interface PlayerCardOperations {
  /** 1 - degradation: the fraction of requested demand actually delivered. */
  servedFraction: number;
  degraded: boolean;
  servedTokens: number;
  demandTokens: number;
  gpusServing: number;
  idleGpus: number;
  reservedGpus: number;
  revenueToday: number;
  netToday: number;
}

export interface PlayerCardCapital {
  quarter: number;
  closedDay: number;
  revenue: number;
  recurringCostsTotal: number;
  realizedNet: number;
}

export interface PlayerOperatingCardInput {
  state: GameState;
  lastDay?: DayStats;
  dailySeries?: readonly DayStats[];
  latestReport?: QuarterReport;
  guidanceFocus?: GuidanceFocus;
}

/** Mirrors the rival cards' personality line: one clause, no hedging. */
const FOCUS_TAGLINE: Record<GuidanceFocus, string> = {
  frontier: 'chasing the frontier',
  efficiency: 'winning on price',
  open: 'giving it away',
  enterprise: 'selling trust',
};

const UNSET_TAGLINE = 'your lab, your call';

const SEGMENT_KEYS = Object.keys(SEGMENTS) as Segment[];

const SELLABLE = new Set<ModelEntity['status']>(['serving', 'openWeights']);

export function buildPlayerOperatingCard(
  input: PlayerOperatingCardInput,
): PlayerOperatingCard {
  const { state, lastDay, dailySeries = [], latestReport, guidanceFocus } = input;
  const actor = lastDay?.actorStats?.find((row) => row.actorId === 'player');
  const share = lastDay?.shares?.find((entry) => entry.actorId === 'player');
  const finance = latestReport
    ? playerQuarterFinancials(latestReport)
    : undefined;

  return {
    actorId: 'player',
    lab: playerLabName(state),
    tagline: guidanceFocus ? FOCUS_TAGLINE[guidanceFocus] : UNSET_TAGLINE,
    focusChip: guidanceFocus ? guidanceFocus.toUpperCase() : 'UNSET',
    flagship: _flagship(state.models),
    share: share?.share,
    strongestSegment: share
      ? _strongestSegment(share.segmentShares)
      : undefined,
    trust: actor?.trust ?? state.company.trust,
    trustDelta: actor?.trustDelta,
    trustTone: _trustTone(actor),
    trustReason: _trustReason(actor),
    uptime: buildUptime(dailySeries).player,
    ecosystem: state.company.ecosystem,
    cash: state.company.cash,
    fleet: state.company.gpus + state.company.rentedGpus,
    dataCount: state.dataSources.length,
    researchCount: state.research.unlocked.length,
    valuation: lastDay?.valuation ?? state.company.valuation,
    ownershipFraction: state.company.ownershipFraction,
    runwayQuarters: finance?.runwayQuarters,
    operations: actor ? _operations(actor) : undefined,
    dataProgram: _dataProgram(state.dataSources),
    capital:
      latestReport && finance
        ? _capital(latestReport, finance)
        : undefined,
  };
}

function _flagship(models: readonly ModelEntity[]): PlayerCardFlagship {
  const best = models
    .filter((model) => SELLABLE.has(model.status))
    .reduce<ModelEntity | undefined>(
      (leader, model) =>
        !leader || model.stats.capability > leader.stats.capability
          ? model
          : leader,
      undefined,
    );

  return {
    model: best?.name ?? '—',
    capability: best?.stats.capability ?? 0,
    price: best?.price ?? 0,
  };
}

function _strongestSegment(
  segmentShares: Record<Segment, number>,
): { segment: Segment; share: number } {
  const segment = SEGMENT_KEYS.reduce((best, candidate) =>
    segmentShares[candidate] > segmentShares[best] ? candidate : best,
  );
  return { segment, share: segmentShares[segment] };
}

/**
 * Why trust moved, in the rival cards' own words — an outage explains a fall
 * that a flat action log cannot, and the player deserves the same read of
 * their own book that they get of everyone else's.
 */
function _trustReason(actor?: ActorDayStats): string {
  if (!actor) return 'awaiting first operating day';
  if (actor.degradation > 0) return 'outage pressure';
  if (actor.trustDelta > 0) return 'uptime / action gain';
  if (actor.trustDelta < 0) return 'non-service loss';
  return 'flat';
}

function _trustTone(actor?: ActorDayStats): 'pos' | 'neg' | 'dim' {
  if (!actor) return 'dim';
  if (actor.trustDelta > 0) return 'pos';
  if (actor.trustDelta < 0) return 'neg';
  return 'dim';
}

function _operations(actor: ActorDayStats): PlayerCardOperations {
  return {
    servedFraction: 1 - actor.degradation,
    degraded: actor.degradation > 0,
    servedTokens: actor.servedTokens,
    demandTokens: actor.demandTokens,
    gpusServing: actor.gpusServing,
    // `freeGpus` counts everything not reserved for training, serving included.
    idleGpus: Math.max(0, actor.freeGpus - actor.gpusServing),
    reservedGpus: actor.reservedGpus,
    revenueToday: actor.revenueToday,
    netToday: actor.netToday,
  };
}

function _dataProgram(dataSources: readonly string[]): string {
  return dataSources
    .map((sourceId) => findDataSource(sourceId)?.name ?? sourceId)
    .join(' · ');
}

function _capital(
  report: QuarterReport,
  finance: ReturnType<typeof playerQuarterFinancials>,
): PlayerCardCapital {
  const settlement = report.actorFinance?.find(
    (entry) => entry.actorId === 'player',
  );

  return {
    quarter: report.quarter,
    // A legacy report carries no settlement row, so date the books by the
    // quarter that closed them rather than dropping the line entirely.
    closedDay: settlement?.closedDay ?? report.quarter * DAYS_PER_QUARTER,
    revenue: finance.revenue,
    recurringCostsTotal: finance.recurringCostsTotal,
    realizedNet: finance.realizedNet,
  };
}

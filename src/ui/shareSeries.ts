import type {
  ActorDayStats,
  DayStats,
  MarketShareEntry,
  RivalStrategy,
  Segment,
} from '../engine/types';

/**
 * Market share as a stacked area rather than five crossing lines.
 *
 * A line chart answers "how am I doing"; a stack answers "who has the market",
 * which is the question a contested pool actually poses. Every day's bands sum
 * to 100% by construction, so a lab that gains is visibly taking it off
 * somebody — and a lab that has not served a token yet contributes an explicit
 * zero rather than a gap, because a gap breaks the stack.
 */

/** The player is always green; a rival's colour is its doctrine. */
const PLAYER_COLOR = '#3ddc84';
const STRATEGY_COLORS: Record<RivalStrategy, string> = {
  frontier: '#ff5c5c',
  cheap: '#ffb454',
  open: '#5ccfe6',
  enterprise: '#d975d0',
};
const RIVAL_COLORS = Object.values(STRATEGY_COLORS).concat('#8f7ff0');

export interface ShareSeriesLab {
  actorId: string;
  lab: string;
  color: string;
  isPlayer: boolean;
  /** False when the player has switched this lab's band off. It stays in the
   * legend — a lab you hid is still a lab you know about. */
  visible: boolean;
}

/** One day, one column per lab, in percent. `day` is the x axis. */
export type ShareSeriesPoint = { day: number } & Record<string, number>;

/** Percentage of the contested market, or the absolute tokens delivered. */
export type ShareMode = 'percent' | 'tokens';

export interface ShareSeries {
  /** THE ordered, coloured list, in DRAW order: `labs[0]` sits on the baseline
   * and each next band stacks on top of it. Stable day to day — re-sorting by
   * today's share makes the bands weave through each other. */
  labs: ShareSeriesLab[];
  /** The bands actually drawn: `labs` minus anything switched off. */
  bands: ShareSeriesLab[];
  /**
   * The legend, in the order the stack READS: top band first.
   *
   * That is the reverse of the draw order, and getting it wrong is not
   * cosmetic — a legend listing the market upside down tells the player the
   * lab on top is the lab on the bottom.
   */
  legendOrder: ShareSeriesLab[];
  points: ShareSeriesPoint[];
  mode: ShareMode;
  /** Upper bound for the y axis. */
  axisMax: number;
}

/**
 * How much of the y axis the tallest stack is allowed to fill.
 *
 * In absolute mode the axis rescales as the market grows, and a stack that
 * touches the ceiling reads as a market at its limit. A quarter of the axis
 * kept clear above the peak says the opposite — there is more market coming —
 * which is the true story of a TAM compounding 8% a quarter.
 */
export const SHARE_AXIS_HEADROOM = 0.75;

/** A tokens axis on a day nobody served anything still needs a scale. */
const MIN_TOKEN_AXIS = 1;


export interface ShareSegmentView {
  id: 'all' | Segment;
  label: string;
}

/** The views the Share surfaces offer, overall first. */
export const SHARE_SEGMENT_VIEWS: readonly ShareSegmentView[] = [
  { id: 'all', label: 'ALL' },
  { id: 'developers', label: 'DEVELOPERS' },
  { id: 'enterprise', label: 'ENTERPRISE' },
  { id: 'massMarket', label: 'MASS MARKET' },
];

export function buildShareSeries(
  dailySeries: readonly DayStats[],
  segment?: Segment,
  mode: ShareMode = 'percent',
  hiddenActorIds: readonly string[] = [],
): ShareSeries {
  const days = dailySeries.filter((day) => Array.isArray(day.shares));
  const hidden = new Set(hiddenActorIds);
  const labs = _collectLabs(days).map((lab) => ({
    ...lab,
    visible: !hidden.has(lab.actorId),
  }));
  // Points are computed for every lab, hidden or not: hiding a rival is a
  // viewing choice, not a redefinition of the denominator. The player's 25%
  // of the market is still 25% of the market with a band switched off.
  const points = days.map((day) => _point(day, labs, segment, mode));

  return {
    labs,
    bands: labs.filter((lab) => lab.visible),
    legendOrder: [...labs].reverse(),
    points,
    mode,
    axisMax: mode === 'percent' ? 100 : _tokenAxisMax(days, labs),
  };
}

/**
 * The tallest stack in the window, plus its headroom — measured on the WHOLE
 * market, whichever view is being drawn.
 *
 * One axis for all four token views. Rescaling each segment to fit its own
 * peak makes a segment serving an eighth of the market look exactly like the
 * market; sharing the total's axis makes it look like an eighth, which is what
 * it is. The total is by definition the tallest stack, so the headroom rule
 * anchors there and the tick labels never move as the player switches views.
 */
function _tokenAxisMax(
  days: readonly DayStats[],
  labs: readonly ShareSeriesLab[],
): number {
  const peak = _peakStack(
    days.map((day) => _point(day, labs, undefined, 'tokens')),
    labs,
  );
  return Math.max(MIN_TOKEN_AXIS, peak / SHARE_AXIS_HEADROOM);
}

function _peakStack(
  points: readonly ShareSeriesPoint[],
  labs: readonly ShareSeriesLab[],
): number {
  return points.reduce((tallest, point) => {
    const stacked = labs.reduce(
      (sum, lab) => sum + ((point[lab.actorId] as number) ?? 0),
      0,
    );
    return Math.max(tallest, stacked);
  }, 0);
}

/**
 * Every lab that appears anywhere in the window, player first so their band
 * sits on the baseline where it is easiest to read.
 */
function _collectLabs(days: readonly DayStats[]): Omit<ShareSeriesLab, 'visible'>[] {
  const seen = new Map<string, MarketShareEntry>();
  for (const day of days) {
    for (const entry of day.shares) {
      seen.set(entry.actorId, entry);
    }
  }

  return [...seen.values()]
    .sort((a, b) => Number(_isPlayer(b)) - Number(_isPlayer(a)))
    .map((entry) => ({
      actorId: entry.actorId,
      lab: entry.lab,
      isPlayer: _isPlayer(entry),
      color: labColor(entry.actorId, _isPlayer(entry), entry.strategy),
    }));
}

/**
 * A lab's colour is a function of that lab alone — never of who else is on the
 * board. Derive it from position in the roster instead and a lab that exits
 * hands its colour to whoever was next in the list, which reads as a share
 * transfer that never happened.
 *
 * Doctrine is the key where we have it, so the colour also *means* something:
 * red outspends, amber undercuts, cyan gives it away, magenta sells trust.
 * Legacy rows without a strategy fall back to a hash of the id, which is
 * arbitrary but still membership-independent. Shared with the price/perf chart
 * so one lab is one colour everywhere in the UI.
 */
export function labColor(
  actorId: string,
  isPlayer: boolean,
  strategy?: RivalStrategy,
): string {
  if (isPlayer) return PLAYER_COLOR;
  if (strategy) return STRATEGY_COLORS[strategy];
  // FNV-1a: cheap, stable across sessions, and no ordering input.
  let hash = 0x811c9dc5;
  for (let index = 0; index < actorId.length; index += 1) {
    hash ^= actorId.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return RIVAL_COLORS[hash % RIVAL_COLORS.length];
}

function _point(
  day: DayStats,
  labs: readonly ShareSeriesLab[],
  segment: Segment | undefined,
  mode: ShareMode,
): ShareSeriesPoint {
  const point = { day: day.day } as ShareSeriesPoint;
  for (const lab of labs) {
    const entry = day.shares.find((share) => share.actorId === lab.actorId);
    const actor = day.actorStats?.find((row) => row.actorId === lab.actorId);
    point[lab.actorId] =
      mode === 'percent'
        ? +(_share(entry, segment) * 100).toFixed(4)
        : +_tokens(entry, actor, segment).toFixed(4);
  }
  return point;
}

function _share(entry: MarketShareEntry | undefined, segment?: Segment): number {
  if (!entry) return 0;
  if (!segment) return entry.share;
  return entry.segmentShares?.[segment] ?? 0;
}

/**
 * Delivered tokens. The share rows carry a lab's total, but only the operating
 * rows carry its per-segment split, so a segment view reads those — and a day
 * from a build that predates them contributes nothing rather than a guess.
 */
function _tokens(
  entry: MarketShareEntry | undefined,
  actor: ActorDayStats | undefined,
  segment?: Segment,
): number {
  if (segment) return actor?.segmentServed?.[segment] ?? 0;
  return entry?.servedTokens ?? actor?.servedTokens ?? 0;
}

/** Older saves carry `lab: 'You'` without the flag. */
function _isPlayer(entry: MarketShareEntry): boolean {
  return entry.isPlayer || entry.lab === 'You';
}

import type {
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
}

/** One day, one column per lab, in percent. `day` is the x axis. */
export type ShareSeriesPoint = { day: number } & Record<string, number>;

export interface ShareSeries {
  labs: ShareSeriesLab[];
  points: ShareSeriesPoint[];
}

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
): ShareSeries {
  const days = dailySeries.filter((day) => Array.isArray(day.shares));
  const labs = _collectLabs(days);
  const points = days.map((day) => _point(day, labs, segment));

  return { labs, points };
}

/**
 * Every lab that appears anywhere in the window, player first so their band
 * sits on the baseline where it is easiest to read.
 */
function _collectLabs(days: readonly DayStats[]): ShareSeriesLab[] {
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
  segment?: Segment,
): ShareSeriesPoint {
  const point = { day: day.day } as ShareSeriesPoint;
  for (const lab of labs) {
    const entry = day.shares.find((share) => share.actorId === lab.actorId);
    point[lab.actorId] = +(_share(entry, segment) * 100).toFixed(4);
  }
  return point;
}

function _share(entry: MarketShareEntry | undefined, segment?: Segment): number {
  if (!entry) return 0;
  if (!segment) return entry.share;
  return entry.segmentShares?.[segment] ?? 0;
}

/** Older saves carry `lab: 'You'` without the flag. */
function _isPlayer(entry: MarketShareEntry): boolean {
  return entry.isPlayer || entry.lab === 'You';
}

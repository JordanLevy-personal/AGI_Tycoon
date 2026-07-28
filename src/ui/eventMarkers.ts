import type { LabEvent, LabEventCategory, LabEventType } from './labEvents';

/**
 * What a chart marks, and what it draws.
 *
 * A time series says a number moved; it never says why. The why is already on
 * the timeline — somebody shipped, somebody cut a price, somebody died — so the
 * charts mark the days those happened and let the player click through to the
 * lab that did it.
 *
 * Two axes of filtering, composed. Each lab has two switches (its series and
 * its markers, settable apart or together) and each event TYPE has one; an
 * event is marked only if both its lab and its type are on. The defaults differ
 * per chart on purpose: rival repricing is frequent enough to be noise on the
 * share stack and is the entire story on capability-per-dollar.
 */

export type MarkerChart = 'share' | 'pricePerf' | 'gpuMarket';

export type LabToggleKind = 'series' | 'events' | 'both';

export interface ChartFilterLab {
  actorId: string;
  lab: string;
  color: string;
  isPlayer: boolean;
  series: boolean;
  events: boolean;
}

export interface ChartFilter {
  chart: MarkerChart;
  labs: ChartFilterLab[];
  categories: Record<LabEventCategory, boolean>;
}

export interface ChartFilterLabInput {
  actorId: string;
  lab: string;
  color: string;
  isPlayer: boolean;
}

/** A day that belongs to more than one lab belongs to none of their colours. */
const MIXED_COLOR = '#8b98ad';

const CHART_DEFAULTS: Record<MarkerChart, Record<LabEventCategory, boolean>> = {
  // The stack is about who holds the market: launches and deaths move it,
  // and a rival's mean-reverting price nudge does not. Post-trains move
  // capability, which moves share slowly — worth marking, but they are the
  // frequent one, so they are the first thing a crowded chart turns off.
  share: {
    releases: true,
    training: false,
    exits: true,
    funding: true,
    pricing: false,
    compute: false,
  },
  // Value for money is a function of price and capability; both belong here,
  // and a post-train is where capability comes from between launches.
  pricePerf: {
    releases: true,
    training: true,
    exits: true,
    funding: false,
    pricing: true,
    compute: false,
  },
  // Nothing about a model release moves the GPU shelf. A lab raising money,
  // liquidating a fleet, or committing a hundred racks to the queue does — and
  // the orders are the demand side of the very chart they are marking.
  gpuMarket: {
    releases: false,
    training: false,
    exits: true,
    funding: true,
    pricing: false,
    compute: true,
  },
};

export function defaultChartFilter(
  labs: readonly ChartFilterLabInput[],
  chart: MarkerChart,
): ChartFilter {
  return {
    chart,
    labs: labs.map((lab) => ({ ...lab, series: true, events: true })),
    categories: { ...CHART_DEFAULTS[chart] },
  };
}

/**
 * Toggling one half leaves the other alone; toggling "both" makes the lab
 * fully on or fully off rather than swapping each half into the other's state,
 * which is what a naive pair of flips would do to a half-hidden lab.
 */
export function toggleChartLab(
  filter: ChartFilter,
  actorId: string,
  kind: LabToggleKind,
): ChartFilter {
  return {
    ...filter,
    labs: filter.labs.map((lab) => {
      if (lab.actorId !== actorId) return lab;
      if (kind === 'both') {
        const on = !(lab.series && lab.events);
        return { ...lab, series: on, events: on };
      }
      return { ...lab, [kind]: !lab[kind] };
    }),
  };
}

export function toggleChartCategory(
  filter: ChartFilter,
  category: LabEventCategory,
): ChartFilter {
  return {
    ...filter,
    categories: { ...filter.categories, [category]: !filter.categories[category] },
  };
}

/** The labs whose bands the chart should leave undrawn. */
export function hiddenSeriesActorIds(filter: ChartFilter): string[] {
  return filter.labs.filter((lab) => !lab.series).map((lab) => lab.actorId);
}

export interface EventMarker {
  key: string;
  day: number;
  events: LabEvent[];
  count: number;
  /** Distinct lab names on this day, in the order the filter lists them. */
  labs: string[];
  color: string;
  /**
   * Which row of the flag gutter this marker's badge sits on, 0 or 1.
   *
   * Flags live in a strip reserved ABOVE the plot — a percentage stack reaches
   * 100% and leaves no headroom to borrow, so a flag drawn inside the plot
   * covers the data it is annotating. Two rows absorb a dense week; anything
   * tighter than that is what clustering is for.
   */
  row: 0 | 1;
}

/** Flags closer together than this fraction of the plotted window would
 * collide horizontally, so the second one moves up a row. */
const FLAG_COLLISION_FRACTION = 0.03;

export interface MarkerWindow {
  from: number;
  to: number;
}

/**
 * One vertical line per day, however many things happened on it.
 *
 * A frontier lab repricing four models the same morning is one event to a
 * reader and four lines to a chart, which is how a marker layer becomes a
 * picket fence. The cluster carries its count so the badge can say four.
 */
export function buildEventMarkers(
  events: readonly LabEvent[],
  filter: ChartFilter,
  window?: MarkerWindow,
): EventMarker[] {
  const marking = new Set(
    filter.labs.filter((lab) => lab.events).map((lab) => lab.actorId),
  );
  const colorOf = new Map(filter.labs.map((lab) => [lab.actorId, lab.color]));

  const byDay = new Map<number, LabEvent[]>();
  for (const event of events) {
    if (!marking.has(event.actorId)) continue;
    if (!filter.categories[event.category]) continue;
    if (window && (event.day < window.from || event.day > window.to)) continue;
    const bucket = byDay.get(event.day);
    if (bucket) bucket.push(event);
    else byDay.set(event.day, [event]);
  }

  const days = [...byDay.entries()].sort(([a], [b]) => a - b);
  const span = window ? Math.max(1, window.to - window.from) : Number.POSITIVE_INFINITY;
  const minGap = span * FLAG_COLLISION_FRACTION;
  let previousDay: number | undefined;
  let previousRow: 0 | 1 = 0;

  return days.map(([day, dayEvents]) => {
    const actorIds = [...new Set(dayEvents.map((event) => event.actorId))];
    const row: 0 | 1 =
      previousDay !== undefined && day - previousDay < minGap && previousRow === 0
        ? 1
        : 0;
    previousDay = day;
    previousRow = row;

    return {
      key: `marker-${day}`,
      day,
      events: dayEvents,
      count: dayEvents.length,
      labs: [...new Set(dayEvents.map((event) => event.lab))],
      color:
        actorIds.length === 1 ? colorOf.get(actorIds[0]) ?? MIXED_COLOR : MIXED_COLOR,
      row,
    };
  });
}

const TYPE_WORDS: Record<LabEventType, string> = {
  release: 'release',
  openWeights: 'open weights',
  posttrain: 'post-train',
  windDown: 'wind-down',
  exit: 'exit',
  funding: 'funding',
  price: 'price move',
  gpuOrder: 'GPU order',
  gpuDelivered: 'GPUs landed',
};

/**
 * What hovering a flag says.
 *
 * A clustered day lists every one of its events rather than a count, because
 * "3 events" answers none of the question the player hovered to ask.
 */
export function markerTooltip(marker: EventMarker): string[] {
  return [
    marker.count === 1 ? `DAY ${marker.day}` : `DAY ${marker.day} · ${marker.count} events`,
    ...marker.events.map(
      (event) => `${event.lab} · ${TYPE_WORDS[event.type]} — ${event.title}`,
    ),
  ];
}

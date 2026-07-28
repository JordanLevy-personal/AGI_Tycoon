import type { LabEvent, LabEventCategory } from './labEvents';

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
  // and a rival's mean-reverting price nudge does not.
  share: { releases: true, exits: true, funding: true, pricing: false },
  // Value for money is a function of price and capability; both belong here.
  pricePerf: { releases: true, exits: true, funding: false, pricing: true },
  // Nothing about a model release moves the GPU shelf. A lab raising money or
  // liquidating a fleet does.
  gpuMarket: { releases: false, exits: true, funding: true, pricing: false },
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
}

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

  return [...byDay.entries()]
    .sort(([a], [b]) => a - b)
    .map(([day, dayEvents]) => {
      const actorIds = [...new Set(dayEvents.map((event) => event.actorId))];
      return {
        key: `marker-${day}`,
        day,
        events: dayEvents,
        count: dayEvents.length,
        labs: [...new Set(dayEvents.map((event) => event.lab))],
        color:
          actorIds.length === 1
            ? colorOf.get(actorIds[0]) ?? MIXED_COLOR
            : MIXED_COLOR,
      };
    });
}

import { useMemo, useState } from 'react';
import { ReferenceLine } from 'recharts';
import {
  deriveLabEvents,
  mergeLabEvents,
  type LabEvent,
  type LabEventCategory,
} from '../labEvents';
import {
  buildEventMarkers,
  defaultChartFilter,
  markerTooltip,
  toggleChartCategory,
  toggleChartLab,
  type ChartFilter,
  type ChartFilterLabInput,
  type EventMarker,
  type LabToggleKind,
  type MarkerChart,
  type MarkerWindow,
} from '../eventMarkers';
import { useGame } from '../store';

/**
 * The marker layer, shared by every day-indexed chart.
 *
 * A chart line says a number moved. The marker says who moved it. Everything
 * here reads the one timeline in `labEvents.ts`, so a release marked on the
 * share stack and the same release marked on the value chart are the same
 * event, not two chart-specific guesses at one.
 */

/** The whole market's timeline, collected plus derived, memoized per store read. */
export function useLabEvents(): LabEvent[] {
  const state = useGame((store) => store.state);
  const labEvents = useGame((store) => store.labEvents);
  return useMemo(() => mergeLabEvents(labEvents, deriveLabEvents(state)), [labEvents, state]);
}

export interface ChartMarkerControl {
  filter: ChartFilter;
  markers: EventMarker[];
  hiddenSeries: string[];
  selected?: EventMarker;
  select: (marker: EventMarker | undefined) => void;
  hovered?: EventMarker;
  hover: (marker: EventMarker | undefined) => void;
  openLab: (actorId: string) => void;
  toggleLab: (actorId: string, kind: LabToggleKind) => void;
  toggleCategory: (category: LabEventCategory) => void;
}

/**
 * Filter state for one chart.
 *
 * The roster is rebuilt when a lab joins or leaves the chart, but the player's
 * toggles survive it: losing your filters because a rival went bankrupt would
 * be the chart forgetting what you asked it.
 */
export function useChartMarkers(
  labs: readonly ChartFilterLabInput[],
  chart: MarkerChart,
  events: readonly LabEvent[],
  window?: MarkerWindow,
): ChartMarkerControl {
  const [filter, setFilter] = useState<ChartFilter>(() => defaultChartFilter(labs, chart));
  const [selected, setSelected] = useState<EventMarker | undefined>();
  const [hovered, setHovered] = useState<EventMarker | undefined>();
  const openLab = useGame((store) => store.openLabProfile);

  // Re-derived every render rather than memoized: the roster is five entries
  // and the timeline a few hundred, and a memo keyed on an array the caller
  // rebuilds each render would be a cache that never hits.
  const known = new Map(filter.labs.map((lab) => [lab.actorId, lab]));
  const synced: ChartFilter = {
    ...filter,
    labs: labs.map((lab) => ({
      ...lab,
      series: known.get(lab.actorId)?.series ?? true,
      events: known.get(lab.actorId)?.events ?? true,
    })),
  };
  const markers = buildEventMarkers(events, synced, window);

  return {
    filter: synced,
    markers,
    hiddenSeries: synced.labs.filter((lab) => !lab.series).map((lab) => lab.actorId),
    selected,
    select: setSelected,
    hovered,
    hover: setHovered,
    openLab,
    toggleLab: (actorId, kind) => setFilter(toggleChartLab(synced, actorId, kind)),
    toggleCategory: (category) => setFilter(toggleChartCategory(synced, category)),
  };
}

/**
 * Height of the flag gutter: the strip reserved ABOVE the plot for marker
 * badges. Charts pass it as their top margin, so a flag never covers the data
 * it annotates — a percentage stack reaches 100% and has no headroom to lend.
 */
export const MARKER_GUTTER_HEIGHT = 30;

/** Vertical pitch between the gutter's two rows. */
const MARKER_ROW_HEIGHT = 13;

/**
 * Recharts wants reference lines as direct children of the chart, so this is a
 * function returning elements rather than a component wrapping them.
 */
export function markerLines(control: ChartMarkerControl, yAxisId?: string) {
  return control.markers.map((marker) => (
    <ReferenceLine
      key={marker.key}
      x={marker.day}
      yAxisId={yAxisId}
      stroke={marker.color}
      strokeDasharray="2 4"
      strokeOpacity={0.75}
      label={(props: { viewBox?: { x?: number; y?: number } }) =>
        _badge(marker, control, props.viewBox)
      }
    />
  ));
}

/**
 * The clickable badge at the top of a marker line.
 *
 * A plain render function rather than a component: recharts clones whatever it
 * is given as a `label`, and keeping this hook-free means the store action is
 * captured once by the hook above instead of subscribing per marker.
 */
function _badge(
  marker: EventMarker,
  control: ChartMarkerControl,
  viewBox?: { x?: number; y?: number },
) {
  const x = viewBox?.x ?? 0;
  // `viewBox.y` is the top of the PLOT; the badge sits above it, in the gutter
  // the chart reserved as its top margin. Row 1 sits one pitch higher again.
  const y =
    (viewBox?.y ?? 0) - 6 - (marker.row === 1 ? MARKER_ROW_HEIGHT : 0);

  /**
   * `pointerdown`, not `click`.
   *
   * Hovering re-renders the chart (the day's preview appears), which remounts
   * this `<g>` between mousedown and mouseup — so the browser never pairs them
   * into a click and the flag became unclickable the moment it gained a hover.
   * A single-phase event cannot be broken that way.
   */
  const onSelect = (event: { preventDefault: () => void; stopPropagation: () => void }) => {
    event.preventDefault();
    event.stopPropagation();
    // One event, one lab, no ambiguity: go straight to the lab that did it.
    if (marker.events.length === 1) control.openLab(marker.events[0].actorId);
    else control.select(marker);
  };

  return (
    <g
      className="marker-badge"
      key={marker.key}
      transform={`translate(${x - 6}, ${y - 6})`}
      onPointerDown={onSelect}
      role="button"
      tabIndex={0}
      aria-label={`${marker.count} event${marker.count === 1 ? '' : 's'} on day ${marker.day}`}
      onMouseEnter={() => control.hover(marker)}
      onMouseLeave={() => control.hover(undefined)}
    >
      <title>{markerTooltip(marker).join('\n')}</title>
      <rect width={12} height={12} rx={2} fill="#0a0e14" stroke={marker.color} />
      <text
        x={6}
        y={9}
        textAnchor="middle"
        fill={marker.color}
        fontFamily="IBM Plex Mono"
        fontSize={9}
      >
        {marker.count > 9 ? '+' : marker.count}
      </text>
    </g>
  );
}


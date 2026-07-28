import { LAB_EVENT_CATEGORIES } from '../labEvents';
import { LabLink } from './LabProfile';
import type { ChartMarkerControl } from './chartMarkers';

/**
 * The legend and the filters, one control.
 *
 * Each lab gets two switches — its series and its markers — because "hide that
 * noisy rival's band but keep telling me when they ship" is a real thing to
 * want. Labs are listed in the stack's reading order by the caller.
 */
export function MarkerLegend({
  control,
  labs,
  showSeriesToggle = true,
}: {
  control: ChartMarkerControl;
  /** Reading order for the legend; defaults to the filter's own order. */
  labs?: readonly string[];
  showSeriesToggle?: boolean;
}) {
  const ordered = labs
    ? labs.flatMap((actorId) => control.filter.labs.filter((lab) => lab.actorId === actorId))
    : control.filter.labs;

  return (
    <div className="marker-controls">
      <div className="share-legend">
        {ordered.map((lab) => (
          <span className="share-legend-item marker-legend-item" key={lab.actorId}>
            <button
              className={`marker-toggle ${lab.series ? '' : 'marker-toggle-off'}`}
              type="button"
              data-timecontrol="1"
              aria-pressed={lab.series}
              title={`${lab.series ? 'Hide' : 'Show'} ${lab.lab}'s band`}
              onClick={() => control.toggleLab(lab.actorId, 'series')}
              disabled={!showSeriesToggle}
            >
              <span
                className="lab-swatch"
                style={{ background: lab.series ? lab.color : 'transparent', border: `1px solid ${lab.color}` }}
                aria-hidden="true"
              />
            </button>
            <LabLink
              actorId={lab.actorId}
              label={lab.lab}
              className={lab.isPlayer ? 'pos' : 'dim'}
            />
            <button
              className={`marker-toggle marker-events-toggle ${lab.events ? '' : 'marker-toggle-off'}`}
              type="button"
              data-timecontrol="1"
              aria-pressed={lab.events}
              title={`${lab.events ? 'Hide' : 'Show'} ${lab.lab}'s event markers`}
              onClick={() => control.toggleLab(lab.actorId, 'events')}
            >
              ⌇
            </button>
          </span>
        ))}
      </div>
      <div className="marker-categories" role="group" aria-label="Event types">
        {LAB_EVENT_CATEGORIES.map((category) => (
          <button
            className={`chip segment-tab ${
              control.filter.categories[category.id] ? 'segment-tab-active' : ''
            }`}
            type="button"
            key={category.id}
            data-timecontrol="1"
            aria-pressed={control.filter.categories[category.id]}
            onClick={() => control.toggleCategory(category.id)}
          >
            {category.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * What happened on the day the player is pointing at — every lab name a door.
 *
 * Hovering previews it and clicking pins it, so a flag answers "what is this"
 * before the player has to commit to finding out.
 */
export function MarkerDetail({ control }: { control: ChartMarkerControl }) {
  const marker = control.selected ?? control.hovered;
  const pinned = control.selected !== undefined;

  // Always occupies the same box. Appearing on hover would reflow the chart out
  // from under the pointer that summoned it — which is also how the flag lost
  // its click, since the remount broke the mousedown/mouseup pair.
  if (!marker) {
    return control.markers.length > 0 ? (
      <div className="marker-detail marker-detail-empty">
        <span className="dim num">hover a flag for that day&apos;s events</span>
      </div>
    ) : null;
  }

  return (
    <div className={`marker-detail ${pinned ? '' : 'marker-detail-preview'}`}>
      <div className="marker-detail-head">
        <span className="panel-title">
          DAY {marker.day}
          {marker.count > 1 ? ` · ${marker.count} events` : ''}
        </span>
        {pinned ? (
          <button
            className="notice-dismiss"
            type="button"
            data-timecontrol="1"
            onClick={() => control.select(undefined)}
            aria-label="Close day detail"
          >
            ✕
          </button>
        ) : (
          <span className="dim num">hover</span>
        )}
      </div>
      <ul className="marker-detail-list">
        {marker.events.map((event) => (
          <li className={`marker-detail-row lab-profile-event-${event.category}`} key={event.id}>
            <LabLink actorId={event.actorId} label={event.lab} />
            <span>{event.title}</span>
            <span className="dim num">{event.detail}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

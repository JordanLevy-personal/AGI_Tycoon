import { useMemo, useState } from 'react';
import { LabLink, ModelLink } from '../components/LabProfile';
import {
  buildEventLog,
  eventLogFilter,
  toggleEventLogCategory,
  toggleEventLogLab,
  type EventLogFilter,
  type EventLogRow,
} from '../eventLog';
import {
  deriveLabEvents,
  LAB_EVENT_CATEGORIES,
  mergeLabEvents,
} from '../labEvents';
import { useGame } from '../store';

/**
 * The record.
 *
 * The Wire is a ticker — thirty rows, gone by the next quarter. This is the
 * whole market's history in one place: every release, post-train, price move,
 * open-weights drop, funding round, wind-down, exit and GPU order, by every
 * lab, grouped by quarter and then by day, newest first. Every lab name opens
 * its profile and every model name opens its catalogue entry.
 */
export function EventsTab() {
  const state = useGame((store) => store.state);
  const labEvents = useGame((store) => store.labEvents);
  const events = useMemo(
    () => mergeLabEvents(labEvents, deriveLabEvents(state)),
    [labEvents, state],
  );
  const [stored, setStored] = useState<EventLogFilter | undefined>();
  // Re-synced every render rather than memoized: the roster grows when a lab
  // does something for the first time, and the player's own switches ride
  // through it — losing your filters because a rival shipped would be the log
  // forgetting what you asked it.
  const filter = eventLogFilter(events, state, stored);
  const log = buildEventLog({ events, state, filter });

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="panel">
        <div className="panel-title">THE RECORD</div>
        <div className="dim">
          every event, every lab, newest first — The Wire keeps the last thirty
          and forgets
        </div>

        <div className="marker-controls event-log-filters">
          <div className="share-legend">
            {filter.labs.map((lab) => (
              <span className="share-legend-item marker-legend-item" key={lab.actorId}>
                <button
                  className={`marker-toggle ${lab.on ? '' : 'marker-toggle-off'}`}
                  type="button"
                  data-timecontrol="1"
                  aria-pressed={lab.on}
                  title={`${lab.on ? 'Hide' : 'Show'} ${lab.lab}`}
                  onClick={() => setStored(toggleEventLogLab(filter, lab.actorId))}
                >
                  <span
                    className="lab-swatch"
                    style={{
                      background: lab.on ? lab.color : 'transparent',
                      border: `1px solid ${lab.color}`,
                    }}
                    aria-hidden="true"
                  />
                </button>
                {lab.hasProfile ? (
                  <LabLink
                    actorId={lab.actorId}
                    label={lab.lab}
                    className={lab.isPlayer ? 'pos' : 'dim'}
                  />
                ) : (
                  <span className="dim">{lab.lab}</span>
                )}
              </span>
            ))}
          </div>
          <div className="marker-categories" role="group" aria-label="Event types">
            {LAB_EVENT_CATEGORIES.map((category) => (
              <button
                className={`chip segment-tab ${
                  filter.categories[category.id] ? 'segment-tab-active' : ''
                }`}
                type="button"
                key={category.id}
                data-timecontrol="1"
                aria-pressed={filter.categories[category.id]}
                onClick={() => setStored(toggleEventLogCategory(filter, category.id))}
              >
                {category.label}
              </button>
            ))}
          </div>
        </div>

        <div className="num dim event-log-count">
          {log.empty
            ? 'nothing on the record yet'
            : `${log.shown} of ${log.total} events`}
        </div>
      </section>

      {log.empty ? (
        <section className="panel">
          <div className="dim">
            Nothing has happened yet. Unpause, and every launch, price move,
            round and GPU order — yours and theirs — lands here.
          </div>
        </section>
      ) : log.shown === 0 ? (
        <section className="panel">
          <div className="dim">
            {log.total} events on the record, none of them showing. Switch a lab
            or a type back on.
          </div>
        </section>
      ) : (
        log.quarters.map((quarter) => (
          <section className="panel" key={quarter.key}>
            <div className="event-log-quarter-head">
              <div className="panel-title">{quarter.label}</div>
              <div className="num dim">
                {quarter.count} event{quarter.count === 1 ? '' : 's'}
              </div>
            </div>
            {quarter.days.map((day) => (
              <div className="event-log-day" key={day.key}>
                <div className="num dim event-log-day-label">{day.dayLabel}</div>
                <ul className="event-log-rows">
                  {day.rows.map((row) => (
                    <EventRow key={row.id} row={row} />
                  ))}
                </ul>
              </div>
            ))}
          </section>
        ))
      )}
    </div>
  );
}

function EventRow({ row }: { row: EventLogRow }) {
  return (
    <li className={`event-log-row lab-profile-event-${row.category}`}>
      <span className="chip dim event-log-type">{row.typeLabel}</span>
      <span className="event-log-lab">
        {row.hasProfile ? (
          <LabLink actorId={row.actorId} label={row.lab} color={row.color} />
        ) : (
          <span className="dim" style={{ color: row.color }}>
            {row.lab}
          </span>
        )}
      </span>
      <span className="event-log-body">
        <span className="event-log-title">{row.title}</span>
        <span className="dim num event-log-detail">{row.detail}</span>
      </span>
      <span className="event-log-model">
        {row.modelId && row.modelName ? (
          <ModelLink
            actorId={row.actorId}
            modelId={row.modelId}
            label={row.modelName}
            className="dim"
          />
        ) : null}
      </span>
    </li>
  );
}

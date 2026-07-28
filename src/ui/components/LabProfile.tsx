import { useEffect, useRef } from 'react';
import { num } from '../format';
import { buildLabProfile, type LabModelRow, type LabProfileStat } from '../labProfile';
import { deriveLabEvents, mergeLabEvents } from '../labEvents';
import { useGame } from '../store';

/**
 * Every lab name in the game is a door.
 *
 * A drawer rather than an in-flow panel, because a lab name is clickable from
 * six different surfaces and half of them are on tabs the profile is not part
 * of. It is deliberately fixed BELOW the sticky playhead and never over it: the
 * one rule of this UI is that reading and running the simulation are never
 * mutually exclusive.
 */
export function LabProfileDrawer() {
  const actorId = useGame((store) => store.labProfileActorId);
  const close = useGame((store) => store.closeLabProfile);
  const state = useGame((store) => store.state);
  const lastDay = useGame((store) => store.lastDay);
  const dailySeries = useGame((store) => store.dailySeries);
  const labEvents = useGame((store) => store.labEvents);
  const highlightModelId = useGame((store) => store.labProfileModelId);

  useEffect(() => {
    if (!actorId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [actorId, close]);

  if (!actorId) return null;

  const profile = buildLabProfile({
    state,
    actorId,
    lastDay,
    dailySeries,
    // The collected log knows about price moves; the derived one knows about
    // every launch, including the ones that happened before this session.
    events: mergeLabEvents(labEvents, deriveLabEvents(state)),
  });

  if (!profile) return null;

  return (
    <aside className="lab-profile" aria-label={`${profile.lab} profile`}>
      <div className="lab-profile-header">
        <div>
          <div className="lab-profile-name">
            <span className="lab-swatch" style={{ background: profile.color }} aria-hidden="true" />
            <span style={{ color: profile.color }}>{profile.lab}</span>
            {profile.isPlayer ? <span className="chip pos">YOU</span> : null}
          </div>
          <div className="dim">
            {profile.doctrine} · {profile.blurb}
          </div>
          {profile.statusNote ? (
            <div className="warn lab-profile-status">{profile.statusNote}</div>
          ) : null}
        </div>
        <button
          className="notice-dismiss"
          type="button"
          data-timecontrol="1"
          onClick={close}
          aria-label="Close lab profile"
        >
          ✕
        </button>
      </div>

      <StatGrid title="TODAY IN THE MARKET" stats={profile.market} />
      <StatGrid title="THE LAB" stats={profile.overview} />

      {profile.program ? (
        <section className="lab-profile-block">
          <div className="lab-profile-block-title">
            <span className="panel-title">PROGRAM</span>
            <span className="lab-profile-program-chips">
              <span className="chip">{profile.program.core.toUpperCase()}</span>
              <span className={`chip${profile.program.responding ? ' pos' : ''}`}>
                {profile.program.active.toUpperCase()}
              </span>
            </span>
          </div>
          <div className="lab-profile-rationale">{profile.program.rationale}</div>
          <div className="num dim">next decision D{profile.program.nextDecisionDay}</div>
          {profile.program.decisions.map((decision) => (
            <div className="lab-profile-decision" key={decision.key}>
              <div className="panel-title">{decision.title}</div>
              <div>{decision.summary}</div>
              <div className="dim">{decision.evidence}</div>
            </div>
          ))}
        </section>
      ) : null}

      <section className="lab-profile-block">
        <div className="panel-title">MODELS</div>
        {profile.models.length === 0 ? (
          <div className="dim num">no models on the books</div>
        ) : (
          <ul className="lab-profile-models">
            {profile.models.map((model) => (
              <ModelRow
                key={model.key}
                model={model}
                highlighted={model.key === highlightModelId}
              />
            ))}
          </ul>
        )}
      </section>

      <section className="lab-profile-block">
        <div className="panel-title">HISTORY</div>
        {profile.events.length === 0 ? (
          <div className="dim num">nothing on the record yet</div>
        ) : (
          <ul className="lab-profile-events">
            {profile.events.map((event) => (
              <li className={`lab-profile-event lab-profile-event-${event.category}`} key={event.id}>
                <span className="num dim lab-profile-event-day">
                  {event.day <= 0 ? 'D0' : `D${event.day}`}
                </span>
                <span>
                  <span className="lab-profile-event-title">{event.title}</span>
                  <span className="dim lab-profile-event-detail">{event.detail}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </aside>
  );
}

function StatGrid({ title, stats }: { title: string; stats: LabProfileStat[] }) {
  return (
    <section className="lab-profile-block">
      <div className="panel-title">{title}</div>
      <div className="lab-profile-stats">
        {stats.map((entry) => (
          <div key={entry.key}>
            <div className="dim">{entry.label}</div>
            <div className={`num ${entry.tone ?? ''}`}>{entry.value}</div>
            {entry.note ? <div className="dim lab-profile-stat-note">{entry.note}</div> : null}
          </div>
        ))}
      </div>
    </section>
  );
}

function ModelRow({
  model,
  highlighted,
}: {
  model: LabModelRow;
  highlighted?: boolean;
}) {
  // A player who clicked a model name asked about ONE catalogue entry; the
  // drawer opens on the whole catalogue, so the entry says which one it was.
  const row = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    if (highlighted) row.current?.scrollIntoView({ block: 'nearest' });
  }, [highlighted]);

  return (
    <li
      ref={row}
      className={`lab-profile-model ${model.live ? '' : 'lab-profile-model-dim'} ${
        highlighted ? 'lab-profile-model-current' : ''
      }`}
    >
      <div className="lab-profile-model-head">
        <span>{model.name}</span>
        <span className={`chip ${model.live ? 'pos' : 'dim'}`}>{model.statusLabel}</span>
      </div>
      <div className="num dim lab-profile-model-line">
        released {model.releasedLabel} · {num(model.paramsB)}B params
      </div>
      <div className="num lab-profile-model-line">
        cap {num(model.capability)} · know {num(model.knowledge)} · align {num(model.alignment)}
      </div>
      <div className="num lab-profile-model-line">
        {model.priceLabel}/1M tok · {model.capabilityPerDollarLabel} cap/${' '}
        <span className="dim">· {model.launchLabel}</span>
      </div>
    </li>
  );
}

/**
 * A lab name that goes somewhere. Rendered as text, not as a button, because it
 * appears inside tables and legends where a button chrome would shout.
 */
export function LabLink({
  actorId,
  label,
  color,
  className,
}: {
  actorId: string;
  label: string;
  color?: string;
  className?: string;
}) {
  const open = useGame((store) => store.openLabProfile);

  return (
    <button
      className={`lab-link ${className ?? ''}`}
      type="button"
      data-timecontrol="1"
      style={color ? { color } : undefined}
      title={`Open ${label}'s profile`}
      onClick={() => open(actorId)}
    >
      {label}
    </button>
  );
}

/**
 * A model name that goes somewhere: the catalogue entry on its own lab's
 * profile. The lab is required rather than looked up, because model ids are
 * numbered per lab and a market-wide search would find the wrong one.
 */
export function ModelLink({
  actorId,
  modelId,
  label,
  className,
}: {
  actorId: string;
  modelId: string;
  label: string;
  className?: string;
}) {
  const open = useGame((store) => store.openLabProfile);

  return (
    <button
      className={`lab-link ${className ?? ''}`}
      type="button"
      data-timecontrol="1"
      title={`Open ${label} in the catalogue`}
      onClick={() => open(actorId, modelId)}
    >
      {label}
    </button>
  );
}

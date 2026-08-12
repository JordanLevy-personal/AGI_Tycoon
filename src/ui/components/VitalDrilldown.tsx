import type { DrilldownRow, DrilldownSection, VitalId } from '../vitalsDrilldown';
import { buildVitalDrilldown } from '../vitalsDrilldown';
import { useGame, useToday } from '../store';
import { LabLink } from './LabProfile';
import { MarketShareStack } from './MarketShareChart';

/**
 * The panel that opens under the vitals grid when a vital is clicked.
 *
 * Deliberately in normal flow rather than an overlay: the sticky playhead is
 * the one control the player must never lose, and a drawer that covers it
 * makes reading the books and running the sim mutually exclusive.
 */
export function VitalDrilldown({
  vital,
  onClose,
}: {
  vital: VitalId;
  onClose: () => void;
}) {
  const state = useGame((store) => store.state);
  const { day: lastDay, projected } = useToday();
  const dailySeries = useGame((store) => store.dailySeries);
  const drilldown = buildVitalDrilldown(vital, { state, lastDay });

  return (
    <section className="panel drilldown" aria-label={drilldown.title}>
      <div className="drilldown-header">
        <h3 className="panel-title">
          {drilldown.title}
          {projected ? <span className="chip warn">PROJECTED</span> : null}
        </h3>
        <button
          className="notice-dismiss"
          type="button"
          data-timecontrol="1"
          onClick={onClose}
          aria-label="Close drill-down"
        >
          ✕
        </button>
      </div>

      {drilldown.empty ? (
        <div className="empty-state num">{drilldown.empty}</div>
      ) : (
        <>
          {vital === 'share' ? (
            <MarketShareStack dailySeries={dailySeries} height={220} />
          ) : null}
          <div className="drilldown-sections">
            {drilldown.sections.map((section) => (
              <DrilldownSectionBlock key={section.title} section={section} />
            ))}
          </div>
          {drilldown.bottomLine ? (
            <div className="drilldown-bottom-line">
              <DrilldownRowItem row={drilldown.bottomLine} />
            </div>
          ) : null}
          {drilldown.note ? <div className="warn drilldown-note">{drilldown.note}</div> : null}
        </>
      )}
    </section>
  );
}

function DrilldownSectionBlock({ section }: { section: DrilldownSection }) {
  return (
    <div className="drilldown-section">
      <div className="panel-title">{section.title}</div>
      {section.caption ? <div className="dim drilldown-caption">{section.caption}</div> : null}
      {section.rows.length === 0 ? (
        <div className="dim num">nothing here today</div>
      ) : (
        <ul className="drilldown-rows">
          {section.rows.map((row) => (
            <DrilldownRowItem key={row.key} row={row} />
          ))}
        </ul>
      )}
      {section.total ? (
        <div className="drilldown-total">
          <DrilldownRowItem row={section.total} />
        </div>
      ) : null}
    </div>
  );
}

function DrilldownRowItem({ row }: { row: DrilldownRow }) {
  return (
    <li className={`drilldown-row ${row.emphasis ? 'drilldown-row-strong' : ''}`}>
      <span className="drilldown-label">
        {row.actorId ? (
          <LabLink actorId={row.actorId} label={row.label} />
        ) : (
          row.label
        )}
      </span>
      <span className="drilldown-bar" aria-hidden="true">
        {row.ratio === undefined ? null : (
          <span
            className={`drilldown-fill ${row.tone ?? ''}`}
            style={{ width: `${Math.max(0, Math.min(1, row.ratio)) * 100}%` }}
          />
        )}
      </span>
      <span className={`num drilldown-value ${row.tone ?? ''}`}>{row.value}</span>
      <span className="dim num drilldown-note-cell">{row.secondary ?? row.note ?? ''}</span>
    </li>
  );
}

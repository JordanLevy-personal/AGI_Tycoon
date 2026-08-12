import { useEffect, useMemo, useRef } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { num, pct, tokens } from '../format';
import { deriveLabEvents, mergeLabEvents } from '../labEvents';
import { buildModelDemandExplanationView } from '../modelLaboratoryView';
import { buildModelDemandChart } from '../modelDemandSeries';
import { useGame } from '../store';

/**
 * One model's demand, on demand.
 *
 * Opened by clicking a model's NAME in the portfolio (the row itself still
 * selects, so the popup never gets in the way of repricing). Requested and
 * served as two lines: the gap between them is undersupply, in the only units
 * that matter — tokens a customer asked for and did not get. This model's own
 * price moves are dashed verticals, so the day you cut and what demand did
 * about it are on the same axis.
 *
 * A drawer under the sticky playhead, like the lab profile, and for the same
 * reason: reading the game and running it are never mutually exclusive.
 */
export function ModelDemandPopup({
  modelId,
  onClose,
}: {
  modelId?: string;
  onClose: () => void;
}) {
  const state = useGame((store) => store.state);
  const dailySeries = useGame((store) => store.dailySeries);
  const labEvents = useGame((store) => store.labEvents);
  const panel = useRef<HTMLElement | null>(null);
  const model = state.models.find((entry) => entry.id === modelId);
  const events = useMemo(
    () => mergeLabEvents(labEvents, deriveLabEvents(state)),
    [labEvents, state],
  );
  const demandExplanation = useMemo(
    () =>
      model?.demandExplanation
        ? buildModelDemandExplanationView(model.demandExplanation)
        : undefined,
    [model?.demandExplanation],
  );

  useEffect(() => {
    if (!modelId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    // `pointerdown` on the document rather than a backdrop element: a backdrop
    // covering the page would also cover the playhead, and the playhead is the
    // one control nothing is allowed to sit on top of.
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && panel.current && !panel.current.contains(target)) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [modelId, onClose]);

  if (!modelId || !model) return null;

  const chart = buildModelDemandChart({ model, dailySeries, events });

  return (
    <aside
      className="lab-profile model-demand"
      ref={panel}
      aria-label={`${chart.name} demand`}
    >
      <div className="lab-profile-header">
        <div>
          <div className="lab-profile-name">
            <span>{chart.name}</span>
            <span className={`chip ${chart.status === 'serving' || chart.status === 'openWeights' ? 'pos' : 'dim'}`}>
              {chart.statusLabel}
            </span>
          </div>
          <div className="num dim">
            {chart.priceLabel}/1M tok · cap {num(chart.capability)} ·{' '}
            {chart.capabilityPerDollarLabel} cap/$
          </div>
        </div>
        <button
          className="notice-dismiss"
          type="button"
          data-timecontrol="1"
          onClick={onClose}
          aria-label="Close demand chart"
        >
          ✕
        </button>
      </div>

      {demandExplanation ? (
        <section className="lab-profile-block" aria-label="Demand explanation">
          <div className="panel-title">DEMAND STRENGTH</div>
          <div className="dim">
            Stored model evidence. Each named factor contributes to the segment
            strength used by demand.
          </div>
          <div className="model-laboratory-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>SEGMENT / TERM</th>
                  <th className="num">FACTOR</th>
                  <th>WHY</th>
                </tr>
              </thead>
              {demandExplanation.segments.map((segment) => (
                <tbody key={segment.segment}>
                  <tr>
                    <th scope="rowgroup" colSpan={3}>
                      {segment.segment} ·{' '}
                      <span className="num">
                        {segment.strength.toFixed(3)}× strength
                      </span>
                    </th>
                  </tr>
                  {segment.terms.map((term, index) => (
                    <tr
                      key={`${segment.segment}:${term.sourceKind}:${term.sourceId}:${index}`}
                    >
                      <th scope="row">
                        {term.sourceKind} · {term.sourceId}
                      </th>
                      <td className="num">{term.multiplier.toFixed(3)}×</td>
                      <td>{term.message}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        </section>
      ) : null}

      {chart.empty ? (
        <div className="dim num">no traded days yet — unpause to build the curve</div>
      ) : (
        <>
          <div className="model-demand-summary">
            <div>
              <div className="dim">FILL</div>
              <div className={`num ${chart.starved ? 'warn' : 'pos'}`}>
                {chart.fillRate === undefined ? '--' : pct(chart.fillRate)}
              </div>
              <div className="dim">delivered / asked</div>
            </div>
            <div>
              <div className="dim">UNSERVED</div>
              <div className={`num ${chart.starved ? 'warn' : 'dim'}`}>
                {tokens(chart.shortfall)}
              </div>
              <div className="dim">over the window</div>
            </div>
            <div>
              <div className="dim">PRICE MOVES</div>
              <div className="num">{chart.markers.length}</div>
              <div className="dim">on this model</div>
            </div>
          </div>

          <div style={{ height: 220 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={chart.points}
                margin={{ left: 4, right: 12, top: 18, bottom: 4 }}
              >
                <CartesianGrid stroke="#1d2635" vertical={false} />
                <XAxis
                  dataKey="day"
                  stroke="#6b7a90"
                  tick={{ fill: '#6b7a90', fontFamily: 'IBM Plex Mono', fontSize: 10 }}
                />
                <YAxis
                  stroke="#6b7a90"
                  tick={{ fill: '#6b7a90', fontFamily: 'IBM Plex Mono', fontSize: 10 }}
                  tickFormatter={(value: number) => tokens(value).replace(' tok', '')}
                  width={44}
                />
                <Tooltip
                  contentStyle={{
                    background: '#101623',
                    border: '1px solid #2c3a52',
                    borderRadius: 4,
                    color: '#eef4fc',
                    fontFamily: 'IBM Plex Mono',
                    fontSize: 11,
                  }}
                  formatter={(value, name) => [tokens(Number(value)), name]}
                  labelFormatter={(label) => `Day ${label}`}
                />
                {chart.markers.map((marker) => (
                  <ReferenceLine
                    key={marker.key}
                    x={marker.day}
                    stroke={marker.direction === 'cut' ? '#3ddc84' : '#ffb454'}
                    strokeDasharray="2 4"
                    label={{
                      value: marker.direction === 'cut' ? '▼' : '▲',
                      position: 'top',
                      fill: marker.direction === 'cut' ? '#3ddc84' : '#ffb454',
                      fontSize: 9,
                    }}
                  />
                ))}
                <Line
                  type="monotone"
                  dataKey="requested"
                  name="asked"
                  stroke="#5ccfe6"
                  strokeWidth={1.5}
                  strokeDasharray="4 3"
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="served"
                  name="delivered"
                  stroke="#3ddc84"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="share-legend model-demand-legend">
            <span className="share-legend-item">
              <span className="lab-swatch" style={{ background: '#5ccfe6' }} aria-hidden="true" />
              <span className="dim">asked</span>
            </span>
            <span className="share-legend-item">
              <span className="lab-swatch" style={{ background: '#3ddc84' }} aria-hidden="true" />
              <span className="dim">delivered</span>
            </span>
            <span className="dim num">the gap is demand you could not serve</span>
          </div>

          <section className="lab-profile-block">
            <div className="panel-title">PRICE MOVES</div>
            {chart.markers.length === 0 ? (
              <div className="dim num">never repriced</div>
            ) : (
              <ul className="lab-profile-events">
                {[...chart.markers].reverse().map((marker) => (
                  <li
                    className={`lab-profile-event lab-profile-event-pricing`}
                    key={marker.key}
                  >
                    <span className="num dim lab-profile-event-day">D{marker.day}</span>
                    <span>
                      <span className="lab-profile-event-title">
                        {marker.direction === 'cut' ? 'CUT' : 'RAISED'}
                      </span>
                      <span className="dim lab-profile-event-detail">{marker.detail}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </aside>
  );
}

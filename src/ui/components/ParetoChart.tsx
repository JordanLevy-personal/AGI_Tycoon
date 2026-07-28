import {
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { num, price } from '../format';
import { buildParetoMarket, type ParetoPoint } from '../paretoFrontier';
import { useGame } from '../store';

/**
 * The market's offer, in one cross-section.
 *
 * Price on a log axis because the market spans an order of magnitude ($2
 * workhorses against $27 flagships) and a linear axis would pile every cheap
 * model into the left margin. Capability up. The traced line is the Pareto
 * frontier: everything below and to the right of it is dominated — some model
 * on sale right now is at least as capable for no more money.
 *
 * Hover reads the card; click opens the lab.
 */
export function ParetoChart({ height = 320 }: { height?: number }) {
  const state = useGame((store) => store.state);
  const openLab = useGame((store) => store.openLabProfile);
  const market = buildParetoMarket(state);

  if (market.empty) {
    return <div className="dim num">nothing on sale yet — the board fills as labs deploy</div>;
  }

  const labs = _labs(market.points);

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div className="share-legend">
        {labs.map((lab) => (
          <span className="share-legend-item" key={lab.actorId}>
            <span className="lab-swatch" style={{ background: lab.color }} aria-hidden="true" />
            <span className={lab.isPlayer ? 'pos' : 'dim'}>{lab.lab}</span>
          </span>
        ))}
        <span className="dim num">hollow = dominated</span>
      </div>

      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ left: 8, right: 24, top: 18, bottom: 12 }}>
            <CartesianGrid stroke="#1d2635" />
            <XAxis
              type="number"
              dataKey="price"
              scale="log"
              domain={market.priceDomain}
              ticks={market.priceTicks}
              stroke="#6b7a90"
              tick={{ fill: '#6b7a90', fontFamily: 'IBM Plex Mono', fontSize: 10 }}
              tickFormatter={(value: number) => price(value)}
              label={{
                value: '$ / 1M tokens (log)',
                position: 'insideBottom',
                offset: -8,
                fill: '#6b7a90',
                fontSize: 10,
              }}
            />
            <YAxis
              type="number"
              dataKey="capability"
              domain={market.capabilityDomain}
              stroke="#6b7a90"
              tick={{ fill: '#6b7a90', fontFamily: 'IBM Plex Mono', fontSize: 10 }}
              width={40}
            />
            <ZAxis range={[70, 70]} />
            <Tooltip
              cursor={{ stroke: '#2c3a52' }}
              content={_card}
              wrapperStyle={{ outline: 'none' }}
            />

            {/* The frontier itself: a line through the undominated set, drawn
                under the points so it never hides one. */}
            <Scatter
              data={market.frontier}
              line={{ stroke: '#5ccfe6', strokeWidth: 1, strokeDasharray: '5 4' }}
              shape={_invisible}
              isAnimationActive={false}
              legendType="none"
            />

            {labs.flatMap((lab) => [
              <Scatter
                key={`${lab.actorId}-dominated`}
                name={lab.lab}
                data={market.points.filter(
                  (point) => point.actorId === lab.actorId && !point.onFrontier,
                )}
                shape={_dot(lab.color, lab.isPlayer, false)}
                isAnimationActive={false}
                onClick={(point: unknown) => openLab((point as ParetoPoint).actorId)}
              />,
              <Scatter
                key={`${lab.actorId}-frontier`}
                name={lab.lab}
                data={market.points.filter(
                  (point) => point.actorId === lab.actorId && point.onFrontier,
                )}
                shape={_dot(lab.color, lab.isPlayer, true)}
                isAnimationActive={false}
                onClick={(point: unknown) => openLab((point as ParetoPoint).actorId)}
              >
                {/* Only the frontier is labelled: those points are spread along
                    the price axis by construction, so the names do not stack.
                    Everything else answers on hover. */}
                <LabelList
                  dataKey="model"
                  position="top"
                  offset={9}
                  fill="#8b98ad"
                  fontSize={9}
                  fontFamily="IBM Plex Mono"
                />
              </Scatter>,
            ])}
          </ScatterChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

interface ShapeProps {
  cx?: number;
  cy?: number;
}

/** The frontier line's own series draws no marks — the labs' series do. */
function _invisible() {
  return <g />;
}

/**
 * A point. Filled when it is on the frontier, hollow when something dominates
 * it; the player's are drawn larger with a bright rim, because "where am I"
 * should be answerable without reading the legend.
 */
function _dot(color: string, isPlayer: boolean, onFrontier: boolean) {
  return function Dot({ cx, cy }: ShapeProps) {
    if (cx === undefined || cy === undefined) return <g />;
    return (
      <g>
        <circle
          cx={cx}
          cy={cy}
          r={isPlayer ? 6 : 4.5}
          fill={onFrontier ? color : '#0a0e14'}
          stroke={color}
          strokeWidth={isPlayer ? 2 : 1.2}
        />
        {isPlayer ? (
          <circle cx={cx} cy={cy} r={9.5} fill="none" stroke={color} strokeOpacity={0.35} />
        ) : null}
      </g>
    );
  };
}

function _labs(points: readonly ParetoPoint[]) {
  const byLab = new Map<string, ParetoPoint>();
  for (const point of points) {
    if (!byLab.has(point.actorId)) byLab.set(point.actorId, point);
  }
  return [...byLab.values()]
    .sort((a, b) => Number(b.isPlayer) - Number(a.isPlayer) || a.lab.localeCompare(b.lab))
    .map((point) => ({
      actorId: point.actorId,
      lab: point.lab,
      color: point.color,
      isPlayer: point.isPlayer,
    }));
}

/** The mini model card under the pointer. */
function _card({ payload }: { payload?: ReadonlyArray<{ payload?: ParetoPoint }> }) {
  const point = payload?.[0]?.payload;
  if (!point) return null;

  return (
    <div className="pareto-card">
      <div className="panel-title" style={{ color: point.color }}>
        {point.lab}
        {point.isPlayer ? <span className="chip pos">YOU</span> : null}
      </div>
      <div>{point.model}</div>
      <div className="num dim">
        {price(point.price)}/1M tok · cap {num(point.capability)} ·{' '}
        {point.capabilityPerDollar.toFixed(2)} cap/$
      </div>
      <div className={`num ${point.onFrontier ? 'pos' : 'warn'}`}>
        {point.onFrontier
          ? 'ON THE FRONTIER'
          : `DOMINATED BY ${point.dominatedBy} (${point.dominatedByLab})`}
      </div>
    </div>
  );
}

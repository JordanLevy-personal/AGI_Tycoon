import { useMemo } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  GPU_FLOW_WINDOW_DAYS,
  buildGpuMarketFlow,
} from '../computeMarketSeries';
import { money, num } from '../format';
import { useGame } from '../store';
import { buildMarketBoard } from '../marketBoard';
import { MarkerDetail, MarkerLegend } from './EventMarkers';
import {
  MARKER_GUTTER_HEIGHT,
  markerLines,
  useChartMarkers,
  useLabEvents,
} from './chartMarkers';

/**
 * Why compute costs what it costs.
 *
 * Two flows against one price. Demand is what the five labs took off the
 * shared shelf per day (purchases plus net new rentals); supply is what the
 * fabs put on it. When the amber band sits above the cyan one the shelf is
 * draining, and the price line follows a few days later — which is the whole
 * causal story of Cycle 3, finally visible.
 */
export function GpuMarketChart({ height = 280 }: { height?: number }) {
  const samples = useGame((store) => store.marketSeries.gpuMarket);
  const state = useGame((store) => store.state);
  const events = useLabEvents();
  const flow = buildGpuMarketFlow(samples);
  const latest = flow.at(-1);
  const window = useMemo(
    () =>
      flow.length > 0
        ? { from: flow[0].day, to: flow[flow.length - 1].day }
        : undefined,
    [flow],
  );
  const roster = useMemo(
    () =>
      buildMarketBoard(state).map((row) => ({
        actorId: row.actorId,
        lab: row.lab,
        color: row.color,
        isPlayer: row.isPlayer,
      })),
    [state],
  );
  // The shelf does not care who shipped a model; it cares who raised money and
  // who liquidated a fleet on the way out.
  const control = useChartMarkers(roster, 'gpuMarket', events, window);

  if (flow.length === 0) {
    return <div className="dim num">run a few days to chart the compute market</div>;
  }

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
        <span className="num" style={{ color: '#ffb454' }}>
          demand {num(latest?.demandPerDay ?? 0)} GPU/day
        </span>
        <span className="num" style={{ color: '#5ccfe6' }}>
          supply {num(latest?.supplyPerDay ?? 0)} GPU/day
        </span>
        <span className="num dim">{GPU_FLOW_WINDOW_DAYS}-day trailing average</span>
      </div>
      <MarkerLegend control={control} showSeriesToggle={false} />
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={flow}
            margin={{ left: 8, right: 8, top: MARKER_GUTTER_HEIGHT, bottom: 8 }}
          >
            <CartesianGrid stroke="#1d2635" vertical={false} />
            <XAxis
              dataKey="day"
              stroke="#6b7a90"
              tick={{ fill: '#6b7a90', fontFamily: 'IBM Plex Mono', fontSize: 10 }}
            />
            <YAxis
              yAxisId="units"
              stroke="#6b7a90"
              tick={{ fill: '#6b7a90', fontFamily: 'IBM Plex Mono', fontSize: 10 }}
              width={44}
            />
            <YAxis
              yAxisId="price"
              orientation="right"
              stroke="#6b7a90"
              tick={{ fill: '#6b7a90', fontFamily: 'IBM Plex Mono', fontSize: 10 }}
              tickFormatter={(value) => money(Number(value))}
              width={56}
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
              formatter={(value, name) =>
                name === 'Spot price'
                  ? [money(Number(value)), name]
                  : [`${Number(value).toFixed(1)} GPU/day`, name]
              }
              labelFormatter={(label) => `Day ${label}`}
            />
            <Legend />
            <Area
              yAxisId="units"
              type="monotone"
              dataKey="demandPerDay"
              name="Demand"
              stroke="#ffb454"
              fill="#ffb454"
              fillOpacity={0.22}
              isAnimationActive={false}
            />
            <Area
              yAxisId="units"
              type="monotone"
              dataKey="supplyPerDay"
              name="Supply online"
              stroke="#5ccfe6"
              fill="#5ccfe6"
              fillOpacity={0.14}
              isAnimationActive={false}
            />
            <Line
              yAxisId="price"
              type="monotone"
              dataKey="pricePerGpu"
              name="Spot price"
              stroke="#eef4fc"
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
            {markerLines(control, 'units')}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <MarkerDetail control={control} />
    </div>
  );
}

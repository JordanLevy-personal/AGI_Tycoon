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
  const flow = buildGpuMarketFlow(samples);
  const latest = flow.at(-1);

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
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={flow} margin={{ left: 8, right: 8, top: 12, bottom: 8 }}>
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
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { buildPricePerfSeries } from '../pricePerfSeries';
import { useGame } from '../store';

/**
 * Capability per dollar, every day, per lab.
 *
 * This board used to exist only at quarter close, which made the single number
 * describing whether your pricing is competitive invisible for eighty-nine
 * days out of ninety. Higher is better value; a cheap lab cutting price walks
 * its line up, and the day your line crosses theirs is the day you can say you
 * are the value play.
 */
export function PricePerfChart({ height = 260 }: { height?: number }) {
  const samples = useGame((store) => store.marketSeries.pricePerf);
  const series = buildPricePerfSeries(samples);

  if (series.points.length === 0) {
    return <div className="dim num">run a few days to chart value for money</div>;
  }

  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={series.points} margin={{ left: 8, right: 20, top: 12, bottom: 8 }}>
          <CartesianGrid stroke="#1d2635" vertical={false} />
          <XAxis
            dataKey="day"
            stroke="#6b7a90"
            tick={{ fill: '#6b7a90', fontFamily: 'IBM Plex Mono', fontSize: 10 }}
          />
          <YAxis
            stroke="#6b7a90"
            tick={{ fill: '#6b7a90', fontFamily: 'IBM Plex Mono', fontSize: 10 }}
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
            formatter={(value, name) => [`${Number(value).toFixed(2)} cap/$`, name]}
            labelFormatter={(label) => `Day ${label}`}
          />
          <Legend />
          {series.labs.map((lab) => (
            <Line
              key={lab.actorId}
              type="monotone"
              dataKey={lab.actorId}
              name={lab.lab}
              stroke={lab.color}
              strokeWidth={lab.isPlayer ? 2.5 : 1.5}
              dot={false}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { DayStats } from '../../engine/types';

const RIVAL_COLORS = ['#ff5c5c', '#ffb454', '#5ccfe6', '#d975d0'];

/** Daily share-of-market lines per lab, shared by the Dashboard and Market
 * tabs. Tolerates series entries from older saves without `shares`. */
export function MarketShareChart({
  dailySeries,
  height = 300,
  showLegend = true,
}: {
  dailySeries: DayStats[];
  height?: number;
  showLegend?: boolean;
}) {
  const shareDays = dailySeries.filter((day) => day.shares);
  const shareData = shareDays.map((day) => ({
    day: day.day,
    ...Object.fromEntries(day.shares.map((share) => [share.lab, +(share.share * 100).toFixed(2)])),
  }));
  const shareLabs = shareDays.at(-1)?.shares ?? [];

  if (shareData.length === 0) {
    return <div className="dim num">run a few days to chart the market</div>;
  }

  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={shareData} margin={{ left: 8, right: 20, top: 12, bottom: 8 }}>
          <CartesianGrid stroke="#1d2635" />
          <XAxis dataKey="day" stroke="#6b7a90" tick={{ fill: '#6b7a90', fontFamily: 'IBM Plex Mono', fontSize: 10 }} />
          <YAxis
            stroke="#6b7a90"
            tick={{ fill: '#6b7a90', fontFamily: 'IBM Plex Mono', fontSize: 10 }}
            tickFormatter={(value) => `${value}%`}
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
            formatter={(value, name) => [`${Number(value).toFixed(1)}%`, name]}
            labelFormatter={(label) => `Day ${label}`}
          />
          {showLegend ? <Legend /> : null}
          {shareLabs.map((share, index) => {
            const isPlayer = share.isPlayer || share.lab === 'You';
            const rivalIndex = shareLabs.slice(0, index).filter((entry) => !entry.isPlayer && entry.lab !== 'You').length;
            return (
              <Line
                key={share.lab}
                type="monotone"
                dataKey={share.lab}
                name={share.lab}
                stroke={isPlayer ? '#3ddc84' : RIVAL_COLORS[rivalIndex % RIVAL_COLORS.length]}
                strokeWidth={isPlayer ? 2 : 1.5}
                dot={false}
              />
            );
          })}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

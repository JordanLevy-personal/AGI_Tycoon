import { useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DayStats, Segment } from '../../engine/types';
import { SHARE_SEGMENT_VIEWS, buildShareSeries } from '../shareSeries';

/**
 * Market share as a stack, not as lines.
 *
 * The market is one contested pool: every band is somebody's, the bands always
 * sum to the whole, and a lab that gains is visibly taking it off a neighbour.
 * Five crossing lines said none of that.
 */
export function MarketShareChart({
  dailySeries,
  height = 300,
  showLegend = true,
  segment,
}: {
  dailySeries: DayStats[];
  height?: number;
  showLegend?: boolean;
  segment?: Segment;
}) {
  const series = buildShareSeries(dailySeries, segment);

  if (series.points.length === 0) {
    return <div className="dim num">run a few days to chart the market</div>;
  }

  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={series.points} margin={{ left: 8, right: 20, top: 12, bottom: 8 }}>
          <CartesianGrid stroke="#1d2635" vertical={false} />
          <XAxis
            dataKey="day"
            stroke="#6b7a90"
            tick={{ fill: '#6b7a90', fontFamily: 'IBM Plex Mono', fontSize: 10 }}
          />
          <YAxis
            stroke="#6b7a90"
            domain={[0, 100]}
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
          {series.labs.map((lab) => (
            <Area
              key={lab.actorId}
              type="monotone"
              stackId="share"
              dataKey={lab.actorId}
              name={lab.lab}
              stroke={lab.color}
              strokeWidth={lab.isPlayer ? 2 : 1}
              fill={lab.color}
              fillOpacity={lab.isPlayer ? 0.55 : 0.3}
              isAnimationActive={false}
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** The overall stack plus the three segment stacks behind a tab strip. A
 * segment is its own market with its own leader, and hiding that behind an
 * aggregate is how a player misses that they own enterprise and nothing else. */
export function MarketShareStack({
  dailySeries,
  height = 300,
  showLegend = true,
}: {
  dailySeries: DayStats[];
  height?: number;
  showLegend?: boolean;
}) {
  const [view, setView] = useState<(typeof SHARE_SEGMENT_VIEWS)[number]['id']>('all');

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div className="segment-tabs" role="group" aria-label="Market share view">
        {SHARE_SEGMENT_VIEWS.map((option) => (
          <button
            className={`chip segment-tab ${option.id === view ? 'segment-tab-active' : ''}`}
            type="button"
            key={option.id}
            data-timecontrol="1"
            aria-pressed={option.id === view}
            onClick={() => setView(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
      <MarketShareChart
        dailySeries={dailySeries}
        height={height}
        showLegend={showLegend}
        segment={view === 'all' ? undefined : view}
      />
    </div>
  );
}

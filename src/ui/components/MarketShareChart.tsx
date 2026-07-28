import { useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DayStats, Segment } from '../../engine/types';
import { tokens as formatTokens } from '../format';
import {
  SHARE_SEGMENT_VIEWS,
  buildShareSeries,
  type ShareMode,
  type ShareSeriesLab,
} from '../shareSeries';

/**
 * Market share as a stack, not as lines.
 *
 * The market is one contested pool: every band is somebody's, the bands always
 * sum to the whole, and a lab that gains is visibly taking it off a neighbour.
 * Five crossing lines said none of that.
 *
 * Both the bands and the legend map the view-model's single ordered lab array,
 * which is the fix for a legend that used to drift out of step with the colours
 * it was labelling.
 */
export function MarketShareChart({
  dailySeries,
  height = 300,
  showLegend = true,
  segment,
  mode = 'percent',
}: {
  dailySeries: DayStats[];
  height?: number;
  showLegend?: boolean;
  segment?: Segment;
  mode?: ShareMode;
}) {
  const series = buildShareSeries(dailySeries, segment, mode);
  const isPercent = series.mode === 'percent';
  const format = (value: number) =>
    isPercent ? `${value.toFixed(1)}%` : formatTokens(value);

  if (series.points.length === 0) {
    return <div className="dim num">run a few days to chart the market</div>;
  }

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {showLegend ? <ShareLegend labs={series.legend} /> : null}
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
              // Percentage: pinned, so per-lab rounding cannot push the top
              // tick to 100.0001%. Tokens: rescaled by the view-model to keep
              // a quarter of the axis clear above the tallest stack.
              domain={[0, series.axisMax]}
              ticks={isPercent ? [0, 25, 50, 75, 100] : undefined}
              allowDataOverflow={isPercent}
              tick={{ fill: '#6b7a90', fontFamily: 'IBM Plex Mono', fontSize: 10 }}
              tickFormatter={(value) =>
                isPercent ? `${value}%` : formatTokens(Number(value))
              }
              width={isPercent ? 44 : 66}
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
              formatter={(value, name) => [format(Number(value)), name]}
              labelFormatter={(label) => `Day ${label}`}
            />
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
    </div>
  );
}

/** Rendered from the same array the bands are, in the same order. */
function ShareLegend({ labs }: { labs: readonly ShareSeriesLab[] }) {
  return (
    <div className="share-legend">
      {labs.map((lab) => (
        <span className="share-legend-item" key={lab.actorId}>
          <span className="lab-swatch" style={{ background: lab.color }} aria-hidden="true" />
          <span className={lab.isPlayer ? 'pos' : 'dim'}>{lab.lab}</span>
        </span>
      ))}
    </div>
  );
}

/**
 * The overall stack plus the three segment stacks behind a tab strip, and a
 * switch between share of the market and tokens delivered.
 *
 * A segment is its own market with its own leader, and hiding that behind an
 * aggregate is how a player misses that they own enterprise and nothing else.
 * The tokens view answers the complementary question: a flat percentage line
 * in a market growing 8% a quarter is a business growing 8% a quarter, and the
 * percentage view alone never says so.
 */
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
  const [mode, setMode] = useState<ShareMode>('percent');

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div className="share-controls">
        <div className="segment-tabs" role="group" aria-label="Market share segment">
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
        <button
          className="chip segment-tab segment-tab-active"
          type="button"
          data-timecontrol="1"
          aria-label="Toggle between share and tokens"
          onClick={() => setMode((current) => (current === 'percent' ? 'tokens' : 'percent'))}
        >
          {mode === 'percent' ? '% SHARE' : 'TOKENS/DAY'}
        </button>
      </div>
      <MarketShareChart
        dailySeries={dailySeries}
        height={height}
        showLegend={showLegend}
        segment={view === 'all' ? undefined : view}
        mode={mode}
      />
    </div>
  );
}

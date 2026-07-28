import { useMemo, useState } from 'react';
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
} from '../shareSeries';
import { MarkerDetail, MarkerLegend } from './EventMarkers';
import { getShareChartPrefs, rememberShareChartPrefs } from '../chartPrefs';
import {
  MARKER_GUTTER_HEIGHT,
  markerLines,
  useChartMarkers,
  useLabEvents,
} from './chartMarkers';

/**
 * Market share as a stack, not as lines.
 *
 * The market is one contested pool: every band is somebody's, the bands always
 * sum to the whole, and a lab that gains is visibly taking it off a neighbour.
 * Five crossing lines said none of that.
 *
 * Bands draw bottom-up from the view-model's ordered array; the legend renders
 * the SAME array reversed, which is the order the stack reads on screen. Event
 * markers come from the shared timeline and are filtered by that same legend.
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
  const events = useLabEvents();
  const window = useMemo(
    () =>
      dailySeries.length > 0
        ? { from: dailySeries[0].day, to: dailySeries[dailySeries.length - 1].day }
        : undefined,
    [dailySeries],
  );
  const roster = useMemo(
    () =>
      buildShareSeries(dailySeries).labs.map((lab) => ({
        actorId: lab.actorId,
        lab: lab.lab,
        color: lab.color,
        isPlayer: lab.isPlayer,
      })),
    [dailySeries],
  );
  const control = useChartMarkers(roster, 'share', events, window);
  const series = buildShareSeries(dailySeries, segment, mode, control.hiddenSeries);
  const isPercent = series.mode === 'percent';
  const format = (value: number) =>
    isPercent ? `${value.toFixed(1)}%` : formatTokens(value);

  if (series.points.length === 0) {
    return <div className="dim num">run a few days to chart the market</div>;
  }

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {showLegend ? (
        <MarkerLegend
          control={control}
          labs={series.legendOrder.map((lab) => lab.actorId)}
        />
      ) : null}
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={series.points}
            // Top margin IS the flag gutter: badges are drawn into it, so they
            // never overlap the plot — a percentage stack has no headroom.
            margin={{ left: 8, right: 20, top: MARKER_GUTTER_HEIGHT, bottom: 8 }}
          >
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
              // a quarter of the axis clear above the tallest stack — measured
              // on the WHOLE market in every view, so a segment reads as the
              // fraction of the market it is instead of filling the frame.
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
            {series.bands.map((lab) => (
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
            {markerLines(control)}
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <MarkerDetail control={control} />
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
  const prefs = getShareChartPrefs();
  const [view, setViewState] = useState<(typeof SHARE_SEGMENT_VIEWS)[number]['id']>(prefs.view);
  const [mode, setModeState] = useState<ShareMode>(prefs.mode);
  const setView = (next: typeof view) => {
    rememberShareChartPrefs({ view: next });
    setViewState(next);
  };
  const setMode = (next: ShareMode) => {
    rememberShareChartPrefs({ mode: next });
    setModeState(next);
  };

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
          onClick={() => setMode(mode === 'percent' ? 'tokens' : 'percent')}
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

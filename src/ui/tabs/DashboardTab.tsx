import { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { benchmarkLeaderboard } from '../../engine/_market';
import { SEGMENTS } from '../../engine/constants';
import { TECH_TREE } from '../../engine/data/techTree';
import type { DayStats, MetricTrace, Segment } from '../../engine/types';
import { money, num, pct, quarterLabel, signed, tokens } from '../format';
import { useGame } from '../store';
import { MarketShareStack } from '../components/MarketShareChart';
import { VitalDrilldown } from '../components/VitalDrilldown';
import { WhyPopover } from '../components/WhyPopover';
import { VITAL_FOR_FIGURE, type VitalId } from '../vitalsDrilldown';
import { buildUptime } from '../uptime';
import { todayVitals } from '../todayVitals';

const COLORS = {
  line: '#1d2635',
  lineBright: '#2c3a52',
  textDim: '#6b7a90',
  textBright: '#eef4fc',
  bgRaised: '#101623',
  green: '#3ddc84',
  redDim: '#6b2530',
  cyan: '#5ccfe6',
  magenta: '#d975d0',
};

const SEGMENT_COLORS: Record<Segment, string> = {
  developers: '#5ccfe6',
  enterprise: '#ffb454',
  massMarket: '#d975d0',
};

const SEGMENT_KEYS = Object.keys(SEGMENTS) as Segment[];

function _latestTrace(traces: MetricTrace[], metric: string): MetricTrace | undefined {
  return traces.find((trace) => trace.metric === metric);
}

function _valueClass(amount: number): string {
  if (amount > 0) return 'pos';
  if (amount < 0) return 'neg';
  return 'dim';
}

function EmptyChart() {
  return <div className="empty-state num">No quarter history yet — close Q1 to establish a trend.</div>;
}

/** A vitals cell that opens its own books. Every cell now has somewhere to go:
 * the ones that are not vitals of their own (Served, Degradation) open the
 * breakdown that already answers them rather than a second copy of it. */
function Vital({
  label,
  value,
  valueClass,
  vital,
  active,
  projected,
  onOpen,
}: {
  label: string;
  value: string;
  valueClass?: string;
  vital?: VitalId;
  active?: boolean;
  projected?: boolean;
  onOpen?: (vital: VitalId) => void;
}) {
  const body = (
    <>
      <span className="kpi-label">{label}</span>
      <strong className={`num ${valueClass ?? ''}`}>{value}</strong>
      {projected ? <span className="vital-projected">projected</span> : null}
    </>
  );

  if (!vital || !onOpen) return <div>{body}</div>;

  return (
    <button
      className={`vital-cell ${active ? 'vital-cell-active' : ''}`}
      type="button"
      data-timecontrol="1"
      aria-expanded={active}
      onClick={() => onOpen(vital)}
    >
      {body}
      <span className="vital-cue" aria-hidden="true">
        {active ? '▴' : '▾'}
      </span>
    </button>
  );
}

export function DashboardTab() {
  const history = useGame((store) => store.history);
  const reports = useGame((store) => store.reports);
  const state = useGame((store) => store.state);
  const settled = useGame((store) => store.lastDay);
  const preview = useGame((store) => store.preview);
  const dailySeries = useGame((store) => store.dailySeries);
  // Before the first unpause there is no settled day; show the projection of
  // the one about to run, clearly labelled, rather than a grid of dashes.
  const { day: lastDay, projected } = todayVitals(settled, preview);
  const latestReport = reports.at(-1);
  const benchmark = benchmarkLeaderboard(state).slice(0, 5);
  const focusedNode = TECH_TREE.find((node) => node.id === state.research.focusNodeId);
  const nextNode = TECH_TREE.find((node) => node.id === state.research.queue[0]);
  const researchProgress = focusedNode ? state.research.progress[focusedNode.id] ?? 0 : 0;
  const researchProgressRatio = focusedNode ? researchProgress / Math.max(1, focusedNode.cost) : 0;
  const researchIdleWithBudget =
    state.research.budgetPerQuarter > 0 && !state.research.focusNodeId && state.research.queue.length === 0;
  const [whyTrace, setWhyTrace] = useState<MetricTrace | undefined>();
  const [openVital, setOpenVital] = useState<VitalId | undefined>();
  const toggleVital = (vital: VitalId) =>
    setOpenVital((current) => (current === vital ? undefined : vital));
  const degradationClass = (lastDay?.degradation ?? 0) > 0.3 ? 'neg' : (lastDay?.degradation ?? 0) > 0 ? 'warn' : 'pos';
  const momentum = lastDay?.momentum;
  const sentiment = lastDay?.sentiment;
  const cashTrace = latestReport ? _latestTrace(latestReport.traces, 'cash') : undefined;
  const topCashContributions =
    cashTrace?.contributions
      .slice()
      .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
      .slice(0, 4) ?? [];
  const vitalsSeries = dailySeries.filter((day) => day.hype !== undefined);
  // Trust is whether the market likes you; uptime is whether you served it.
  const uptime = buildUptime(dailySeries).player;

  return (
    <div className="dashboard-grid">
      <div className="dashboard-column">
        <section className="panel today-panel" data-guidance-section="today" tabIndex={-1}>
          <div className="today-header">
            <h2 className="panel-title">Today</h2>
            <span className={`chip ${degradationClass}`}>
              {lastDay ? `${pct(lastDay.degradation)} degraded` : 'awaiting tick'}
            </span>
            {projected ? (
              <span className="chip warn" title="The day the simulation is about to run, not one it has run">
                PROJECTED D{lastDay?.day ?? 1}
              </span>
            ) : null}
          </div>
          <div className="today-grid">
            <Vital
              label="Demand"
              value={lastDay ? tokens(lastDay.demandTokens) : '--'}
              vital="demand"
              active={openVital === 'demand'}
              projected={projected}
              onOpen={toggleVital}
            />
            <Vital
              label="Served"
              value={lastDay ? tokens(lastDay.servedTokens) : '--'}
              valueClass="pos"
              vital={VITAL_FOR_FIGURE.served}
              active={openVital === VITAL_FOR_FIGURE.served}
              projected={projected}
              onOpen={toggleVital}
            />
            <Vital
              label="Degradation"
              value={lastDay ? pct(lastDay.degradation) : '--'}
              valueClass={degradationClass}
              vital={VITAL_FOR_FIGURE.degradation}
              active={openVital === VITAL_FOR_FIGURE.degradation}
              projected={projected}
              onOpen={toggleVital}
            />
            <Vital
              label="GPUs"
              value={
                lastDay
                  ? `${num(lastDay.gpusServing)} serving / ${num(Math.max(0, lastDay.freeGpus - lastDay.gpusServing))} idle / ${num(state.company.gpus + state.company.rentedGpus)}`
                  : '--'
              }
              vital="gpus"
              active={openVital === 'gpus'}
              projected={projected}
              onOpen={toggleVital}
            />
            <Vital
              label="Rev"
              value={lastDay ? money(lastDay.revenueToday) : '--'}
              valueClass="pos"
              vital="revenue"
              active={openVital === 'revenue'}
              projected={projected}
              onOpen={toggleVital}
            />
            <Vital
              label="Cost"
              value={lastDay ? money(lastDay.costToday) : '--'}
              valueClass="neg"
              vital="cost"
              active={openVital === 'cost'}
              projected={projected}
              onOpen={toggleVital}
            />
            <Vital
              label="Net"
              value={lastDay ? money(lastDay.netToday) : '--'}
              valueClass={lastDay ? (lastDay.netToday >= 0 ? 'pos' : 'neg') : ''}
              vital="net"
              active={openVital === 'net'}
              projected={projected}
              onOpen={toggleVital}
            />
            <Vital
              label="Share"
              value={lastDay?.marketShare === undefined ? '--' : `${(lastDay.marketShare * 100).toFixed(1)}%`}
              vital="share"
              active={openVital === 'share'}
              projected={projected}
              onOpen={toggleVital}
            />
            <Vital
              label="Valuation"
              // A day saved by an older build has no live mark; fall back to
              // the last close rather than rendering $NaN.
              value={money(lastDay?.valuation ?? state.company.valuation)}
              vital="valuation"
              active={openVital === 'valuation'}
              projected={projected}
              onOpen={toggleVital}
            />
          </div>
          {openVital ? (
            <VitalDrilldown vital={openVital} onClose={() => setOpenVital(undefined)} />
          ) : null}
          <TodaySegmentBar lastDay={lastDay} />
          <div className="chart-wrap today-chart">
            {dailySeries.length === 0 ? (
              <EmptyChart />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dailySeries} margin={{ top: 8, right: 14, bottom: 0, left: 6 }}>
                  <CartesianGrid stroke={COLORS.line} vertical={false} />
                  <XAxis
                    dataKey="day"
                    tick={{ fill: COLORS.textDim, fontSize: 10, fontFamily: 'IBM Plex Mono' }}
                    stroke={COLORS.lineBright}
                  />
                  <YAxis
                    tickFormatter={(value) => tokens(Number(value)).replace(' tok', '')}
                    tick={{ fill: COLORS.textDim, fontSize: 10, fontFamily: 'IBM Plex Mono' }}
                    stroke={COLORS.lineBright}
                    width={58}
                  />
                  <Tooltip
                    contentStyle={{
                      background: COLORS.bgRaised,
                      border: `1px solid ${COLORS.lineBright}`,
                      borderRadius: 4,
                      color: COLORS.textBright,
                      fontFamily: 'IBM Plex Mono',
                      fontSize: 11,
                    }}
                    formatter={(value, name) => [tokens(Number(value)), name]}
                    labelFormatter={(label) => `Day ${label}`}
                  />
                  <Area
                    type="monotone"
                    dataKey="servedTokens"
                    name="Served"
                    stroke={COLORS.green}
                    fill={COLORS.green}
                    fillOpacity={0.18}
                  />
                  <Line
                    type="monotone"
                    dataKey="demandTokens"
                    name="Demand"
                    stroke={COLORS.cyan}
                    strokeWidth={2}
                    dot={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-title">
            MOMENTUM
            <span className={`num ${momentum === undefined ? 'dim' : momentum >= 0 ? 'pos' : 'neg'}`}>
              {momentum === undefined ? 'n/a' : `${momentum >= 0 ? '+' : ''}${momentum.toFixed(2)}`}
            </span>
            <span className="num" style={{ color: '#ffb454' }}>
              SENTIMENT {sentiment === undefined ? '--' : Math.round(sentiment)}
            </span>
          </div>
          {vitalsSeries.length === 0 ? (
            <div className="empty-state num">awaiting daily vitals</div>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              <VitalSparkline label="HYPE" dataKey="hype" color={COLORS.magenta} data={vitalsSeries} value={lastDay?.hype} />
              <VitalSparkline
                label="TRUST"
                dataKey="trust"
                color={COLORS.cyan}
                data={vitalsSeries}
                value={lastDay?.trust}
                sub={uptime === undefined ? undefined : `${pct(uptime)} uptime`}
                subClass={uptime === undefined ? 'dim' : uptime < 0.9 ? 'neg' : uptime < 0.99 ? 'warn' : 'pos'}
              />
              <VitalSparkline label="SENTIMENT" dataKey="sentiment" color="#ffb454" data={vitalsSeries} value={lastDay?.sentiment} />
            </div>
          )}
        </section>

        <section className="panel">
          <h2 className="panel-title">RESEARCH</h2>
          {focusedNode ? (
            <div style={{ display: 'grid', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <span>{focusedNode.name}</span>
                <span className="num dim">
                  {num(researchProgress)} / {num(focusedNode.cost)}
                </span>
              </div>
              <div className="bar">
                <div className="bar-fill" style={{ width: `${Math.min(100, Math.max(0, researchProgressRatio) * 100)}%` }} />
              </div>
              <div className="num dim">NEXT: {nextNode?.name ?? state.research.queue[0] ?? '--'}</div>
            </div>
          ) : state.research.budgetPerQuarter === 0 ? (
            <div className="dim">No R&amp;D budget</div>
          ) : (
            <div className={researchIdleWithBudget ? 'warn' : 'dim'}>{researchIdleWithBudget ? 'PARKED — no focus' : 'No focus'}</div>
          )}
        </section>

        <section className="panel chart-panel">
          <h2 className="panel-title">P&amp;L</h2>
          {history.length === 0 ? (
            <EmptyChart />
          ) : (
            <div className="chart-wrap">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={history} margin={{ top: 8, right: 14, bottom: 0, left: 6 }}>
                  <CartesianGrid stroke={COLORS.line} vertical={false} />
                  <XAxis
                    dataKey="quarter"
                    tickFormatter={quarterLabel}
                    tick={{ fill: COLORS.textDim, fontSize: 10, fontFamily: 'IBM Plex Mono' }}
                    stroke={COLORS.lineBright}
                  />
                  <YAxis
                    tickFormatter={money}
                    tick={{ fill: COLORS.textDim, fontSize: 10, fontFamily: 'IBM Plex Mono' }}
                    stroke={COLORS.lineBright}
                    width={58}
                  />
                  <Tooltip
                    contentStyle={{
                      background: COLORS.bgRaised,
                      border: `1px solid ${COLORS.lineBright}`,
                      borderRadius: 4,
                      color: COLORS.textBright,
                      fontFamily: 'IBM Plex Mono',
                      fontSize: 11,
                    }}
                    formatter={(value) => money(Number(value))}
                    labelFormatter={(label) => quarterLabel(Number(label))}
                  />
                  <Bar dataKey="revenue" name="Revenue" fill={COLORS.green} />
                  <Bar dataKey="burn" name="Burn" fill={COLORS.redDim} />
                  <Line dataKey="cash" name="Cash" stroke={COLORS.textBright} strokeWidth={2} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="panel chart-panel-short">
          <h2 className="panel-title">Trajectory</h2>
          {history.length === 0 ? (
            <EmptyChart />
          ) : (
            <div className="chart-wrap chart-wrap-short">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={history} margin={{ top: 8, right: 14, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke={COLORS.line} vertical={false} />
                  <XAxis
                    dataKey="quarter"
                    tickFormatter={quarterLabel}
                    tick={{ fill: COLORS.textDim, fontSize: 10, fontFamily: 'IBM Plex Mono' }}
                    stroke={COLORS.lineBright}
                  />
                  <YAxis
                    tick={{ fill: COLORS.textDim, fontSize: 10, fontFamily: 'IBM Plex Mono' }}
                    stroke={COLORS.lineBright}
                    width={34}
                  />
                  <Tooltip
                    contentStyle={{
                      background: COLORS.bgRaised,
                      border: `1px solid ${COLORS.lineBright}`,
                      borderRadius: 4,
                      color: COLORS.textBright,
                      fontFamily: 'IBM Plex Mono',
                      fontSize: 11,
                    }}
                    labelFormatter={(label) => quarterLabel(Number(label))}
                  />
                  <Line dataKey="trust" name="Trust" stroke={COLORS.green} strokeWidth={2} dot={false} />
                  <Line dataKey="hype" name="Hype" stroke={COLORS.magenta} strokeWidth={2} dot={false} />
                  <Line dataKey="ecosystem" name="Ecosystem" stroke={COLORS.cyan} strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      <div className="dashboard-column">
        <section className="panel">
          <h2 className="panel-title">The Terminal Wire</h2>
          {!latestReport ? (
            <div className="empty-state num">No quarter report yet — close Q1 to populate the wire.</div>
          ) : (
            <ul className="wire-list">
              {latestReport.headlines.map((headline, index) => (
                <li className="wire-row" key={`${latestReport.quarter}-${index}-${headline}`}>
                  <span className="wire-stamp">{quarterLabel(latestReport.quarter)}</span>
                  <span className="wire-copy">{headline}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {latestReport && latestReport.warnings.length > 0 && (
          <section className="panel">
            <h2 className="panel-title">Warnings</h2>
            <ul className="warning-list">
              {latestReport.warnings.map((warning, index) => (
                <li className="warning-row warn" key={`${latestReport.quarter}-${index}-${warning}`}>
                  <span>{warning}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <h2 className="panel-title">Market Share</h2>
            <span className="num" style={{ color: '#3ddc84' }}>
              {lastDay?.marketShare === undefined ? '--' : `${(lastDay.marketShare * 100).toFixed(1)}%`}
            </span>
          </div>
          <MarketShareStack dailySeries={dailySeries} height={200} />
        </section>

        {benchmark.length > 0 ? (
          <section className="panel">
            <h2 className="panel-title">Benchmark</h2>
            <table className="data-table">
              <thead>
                <tr>
                  <th>RANK</th>
                  <th>MODEL</th>
                  <th className="num">SCORE</th>
                </tr>
              </thead>
              <tbody>
                {benchmark.map((entry, index) => (
                  <tr key={`${entry.lab}-${entry.model}`} style={entry.isPlayer ? { color: COLORS.green } : undefined}>
                    <td>{index + 1}</td>
                    <td>
                      {entry.model} {entry.isPlayer ? <span className="chip pos">YOU</span> : null}
                    </td>
                    <td className="num">{entry.score.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}

        <section className="panel">
          <div className="why-popover-header">
            <h2 className="panel-title">Last Quarter</h2>
            {cashTrace && (
              <button className="why-link" type="button" onClick={() => setWhyTrace(cashTrace)}>
                why?
              </button>
            )}
          </div>
          {topCashContributions.length === 0 ? (
            <div className="empty-state num">No quarter report yet — close Q1 to reconcile the books.</div>
          ) : (
            <ul className="attribution-list">
              {topCashContributions.map((contribution) => (
                <li className="attribution-row" key={`${contribution.source}-${contribution.label}`}>
                  <span className="dim">{contribution.label}</span>
                  <span className={`num ${_valueClass(contribution.amount)}`}>{signed(contribution.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {whyTrace && <WhyPopover trace={whyTrace} onClose={() => setWhyTrace(undefined)} />}
    </div>
  );
}

function TodaySegmentBar({ lastDay }: { lastDay?: DayStats | null }) {
  const total = lastDay?.demandTokens ?? 0;

  return (
    <div style={{ display: 'grid', gap: 6, marginTop: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
        <span className="panel-title">WHO&apos;S BUYING</span>
        <span className="dim num">{lastDay ? tokens(total) : '--'}/day</span>
      </div>
      <div className="bar" style={{ display: 'flex', height: 7 }}>
        {SEGMENT_KEYS.map((segment) => {
          const share = total > 0 ? (lastDay?.segmentDemand[segment] ?? 0) / total : 0;
          return (
            <div
              key={segment}
              title={`${segment}: ${(share * 100).toFixed(1)}%`}
              style={{ width: `${share * 100}%`, background: SEGMENT_COLORS[segment], height: '100%' }}
            />
          );
        })}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        {SEGMENT_KEYS.map((segment) => {
          const share = total > 0 ? ((lastDay?.segmentDemand[segment] ?? 0) / total) * 100 : 0;
          return (
            <span key={segment} className="dim num" style={{ fontSize: 10 }}>
              <span style={{ color: SEGMENT_COLORS[segment] }}>■</span> {segment} {share.toFixed(0)}%
            </span>
          );
        })}
      </div>
    </div>
  );
}

function VitalSparkline({
  label,
  dataKey,
  color,
  data,
  value,
  sub,
  subClass,
}: {
  label: string;
  dataKey: 'hype' | 'trust' | 'sentiment';
  color: string;
  data: Array<{ day: number; hype?: number; trust?: number; sentiment?: number }>;
  value?: number;
  sub?: string;
  subClass?: string;
}) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '72px 1fr', gap: 10, alignItems: 'center' }}>
      <div>
        <div className="dim">{label}</div>
        <div className="num" style={{ color }}>
          {value === undefined ? '--' : num(value)}
        </div>
        {sub ? <span className={`chip ${subClass ?? 'dim'}`}>{sub}</span> : null}
      </div>
      <div style={{ height: 60 }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={COLORS.line} vertical={false} />
            <XAxis dataKey="day" hide />
            <YAxis hide domain={[0, 100]} />
            <Tooltip
              contentStyle={{
                background: COLORS.bgRaised,
                border: `1px solid ${COLORS.lineBright}`,
                borderRadius: 4,
                color: COLORS.textBright,
                fontFamily: 'IBM Plex Mono',
                fontSize: 11,
              }}
              formatter={(tooltipValue) => [num(Number(tooltipValue)), label]}
              labelFormatter={(tooltipLabel) => `Day ${tooltipLabel}`}
            />
            <Area type="monotone" dataKey={dataKey} name={label} stroke={color} fill={color} fillOpacity={0.14} dot={false} />
            <Line type="monotone" dataKey={dataKey} name={label} stroke={color} strokeWidth={2} dot={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

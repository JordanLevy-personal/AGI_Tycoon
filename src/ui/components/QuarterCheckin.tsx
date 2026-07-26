import { benchmarkLeaderboard, pricePerfLeaderboard } from '../../engine/_market';
import type { LeaderboardEntry, MetricTrace } from '../../engine/types';
import { buildQuarterDecision } from '../../engine/guidance/decisionAdvisor';
import type { NavigationTarget } from '../../engine/guidance/types';
import { money, num, quarterLabel, signed } from '../format';
import { useGame } from '../store';

function _trace(reportTraces: MetricTrace[], metric: string): MetricTrace | undefined {
  return reportTraces.find((trace) => trace.metric === metric);
}

function _valueClass(amount: number): string {
  if (amount > 0) return 'pos';
  if (amount < 0) return 'neg';
  return 'dim';
}

function _cashTotals(trace: MetricTrace | undefined): { revenue: number; burn: number; net: number } {
  const revenue =
    trace?.contributions
      .filter((contribution) => contribution.source.startsWith('serving:') || contribution.source === 'funding')
      .reduce((total, contribution) => total + contribution.amount, 0) ?? 0;
  const burn =
    trace?.contributions
      .filter((contribution) => contribution.amount < 0)
      .reduce((total, contribution) => total - contribution.amount, 0) ?? 0;
  return { revenue, burn, net: revenue - burn };
}

function TraceSection({ trace }: { trace: MetricTrace }) {
  return (
    <section className="report-section">
      <h3>{trace.metric}</h3>
      <div className="trace-table">
        {trace.contributions.map((contribution) => (
          <div className="trace-row" key={`${trace.metric}-${contribution.source}-${contribution.label}`}>
            <span>{contribution.label}</span>
            <span className={`num ${_valueClass(contribution.amount)}`}>{signed(contribution.amount)}</span>
          </div>
        ))}
      </div>
      <div className="trace-footer">
        <span>{signed(trace.before)}</span>
        <span>--&gt;</span>
        <span>{signed(trace.after)}</span>
      </div>
    </section>
  );
}

function LeaderboardTable({ title, rows }: { title: string; rows: LeaderboardEntry[] }) {
  return (
    <div className="standings-board">
      <h3>{title}</h3>
      <div className="standings-table">
        {rows.slice(0, 4).map((entry, index) => (
          <div
            className={`standings-row ${entry.isPlayer ? 'standings-row-player' : ''}`}
            key={`${title}-${entry.lab}-${entry.model}`}
          >
            <span className="num">#{index + 1}</span>
            <span>{entry.lab}</span>
            <span className="dim">{entry.model}</span>
            <span className="num">{num(entry.score)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function QuarterCheckin({
  onNavigate,
}: {
  onNavigate: (target: NavigationTarget) => void;
}) {
  const checkinOpen = useGame((store) => store.checkinOpen);
  const reports = useGame((store) => store.reports);
  const state = useGame((store) => store.state);
  const guidanceFocus = useGame((store) => store.guidanceFocus);
  const setCheckinOpen = useGame((store) => store.setCheckinOpen);
  const resume = useGame((store) => store.resume);
  const report = reports.at(-1);

  if (!checkinOpen || !report) return null;

  const cashTrace = _trace(report.traces, 'cash');
  const totals = _cashTotals(cashTrace);
  const netBurn = totals.burn - totals.revenue;
  const runwayQuarters =
    netBurn > 0
      ? Math.max(0, Math.floor(state.company.cash / netBurn))
      : undefined;
  const decision = buildQuarterDecision({
    focus: guidanceFocus,
    state,
    latestReport: report,
    runwayQuarters,
  });
  const traces = ['cash', 'hype', 'trust']
    .map((metric) => _trace(report.traces, metric))
    .filter((trace): trace is MetricTrace => trace !== undefined);

  return (
    <div className="checkin-backdrop" role="presentation">
      <section className="panel checkin-modal" role="dialog" aria-modal="true" aria-label="Quarterly check-in">
        <div className="drawer-header">
          <h2 className="checkin-title">QUARTERLY CHECK-IN — {quarterLabel(report.quarter)}</h2>
        </div>

        <section className={`decision-card checkin-decision decision-${decision.urgency}`}>
          <div>
            <h3>
              Suggested next move · {guidanceFocus ?? 'general operations'}
            </h3>
            <strong>{decision.title}</strong>
            <p>{decision.instruction}</p>
            <div className="decision-signals">
              <span className="chip">cash {money(decision.signals.cash)}</span>
              {decision.signals.runwayQuarters !== undefined ? (
                <span className={`chip ${decision.signals.runwayQuarters <= 2 ? 'neg' : ''}`}>
                  runway {decision.signals.runwayQuarters}q
                </span>
              ) : null}
              <span className="chip">benchmark #{decision.signals.benchmarkRank ?? '-'}</span>
              <span className="chip">training {decision.signals.training}</span>
            </div>
          </div>
          <button
            className="btn btn-primary"
            type="button"
            onClick={() => {
              setCheckinOpen(false);
              onNavigate(decision.target);
            }}
          >
            {decision.target.label} ▸
          </button>
        </section>

        <section className="report-section">
          <h3>Financials</h3>
          <div className="financial-grid">
            <div>
              <span>Revenue</span>
              <strong className="num pos">{money(totals.revenue)}</strong>
            </div>
            <div>
              <span>Burn</span>
              <strong className="num neg">{money(totals.burn)}</strong>
            </div>
            <div>
              <span>Net</span>
              <strong className={`num ${_valueClass(totals.net)}`}>{money(totals.net)}</strong>
            </div>
            <div>
              <span>Cash</span>
              <strong className={`num ${_valueClass(state.company.cash)}`}>{money(state.company.cash)}</strong>
            </div>
            <div>
              <span>Valuation</span>
              <strong className="num">{money(state.company.valuation)}</strong>
            </div>
          </div>
        </section>

        <section className="report-section">
          <h3>Standings</h3>
          <div className="rank-row">
            <span className="chip">Benchmark #{report.benchmarkRank}</span>
            <span className="chip">Price/Perf #{report.pricePerfRank}</span>
          </div>
          <div className="standings-grid">
            <LeaderboardTable title="Benchmark" rows={benchmarkLeaderboard(state)} />
            <LeaderboardTable title="Price/Perf" rows={pricePerfLeaderboard(state)} />
          </div>
        </section>

        <section className="report-section">
          <h3>The Wire</h3>
          <ul className="drawer-list">
            {report.headlines.map((headline) => (
              <li className="wire-row" key={headline}>
                <span className="wire-copy pos">▸ {headline}</span>
              </li>
            ))}
          </ul>
          {report.warnings.length > 0 && (
            <ul className="drawer-list">
              {report.warnings.map((warning) => (
                <li className="wire-row warn" key={warning}>
                  <span className="wire-copy warn">⚠ {warning}</span>
                </li>
              ))}
            </ul>
          )}
          {traces.map((trace) => (
            <TraceSection key={trace.metric} trace={trace} />
          ))}
        </section>

        <div className="checkin-actions">
          <button className="btn" type="button" onClick={() => setCheckinOpen(false)}>
            CLOSE (stay paused)
          </button>
          <button
            className="btn btn-primary"
            type="button"
            data-timecontrol="1"
            onClick={() => {
              setCheckinOpen(false);
              resume();
            }}
          >
            RESUME ▸
          </button>
        </div>
      </section>
    </div>
  );
}

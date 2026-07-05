import type { MetricTrace } from '../../engine/types';
import { quarterLabel, signed } from '../format';
import { useGame } from '../store';

function _trace(reportTraces: MetricTrace[], metric: string): MetricTrace | undefined {
  return reportTraces.find((trace) => trace.metric === metric);
}

function _valueClass(amount: number): string {
  if (amount > 0) return 'pos';
  if (amount < 0) return 'neg';
  return 'dim';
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

export function ReportDrawer() {
  const reportOpen = useGame((store) => store.reportOpen);
  const reports = useGame((store) => store.reports);
  const setReportOpen = useGame((store) => store.setReportOpen);
  const report = reports.at(-1);

  if (!reportOpen || !report) return null;

  const traces = ['cash', 'hype', 'trust']
    .map((metric) => _trace(report.traces, metric))
    .filter((trace): trace is MetricTrace => trace !== undefined);

  return (
    <>
      <button
        className="report-backdrop"
        type="button"
        onClick={() => setReportOpen(false)}
        aria-label="Close quarterly report"
      />
      <aside className="report-drawer" aria-label="Quarterly report">
        <div className="drawer-header">
          <h2 className="panel-title">Quarterly Report -- {quarterLabel(report.quarter)}</h2>
          <button className="btn icon-button" type="button" onClick={() => setReportOpen(false)} aria-label="Close report">
          ✕
          </button>
        </div>

        <section className="report-section">
          <h3>Headlines</h3>
          <ul className="drawer-list">
            {report.headlines.map((headline) => (
              <li className="wire-row" key={headline}>
                <span className="wire-copy pos">▸ {headline}</span>
              </li>
            ))}
          </ul>
        </section>

        {report.warnings.length > 0 && (
          <section className="report-section">
            <h3>Warnings</h3>
            <ul className="drawer-list">
              {report.warnings.map((warning) => (
                <li className="wire-row warn" key={warning}>
                  <span className="wire-copy warn">⚠ {warning}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {traces.map((trace) => (
          <TraceSection key={trace.metric} trace={trace} />
        ))}

        <section className="report-section">
          <h3>Ranks</h3>
          <div className="rank-row">
            <span className="chip">Benchmark #{report.benchmarkRank}</span>
            <span className="chip">Price/Perf #{report.pricePerfRank}</span>
          </div>
        </section>
      </aside>
    </>
  );
}

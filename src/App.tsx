import { useMemo, useState, type ReactElement } from 'react';
import type { EndingId, MetricTrace, PlayerAction } from './engine/types';
import { money, num, quarterLabel, signed, signedMoney } from './ui/format';
import { committedCompute, type HistoryPoint, useGame } from './ui/store';
import { ReportDrawer } from './ui/components/ReportDrawer';
import { WhyPopover } from './ui/components/WhyPopover';
import { DashboardTab } from './ui/tabs/DashboardTab';
import { ModelsTab } from './ui/tabs/ModelsTab';
import { ResearchTab } from './ui/tabs/ResearchTab';
import { ComputeTab } from './ui/tabs/ComputeTab';
import { MarketTab } from './ui/tabs/MarketTab';
import { FinanceTab } from './ui/tabs/FinanceTab';

type TabId = 'dashboard' | 'models' | 'research' | 'compute' | 'market' | 'finance';
type KpiMetric = 'cash' | 'hype' | 'trust' | 'ecosystem' | 'valuation';

interface KpiConfig {
  label: string;
  value: string;
  delta?: number;
  deltaMoney?: boolean;
  sub?: string;
  subClass?: string;
  traceMetric?: KpiMetric;
  valueClass?: string;
}

const TABS: { id: TabId; label: string; Component: () => ReactElement }[] = [
  { id: 'dashboard', label: 'Dashboard', Component: DashboardTab },
  { id: 'models', label: 'Models & API', Component: ModelsTab },
  { id: 'research', label: 'Research', Component: ResearchTab },
  { id: 'compute', label: 'Compute', Component: ComputeTab },
  { id: 'market', label: 'Market', Component: MarketTab },
  { id: 'finance', label: 'Finance', Component: FinanceTab },
];

const ENDING_TITLES: Record<EndingId, string> = {
  bankrupt: 'OUT OF COMPUTE, OUT OF TIME',
  frontierLab: 'FRONTIER LAB',
  efficientUtility: 'THE EFFICIENT UTILITY',
  openEcosystem: 'THE OPEN ECOSYSTEM',
  trustedEnterprise: 'THE TRUSTED ENTERPRISE',
  alsoRan: 'ALSO-RAN',
};

function _latestTrace(traces: MetricTrace[], metric: string): MetricTrace | undefined {
  return traces.find((trace) => trace.metric === metric);
}

function _deltaClass(delta: number | undefined, inverse = false): string {
  if (delta === undefined || delta === 0) return 'dim';
  const positive = inverse ? delta < 0 : delta > 0;
  return positive ? 'pos' : 'neg';
}

function _deltaText(delta: number | undefined, moneyDelta = false): string {
  if (delta === undefined) return 'n/a';
  return moneyDelta ? signedMoney(delta) : signed(delta);
}

function _historyDelta(history: HistoryPoint[], key: keyof HistoryPoint): number | undefined {
  if (history.length < 2) return undefined;
  const latest = history.at(-1);
  const previous = history.at(-2);
  if (!latest || !previous) return undefined;
  return latest[key] - previous[key];
}

function _describeAction(action: PlayerAction): string {
  switch (action.type) {
    case 'startPretrain':
      return `Pretrain ${action.name} ${num(action.computePerQuarter)}u/qtr`;
    case 'startPosttrain':
      return `Posttrain ${action.modelId} ${num(action.computePerQuarter)}u/qtr`;
    case 'deploy':
      return `Deploy ${action.modelId} ${num(action.allocatedCompute)}u @ ${money(action.price)}`;
    case 'setPrice':
      return `Price ${action.modelId} ${money(action.price)}`;
    case 'setAllocation':
      return `Allocate ${action.modelId} ${num(action.allocatedCompute)}u`;
    case 'deprecate':
      return `Deprecate ${action.modelId}`;
    case 'releaseOpenWeights':
      return `Open weights ${action.modelId}`;
    case 'buyCompute':
      return `Buy ${num(action.units)} compute`;
    case 'setResearchFocus':
      return `Research ${action.nodeId}`;
    case 'setResearchCompute':
      return `Research compute ${num(action.units)}u`;
    case 'distill':
      return `Distill ${action.name} from ${action.sourceModelId}`;
    case 'acceptFunding':
      return 'Accept funding offer';
  }
}

function KpiCard({ kpi, onTrace }: { kpi: KpiConfig; onTrace: (metric: KpiMetric) => void }) {
  const clickable = kpi.traceMetric !== undefined;
  const content = (
    <>
      <span className="kpi-label">{kpi.label}</span>
      <span className={`kpi-value ${kpi.valueClass ?? ''}`}>{kpi.value}</span>
      {kpi.sub && <span className={`kpi-sub ${kpi.subClass ?? 'dim'}`}>{kpi.sub}</span>}
      <span className={`kpi-delta ${_deltaClass(kpi.delta, kpi.label.includes('RANK'))}`}>
        {_deltaText(kpi.delta, kpi.deltaMoney)}
      </span>
    </>
  );

  if (!clickable) return <div className="panel kpi">{content}</div>;

  return (
    <button className="panel kpi kpi-clickable" type="button" onClick={() => onTrace(kpi.traceMetric!)}>
      {content}
    </button>
  );
}

function ActionDock() {
  const state = useGame((store) => store.state);
  const pendingActions = useGame((store) => store.pendingActions);
  const ending = useGame((store) => store.ending);
  const advanceQuarter = useGame((store) => store.advanceQuarter);
  const unqueueAction = useGame((store) => store.unqueueAction);
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="action-dock">
      {expanded && pendingActions.length > 0 && (
        <div className="panel queue-panel">
          <h2 className="panel-title">Queued Actions</h2>
          <ul className="queue-list">
            {pendingActions.map((action, index) => (
              <li className="queue-item" key={`${action.type}-${index}`}>
                <span>{_describeAction(action)}</span>
                <button
                  className="btn queue-remove"
                  type="button"
                  onClick={() => unqueueAction(index)}
                  aria-label={`Remove queued action ${index + 1}`}
                >
          ✕
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="panel action-dock-main">
        <span className="quarter-label">{quarterLabel(state.quarter)}</span>
        {pendingActions.length > 0 && (
          <button className="chip" type="button" onClick={() => setExpanded((value) => !value)}>
            {pendingActions.length} queued
          </button>
        )}
        <button className="btn btn-primary" type="button" disabled={ending !== undefined} onClick={advanceQuarter}>
          Run Quarter ▸
        </button>
      </div>
    </div>
  );
}

function EndingOverlay() {
  const ending = useGame((store) => store.ending);
  const history = useGame((store) => store.history);
  const state = useGame((store) => store.state);
  const newGame = useGame((store) => store.newGame);
  const latest = history.at(-1);

  if (!ending) return null;

  return (
    <div className="ending-backdrop">
      <section className="panel ending-panel" role="dialog" aria-label="Game ending">
        <h1 className={`ending-title ${ending.primary === 'bankrupt' ? 'neg' : ''}`}>{ENDING_TITLES[ending.primary]}</h1>
        <div className="rank-row">
          {ending.achieved.map((id) => (
            <span className="chip" key={id}>
              {ENDING_TITLES[id]}
            </span>
          ))}
        </div>
        <div className="ending-stats">
          <div className="panel">
            <span className="kpi-label">Cash</span>
            <span className="kpi-value">{money(state.company.cash)}</span>
          </div>
          <div className="panel">
            <span className="kpi-label">Valuation</span>
            <span className="kpi-value">{money(state.company.valuation)}</span>
          </div>
          <div className="panel">
            <span className="kpi-label">Benchmark</span>
            <span className="kpi-value">#{latest?.benchmarkRank ?? '-'}</span>
          </div>
          <div className="panel">
            <span className="kpi-label">Price/Perf</span>
            <span className="kpi-value">#{latest?.pricePerfRank ?? '-'}</span>
          </div>
        </div>
        <button className="btn btn-primary ending-actions" type="button" onClick={newGame}>
          New Game
        </button>
      </section>
    </div>
  );
}

function App() {
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');
  const [whyTrace, setWhyTrace] = useState<MetricTrace | undefined>();
  const state = useGame((store) => store.state);
  const history = useGame((store) => store.history);
  const reports = useGame((store) => store.reports);
  const pendingActions = useGame((store) => store.pendingActions);
  const latest = history.at(-1);
  const latestReport = reports.at(-1);
  const compute = committedCompute(state, pendingActions);
  const committed = compute.serving + compute.training + compute.research + compute.queued;
  const commitmentRatio = compute.capacity > 0 ? committed / compute.capacity : 0;
  const netBurn = latest ? latest.burn - latest.revenue : 0;
  const runway = netBurn > 0 ? Math.max(0, Math.floor(state.company.cash / netBurn)) : undefined;
  const ActiveComponent = TABS.find((tab) => tab.id === activeTab)?.Component ?? DashboardTab;

  const traceMap = useMemo(() => {
    const map = new Map<KpiMetric, MetricTrace>();
    for (const metric of ['cash', 'hype', 'trust', 'ecosystem', 'valuation'] as const) {
      const trace = latestReport ? _latestTrace(latestReport.traces, metric) : undefined;
      if (trace) map.set(metric, trace);
    }
    return map;
  }, [latestReport]);

  const kpis: KpiConfig[] = [
    {
      label: 'Cash',
      value: money(state.company.cash),
      delta: _historyDelta(history, 'cash'),
      deltaMoney: true,
      sub: runway === undefined ? 'profitable' : `≈${runway} qtrs`,
      subClass: runway === undefined ? 'dim' : runway <= 2 ? 'neg' : 'dim',
      traceMetric: 'cash',
    },
    {
      label: 'Revenue',
      value: money(latest?.revenue ?? 0),
      delta: _historyDelta(history, 'revenue'),
      deltaMoney: true,
    },
    {
      label: 'Compute',
      value: `${num(committed)} / ${num(compute.capacity)}`,
      delta: undefined,
      sub: `${num(compute.queued)} queued`,
      valueClass: commitmentRatio > 0.9 ? 'warn' : undefined,
    },
    {
      label: 'Hype',
      value: num(state.company.hype),
      delta: _historyDelta(history, 'hype'),
      traceMetric: 'hype',
    },
    {
      label: 'Trust',
      value: num(state.company.trust),
      delta: _historyDelta(history, 'trust'),
      traceMetric: 'trust',
    },
    {
      label: 'Ecosystem',
      value: num(state.company.ecosystem),
      delta: _historyDelta(history, 'ecosystem'),
      traceMetric: 'ecosystem',
    },
    {
      label: 'Valuation',
      value: money(state.company.valuation),
      delta: _historyDelta(history, 'valuation'),
      deltaMoney: true,
      traceMetric: 'valuation',
    },
    {
      label: 'Bench Rank',
      value: `#${latest?.benchmarkRank ?? '-'}`,
      delta: _historyDelta(history, 'benchmarkRank'),
    },
    {
      label: 'Perf Rank',
      value: `#${latest?.pricePerfRank ?? '-'}`,
      delta: _historyDelta(history, 'pricePerfRank'),
    },
  ];

  return (
    <main className="app-shell">
      <section className="top-kpis" aria-label="Company KPIs">
        {kpis.map((kpi) => (
          <KpiCard
            key={kpi.label}
            kpi={kpi}
            onTrace={(metric) => {
              const trace = traceMap.get(metric);
              if (trace) setWhyTrace(trace);
            }}
          />
        ))}
      </section>

      <nav className="tab-bar" aria-label="Game sections">
        {TABS.map((tab) => (
          <button
            className={`tab-button ${tab.id === activeTab ? 'tab-button-active' : ''}`}
            type="button"
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <section className="content-area">
        <ActiveComponent />
      </section>

      {whyTrace && <WhyPopover trace={whyTrace} onClose={() => setWhyTrace(undefined)} />}
      <ReportDrawer />
      <ActionDock />
      <EndingOverlay />
    </main>
  );
}

export default App;

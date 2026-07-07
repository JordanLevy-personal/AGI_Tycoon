import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { EndingId, MetricTrace } from './engine/types';
import { money, num, pct, signed, signedMoney } from './ui/format';
import { type HistoryPoint, useGame } from './ui/store';
import { QuarterCheckin } from './ui/components/QuarterCheckin';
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
  const [savesOpen, setSavesOpen] = useState(false);
  const state = useGame((store) => store.state);
  const lastDay = useGame((store) => store.lastDay);
  const speed = useGame((store) => store.speed);
  const ending = useGame((store) => store.ending);
  const exportTelemetry = useGame((store) => store.exportTelemetry);
  const setSpeed = useGame((store) => store.setSpeed);
  const pause = useGame((store) => store.pause);
  const newGame = useGame((store) => store.newGame);
  const quickSave = useGame((store) => store.quickSave);
  const degradation = lastDay?.degradation ?? 0;
  const visibleDegradation = degradation >= 0.001 ? degradation : 0;
  const healthClass = visibleDegradation > 0.3 ? 'neg' : visibleDegradation > 0 ? 'warn' : 'pos';
  const healthLabel = visibleDegradation > 0 ? `DEGRADED ${pct(visibleDegradation)}` : 'OK';
  const year = 2027 + Math.floor((state.quarter - 1) / 4);
  const calendarQuarter = ((state.quarter - 1) % 4) + 1;
  const onExport = () => {
    const blob = new Blob([exportTelemetry()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `agi-tycoon-run-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };
  const onNewGame = () => {
    if (window.confirm('Start a new run? The current game is wiped unless you saved it to a slot.')) {
      newGame();
    }
  };
  const onOpenSaves = () => {
    pause();
    setSavesOpen(true);
  };

  return (
    <>
      <div className="time-dock">
        <div className="panel time-dock-main">
        <span className="quarter-label">
          Q{calendarQuarter} {year} &middot; D{state.dayOfQuarter}
        </span>
        <span className={`chip service-chip ${healthClass}`}>{healthLabel}</span>
        <button
          className={`btn icon-button ${speed === 0 ? 'btn-primary' : ''}`}
          type="button"
          data-timecontrol="1"
          disabled={ending !== undefined}
          onClick={pause}
          aria-label="Pause"
        >
          ⏸
        </button>
        <button
          className={`btn icon-button ${speed === 1 ? 'btn-primary' : ''}`}
          type="button"
          data-timecontrol="1"
          disabled={ending !== undefined}
          onClick={() => setSpeed(1)}
          aria-label="Play at 1x"
        >
          ▶
        </button>
        <button
          className={`btn ${speed === 2 ? 'btn-primary' : ''}`}
          type="button"
          data-timecontrol="1"
          disabled={ending !== undefined}
          onClick={() => setSpeed(2)}
        >
          2×
        </button>
        <button
          className={`btn ${speed === 4 ? 'btn-primary' : ''}`}
          type="button"
          data-timecontrol="1"
          disabled={ending !== undefined}
          onClick={() => setSpeed(4)}
        >
          4×
        </button>
        <button className="btn btn-dim" type="button" data-timecontrol="1" onClick={onExport}>
          EXPORT RUN
        </button>
        <button className="btn btn-dim" type="button" data-timecontrol="1" onClick={quickSave}>
          SAVE
        </button>
        <button className="btn btn-dim" type="button" data-timecontrol="1" onClick={onOpenSaves}>
          SAVES
        </button>
        <button className="btn btn-danger" type="button" data-timecontrol="1" onClick={onNewGame}>
          NEW GAME
        </button>
        </div>
      </div>
      {savesOpen && <SaveSlotsModal onClose={() => setSavesOpen(false)} />}
    </>
  );
}

function SaveSlotsModal({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const slots = useGame((store) => store.slots);
  const saveSlot = useGame((store) => store.saveSlot);
  const loadSlot = useGame((store) => store.loadSlot);
  const deleteSlot = useGame((store) => store.deleteSlot);
  const quicksaveSlots = slots.filter((slot) => slot.id === 'quicksave');
  const autoSlots = slots.filter((slot) => slot.id.startsWith('auto-'));
  const manualSlots = slots.filter((slot) => slot.id !== 'quicksave' && !slot.id.startsWith('auto-'));
  const onSave = () => {
    saveSlot(name);
    setName('');
  };
  const onLoad = (id: string) => {
    if (window.confirm('Load this slot? Unsaved progress in the current run is lost.')) {
      loadSlot(id);
      onClose();
    }
  };

  return (
    <div className="checkin-backdrop">
      <section className="panel saves-modal" role="dialog" aria-modal="true" aria-label="Save slots">
        <div className="saves-header">
          <h2 className="checkin-title">SAVE SLOTS</h2>
          <button className="notice-dismiss" type="button" onClick={onClose} aria-label="Close save slots">
            ✕
          </button>
        </div>
        <div className="saves-form">
          <input
            className="text-input"
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Slot name"
          />
          <button className="btn btn-primary" type="button" onClick={onSave}>
            SAVE CURRENT RUN
          </button>
        </div>
        <div className="saves-list">
          {slots.length === 0 ? (
            <p className="empty-save-state">No saved runs yet.</p>
          ) : (
            <>
              {quicksaveSlots.map((slot) => (
                <SaveRow key={slot.id} slot={slot} onLoad={onLoad} onDelete={deleteSlot} />
              ))}
              {autoSlots.length > 0 ? (
                <>
                  <div className="save-divider dim">AUTO</div>
                  {autoSlots.map((slot) => (
                    <SaveRow key={slot.id} slot={slot} onLoad={onLoad} onDelete={deleteSlot} />
                  ))}
                </>
              ) : null}
              {manualSlots.length > 0 ? (
                <>
                  {quicksaveSlots.length > 0 || autoSlots.length > 0 ? <div className="save-divider dim">MANUAL</div> : null}
                  {manualSlots.map((slot) => (
                    <SaveRow key={slot.id} slot={slot} onLoad={onLoad} onDelete={deleteSlot} />
                  ))}
                </>
              ) : null}
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function SaveRow({
  slot,
  onLoad,
  onDelete,
}: {
  slot: { id: string; name: string; savedAt: string; quarter: number; cash: number };
  onLoad: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="save-row">
      <div className="save-row-copy">
        <strong>{slot.name}</strong>
        <span className="dim">
          Q{slot.quarter} · {money(slot.cash)} · {new Date(slot.savedAt).toLocaleDateString()}
        </span>
      </div>
      <div className="save-row-actions">
        <button className="btn" type="button" onClick={() => onLoad(slot.id)}>
          LOAD
        </button>
        <button className="btn btn-danger" type="button" onClick={() => onDelete(slot.id)}>
          DELETE
        </button>
      </div>
    </div>
  );
}

function NoticesStrip({ onOpenMarket }: { onOpenMarket: () => void }) {
  const notices = useGame((store) => store.notices);
  const feed = useGame((store) => store.feed);
  const dismissNotice = useGame((store) => store.dismissNotice);
  const clearFeed = useGame((store) => store.clearFeed);
  const latestNotices = notices.slice(-3);
  const latestFeed = feed.slice(-3);
  const firstVisibleIndex = notices.length - latestNotices.length;

  if (latestNotices.length === 0 && latestFeed.length === 0) return null;

  return (
    <section className="notice-strip" aria-label="WIRE: OPS">
      {latestNotices.map((notice, index) => {
        const noticeIndex = firstVisibleIndex + index;
        return (
          <div className="chip notice-row warn" key={`${noticeIndex}-${notice}`}>
            <span className="notice-copy">{notice}</span>
            <button
              className="notice-dismiss"
              type="button"
              onClick={() => dismissNotice(noticeIndex)}
              aria-label={`Dismiss notice ${noticeIndex + 1}`}
            >
              ✕
            </button>
          </div>
        );
      })}
      {latestFeed.length > 0 && (
        <div className="feed-group">
          <div className="feed-rows">
            {latestFeed.map((item) =>
              item.kind === 'rivalRelease' ? (
                <button
                  className="chip notice-row feed-row"
                  type="button"
                  key={`${item.day}-${item.kind}-${item.message}`}
                  onClick={onOpenMarket}
                  title="See how it stacks up"
                >
                  <span className="notice-copy">
                    D{item.day} · {item.message} → MARKET
                  </span>
                </button>
              ) : (
                <div className="chip notice-row feed-row" key={`${item.day}-${item.kind}-${item.message}`}>
                  <span className="notice-copy">
                    D{item.day} · {item.message}
                  </span>
                </div>
              ),
            )}
          </div>
          <button className="notice-dismiss feed-dismiss" type="button" onClick={clearFeed} aria-label="Clear feed">
            ✕
          </button>
        </div>
      )}
    </section>
  );
}

function AttentionBanner({ onOpenModels }: { onOpenModels: () => void }) {
  const attention = useGame((store) => store.attention);
  const clearAttention = useGame((store) => store.clearAttention);

  if (!attention) return null;

  return (
    <section className="attention-banner" aria-label="Model ready">
      <span className="attention-copy">{attention.message}</span>
      <div className="attention-actions">
        <button className="btn btn-cyan" type="button" onClick={onOpenModels}>
          OPEN MODELS ▸
        </button>
        <button className="notice-dismiss attention-dismiss" type="button" onClick={clearAttention} aria-label="Dismiss model ready">
          ✕
        </button>
      </div>
    </section>
  );
}

function EndingOverlay() {
  const ending = useGame((store) => store.ending);
  const history = useGame((store) => store.history);
  const state = useGame((store) => store.state);
  const newGame = useGame((store) => store.newGame);
  const exportTelemetry = useGame((store) => store.exportTelemetry);
  const latest = history.at(-1);
  const onExport = () => {
    const blob = new Blob([exportTelemetry()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `agi-tycoon-run-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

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
        <div className="ending-actions" style={{ display: 'flex', gap: 8 }}>
          <button className="btn" type="button" onClick={onExport}>
            EXPORT RUN
          </button>
          <button className="btn btn-primary" type="button" onClick={newGame}>
            New Game
          </button>
        </div>
      </section>
    </div>
  );
}

function App() {
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');
  const [whyTrace, setWhyTrace] = useState<MetricTrace | undefined>();
  const appRootRef = useRef<HTMLElement | null>(null);
  const state = useGame((store) => store.state);
  const history = useGame((store) => store.history);
  const reports = useGame((store) => store.reports);
  const lastDay = useGame((store) => store.lastDay);
  const pause = useGame((store) => store.pause);
  const latest = history.at(-1);
  const latestReport = reports.at(-1);
  const netBurn = latest ? latest.burn - latest.revenue : 0;
  const runway = netBurn > 0 ? Math.max(0, Math.floor(state.company.cash / netBurn)) : undefined;
  const ActiveComponent = TABS.find((tab) => tab.id === activeTab)?.Component ?? DashboardTab;
  const reservedGpus =
    lastDay?.reservedGpus ?? state.trainingRuns.reduce((total, run) => total + Math.max(0, run.reservedGpus), 0);
  const rentedGpus = state.company.rentedGpus;
  const totalGpus = state.company.gpus + rentedGpus;
  const servingGpus = Math.round(lastDay?.gpusServing ?? 0);
  const trainingGpus = Math.round(reservedGpus);
  const idleGpus = lastDay
    ? Math.max(0, Math.round((lastDay.freeGpus ?? totalGpus) - (lastDay.gpusServing ?? 0)))
    : totalGpus;
  const degradation = lastDay?.degradation ?? 0;
  const gpuSub =
    rentedGpus > 0
      ? `${num(servingGpus)} serving · ${num(trainingGpus)} training · ${num(rentedGpus)} rented`
      : `${num(servingGpus)} serving · ${num(trainingGpus)} training`;

  useEffect(() => {
    const root = appRootRef.current;
    if (!root) return;

    // Auto-pause contract for tab controls: any input/select/textarea or non-timecontrol button inside the app shell pauses live ticks before the control handles its own event.
    const shouldPause = (target: EventTarget | null): boolean => {
      if (!(target instanceof Element)) return false;
      const control = target.closest('input, select, textarea, button');
      if (!(control instanceof HTMLElement) || !root.contains(control)) return false;
      // Navigation is not a decision: switching tabs never pauses the game.
      if (control.closest('nav')) return false;
      return control.dataset.timecontrol !== '1';
    };
    const onPointerDown = (event: PointerEvent) => {
      if (shouldPause(event.target)) pause();
    };
    const onFocusIn = (event: FocusEvent) => {
      if (shouldPause(event.target)) pause();
    };

    root.addEventListener('pointerdown', onPointerDown, { capture: true });
    root.addEventListener('focusin', onFocusIn, { capture: true });
    return () => {
      root.removeEventListener('pointerdown', onPointerDown, { capture: true });
      root.removeEventListener('focusin', onFocusIn, { capture: true });
    };
  }, [pause]);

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
      label: 'TODAY',
      value: signedMoney(lastDay?.netToday ?? 0),
      delta: undefined,
      valueClass: `num ${(lastDay?.netToday ?? 0) >= 0 ? 'pos' : 'neg'}`,
    },
    {
      label: 'GPUs',
      value: `${num(idleGpus)} idle / ${num(totalGpus)} GPUs`,
      delta: undefined,
      sub: degradation > 0 ? `${pct(degradation)} degraded · ${gpuSub}` : gpuSub,
      subClass: degradation > 0.3 ? 'neg' : degradation > 0 ? 'warn' : 'dim',
      valueClass: degradation > 0.3 ? 'neg' : degradation > 0 ? 'warn' : undefined,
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
      sub: lastDay
        ? `sentiment ${Math.round(lastDay.sentiment)} · momentum ${lastDay.momentum >= 0 ? '+' : ''}${lastDay.momentum.toFixed(2)}`
        : 'n/a',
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
    <main className="app-shell" ref={appRootRef}>
      <section className="top-kpis" aria-label="Company KPIs">
        <ActionDock />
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

      <AttentionBanner
        onOpenModels={() => {
          setActiveTab('models');
          useGame.getState().clearAttention();
        }}
      />

      <NoticesStrip onOpenMarket={() => setActiveTab('market')} />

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
      <QuarterCheckin />
      <EndingOverlay />
    </main>
  );
}

export default App;

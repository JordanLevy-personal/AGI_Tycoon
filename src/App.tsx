import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type RefObject,
} from 'react';
import type { MetricTrace } from './engine/types';
import { money, num, pct, signed, signedMoney } from './ui/format';
import { buildEndingPresentation } from './ui/endingPresentation';
import { type HistoryPoint, useGame, useToday } from './ui/store';
import { buildUptime } from './ui/uptime';
import { QuarterCheckin } from './ui/components/QuarterCheckin';
import { CommandBrief, CurrentNextMove } from './ui/components/CommandBrief';
import { LabLink, LabProfileDrawer } from './ui/components/LabProfile';
import { resolveFeedLab } from './ui/labEvents';
import { WhyPopover } from './ui/components/WhyPopover';
import { spacebarIntent } from './ui/keyboardShortcuts';
import type { GuidanceTab, NavigationTarget } from './engine/guidance/types';
import { DashboardTab } from './ui/tabs/DashboardTab';
import { ModelsTab } from './ui/tabs/ModelsTab';
import { UsersDataTab } from './ui/tabs/UsersDataTab';
import { ResearchTab } from './ui/tabs/ResearchTab';
import { ComputeTab } from './ui/tabs/ComputeTab';
import { EventsTab } from './ui/tabs/EventsTab';
import { MarketTab } from './ui/tabs/MarketTab';
import { FinanceTab } from './ui/tabs/FinanceTab';
import {
  DIFFICULTY_PRESETS,
  type DifficultyId,
} from './engine/core/rules';

/** These destinations are UI-only. The guidance engine does not navigate to
 * them, so they stay out of the engine's `GuidanceTab` union. */
type TabId = GuidanceTab | 'brief' | 'events' | 'users-data';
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
  { id: 'brief', label: 'Command Brief', Component: CommandBrief },
  { id: 'models', label: 'Models & API', Component: ModelsTab },
  { id: 'users-data', label: 'Users & Data', Component: UsersDataTab },
  { id: 'research', label: 'Research', Component: ResearchTab },
  { id: 'compute', label: 'Compute', Component: ComputeTab },
  { id: 'market', label: 'Market', Component: MarketTab },
  { id: 'events', label: 'Events', Component: EventsTab },
  { id: 'finance', label: 'Finance', Component: FinanceTab },
];

function useModalFocusTrap({
  open,
  dialogRef,
  initialFocus,
  onClose,
  restoreFocusRef,
}: {
  open: boolean;
  dialogRef: RefObject<HTMLElement | null>;
  initialFocus: () => void;
  onClose: () => void;
  restoreFocusRef?: RefObject<HTMLElement | null>;
}) {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const initialFocusEvent = useEffectEvent(initialFocus);
  const onCloseEvent = useEffectEvent(onClose);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const explicitRestoreTarget = restoreFocusRef?.current;
    const focusFrame = window.requestAnimationFrame(initialFocusEvent);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseEvent();
        return;
      }
      if (event.key !== 'Tab') return;
      const controls = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled])',
      );
      if (!controls || controls.length === 0) return;
      const first = controls[0]!;
      const last = controls[controls.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener('keydown', onKeyDown);
      const restoreTarget =
        explicitRestoreTarget ?? previousFocusRef.current;
      if (restoreTarget === previousFocusRef.current) {
        previousFocusRef.current?.focus();
      } else {
        restoreTarget?.focus();
      }
      previousFocusRef.current = null;
    };
  }, [dialogRef, open, restoreFocusRef]);
}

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

function ActionDock({
  onRequestNewGame,
}: {
  onRequestNewGame: () => void;
}) {
  const [savesOpen, setSavesOpen] = useState(false);
  const savesTriggerRef = useRef<HTMLButtonElement | null>(null);
  const state = useGame((store) => store.state);
  const lastDay = useGame((store) => store.lastDay);
  const speed = useGame((store) => store.speed);
  const ending = useGame((store) => store.ending);
  const exportTelemetry = useGame((store) => store.exportTelemetry);
  const setSpeed = useGame((store) => store.setSpeed);
  const pause = useGame((store) => store.pause);
  const resume = useGame((store) => store.resume);
  const quickSave = useGame((store) => store.quickSave);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"]')) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const intent = spacebarIntent({
        key: event.key,
        targetTag: target?.tagName ?? null,
        isContentEditable: target?.isContentEditable ?? false,
        hasEnded: ending !== undefined,
        speed,
      });
      if (!intent) return;
      event.preventDefault();
      if (intent === 'resume') resume();
      else pause();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [speed, ending, pause, resume]);
  const degradation = lastDay?.degradation ?? 0;
  const visibleDegradation = degradation >= 0.001 ? degradation : 0;
  const healthClass = visibleDegradation > 0.3 ? 'neg' : visibleDegradation > 0 ? 'warn' : 'pos';
  const healthLabel = visibleDegradation > 0 ? `DEGRADED ${pct(visibleDegradation)}` : 'OK';
  const year = 2027 + Math.floor((state.quarter - 1) / 4);
  const calendarQuarter = ((state.quarter - 1) % 4) + 1;
  const onExport = async () => {
    try {
      const blob = new Blob([await exportTelemetry()], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `agi-tycoon-run-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      window.alert(
        error instanceof Error
          ? error.message
          : 'Complete telemetry export is unavailable.',
      );
    }
  };
  const onOpenSaves = () => {
    pause();
    setSavesOpen(true);
  };
  const onOpenNewGame = () => {
    pause();
    onRequestNewGame();
  };

  return (
    <>
      <header className="time-dock" aria-label="Simulation playhead">
        <div className="panel time-dock-main">
          <div className="playhead-status">
            <span className="quarter-label">
              Q{calendarQuarter} {year} &middot; D{state.dayOfQuarter}
            </span>
            <span className={`chip service-chip ${healthClass}`}>{healthLabel}</span>
            <span
              className="chip difficulty-chip"
              title={DIFFICULTY_PRESETS[state.difficultyId].description}
            >
              {DIFFICULTY_PRESETS[state.difficultyId].label.toUpperCase()}
            </span>
            {state.eventsEnabled ? (
              <span
                className="chip warn"
                title="Quarterly event cards are enabled for this experimental run."
              >
                EXPERIMENTAL EVENTS
              </span>
            ) : null}
          </div>
          <div className="playhead-speed" role="group" aria-label="Simulation speed">
            <button
              className={`btn icon-button ${speed === 0 ? 'btn-primary' : ''}`}
              type="button"
              data-timecontrol="1"
              disabled={ending !== undefined}
              onClick={pause}
              aria-label="Pause"
              aria-pressed={speed === 0}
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
              aria-pressed={speed === 1}
            >
              ▶
            </button>
            <button
              className={`btn ${speed === 2 ? 'btn-primary' : ''}`}
              type="button"
              data-timecontrol="1"
              disabled={ending !== undefined}
              onClick={() => setSpeed(2)}
              aria-pressed={speed === 2}
            >
              2×
            </button>
            <button
              className={`btn ${speed === 4 ? 'btn-primary' : ''}`}
              type="button"
              data-timecontrol="1"
              disabled={ending !== undefined}
              onClick={() => setSpeed(4)}
              aria-pressed={speed === 4}
            >
              4×
            </button>
          </div>
          <div className="playhead-run-actions" role="group" aria-label="Run controls">
            <button className="btn btn-dim" type="button" data-timecontrol="1" onClick={onExport}>
              EXPORT RUN
            </button>
            <button className="btn btn-dim" type="button" data-timecontrol="1" onClick={quickSave}>
              SAVE
            </button>
            <button
              ref={savesTriggerRef}
              className="btn btn-dim"
              type="button"
              data-timecontrol="1"
              onClick={onOpenSaves}
            >
              SAVES
            </button>
            <button
              className="btn btn-danger"
              type="button"
              data-timecontrol="1"
              onClick={onOpenNewGame}
            >
              NEW GAME
            </button>
          </div>
        </div>
      </header>
      {savesOpen ? (
        <SaveSlotsModal
          onClose={() => setSavesOpen(false)}
          restoreFocusRef={savesTriggerRef}
        />
      ) : null}
    </>
  );
}

function SaveSlotsModal({
  onClose,
  restoreFocusRef,
}: {
  onClose: () => void;
  restoreFocusRef: RefObject<HTMLElement | null>;
}) {
  const [name, setName] = useState('');
  const dialogRef = useRef<HTMLElement | null>(null);
  const saveNameInputRef = useRef<HTMLInputElement | null>(null);
  const slots = useGame((store) => store.slots);
  const saveSlot = useGame((store) => store.saveSlot);
  const loadSlot = useGame((store) => store.loadSlot);
  const deleteSlot = useGame((store) => store.deleteSlot);
  const quicksaveSlots = slots.filter((slot) => slot.id === 'quicksave');
  const autoSlots = slots.filter((slot) => slot.id.startsWith('auto-'));
  const manualSlots = slots.filter((slot) => slot.id !== 'quicksave' && !slot.id.startsWith('auto-'));
  useModalFocusTrap({
    open: true,
    dialogRef,
    initialFocus: () => saveNameInputRef.current?.focus(),
    onClose,
    restoreFocusRef,
  });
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
      <section
        ref={dialogRef}
        className="panel saves-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Save slots"
      >
        <div className="saves-header">
          <h2 className="checkin-title">SAVE SLOTS</h2>
          <button className="notice-dismiss" type="button" onClick={onClose} aria-label="Close save slots">
            ✕
          </button>
        </div>
        <div className="saves-form">
          <input
            ref={saveNameInputRef}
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
  const state = useGame((store) => store.state);
  const notices = useGame((store) => store.notices);
  const lastReceipt = useGame((store) => store.lastReceipt);
  const feed = useGame((store) => store.feed);
  const dismissNotice = useGame((store) => store.dismissNotice);
  const dismissReceipt = useGame((store) => store.dismissReceipt);
  const clearFeed = useGame((store) => store.clearFeed);
  const latestNotices = notices.slice(-3);
  const latestFeed = feed.slice(-3);
  const firstVisibleIndex = notices.length - latestNotices.length;

  if (!lastReceipt && latestNotices.length === 0 && latestFeed.length === 0) return null;

  return (
    <section className="notice-strip" aria-label="WIRE: OPS">
      {lastReceipt ? (
        <div className="chip notice-row receipt-row pos" role="status">
          <span className="notice-copy">
            ✓ <strong>{lastReceipt.title}</strong> — {lastReceipt.detail}
          </span>
          <button
            className="notice-dismiss receipt-dismiss"
            type="button"
            onClick={dismissReceipt}
            aria-label="Dismiss action receipt"
          >
            ✕
          </button>
        </div>
      ) : null}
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
            {latestFeed.map((item) => {
              const actorId = resolveFeedLab(state, item);
              return (
                <div className="chip notice-row feed-row" key={`${item.day}-${item.kind}-${item.message}`}>
                  <span className="notice-copy">
                    D{item.day} ·{' '}
                    {actorId ? (
                      <LabLink actorId={actorId} label={item.message} />
                    ) : (
                      item.message
                    )}
                  </span>
                  {item.kind === 'rivalRelease' ? (
                    <button
                      className="notice-dismiss"
                      type="button"
                      data-timecontrol="1"
                      onClick={onOpenMarket}
                      title="See how it stacks up"
                      aria-label="Open the market board"
                    >
                      ▸
                    </button>
                  ) : null}
                </div>
              );
            })}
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

function EndingOverlay({
  onRequestNewGame,
}: {
  onRequestNewGame: () => void;
}) {
  const ending = useGame((store) => store.ending);
  const history = useGame((store) => store.history);
  const state = useGame((store) => store.state);
  const lastDay = useGame((store) => store.lastDay);
  const exportTelemetry = useGame((store) => store.exportTelemetry);
  const latest = history.at(-1);
  const onExport = async () => {
    try {
      const blob = new Blob([await exportTelemetry()], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `agi-tycoon-run-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      window.alert(
        error instanceof Error
          ? error.message
          : 'Complete telemetry export is unavailable.',
      );
    }
  };

  if (!ending) return null;
  const presentation = buildEndingPresentation({
    ending,
    quarter: latest?.quarter ?? Math.max(1, state.quarter - 1),
    marketShare: lastDay?.marketShare ?? 0,
    trust: state.company.trust,
    ecosystem: state.company.ecosystem,
    trailingNet: state.lastClosedFinance?.realizedNet,
  });

  return (
    <div className="ending-backdrop">
      <section
        className={`panel ending-panel ending-${presentation.tone}`}
        role="dialog"
        aria-label="Game ending"
        aria-modal="true"
      >
        <span className="ending-eyebrow">{presentation.eyebrow}</span>
        <h1
          className={`ending-title ${presentation.tone === 'failure' ? 'neg' : ''}`}
        >
          {presentation.title}
        </h1>
        <p className="ending-summary">{presentation.summary}</p>
        <div className="ending-crowns" aria-label={presentation.crownHeading}>
          <span className="panel-title">{presentation.crownHeading}</span>
          {presentation.crownLabels.length > 0 && (
            <div className="rank-row">
              {presentation.crownLabels.map((label) => (
                <span className="chip" key={label}>
                  {label}
                </span>
              ))}
            </div>
          )}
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
            <span className="kpi-label">Market Share</span>
            <span className="kpi-value">
              {((lastDay?.marketShare ?? 0) * 100).toFixed(1)}%
            </span>
          </div>
          <div className="panel">
            <span className="kpi-label">Benchmark</span>
            <span className="kpi-value">#{latest?.benchmarkRank ?? '-'}</span>
          </div>
          <div className="panel">
            <span className="kpi-label">Price/Perf</span>
            <span className="kpi-value">#{latest?.pricePerfRank ?? '-'}</span>
          </div>
          <div className="panel">
            <span className="kpi-label">Trust</span>
            <span className="kpi-value">{num(state.company.trust)}</span>
          </div>
          <div className="panel">
            <span className="kpi-label">Ecosystem</span>
            <span className="kpi-value">{num(state.company.ecosystem)}</span>
          </div>
        </div>
        <div className="ending-actions" style={{ display: 'flex', gap: 8 }}>
          <button className="btn" type="button" onClick={onExport}>
            EXPORT RUN
          </button>
          <button
            className="btn btn-primary"
            type="button"
            onClick={onRequestNewGame}
          >
            New Game
          </button>
        </div>
      </section>
    </div>
  );
}

function NewGameDialog({
  open,
  onClose,
  onStarted,
}: {
  open: boolean;
  onClose: () => void;
  onStarted: () => void;
}) {
  const [experimentalEvents, setExperimentalEvents] = useState(false);
  const [labName, setLabName] = useState('');
  const [difficultyId, setDifficultyId] =
    useState<DifficultyId>('challenger');
  const dialogRef = useRef<HTMLElement | null>(null);
  const labNameInputRef = useRef<HTMLInputElement | null>(null);
  const newGame = useGame((store) => store.newGame);

  useEffect(() => {
    if (!open) return;
    setExperimentalEvents(false);
    setLabName('');
    setDifficultyId('challenger');
  }, [open]);
  useModalFocusTrap({
    open,
    dialogRef,
    initialFocus: () => labNameInputRef.current?.focus(),
    onClose,
  });

  if (!open) return null;

  return (
    <div className="new-game-backdrop">
      <section
        ref={dialogRef}
        className="panel new-game-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-game-title"
      >
        <span className="panel-title">NEW RUN</span>
        <h2 id="new-game-title">Choose the simulation mode</h2>
        <p>
          The core simulation emphasizes decisions, competitors, and operating
          consequences. Advisory focuses can be switched at any time.
        </p>
        <label>
          <div className="dim">Lab name</div>
          <input
            ref={labNameInputRef}
            type="text"
            value={labName}
            maxLength={24}
            placeholder="You"
            onChange={(event) => setLabName(event.target.value)}
          />
        </label>
        <fieldset className="new-game-difficulty-options">
          <legend>Difficulty</legend>
          {Object.values(DIFFICULTY_PRESETS).map((preset) => (
            <label
              className="new-game-difficulty-option"
              key={preset.id}
            >
              <input
                type="radio"
                name="difficulty"
                value={preset.id}
                checked={difficultyId === preset.id}
                onChange={() => setDifficultyId(preset.id)}
              />
              <span>
                <strong>{preset.label}</strong>
                <small>{preset.description}</small>
                <small className="dim">{preset.summary}</small>
              </span>
            </label>
          ))}
        </fieldset>
        <label className="new-game-mode-option">
          <input
            type="checkbox"
            checked={experimentalEvents}
            onChange={(event) =>
              setExperimentalEvents(event.target.checked)
            }
          />
          <span>
            <strong>Experimental quarterly events</strong>
            <small>
              Opt in to deterministic event cards that can swing cash and
              trust. This setting is locked for the run while events are being
              redesigned.
            </small>
          </span>
        </label>
        <div className="new-game-actions">
          <button className="btn" type="button" onClick={onClose}>
            CANCEL
          </button>
          <button
            className="btn btn-primary"
            type="button"
            onClick={() => {
              newGame({ experimentalEvents, labName, difficultyId });
              onStarted();
            }}
          >
            START {experimentalEvents ? 'EXPERIMENTAL' : 'CORE'} RUN
          </button>
        </div>
      </section>
    </div>
  );
}

function App() {
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');
  const [whyTrace, setWhyTrace] = useState<MetricTrace | undefined>();
  const [newGameOpen, setNewGameOpen] = useState(false);
  const appRootRef = useRef<HTMLElement | null>(null);
  const state = useGame((store) => store.state);
  const history = useGame((store) => store.history);
  const reports = useGame((store) => store.reports);
  // The KPI strip reads the same day the dashboard does, projection included,
  // so the header and the panel below it never describe different days.
  const { day: lastDay, projected } = useToday();
  const dailySeries = useGame((store) => store.dailySeries);
  const pause = useGame((store) => store.pause);
  const latest = history.at(-1);
  // Trust is whether the market likes you; uptime is whether you served it.
  const uptime = useMemo(() => buildUptime(dailySeries).player, [dailySeries]);
  const latestReport = reports.at(-1);
  const netBurn = latest ? latest.burn - latest.revenue : 0;
  const runway = netBurn > 0 ? Math.max(0, Math.floor(state.company.cash / netBurn)) : undefined;
  const ActiveComponent = TABS.find((tab) => tab.id === activeTab)?.Component ?? DashboardTab;
  const navigateTo = (target: NavigationTarget) => {
    setActiveTab(target.tab);
    window.setTimeout(() => {
      const escapeSelector = (value: string) => value.replace(/["\\]/g, '\\$&');
      const control = target.control
        ? document.querySelector(
            `[data-guidance-control="${escapeSelector(target.control)}"]`,
          )
        : null;
      const section = target.section
        ? document.querySelector(
            `[data-guidance-section="${escapeSelector(target.section)}"]`,
          )
        : null;
      const destination = control ?? section ?? document.querySelector('.content-area');
      if (destination instanceof HTMLElement) {
        destination.scrollIntoView({ behavior: 'smooth', block: 'center' });
        destination.focus({ preventScroll: true });
      }
    }, 0);
  };
  const completeNewGame = () => {
    setActiveTab('dashboard');
    setNewGameOpen(false);
  };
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
      sub: `${projected ? 'projected · ' : ''}${degradation > 0 ? `${pct(degradation)} degraded · ` : ''}${gpuSub}`,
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
        ? `${projected ? 'projected · ' : ''}uptime ${uptime === undefined ? '--' : pct(uptime)} · sentiment ${Math.round(lastDay.sentiment)} · momentum ${lastDay.momentum >= 0 ? '+' : ''}${lastDay.momentum.toFixed(2)}`
        : 'n/a',
      subClass: uptime !== undefined && uptime < 0.9 ? 'neg' : uptime !== undefined && uptime < 0.99 ? 'warn' : 'dim',
      traceMetric: 'trust',
    },
    {
      label: 'Ecosystem',
      value: num(state.company.ecosystem),
      delta: _historyDelta(history, 'ecosystem'),
      traceMetric: 'ecosystem',
    },
    {
      // Live mark since the drill-down pass: the last close is a fact about
      // ninety days ago, and a number that moves four times a game teaches
      // nothing about the decision that moved it.
      label: 'Valuation',
      value: money(lastDay?.valuation ?? state.company.valuation),
      delta: _historyDelta(history, 'valuation'),
      deltaMoney: true,
      sub: lastDay
        ? `${projected ? 'projected · ' : ''}close ${money(state.company.valuation)}`
        : 'awaiting tick',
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
      <ActionDock onRequestNewGame={() => setNewGameOpen(true)} />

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

      <CurrentNextMove onNavigate={navigateTo} />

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
            aria-current={tab.id === activeTab ? 'page' : undefined}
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
      <LabProfileDrawer />
      <QuarterCheckin onNavigate={navigateTo} />
      <EndingOverlay onRequestNewGame={() => setNewGameOpen(true)} />
      <NewGameDialog
        open={newGameOpen}
        onClose={() => setNewGameOpen(false)}
        onStarted={completeNewGame}
      />
    </main>
  );
}

export default App;

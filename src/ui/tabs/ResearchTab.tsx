import { useState } from 'react';
import { RESEARCH_DOLLARS_PER_POINT } from '../../engine/constants';
import { DATA_SOURCES } from '../../engine/data/dataSources';
import { TECH_TREE, isTechNodeEnabled } from '../../engine/data/techTree';
import { DISTILL_DISABLED_NOTE } from '../distillPanel';
import type { EconomyMultipliers, Segment, TechEffect, TechNode } from '../../engine/types';
import { money, num } from '../format';
import { useGame } from '../store';

const COLORS = {
  green: '#3ddc84',
  amber: '#ffb454',
  cyan: '#5ccfe6',
  grid: '#1d2635',
  dim: '#6b7a90',
};

const SEGMENT_COLORS: Record<Segment, string> = {
  developers: '#5ccfe6',
  enterprise: '#ffb454',
  massMarket: '#d975d0',
};

const SEGMENT_KEYS = Object.keys(SEGMENT_COLORS) as Segment[];

export function ResearchTab() {
  const { state, act } = useGame();
  const [budget, setBudget] = useState(String(state.research.budgetPerQuarter));
  const parsedBudget = Number(budget);
  const pointsPerQuarter = Math.max(0, state.research.budgetPerQuarter) / RESEARCH_DOLLARS_PER_POINT;
  const previewPoints = Number.isFinite(parsedBudget) ? Math.max(0, parsedBudget) / RESEARCH_DOLLARS_PER_POINT : 0;
  const idleWithBudget =
    state.research.budgetPerQuarter > 0 && !state.research.focusNodeId && state.research.queue.length === 0;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="panel" data-guidance-section="research-budget" tabIndex={-1}>
        <div className="panel-title">R&amp;D BUDGET</div>
        {idleWithBudget ? (
          <div className="warn" style={{ marginBottom: 8 }}>
            R&amp;D BUDGET PARKED — {money(state.research.budgetPerQuarter)}/qtr allocated, nothing focused. Money is NOT being spent.
          </div>
        ) : null}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
          <label>
            <div className="dim">$/quarter</div>
            <input value={budget} onChange={(event) => setBudget(event.target.value)} type="number" min="0" />
          </label>
          <button
            className="btn-primary"
            disabled={!Number.isFinite(parsedBudget) || parsedBudget < 0}
            onClick={() => act({ type: 'setResearchBudget', dollarsPerQuarter: Math.max(0, parsedBudget) })}
          >
            Set budget
          </button>
          <span className="num">≈ {num(previewPoints)} points/quarter</span>
          <span className="num dim">cash cost {Number.isFinite(parsedBudget) ? money(Math.max(0, parsedBudget)) : '--'}/qtr</span>
        </div>
      </section>

      <ResearchQueuePanel />

      <section className="panel" data-guidance-section="tech-tree" tabIndex={-1}>
        <div className="panel-title">TECH TREE</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
          {TECH_TREE.map((node) => (
            <TechCard key={node.id} node={node} pointsPerQuarter={pointsPerQuarter} />
          ))}
        </div>
      </section>

      <DataSourcesPanel />
    </div>
  );
}

function DataSourcesPanel() {
  const { state, act } = useGame();
  const ownedSources = new Set(state.dataSources);
  const quarterlyFees = DATA_SOURCES.reduce(
    (total, source) => (ownedSources.has(source.id) ? total + source.feePerQuarter : total),
    0,
  );

  return (
    <section
      className="panel"
      data-guidance-section="data-sources"
      tabIndex={-1}
    >
      <div className="panel-title">
        DATA SOURCES
        <span className="num">data quality ×{state.research.multipliers.dataQuality.toFixed(2)}</span>
        {quarterlyFees > 0 ? <span className="num">licenses {money(quarterlyFees)}/qtr</span> : null}
      </div>
      <div style={{ display: 'grid', gap: 10 }}>
        {DATA_SOURCES.map((source) => {
          const owned = ownedSources.has(source.id);
          const canAfford = state.company.cash >= source.cost;

          return (
            <div
              key={source.id}
              style={{ border: `1px solid ${owned ? COLORS.green : COLORS.grid}`, borderRadius: 8, padding: 12, background: '#101623', display: 'grid', gap: 8 }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'start' }}>
                <div>
                  <strong>{source.name}</strong>
                  <p className="dim" style={{ margin: '4px 0 0', fontSize: 12 }}>
                    {source.description}
                  </p>
                </div>
                <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  <span className="chip pos">+{Math.round((source.dataQualityFactor - 1) * 100)}% data quality</span>
                  {source.trustOnAcquire ? (
                    <span className="chip pos">
                      +{source.trustOnAcquire} trust now
                    </span>
                  ) : null}
                  {SEGMENT_KEYS.flatMap((segment) => {
                    const factor = source.segmentBias?.[segment];
                    return factor === undefined || Math.abs(factor - 1) < 0.001
                      ? []
                      : [
                          <span
                            className="chip"
                            key={segment}
                            style={{ color: SEGMENT_COLORS[segment], borderColor: SEGMENT_COLORS[segment] }}
                          >
                            {segment} +{Math.round((factor - 1) * 100)}%
                          </span>,
                        ];
                  })}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <span>
                  <span className="num">{money(source.cost)}</span>{' '}
                  {source.feePerQuarter > 0 ? (
                    <span className="num dim">+ {money(source.feePerQuarter)}/qtr</span>
                  ) : (
                    <span className="dim">owned outright</span>
                  )}
                </span>
                {owned ? (
                  <span className="chip pos">OWNED</span>
                ) : (
                  <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    {!canAfford ? <span className="dim">insufficient cash</span> : null}
                    <button
                      className="btn-primary"
                      data-guidance-control={source.id}
                      type="button"
                      disabled={!canAfford}
                      onClick={() => act({ type: 'acquireDataSource', sourceId: source.id })}
                    >
                      ACQUIRE
                    </button>
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="dim" style={{ marginTop: 10 }}>
        Data quality and segment fit affect future pretrains; immediate
        provenance trust is called out separately.
      </div>
    </section>
  );
}

function ResearchQueuePanel() {
  const { state, act } = useGame();
  const nodeById = new Map(TECH_TREE.map((node) => [node.id, node]));

  return (
    <section className="panel">
      <div className="panel-title">QUEUE</div>
      {state.research.queue.length === 0 ? (
        <div className="dim">Queue empty — research stops after the current node.</div>
      ) : (
        <div style={{ display: 'grid', gap: 8 }}>
          {state.research.queue.map((nodeId, index) => {
            const node = nodeById.get(nodeId);
            return (
              <div key={`${nodeId}-${index}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
                <span>
                  <span className="num dim">{index + 1}.</span> {node?.name ?? nodeId}
                </span>
                <button
                  className="btn"
                  type="button"
                  onClick={() =>
                    act({
                      type: 'setResearchQueue',
                      nodeIds: state.research.queue.filter((_, itemIndex) => itemIndex !== index),
                    })
                  }
                >
                  ✕
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function TechCard({ node, pointsPerQuarter }: { node: TechNode; pointsPerQuarter: number }) {
  const { state, act } = useGame();
  const unlocked = state.research.unlocked.includes(node.id);
  const focused = state.research.focusNodeId === node.id;
  // A node whose only effect unlocks a parked mechanic stays on the board — the
  // shape of the tree is information — but it cannot be bought, so it offers no
  // buttons and says why. See constants.ts DISTILLATION_ENABLED.
  const parked = !isTechNodeEnabled(node.id);
  const available =
    !parked && node.requires.every((id) => state.research.unlocked.includes(id));
  const queued = state.research.queue.includes(node.id);
  const progress = state.research.progress[node.id] ?? 0;
  const remaining = Math.max(0, node.cost - progress);
  const eta = pointsPerQuarter > 0 ? Math.ceil(remaining / pointsPerQuarter) : Infinity;
  const status = parked
    ? 'REWORKING'
    : unlocked ? 'UNLOCKED' : focused ? 'FOCUS' : queued ? 'QUEUED' : available ? 'AVAILABLE' : 'LOCKED';
  const statusClass = parked ? 'dim' : unlocked ? 'pos' : focused ? 'pos' : queued ? 'warn' : available ? 'warn' : 'dim';
  const borderColor = unlocked && !parked ? COLORS.green : focused && !parked ? COLORS.cyan : available ? COLORS.amber : COLORS.grid;
  const queueNext = queued ? state.research.queue : [...state.research.queue, node.id];

  if (parked) {
    return (
      <div style={{ border: `1px solid ${COLORS.grid}`, borderRadius: 8, padding: 12, background: '#101623', display: 'grid', gap: 8, opacity: 0.6 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <strong>{node.name}</strong>
          <span className="chip dim">{status}</span>
        </div>
        <p className="dim" style={{ margin: 0 }}>{node.description}</p>
        <div className="dim">{DISTILL_DISABLED_NOTE}</div>
      </div>
    );
  }

  return (
    <div style={{ border: `1px solid ${borderColor}`, borderRadius: 8, padding: 12, background: '#101623', display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <strong>{node.name}</strong>
        <span className={`chip ${statusClass}`}>{status}</span>
      </div>
      <div>{node.effects.map((effect) => _effectLine(effect, state.research.multipliers)).join(' ')}</div>
      <p className="dim" style={{ margin: 0 }}>
        {node.description}
      </p>
      <div className="num">cost {num(node.cost)}</div>
      {!unlocked ? (
        <>
          <div className="bar">
            <div className="bar-fill" style={{ width: `${Math.min(100, (progress / Math.max(1, node.cost)) * 100)}%` }} />
          </div>
          <div className="num dim">
            {num(progress)} / {num(node.cost)}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
            <span className="num dim">ETA {Number.isFinite(eta) ? `${eta}Q` : '∞'}</span>
            <span style={{ display: 'flex', gap: 8 }}>
              {available ? (
                <button
                  className="btn"
                  data-guidance-control={node.id}
                  onClick={() => act({ type: 'setResearchFocus', nodeId: node.id })}
                >
                  FOCUS
                </button>
              ) : null}
              <button className="btn" disabled={queued || focused} onClick={() => act({ type: 'setResearchQueue', nodeIds: queueNext })}>
                QUEUE
              </button>
            </span>
          </div>
        </>
      ) : null}
      {!unlocked && !available ? <div className="dim">requires: {node.requires.join(', ')}</div> : null}
    </div>
  );
}

function _effectLine(effect: TechEffect, multipliers: EconomyMultipliers): string {
  if (effect.kind === 'unlock') {
    return 'Unlocks Distill: spawn cheap models from big ones at 10% of the compute.';
  }

  const current = multipliers[effect.target];
  if (effect.kind === 'multiply') {
    const next = current * effect.factor;
    if (effect.target === 'algoEfficiency') {
      return `Training compute goes ${((effect.factor - 1) * 100).toFixed(0)}% further (×${current.toFixed(2)} → ×${next.toFixed(2)}).`;
    }
    if (effect.target === 'inferenceThroughput') {
      return `Serve ${((effect.factor - 1) * 100).toFixed(0)}% more tokens per GPU (×${current.toFixed(2)} → ×${next.toFixed(2)}).`;
    }
    if (effect.target === 'dataQuality') {
      return `Data quality ×${effect.factor.toFixed(1)}: every training run learns more per GPU-day.`;
    }
  }

  if (effect.kind === 'add') {
    const next = current + effect.amount;
    if (effect.target === 'postTrainHeadroom') {
      return `Post-training ceiling: ${(current * 100).toFixed(0)}% → ${(next * 100).toFixed(0)}% above base.`;
    }
    return `${effect.target}: ${num(current)} → ${num(next)}.`;
  }

  return `${effect.target}: ${num(current)}.`;
}

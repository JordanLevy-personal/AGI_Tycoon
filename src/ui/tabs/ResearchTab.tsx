import { useState } from 'react';
import { RESEARCH_DOLLARS_PER_POINT } from '../../engine/constants';
import { TECH_TREE } from '../../engine/data/techTree';
import type { EconomyMultipliers, PlayerAction, TechEffect, TechNode } from '../../engine/types';
import { money, num } from '../format';
import { useGame } from '../store';

const COLORS = {
  green: '#3ddc84',
  amber: '#ffb454',
  cyan: '#5ccfe6',
  grid: '#1d2635',
  dim: '#6b7a90',
};

export function ResearchTab() {
  const { state, pendingActions, queueAction } = useGame();
  const [budget, setBudget] = useState(String(state.research.budgetPerQuarter));
  const parsedBudget = Number(budget);
  const pointsPerQuarter = Math.max(0, state.research.budgetPerQuarter) / RESEARCH_DOLLARS_PER_POINT;
  const previewPoints = Number.isFinite(parsedBudget) ? Math.max(0, parsedBudget) / RESEARCH_DOLLARS_PER_POINT : 0;
  const queuedBudget = pendingActions.some((action: PlayerAction) => action.type === 'setResearchBudget');

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="panel">
        <div className="panel-title">R&amp;D BUDGET</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
          <label>
            <div className="dim">$/quarter</div>
            <input value={budget} onChange={(event) => setBudget(event.target.value)} type="number" min="0" />
          </label>
          <button
            className="btn-primary"
            disabled={!Number.isFinite(parsedBudget) || parsedBudget < 0}
            onClick={() => queueAction({ type: 'setResearchBudget', dollarsPerQuarter: Math.max(0, parsedBudget) })}
          >
            Set budget
          </button>
          {queuedBudget ? <span className="chip dim">queued — applies next day</span> : null}
          <span className="num">≈ {num(previewPoints)} points/quarter</span>
          <span className="num dim">cash cost {Number.isFinite(parsedBudget) ? money(Math.max(0, parsedBudget)) : '--'}/qtr</span>
        </div>
      </section>

      <section className="panel">
        <div className="panel-title">TECH TREE</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
          {TECH_TREE.map((node) => (
            <TechCard key={node.id} node={node} pointsPerQuarter={pointsPerQuarter} />
          ))}
        </div>
      </section>
    </div>
  );
}

function TechCard({ node, pointsPerQuarter }: { node: TechNode; pointsPerQuarter: number }) {
  const { state, pendingActions, queueAction } = useGame();
  const unlocked = state.research.unlocked.includes(node.id);
  const focused = state.research.focusNodeId === node.id;
  const available = node.requires.every((id) => state.research.unlocked.includes(id));
  const progress = state.research.progress[node.id] ?? 0;
  const remaining = Math.max(0, node.cost - progress);
  const eta = pointsPerQuarter > 0 ? Math.ceil(remaining / pointsPerQuarter) : Infinity;
  const status = unlocked ? 'UNLOCKED' : focused ? 'FOCUS' : available ? 'AVAILABLE' : 'LOCKED';
  const statusClass = unlocked ? 'pos' : focused ? 'pos' : available ? 'warn' : 'dim';
  const borderColor = unlocked ? COLORS.green : focused ? COLORS.cyan : available ? COLORS.amber : COLORS.grid;
  const queuedFocus = pendingActions.some(
    (action: PlayerAction) => action.type === 'setResearchFocus' && action.nodeId === node.id,
  );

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
            {available ? (
              <button className="btn" onClick={() => queueAction({ type: 'setResearchFocus', nodeId: node.id })}>
                Set focus
              </button>
            ) : null}
          </div>
          {queuedFocus ? <span className="chip dim">queued — applies next day</span> : null}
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

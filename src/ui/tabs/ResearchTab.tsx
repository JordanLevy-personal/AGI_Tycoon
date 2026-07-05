import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { RESEARCH_POINTS_PER_UNIT } from '../../engine/constants';
import { TECH_TREE } from '../../engine/data/techTree';
import { capabilityFromCompute } from '../../engine/_scaling';
import type { TechNode } from '../../engine/types';
import { num } from '../format';
import { useGame } from '../store';

export function ResearchTab() {
  const { state, queueAction } = useGame();
  const [compute, setCompute] = useStateString(state.research.computePerQuarter);
  const pointsPerQuarter = state.research.computePerQuarter * RESEARCH_POINTS_PER_UNIT;
  const parsedCompute = Number(compute);
  const chartData = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].map((computeValue) => ({
    compute: computeValue,
    capability: capabilityFromCompute(
      computeValue,
      state.research.multipliers.algoEfficiency,
      state.research.multipliers.dataQuality,
    ),
  }));

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="panel">
        <div className="panel-title">RESEARCH COMPUTE</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
          <label>
            <div className="dim">Units</div>
            <input value={compute} onChange={(event) => setCompute(event.target.value)} type="number" min="0" />
          </label>
          <button
            className="btn-primary"
            disabled={!Number.isFinite(parsedCompute) || parsedCompute < 0}
            onClick={() => queueAction({ type: 'setResearchCompute', units: Math.max(0, parsedCompute) })}
          >
            Commit
          </button>
          <span className="num">current {num(state.research.computePerQuarter)}</span>
          <span className="num dim">points/qtr {num(pointsPerQuarter)}</span>
        </div>
      </section>

      <section className="panel">
        <div className="panel-title">TECH TREE</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          {TECH_TREE.map((node) => (
            <TechCard key={node.id} node={node} pointsPerQuarter={pointsPerQuarter} />
          ))}
        </div>
      </section>

      <section className="panel">
        <div className="panel-title">SCALING LAW</div>
        <div style={{ height: 300 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ left: 8, right: 20, top: 12, bottom: 8 }}>
              <CartesianGrid stroke="#1d2635" />
              <XAxis dataKey="compute" stroke="#6b7a90" tick={{ fill: '#6b7a90' }} />
              <YAxis stroke="#6b7a90" tick={{ fill: '#6b7a90' }} />
              <Tooltip />
              <Line type="monotone" dataKey="capability" stroke="#5ccfe6" dot={false} strokeWidth={2} />
              {state.models.map((model) => (
                <ReferenceDot
                  key={model.id}
                  x={model.investedPretrainCompute}
                  y={model.baseCapability}
                  r={4}
                  fill="#3ddc84"
                  stroke="#101623"
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="dim">each 10x of compute buys the same step — plan accordingly</div>
      </section>
    </div>
  );
}

import { useState } from 'react';

function useStateString(value: number): [string, (value: string) => void] {
  return useState(String(value));
}

function TechCard({ node, pointsPerQuarter }: { node: TechNode; pointsPerQuarter: number }) {
  const { state, queueAction } = useGame();
  const unlocked = state.research.unlocked.includes(node.id);
  const focused = state.research.focusNodeId === node.id;
  const available = node.requires.every((id) => state.research.unlocked.includes(id));
  const progress = state.research.progress[node.id] ?? 0;
  const remaining = Math.max(0, node.cost - progress);
  const eta = pointsPerQuarter > 0 ? Math.ceil(remaining / pointsPerQuarter) : Infinity;
  const borderColor = unlocked ? '#3ddc84' : focused ? '#5ccfe6' : undefined;

  return (
    <div className="panel" style={{ borderColor }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <strong>{node.name}</strong>
        {unlocked ? <span className="chip pos">UNLOCKED</span> : null}
        {focused && !unlocked ? <span className="chip pos">FOCUS</span> : null}
      </div>
      <p className="dim">{node.description}</p>
      <div className="num">cost {num(node.cost)}</div>
      {progress > 0 && !unlocked ? (
        <>
          <div className="bar">
            <div className="bar-fill" style={{ width: `${Math.min(100, (progress / node.cost) * 100)}%` }} />
          </div>
          <div className="num dim">
            {num(progress)} / {num(node.cost)}
          </div>
        </>
      ) : null}
      {!unlocked && available ? (
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
          <span className="num dim">ETA {Number.isFinite(eta) ? `${eta}Q` : '--'}</span>
          <button className="btn" onClick={() => queueAction({ type: 'setResearchFocus', nodeId: node.id })}>
            Set focus
          </button>
        </div>
      ) : null}
      {!unlocked && !available ? <div className="dim">requires: {node.requires.join(', ')}</div> : null}
    </div>
  );
}

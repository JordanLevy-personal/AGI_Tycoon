import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { COMPUTE_OPEX_PER_UNIT, COMPUTE_UNIT_PRICE } from '../../engine/constants';
import { money, num } from '../format';
import { committedCompute, useGame } from '../store';

export function ComputeTab() {
  const { state, history, pendingActions, queueAction } = useGame();
  const [units, setUnits] = useStateString(10);
  const parsedUnits = Number(units);
  const committed = committedCompute(state, pendingActions);
  const used = committed.serving + committed.training + committed.research + committed.queued;
  const free = Math.max(0, committed.capacity - used);
  const overflow = Math.max(0, used - committed.capacity);
  const denominator = Math.max(committed.capacity, used, 1);
  const segments = [
    { name: 'serving', value: committed.serving, color: '#3ddc84' },
    { name: 'training', value: committed.training, color: '#ffb454' },
    { name: 'research', value: committed.research, color: '#5ccfe6' },
    { name: 'queued', value: committed.queued, color: '#d975d0' },
    { name: 'free', value: free, color: '#1d2635' },
    { name: 'overflow', value: overflow, color: '#ff5c5c' },
  ];

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="panel">
        <div className="panel-title">COMPUTE ALLOCATION</div>
        <div className="bar" style={{ display: 'flex' }}>
          {segments
            .filter((segment) => segment.value > 0)
            .map((segment) => (
              <div
                key={segment.name}
                style={{
                  width: `${(segment.value / denominator) * 100}%`,
                  background: segment.color,
                  height: '100%',
                }}
              />
            ))}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          {segments.map((segment) => (
            <span key={segment.name} className={`num ${segment.name === 'overflow' && segment.value > 0 ? 'neg' : ''}`}>
              {segment.name} {num(segment.value)}
            </span>
          ))}
          <span className="num">capacity {num(committed.capacity)}</span>
        </div>
        {overflow > 0 ? <div className="warn">Over-committed by <span className="num warn">{num(overflow)}</span> units.</div> : null}
      </section>

      <section className="panel">
        <div className="panel-title">BUY COMPUTE</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
          <label>
            <div className="dim">Units</div>
            <input value={units} onChange={(event) => setUnits(event.target.value)} type="number" min="0" />
          </label>
          <span className="num">cost {Number.isFinite(parsedUnits) ? money(parsedUnits * COMPUTE_UNIT_PRICE) : '--'}</span>
          <span className="num dim">
            opex +{Number.isFinite(parsedUnits) ? money(parsedUnits * COMPUTE_OPEX_PER_UNIT) : '--'}/qtr
          </span>
          <button
            className="btn-primary"
            disabled={!Number.isFinite(parsedUnits) || parsedUnits <= 0}
            onClick={() => queueAction({ type: 'buyCompute', units: Math.max(0, parsedUnits) })}
          >
            Queue purchase
          </button>
        </div>
      </section>

      <section className="panel">
        <div className="panel-title">UTILIZATION HISTORY</div>
        {history.length === 0 ? (
          <div className="dim num">no history yet</div>
        ) : (
          <div style={{ height: 280 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={history} margin={{ left: 8, right: 20, top: 12, bottom: 8 }}>
                <CartesianGrid stroke="#1d2635" />
                <XAxis dataKey="quarter" stroke="#6b7a90" tick={{ fill: '#6b7a90' }} />
                <YAxis stroke="#6b7a90" tick={{ fill: '#6b7a90' }} />
                <Tooltip />
                <Area dataKey="revenue" stroke="#3ddc84" fill="#3ddc84" fillOpacity={0.15} />
                <Area dataKey="burn" stroke="#ff5c5c" fill="#ff5c5c" fillOpacity={0.15} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>
    </div>
  );
}

import { useState } from 'react';

function useStateString(value: number): [string, (value: string) => void] {
  return useState(String(value));
}

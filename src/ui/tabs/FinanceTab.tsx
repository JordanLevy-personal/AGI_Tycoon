import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { money, pct, quarterLabel } from '../format';
import { useGame } from '../store';

export function FinanceTab() {
  const { state, history, dailySeries, act } = useGame();
  const recent = history.slice(-8);
  const investorFraction = Math.max(0, 1 - state.company.ownershipFraction);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="panel">
        <div className="panel-title">DAILY CASH</div>
        {dailySeries.length === 0 ? (
          <div className="dim num">no daily cash data yet</div>
        ) : (
          <div style={{ height: 220 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailySeries} margin={{ left: 8, right: 20, top: 12, bottom: 8 }}>
                <CartesianGrid stroke="#1d2635" />
                <XAxis dataKey="day" stroke="#6b7a90" tick={{ fill: '#6b7a90' }} />
                <YAxis stroke="#6b7a90" tick={{ fill: '#6b7a90' }} tickFormatter={money} />
                <Tooltip formatter={(value) => money(Number(value))} />
                <Area type="monotone" dataKey="cash" stroke="#5ccfe6" fill="#5ccfe6" fillOpacity={0.16} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-title">P&amp;L</div>
        {recent.length === 0 ? (
          <div className="dim num">no financial history yet</div>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>QTR</th>
                <th className="num">REVENUE</th>
                <th className="num">BURN</th>
                <th className="num">NET</th>
                <th className="num">CASH</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((point) => {
                const net = point.revenue - point.burn;
                return (
                  <tr key={point.quarter}>
                    <td>{quarterLabel(point.quarter)}</td>
                    <td className="num pos">{money(point.revenue)}</td>
                    <td className="num neg">{money(point.burn)}</td>
                    <td className={`num ${net >= 0 ? 'pos' : 'neg'}`}>{money(net)}</td>
                    <td className="num">{money(point.cash)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section className="panel" data-guidance-section="funding-offer" tabIndex={-1}>
        <div className="panel-title">FUNDING</div>
        {state.pendingOffer ? (
          <div style={{ display: 'grid', gap: 8 }}>
            <div className="panel-title">TERM SHEET</div>
            <div className="num pos" style={{ fontSize: 32 }}>
              {money(state.pendingOffer.amount)}
            </div>
            <div>
              for <span className="num">{pct(state.pendingOffer.equityFraction)}</span> at{' '}
              <span className="num">{money(state.pendingOffer.valuation)}</span> valuation{' '}
              {state.pendingOffer.downRound ? <span className="chip neg">DOWN ROUND</span> : null}
            </div>
            <button
              className="btn-primary"
              data-guidance-control="accept-funding"
              onClick={() => act({ type: 'acceptFunding' })}
            >
              Accept
            </button>
          </div>
        ) : (
          <div className="dim">no offers on the table — investors follow hype and fear</div>
        )}
      </section>

      <section className="panel">
        <div className="panel-title">CAP TABLE</div>
        <div className="bar" style={{ display: 'flex' }}>
          <div style={{ width: `${state.company.ownershipFraction * 100}%`, background: '#3ddc84', height: '100%' }} />
          <div style={{ width: `${investorFraction * 100}%`, background: '#1d2635', height: '100%' }} />
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          <span className="num pos">player {pct(state.company.ownershipFraction)}</span>
          <span className="num dim">investors {pct(investorFraction)}</span>
          {state.lastRoundValuation ? <span className="num">last round {money(state.lastRoundValuation)}</span> : null}
        </div>
      </section>

      <section className="panel">
        <div className="panel-title">VALUATION HISTORY</div>
        {history.length === 0 ? (
          <div className="dim num">no valuation history yet</div>
        ) : (
          <div style={{ height: 280 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={history} margin={{ left: 8, right: 20, top: 12, bottom: 8 }}>
                <CartesianGrid stroke="#1d2635" />
                <XAxis dataKey="quarter" stroke="#6b7a90" tick={{ fill: '#6b7a90' }} />
                <YAxis stroke="#6b7a90" tick={{ fill: '#6b7a90' }} tickFormatter={money} />
                <Tooltip formatter={(value) => money(Number(value))} />
                <Line type="monotone" dataKey="valuation" stroke="#3ddc84" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>
    </div>
  );
}

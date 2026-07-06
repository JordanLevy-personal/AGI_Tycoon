import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { benchmarkLeaderboard, pricePerfLeaderboard } from '../../engine/_market';
import type { LeaderboardEntry, RivalStrategy } from '../../engine/types';
import { money, num, tokens } from '../format';
import { useGame } from '../store';

const PERSONALITY: Record<RivalStrategy, string> = {
  frontier: 'outspends everyone',
  cheap: 'undercuts everyone',
  open: 'gives it away',
  enterprise: 'sells trust',
};

export function MarketTab() {
  const { state, history, dailySeries, lastDay } = useGame();
  const benchmark = benchmarkLeaderboard(state);
  const pricePerf = pricePerfLeaderboard(state);
  const subtitle = `GEN ${state.market.benchmarkGeneration} — saturates at ${num(state.market.benchmarkCeiling)}`;
  const shareDays = dailySeries.filter((day) => day.shares);
  const shareData = shareDays.map((day) => ({
    day: day.day,
    ...Object.fromEntries(day.shares.map((share) => [share.lab, +(share.share * 100).toFixed(2)])),
  }));
  const shareLabs = shareDays[0]?.shares ?? [];
  const rivalColors = ['#ff5c5c', '#ffb454', '#5ccfe6', '#d975d0'];
  const marketShare = lastDay?.marketShare;
  const tam = lastDay?.tam;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'start', flexWrap: 'wrap' }}>
          <div>
            <div className="panel-title">MARKET SHARE</div>
            <div className="num dim">
              {tam === undefined ? 'TAM --/qtr' : `TAM ${tokens(tam)}/qtr`}{' '}
              <span className="dim">
                +{Math.round(state.market.tamGrowthPerQuarter * 100)}%/qtr — AI adoption compounding
              </span>
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="num" style={{ fontSize: 36, color: '#3ddc84' }}>
              {marketShare === undefined ? '--' : `${(marketShare * 100).toFixed(1)}%`}
            </div>
            <div className="dim">YOUR SHARE</div>
          </div>
        </div>
        {shareData.length === 0 ? (
          <div className="dim num" style={{ marginTop: 16 }}>
            run a few days to chart the market
          </div>
        ) : (
          <div style={{ height: 300, marginTop: 12 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={shareData} margin={{ left: 8, right: 20, top: 12, bottom: 8 }}>
                <CartesianGrid stroke="#1d2635" />
                <XAxis dataKey="day" stroke="#6b7a90" tick={{ fill: '#6b7a90', fontFamily: 'IBM Plex Mono' }} />
                <YAxis
                  stroke="#6b7a90"
                  tick={{ fill: '#6b7a90', fontFamily: 'IBM Plex Mono' }}
                  tickFormatter={(value) => `${value}%`}
                />
                <Tooltip formatter={(value, name) => [`${Number(value).toFixed(1)}%`, name]} labelFormatter={(label) => `Day ${label}`} />
                <Legend />
                {shareLabs.map((share, index) => {
                  const isPlayer = share.isPlayer || share.lab === 'You';
                  const rivalIndex = shareLabs.slice(0, index).filter((entry) => !entry.isPlayer && entry.lab !== 'You').length;
                  return (
                    <Line
                      key={share.lab}
                      type="monotone"
                      dataKey={share.lab}
                      name={share.lab}
                      stroke={isPlayer ? '#3ddc84' : rivalColors[rivalIndex % rivalColors.length]}
                      strokeWidth={isPlayer ? 2 : 1.5}
                      dot={false}
                    />
                  );
                })}
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
        <LeaderboardPanel title="BENCHMARK" subtitle={subtitle} entries={benchmark} />
        <LeaderboardPanel title="CAPABILITY / $" subtitle={subtitle} entries={pricePerf} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
        {state.rivals.map((rival) => (
          <section key={rival.id} className="panel">
            <div className="panel-title">{rival.name}</div>
            <div className="chip">{rival.strategy}</div>
            <div style={{ marginTop: 12 }}>{rival.modelName} v{rival.modelVersion}</div>
            <div className="num" style={{ fontSize: 28 }}>
              {num(rival.capability)}
            </div>
            <div className="num dim">{money(rival.price)}/1M</div>
            <div className="dim">{PERSONALITY[rival.strategy]}</div>
          </section>
        ))}
      </div>

      <section className="panel">
        <div className="panel-title">RANK HISTORY</div>
        {history.length === 0 ? (
          <div className="dim num">no rank history yet</div>
        ) : (
          <div style={{ height: 280 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={history} margin={{ left: 8, right: 20, top: 12, bottom: 8 }}>
                <CartesianGrid stroke="#1d2635" />
                <XAxis dataKey="quarter" stroke="#6b7a90" tick={{ fill: '#6b7a90' }} />
                <YAxis reversed domain={[1, 4]} stroke="#6b7a90" tick={{ fill: '#6b7a90' }} />
                <Tooltip />
                <Line type="monotone" dataKey="benchmarkRank" stroke="#3ddc84" strokeWidth={2} />
                <Line type="monotone" dataKey="pricePerfRank" stroke="#5ccfe6" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>
    </div>
  );
}

function LeaderboardPanel({ title, subtitle, entries }: { title: string; subtitle: string; entries: LeaderboardEntry[] }) {
  return (
    <section className="panel">
      <div className="panel-title">{title}</div>
      <div className="dim">{subtitle}</div>
      {entries.length === 0 ? (
        <div className="dim num">no leaderboard entries</div>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>RANK</th>
              <th>LAB</th>
              <th>MODEL</th>
              <th className="num">SCORE</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry, index) => (
              <tr key={`${entry.lab}-${entry.model}`} style={entry.isPlayer ? { color: '#3ddc84' } : undefined}>
                <td className="num">{index + 1}</td>
                <td>
                  {entry.lab} {entry.isPlayer ? <span className="chip pos">YOU</span> : null}
                </td>
                <td>{entry.model}</td>
                <td className="num">{entry.score.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

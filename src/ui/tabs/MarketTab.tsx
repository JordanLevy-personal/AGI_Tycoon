import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { alignmentLeaderboard, benchmarkLeaderboard, knowledgeLeaderboard } from '../../engine/_market';
import { SEGMENTS } from '../../engine/constants';
import type { LeaderboardEntry, RivalStrategy, Segment } from '../../engine/types';
import { money, num, tokens } from '../format';
import { MarketShareChart } from '../components/MarketShareChart';
import { useGame } from '../store';

const PERSONALITY: Record<RivalStrategy, string> = {
  frontier: 'outspends everyone',
  cheap: 'undercuts everyone',
  open: 'gives it away',
  enterprise: 'sells trust',
};

const SEGMENT_COLORS: Record<Segment, string> = {
  developers: '#5ccfe6',
  enterprise: '#ffb454',
  massMarket: '#d975d0',
};

const SEGMENT_LINES: Record<Segment, string> = {
  developers: 'pays for knowledge · price-hunts',
  enterprise: 'pays for alignment · price-insensitive',
  massMarket: 'wants aligned + cheap · most elastic',
};

const SEGMENT_KEYS = Object.keys(SEGMENTS) as Segment[];

export function MarketTab() {
  const { state, history, dailySeries, lastDay } = useGame();
  const benchmark = benchmarkLeaderboard(state);
  const knowledge = knowledgeLeaderboard(state);
  const alignment = alignmentLeaderboard(state);
  const subtitle = `GEN ${state.market.benchmarkGeneration} — saturates at ${num(state.market.benchmarkCeiling)}`;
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
        <div style={{ marginTop: 12 }}>
          <MarketShareChart dailySeries={dailySeries} height={300} />
        </div>
      </section>

      <section className="panel">
        <div className="panel-title">SEGMENTS</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
          {SEGMENT_KEYS.map((segment) => {
            const segmentDemand = lastDay?.segmentDemand?.[segment];
            const share = lastDay && lastDay.demandTokens > 0 && segmentDemand !== undefined ? segmentDemand / lastDay.demandTokens : 0;
            const segmentMarketPerDay =
              lastDay && lastDay.tam > 0 ? (lastDay.tam * SEGMENTS[segment].tamShare) / 90 : undefined;
            const capture =
              segmentDemand !== undefined && segmentMarketPerDay && segmentMarketPerDay > 0
                ? (segmentDemand / segmentMarketPerDay) * 100
                : undefined;

            return (
              <div key={segment} style={{ display: 'grid', gap: 8, padding: 12, background: '#0b101a', border: '1px solid #1d2635' }}>
                <div>
                  <div className="panel-title" style={{ color: SEGMENT_COLORS[segment] }}>
                    {segment.toUpperCase()}
                  </div>
                  <div className="dim">{SEGMENT_LINES[segment]}</div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline' }}>
                  <span className="num">{segmentDemand === undefined ? '--' : `${tokens(segmentDemand)}/day`}</span>
                  <span className="num dim">{segmentDemand === undefined ? '--' : `${(share * 100).toFixed(0)}%`}</span>
                </div>
                <div className="num dim">you serve {capture === undefined ? '--' : capture.toFixed(1)}% of this market</div>
                <div className="bar" title={`${(share * 100).toFixed(1)}%`}>
                  <div
                    className="bar-fill"
                    style={{ width: `${Math.max(0, Math.min(100, share * 100))}%`, background: SEGMENT_COLORS[segment] }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
        <LeaderboardPanel title="OVERALL" subtitle={subtitle} entries={benchmark} />
        <LeaderboardPanel title="KNOWLEDGE" subtitle="what the model knows — pretraining buys it" entries={knowledge} />
        <LeaderboardPanel title="ALIGNMENT" subtitle="does what users want — RL post-training buys it" entries={alignment} />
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
                <td>{index + 1}</td>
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

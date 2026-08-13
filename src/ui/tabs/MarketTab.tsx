import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { alignmentLeaderboard, benchmarkLeaderboard, knowledgeLeaderboard } from '../../engine/_market';
import { SEGMENTS } from '../../engine/constants';
import { findDataSource } from '../../engine/data/dataSources';
import { playerLabName } from '../../engine/state';
import type {
  ActorDayStats,
  LeaderboardEntry,
  MarketShareEntry,
  Rival,
  RivalStrategy,
  Segment,
} from '../../engine/types';
import { money, num, pct, signed, signedMoney, tokens } from '../format';
import { buildIncumbentFinanceView } from '../incumbentFinanceView';
import { LabLink } from '../components/LabProfile';
import { MarketShareStack } from '../components/MarketShareChart';
import { MarketBoard } from '../components/MarketBoard';
import { PlayerOperatingCard } from '../components/PlayerOperatingCard';
import { ParetoChart } from '../components/ParetoChart';
import { PricePerfChart } from '../components/PricePerfChart';
import {
  CARD_BOOKS_HEADING_STYLE,
  CARD_CAPITAL_STYLE,
  CARD_CHIPS_STYLE,
  CARD_HEADER_STYLE,
  CARD_OPERATIONS_STYLE,
  CARD_ROW_STYLE,
  CARD_STYLE,
  CARD_VITALS_STYLE,
} from '../components/operatingCard';
import { useGame, useToday } from '../store';
import { buildUptime } from '../uptime';
import { buildMarketUserTotalsView } from '../usersDataView';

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
  const state = useGame((store) => store.state);
  const history = useGame((store) => store.history);
  const dailySeries = useGame((store) => store.dailySeries);
  const lastUserEconomy = useGame((store) => store.lastUserEconomy);
  const { day: lastDay, projected } = useToday();
  const uptime = buildUptime(dailySeries);
  const benchmark = benchmarkLeaderboard(state);
  const knowledge = knowledgeLeaderboard(state);
  const alignment = alignmentLeaderboard(state);
  const subtitle = `GEN ${state.market.benchmarkGeneration} — saturates at ${num(state.market.benchmarkCeiling)}`;
  const marketShare = lastDay?.marketShare;
  const playerMarket = lastDay?.shares.find((entry) => entry.actorId === 'player');
  const tam = lastDay?.tam;
  const userTotals = buildMarketUserTotalsView({
    market: state.userMarket,
    latestDay: lastUserEconomy,
    actors: [
      { actorId: 'player', label: playerLabName(state), isPlayer: true },
      ...state.rivals.flatMap((rival) => [
        { actorId: rival.id, label: rival.name, isPlayer: false },
      ]),
    ],
  });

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
            <div className="dim">{projected ? 'YOUR SHARE · PROJECTED' : 'YOUR SHARE'}</div>
          </div>
        </div>
        <div style={{ marginTop: 12 }}>
          <MarketShareStack dailySeries={dailySeries} height={300} />
        </div>
      </section>

      <section className="panel" aria-label="Market user totals">
        <div className="panel-title">USERS ACROSS THE MARKET</div>
        <div className="dim">
          {num(userTotals.allocatedUsers, 0)} allocated ·{' '}
          {num(userTotals.unallocatedUsers, 0)} available ·{' '}
          {num(userTotals.populationUsers, 0)} total
        </div>
        <div className="users-data-scroll" style={{ marginTop: 10 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>LAB</th>
                <th className="num">USERS</th>
                <th className="num">ACTIVE TODAY</th>
                <th className="num">WAU</th>
                <th className="num">MAU</th>
              </tr>
            </thead>
            <tbody>
              {userTotals.actors.map((row) => (
                <tr key={row.actorId}>
                  <th scope="row">
                    <LabLink actorId={row.actorId} label={row.label} />{' '}
                    {row.isPlayer ? <span className="chip pos">YOU</span> : null}
                  </th>
                  <td className="num">{num(row.users, 0)}</td>
                  <td className="num">{num(row.activeToday, 0)}</td>
                  <td className="num">{num(row.wau, 0)}</td>
                  <td className="num">{num(row.mau, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <div className="panel-title">YOU VS THE FIELD</div>
        <div className="dim">
          every lab on the same columns — flagship model, what it costs, what it
          delivered today
        </div>
        <MarketBoard />
      </section>

      <section className="panel">
        <div className="panel-title">CAPABILITY PER DOLLAR</div>
        <div className="dim">
          each lab&apos;s best value-for-money model, every day — higher is
          better value
        </div>
        <PricePerfChart height={280} />
      </section>

      <section className="panel">
        <div className="panel-title">THE FRONTIER — WHAT YOU CAN BUY TODAY</div>
        <div className="dim">
          every model on sale, price against capability — the line is the
          undominated set, and anything below and right of it is beaten on both
          axes by something already on the market
        </div>
        <ParetoChart height={340} />
      </section>

      <section className="panel">
        <div className="panel-title">SEGMENTS</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
          {SEGMENT_KEYS.map((segment) => {
            const segmentDemand = lastDay?.segmentDemand?.[segment];
            const share = lastDay && lastDay.demandTokens > 0 && segmentDemand !== undefined ? segmentDemand / lastDay.demandTokens : 0;
            const competitiveShare =
              playerMarket?.segmentShares[segment];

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
                <div className="num dim">
                  competitive share{' '}
                  {competitiveShare === undefined
                    ? '--'
                    : `${(competitiveShare * 100).toFixed(1)}%`}
                </div>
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
        <PlayerOperatingCard />
        {state.rivals.map((rival) => (
          <RivalCard
            key={rival.id}
            rival={rival}
            market={lastDay?.shares.find((entry) => entry.actorId === rival.id)}
            operations={lastDay?.actorStats?.find(
              (entry) => entry.actorId === rival.id,
            )}
            uptime={uptime[rival.id]}
          />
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
                <YAxis
                  reversed
                  domain={[1, state.rivals.length + 1]}
                  stroke="#6b7a90"
                  tick={{ fill: '#6b7a90' }}
                />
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

export function RivalCard({
  rival,
  market,
  operations,
  uptime,
}: {
  rival: Rival;
  market?: MarketShareEntry;
  operations?: ActorDayStats;
  uptime?: number;
}) {
  const activeRun = rival.trainingRuns[0];
  const trainingModel = activeRun
    ? rival.models.find((model) => model.id === activeRun.modelId)
    : undefined;
  const progress = activeRun
    ? Math.min(100, (activeRun.investedGpuDays / Math.max(1, activeRun.targetGpuDays)) * 100)
    : undefined;
  const strongestSegment = market
    ? SEGMENT_KEYS.reduce((best, segment) =>
        market.segmentShares[segment] > market.segmentShares[best]
          ? segment
          : best,
      )
    : undefined;
  const dataProgram = rival.dataSources
    .map((sourceId) => findDataSource(sourceId)?.name ?? sourceId)
    .join(' · ');
  const marketResponse = rival.decision.marketResponse;
  const operatingResponse = rival.decision.operatingResponse;
  const capitalResponse = rival.decision.capitalResponse;
  const finance = rival.finance.lastClosed;
  const incumbentFinance = rival.company.incumbentFinance
    ? buildIncumbentFinanceView(rival.company.incumbentFinance)
    : undefined;
  const isResponding = rival.decision.activeProgram !== rival.strategy;
  const idleGpus = operations
    ? Math.max(0, operations.freeGpus - operations.gpusServing)
    : undefined;
  const trustReason = !operations
    ? 'awaiting first operating day'
    : operations.degradation > 0
      ? 'outage pressure'
      : operations.trustDelta > 0
        ? 'uptime / action gain'
        : operations.trustDelta < 0
          ? 'non-service loss'
          : 'flat';
  const trustConsequence = operations
    ? `${signed(operations.trustDelta)} today`
    : 'awaiting tick';
  const trustClass = !operations
    ? 'dim'
    : operations.trustDelta > 0
      ? 'pos'
      : operations.trustDelta < 0
        ? 'neg'
        : 'dim';

  return (
    <section className="panel" style={CARD_STYLE}>
      <div style={CARD_HEADER_STYLE}>
        <div style={{ minWidth: 0 }}>
          <div className="panel-title">
            <LabLink actorId={rival.id} label={rival.name} />
          </div>
          <div className="dim">{PERSONALITY[rival.strategy]}</div>
        </div>
        <div style={CARD_CHIPS_STYLE}>
          <div className="dim">CORE</div>
          <div className="dim">PROGRAM</div>
          <div className="chip">{rival.strategy.toUpperCase()}</div>
          <div className={`chip${isResponding ? ' pos' : ''}`}>
            {rival.decision.activeProgram.toUpperCase()}
          </div>
        </div>
      </div>

      <div>
        <div>{rival.modelName} · v{rival.modelVersion}</div>
        <div className="num" style={{ fontSize: 28 }}>{num(rival.capability)}</div>
        <div className="num dim">{money(rival.price)}/1M tokens</div>
      </div>

      <div style={CARD_VITALS_STYLE}>
        <div>
          <div className="dim">SHARE</div>
          <div className="num">{market === undefined ? '--' : `${(market.share * 100).toFixed(1)}%`}</div>
          <div className="dim">
            {strongestSegment
              ? `${strongestSegment} ${(market!.segmentShares[strongestSegment] * 100).toFixed(1)}%`
              : 'segment --'}
          </div>
        </div>
        <div>
          <div className="dim">TRUST</div>
          <div className="num">{num(operations?.trust ?? rival.company.trust)}</div>
          <div className={`dim ${trustClass}`} title={trustReason}>
            {trustConsequence}
          </div>
        </div>
        <div>
          <div className="dim">UPTIME</div>
          <div className="num">{uptime === undefined ? '--' : pct(uptime)}</div>
          <div className="dim">30d delivered</div>
        </div>
        <div>
          <div className="dim">ECOSYSTEM</div>
          <div className="num">{num(rival.company.ecosystem)}</div>
        </div>
        <div>
          <div className="dim">CASH</div>
          <div className="num">{money(rival.company.cash)}</div>
        </div>
        <div>
          <div className="dim">FLEET</div>
          <div className="num">{num(rival.company.gpus + rival.company.rentedGpus)}</div>
        </div>
        <div>
          <div className="dim">ASSETS</div>
          <div className="num">{rival.dataSources.length} data</div>
          <div className="dim">{rival.research.unlocked.length} R&amp;D</div>
        </div>
        <div>
          <div className="dim">VALUE</div>
          <div className="num">{money(rival.company.valuation)}</div>
        </div>
        {incumbentFinance ? (
          <>
            <div>
              <div className="dim">STAGE</div>
              <div className="num pos">{incumbentFinance.stageLabel}</div>
            </div>
            <div>
              <div className="dim">CAPITAL BUDGET</div>
              <div className="num">
                {incumbentFinance.capitalBudget.availableLabel} available
              </div>
              <div className="dim">
                {incumbentFinance.capitalBudget.approvedLabel} approved ·{' '}
                {incumbentFinance.capitalBudget.committedLabel} committed
              </div>
            </div>
          </>
        ) : (
          <>
            <div>
              <div className="dim">FOUNDER</div>
              <div className="num">{pct(rival.company.ownershipFraction)}</div>
            </div>
            <div>
              <div className="dim">RUNWAY</div>
              <div className="num">
                {!finance
                  ? '--'
                  : finance.runwayQuarters === null
                    ? 'not burning'
                    : `${finance.runwayQuarters.toFixed(1)} qtrs`}
              </div>
            </div>
          </>
        )}
      </div>

      <div style={CARD_OPERATIONS_STYLE}>
        <div className="panel-title">LIVE OPERATIONS</div>
        {operations ? (
          <>
            <div>
              <div style={CARD_ROW_STYLE}>
                <span className="dim">SERVICE</span>
                <span className={`num ${operations.degradation > 0 ? 'warn' : 'pos'}`}>
                  {pct(1 - operations.degradation)} served
                </span>
              </div>
              <div className="dim">
                {tokens(operations.servedTokens)} / {tokens(operations.demandTokens)} demand
              </div>
            </div>
            <div>
              <div style={CARD_ROW_STYLE}>
                <span className="dim">COMPUTE</span>
                <span className="num">{num(operations.gpusServing)} serving</span>
              </div>
              <div className="dim">
                {num(idleGpus ?? 0)} idle · {num(operations.reservedGpus)} training
              </div>
            </div>
            <div>
              <div style={CARD_ROW_STYLE}>
                <span className="dim">REVENUE</span>
                <span className="num pos">{money(operations.revenueToday)}/day</span>
              </div>
              <div
                className={`num ${operations.netToday >= 0 ? 'pos' : 'neg'}`}
              >
                NET {signedMoney(operations.netToday)}/day
              </div>
            </div>
          </>
        ) : (
          <div className="dim">Awaiting first operating day</div>
        )}
      </div>

      {dataProgram ? (
        <div className="dim">
          DATA · {dataProgram}
        </div>
      ) : null}

      {incumbentFinance ? (
        <div style={CARD_CAPITAL_STYLE}>
          <div className="panel-title">PUBLIC CAPITAL</div>
          <div className="num">
            BUDGET {incumbentFinance.capitalBudget.availableLabel} available
          </div>
          <div className="dim">
            {incumbentFinance.capitalBudget.approvedLabel} approved ·{' '}
            {incumbentFinance.capitalBudget.committedLabel} committed
          </div>
          {incumbentFinance.pendingBudgetRequest ? (
            <div className="num warn">
              REQUEST {incumbentFinance.pendingBudgetRequest.amountLabel} ·{' '}
              {incumbentFinance.pendingBudgetRequest.decisionLabel}
            </div>
          ) : (
            <div className="dim">No pending budget request</div>
          )}
          <div className="num">
            OBLIGATIONS {incumbentFinance.obligations.amountPerDayLabel}
          </div>
          {incumbentFinance.latestCommitment ? (
            <div className="dim">
              LATEST {incumbentFinance.latestCommitment.programId} ·{' '}
              {incumbentFinance.latestCommitment.amountLabel} ·{' '}
              {incumbentFinance.latestCommitment.committedDayLabel}
            </div>
          ) : (
            <div className="dim">No program commitments</div>
          )}
        </div>
      ) : finance ? (
        <div style={CARD_CAPITAL_STYLE}>
          <div style={CARD_BOOKS_HEADING_STYLE}>
            <div className="panel-title">CAPITAL</div>
            <div className="num dim">
              Q{finance.quarter} books · D{finance.closedDay}
            </div>
          </div>
          <div
            className={`num ${finance.realizedNet >= 0 ? 'pos' : 'neg'}`}
          >
            {finance.realizedNet >= 0 ? 'PROFIT ' : 'BURN '}
            {money(Math.abs(finance.realizedNet))}
          </div>
          <div className="dim">
            {money(finance.revenue)} revenue · {money(finance.recurringCostsTotal)} recurring cost
          </div>
          {rival.pendingOffer ? (
            <div className="num warn">
              OFFER {money(rival.pendingOffer.amount)} for{' '}
              {pct(rival.pendingOffer.equityFraction)} at{' '}
              {money(rival.pendingOffer.valuation)}
              {rival.pendingOffer.downRound ? ' · DOWN ROUND' : ''}
            </div>
          ) : (
            <div className="dim">No pending financing offer</div>
          )}
        </div>
      ) : null}

      {!incumbentFinance && capitalResponse ? (
        <div
          style={{
            display: 'grid',
            gap: 5,
            padding: 10,
            background:
              capitalResponse.outcome === 'accepted'
                ? '#102018'
                : '#17150f',
            border:
              capitalResponse.outcome === 'accepted'
                ? '1px solid #2f6849'
                : '1px solid #5b5129',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: 8,
              alignItems: 'baseline',
            }}
          >
            <div className="panel-title">CAPITAL RESPONSE</div>
            <div className="num dim">
              {capitalResponse.evidenceQuarter !== undefined
                ? `evidence Q${capitalResponse.evidenceQuarter}`
                : 'cash evidence'}
            </div>
          </div>
          <div>{capitalResponse.summary}</div>
          <div className="dim">{capitalResponse.evidence}</div>
        </div>
      ) : null}

      {activeRun ? (
        <div>
          <div style={CARD_ROW_STYLE}>
            <span className="chip pos">TRAINING</span>
            <span className="num dim">{progress?.toFixed(0)}%</span>
          </div>
          <div style={{ marginTop: 6 }}>{trainingModel?.name ?? activeRun.modelId}</div>
          <div className="bar" title={`${progress?.toFixed(1)}%`}>
            <div className="bar-fill" style={{ width: `${progress}%` }} />
          </div>
          <div className="num dim" style={{ marginTop: 4 }}>
            {num(activeRun.investedGpuDays)} / {num(activeRun.targetGpuDays)} GPU-days
          </div>
        </div>
      ) : (
        <div className="dim">No active training run</div>
      )}

      {marketResponse ? (
        <div
          style={{
            display: 'grid',
            gap: 5,
            padding: 10,
            background: '#101722',
            border: '1px solid #2a4058',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: 8,
              alignItems: 'baseline',
            }}
          >
            <div className="panel-title">MARKET RESPONSE</div>
            <div className="num dim">evidence D{marketResponse.evidenceDay}</div>
          </div>
          <div>{marketResponse.summary}</div>
          <div className="dim">{marketResponse.evidence}</div>
        </div>
      ) : null}

      {operatingResponse ? (
        <div
          style={{
            display: 'grid',
            gap: 5,
            padding: 10,
            background: '#15170f',
            border: '1px solid #4b5225',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: 8,
              alignItems: 'baseline',
            }}
          >
            <div className="panel-title">LATEST OPERATING RESPONSE</div>
            <div className="num dim">
              evidence D{operatingResponse.evidenceDay}
            </div>
          </div>
          <div>{operatingResponse.summary}</div>
          <div className="dim">{operatingResponse.evidence}</div>
        </div>
      ) : null}

      <div style={{ borderTop: '1px solid #1d2635', paddingTop: 9 }}>
        <div className="panel-title">AGENT INTENT</div>
        <div>{rival.decision.lastRationale ?? 'Assessing the opening market.'}</div>
        <div className="num dim" style={{ marginTop: 5 }}>
          next decision D{rival.decision.nextDecisionDay}
        </div>
      </div>
    </section>
  );
}

function LeaderboardPanel({ title, subtitle, entries }: { title: string; subtitle: string; entries: LeaderboardEntry[] }) {
  const state = useGame((store) => store.state);
  const actorFor = (entry: LeaderboardEntry): string | undefined =>
    entry.isPlayer
      ? 'player'
      : state.rivals.find((rival) => rival.name === entry.lab)?.id;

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
                  {actorFor(entry) ? (
                    <LabLink actorId={actorFor(entry)!} label={entry.lab} />
                  ) : (
                    entry.lab
                  )}{' '}
                  {entry.isPlayer ? <span className="chip pos">YOU</span> : null}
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

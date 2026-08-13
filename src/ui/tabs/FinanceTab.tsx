import type { FormEvent, ReactNode } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  CompanyCapitalState,
  FundingRound,
  FundingRoundOffer,
  FundingStage,
  OwnershipBreakdown,
  StartupStage,
} from '../../engine/company/contracts';
import { nextStartupFundingStage } from '../../engine/strategy/ActorResearchTalentFinancePolicy';
import { resolveRuleset, type FinanceRules } from '../../engine/core/rules';
import { currentDay } from '../../engine/state';
import type { DayStats, GameState, PlayerAction } from '../../engine/types';
import {
  buildFundingRoundProjection,
  type FundingRoundProjection,
} from '../fundingRoundProjection';
import type { FundingRoundView, FundingTrancheView } from '../fundingRoundView';
import { money, num, pct, quarterLabel, signedMoney } from '../format';
import { useGame, type HistoryPoint } from '../store';

type Act = (action: PlayerAction) => string[];

export interface FinanceTabViewProps {
  readonly state: GameState;
  readonly history: readonly HistoryPoint[];
  readonly dailySeries: readonly DayStats[];
  readonly act: Act;
}

export interface StartupFundingPanelProps {
  readonly day: number;
  readonly capital: Readonly<CompanyCapitalState>;
  readonly rules: Readonly<FinanceRules['startupRounds']>;
  readonly act: Act;
}

export function FinanceTab() {
  const state = useGame((store) => store.state);
  const history = useGame((store) => store.history);
  const dailySeries = useGame((store) => store.dailySeries);
  const act = useGame((store) => store.act);

  return (
    <FinanceTabView
      state={state}
      history={history}
      dailySeries={dailySeries}
      act={act}
    />
  );
}

export function FinanceTabView({
  state,
  history,
  dailySeries,
  act,
}: FinanceTabViewProps) {
  const rules = resolveRuleset(state);
  if (rules.finance.mode === 'legacy-offer') {
    return (
      <LegacyFinanceTab
        state={state}
        history={history}
        dailySeries={dailySeries}
        act={act}
      />
    );
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <DailyCashPanel dailySeries={dailySeries} />
      <ProfitLossPanel history={history} />
      {state.company.capital ? (
        <StartupFundingPanel
          day={currentDay(state)}
          capital={state.company.capital}
          rules={rules.finance.startupRounds}
          act={act}
        />
      ) : (
        <section className="panel" aria-live="polite">
          <div className="panel-title">STARTUP FINANCE</div>
          <div className="neg">
            Startup capital data is unavailable for this saved game.
          </div>
        </section>
      )}
      <ValuationHistoryPanel history={history} />
    </div>
  );
}

function LegacyFinanceTab({
  state,
  history,
  dailySeries,
  act,
}: FinanceTabViewProps) {
  const investorFraction = Math.max(0, 1 - state.company.ownershipFraction);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <DailyCashPanel dailySeries={dailySeries} />
      <ProfitLossPanel history={history} />

      <section
        className="panel"
        data-guidance-section="funding-offer"
        tabIndex={-1}
      >
        <div className="panel-title">FUNDING</div>
        {state.pendingOffer ? (
          <div style={{ display: 'grid', gap: 8 }}>
            <div className="panel-title">TERM SHEET</div>
            <div className="num pos" style={{ fontSize: 32 }}>
              {money(state.pendingOffer.amount)}
            </div>
            <div>
              for{' '}
              <span className="num">
                {pct(state.pendingOffer.equityFraction)}
              </span>{' '}
              at{' '}
              <span className="num">{money(state.pendingOffer.valuation)}</span>{' '}
              valuation{' '}
              {state.pendingOffer.downRound ? (
                <span className="chip neg">DOWN ROUND</span>
              ) : null}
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
          <div className="dim">
            no offers on the table — investors follow hype and fear
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-title">CAP TABLE</div>
        <div className="bar" style={{ display: 'flex' }}>
          <div
            style={{
              width: `${state.company.ownershipFraction * 100}%`,
              background: '#3ddc84',
              height: '100%',
            }}
          />
          <div
            style={{
              width: `${investorFraction * 100}%`,
              background: '#1d2635',
              height: '100%',
            }}
          />
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          <span className="num pos">
            player {pct(state.company.ownershipFraction)}
          </span>
          <span className="num dim">investors {pct(investorFraction)}</span>
          {state.lastRoundValuation ? (
            <span className="num">
              last round {money(state.lastRoundValuation)}
            </span>
          ) : null}
        </div>
      </section>

      <ValuationHistoryPanel history={history} />
    </div>
  );
}

function DailyCashPanel({
  dailySeries,
}: {
  readonly dailySeries: readonly DayStats[];
}) {
  return (
    <section className="panel">
      <div className="panel-title">DAILY CASH</div>
      {dailySeries.length === 0 ? (
        <div className="dim num">no daily cash data yet</div>
      ) : (
        <div style={{ height: 220 }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={dailySeries as DayStats[]}
              margin={{ left: 8, right: 20, top: 12, bottom: 8 }}
            >
              <CartesianGrid stroke="#1d2635" />
              <XAxis
                dataKey="day"
                stroke="#6b7a90"
                tick={{ fill: '#6b7a90' }}
              />
              <YAxis
                stroke="#6b7a90"
                tick={{ fill: '#6b7a90' }}
                tickFormatter={money}
              />
              <Tooltip formatter={(value) => money(Number(value))} />
              <Area
                type="monotone"
                dataKey="cash"
                stroke="#5ccfe6"
                fill="#5ccfe6"
                fillOpacity={0.16}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}

function ProfitLossPanel({
  history,
}: {
  readonly history: readonly HistoryPoint[];
}) {
  const recent = history.slice(-8);
  return (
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
                  <td className={`num ${net >= 0 ? 'pos' : 'neg'}`}>
                    {money(net)}
                  </td>
                  <td className="num">{money(point.cash)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

function ValuationHistoryPanel({
  history,
}: {
  readonly history: readonly HistoryPoint[];
}) {
  return (
    <section className="panel">
      <div className="panel-title">VALUATION HISTORY</div>
      {history.length === 0 ? (
        <div className="dim num">no valuation history yet</div>
      ) : (
        <div style={{ height: 280 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={history as HistoryPoint[]}
              margin={{ left: 8, right: 20, top: 12, bottom: 8 }}
            >
              <CartesianGrid stroke="#1d2635" />
              <XAxis
                dataKey="quarter"
                stroke="#6b7a90"
                tick={{ fill: '#6b7a90' }}
              />
              <YAxis
                stroke="#6b7a90"
                tick={{ fill: '#6b7a90' }}
                tickFormatter={money}
              />
              <Tooltip formatter={(value) => money(Number(value))} />
              <Line
                type="monotone"
                dataKey="valuation"
                stroke="#3ddc84"
                strokeWidth={2}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}

function stageLabel(stage: FundingStage | StartupStage): string {
  return stage
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function activeOrLatestRound(
  capital: Readonly<CompanyCapitalState>,
): Readonly<FundingRound> | undefined {
  const active = capital.activeRoundId
    ? capital.rounds.find(({ id }) => id === capital.activeRoundId)
    : undefined;
  return active ?? capital.rounds.at(-1);
}

export function StartupFundingPanel({
  day,
  capital,
  rules,
  act,
}: StartupFundingPanelProps) {
  const round = activeOrLatestRound(capital);
  const nextStage = nextStartupFundingStage(capital.stage);
  const canStart =
    capital.activeRoundId === undefined &&
    nextStage !== undefined &&
    capital.rounds.length < rules.lifecycle.maximumRounds;

  return (
    <section
      className="panel"
      data-guidance-section="funding-offer"
      tabIndex={-1}
    >
      <div className="panel-title">
        STARTUP FINANCE
        <span className="chip">{stageLabel(capital.stage)}</span>
      </div>
      <div>
        {round ? (
          <RoundLifecycle
            day={day}
            capital={capital}
            round={round}
            rules={rules}
            act={act}
          />
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            <div>
              <span className="chip pos">READY</span> Investor materials have
              not been started.
            </div>
            <div className="dim">
              Start a round to prepare one exact valuation snapshot and two
              comparable term sheets.
            </div>
          </div>
        )}
      </div>
      {canStart ? (
        <button
          className="btn-primary"
          data-finance-action="start-round"
          type="button"
          style={{ marginTop: 12 }}
          onClick={() => act({ type: 'startFundingRound', stage: nextStage })}
        >
          START {stageLabel(nextStage).toUpperCase()} ROUND
        </button>
      ) : null}
      {!round && !canStart ? (
        <div className="dim" style={{ marginTop: 12 }}>
          No further startup round is available under this ruleset.
        </div>
      ) : null}
    </section>
  );
}

function RoundLifecycle({
  day,
  capital,
  round,
  rules,
  act,
}: {
  readonly day: number;
  readonly capital: Readonly<CompanyCapitalState>;
  readonly round: Readonly<FundingRound>;
  readonly rules: Readonly<FinanceRules['startupRounds']>;
  readonly act: Act;
}) {
  switch (round.status) {
    case 'preparing':
      return (
        <PreparingRound
          day={day}
          round={round}
          preparationDays={rules.preparationDays}
        />
      );
    case 'open':
      return (
        <OpenFundingRound day={day} capital={capital} round={round} act={act} />
      );
    case 'accepted':
      return <AcceptedRound capital={capital} round={round} />;
    case 'failed':
      return <FailedRound day={day} capital={capital} round={round} />;
  }
}

function RoundHeading({
  round,
  status,
  statusClass = '',
}: {
  readonly round: Readonly<FundingRound>;
  readonly status: string;
  readonly statusClass?: string;
}) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        gap: 8,
        alignItems: 'center',
        flexWrap: 'wrap',
      }}
    >
      <strong>{stageLabel(round.stage).toUpperCase()} ROUND</strong>
      <span
        className={`chip ${statusClass}`}
        aria-live="polite"
        aria-atomic="true"
      >
        {status}
      </span>
    </div>
  );
}

function PreparingRound({
  day,
  round,
  preparationDays,
}: {
  readonly day: number;
  readonly round: Readonly<FundingRound>;
  readonly preparationDays: number;
}) {
  const publishDay = round.openedDay + preparationDays;
  const elapsed = Math.min(preparationDays, Math.max(0, day - round.openedDay));
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <RoundHeading round={round} status="PREPARING" statusClass="warn" />
      <progress
        aria-label={`${stageLabel(round.stage)} round preparation`}
        value={elapsed}
        max={preparationDays}
      />
      <div>
        Offers publish on D{publishDay}. The round closes on D{round.closesDay}.
      </div>
      <div className="dim">
        Advance the simulation to lock the public finance snapshot and investor
        terms.
      </div>
    </div>
  );
}

function selectedOfferId(form: HTMLFormElement): string | undefined {
  const control = form.elements.namedItem('offerId') as RadioNodeList | null;
  return control?.value || undefined;
}

export function OpenFundingRound({
  day,
  capital,
  round,
  act,
}: {
  readonly day: number;
  readonly capital: Readonly<CompanyCapitalState>;
  readonly round: Readonly<FundingRound>;
  readonly act: Act;
}) {
  const offerRows = round.offers.map((offer) => ({
    offer,
    projection: buildFundingRoundProjection({
      day,
      capital,
      roundId: round.id,
      offerId: offer.id,
    }),
  }));
  const availableOffers = offerRows.filter(
    ({ projection }) => projection.kind === 'ready',
  );
  const defaultOfferId = availableOffers[0]?.offer.id;

  const acceptSelectedOffer = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const offerId = selectedOfferId(event.currentTarget);
    const selected = offerRows.find(({ offer }) => offer.id === offerId);
    if (selected?.projection.kind === 'ready') {
      act({ type: 'acceptFunding', offerId: selected.offer.id });
    }
  };

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <RoundHeading round={round} status="OFFERS OPEN" statusClass="pos" />
      <div>
        Select one term sheet. Each card uses the same published snapshot and
        canonical finance laws.
      </div>
      <form aria-label="Open funding offers" onSubmit={acceptSelectedOffer}>
        <fieldset>
          <legend>SELECT AN INVESTOR OFFER</legend>
          <div style={{ display: 'grid', gap: 12 }}>
            {offerRows.map(({ offer, projection }) => {
              const unavailable = projection.kind === 'unavailable';
              return (
                <div
                  key={`${offer.id}:${defaultOfferId ?? 'none'}`}
                  style={{
                    border: '1px solid #1d2635',
                    borderRadius: 8,
                    padding: 12,
                    background: '#101623',
                  }}
                >
                  <label
                    htmlFor={`funding-offer-${offer.id}`}
                    style={{
                      display: 'flex',
                      gap: 8,
                      alignItems: 'center',
                      flexWrap: 'wrap',
                    }}
                  >
                    <input
                      id={`funding-offer-${offer.id}`}
                      name="offerId"
                      type="radio"
                      value={offer.id}
                      defaultChecked={offer.id === defaultOfferId}
                      disabled={unavailable}
                      required={!unavailable}
                    />
                    <strong>{offer.investorId}</strong>
                    <span className="num">
                      {money(totalInvestment(offer))} total
                    </span>
                    {unavailable ? (
                      <span className="chip neg">UNAVAILABLE</span>
                    ) : null}
                  </label>
                  <FundingOfferProjection
                    day={day}
                    capital={capital}
                    round={round}
                    offer={offer}
                    projection={projection}
                    initiallyOpen={offer.id === defaultOfferId}
                  />
                </div>
              );
            })}
          </div>
        </fieldset>
        {availableOffers.length > 0 ? (
          <button
            className="btn-primary"
            data-guidance-control="accept-funding"
            type="submit"
            style={{ marginTop: 12 }}
          >
            ACCEPT SELECTED OFFER
          </button>
        ) : (
          <div className="neg" style={{ marginTop: 12 }}>
            No term sheet can be accepted. Review the reason on each offer.
          </div>
        )}
      </form>
    </div>
  );
}

function FailedRound({
  day,
  capital,
  round,
}: {
  readonly day: number;
  readonly capital: Readonly<CompanyCapitalState>;
  readonly round: Readonly<FundingRound>;
}) {
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <RoundHeading round={round} status="ROUND FAILED" statusClass="neg" />
      <div>Closed without funding after D{round.closesDay}.</div>
      <div className="dim">
        The cap table did not change. A new {stageLabel(round.stage)} process
        can use a fresh public snapshot.
      </div>
      {round.offers.length > 0 ? (
        <details>
          <summary>REVIEW EXPIRED OFFERS</summary>
          <div style={{ display: 'grid', gap: 12, marginTop: 10 }}>
            {round.offers.map((offer) => (
              <FundingOfferProjection
                key={offer.id}
                day={day}
                capital={capital}
                round={round}
                offer={offer}
                initiallyOpen={false}
              />
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}

function AcceptedRound({
  capital,
  round,
}: {
  readonly capital: Readonly<CompanyCapitalState>;
  readonly round: Readonly<FundingRound>;
}) {
  const agreement = capital.acceptedAgreements.find(
    ({ offer }) => offer.roundId === round.id,
  );
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <RoundHeading round={round} status="ROUND ACCEPTED" statusClass="pos" />
      {agreement ? (
        <>
          <div>
            Accepted <strong>{agreement.offer.investorId}</strong> terms for up
            to{' '}
            <span className="num">
              {money(totalInvestment(agreement.offer))}
            </span>{' '}
            across the accepted agreement.
          </div>
          <TableRegion label="Accepted funding tranches">
            <table className="data-table">
              <caption>Accepted tranche status</caption>
              <thead>
                <tr>
                  <th>TRANCHE</th>
                  <th>CONDITION</th>
                  <th className="num">INVESTMENT</th>
                  <th>STATUS</th>
                </tr>
              </thead>
              <tbody>
                {agreement.offer.tranches.map((tranche) => {
                  const funded = agreement.fundedTrancheIds.includes(
                    tranche.id,
                  );
                  const cancelled = agreement.cancelledTrancheIds.includes(
                    tranche.id,
                  );
                  const status = funded
                    ? tranche.condition.kind === 'on-close'
                      ? 'FUNDED ON CLOSE'
                      : 'FUNDED'
                    : cancelled
                      ? 'CANCELLED'
                      : 'PENDING';
                  return (
                    <tr key={tranche.id}>
                      <td>{tranche.id}</td>
                      <td>{fundingCondition(tranche)}</td>
                      <td className="num">{money(tranche.investment)}</td>
                      <td>{status}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableRegion>
          <div>
            Board: {agreement.offer.governance.founderSeats} founder /{' '}
            {agreement.offer.governance.investorSeats} investor /{' '}
            {agreement.offer.governance.independentSeats} independent.
          </div>
        </>
      ) : (
        <div className="neg">
          This compatibility save has no accepted agreement detail.
        </div>
      )}
    </div>
  );
}

function totalInvestment(offer: Readonly<FundingRoundOffer>): number {
  return offer.tranches.reduce(
    (total, tranche) => total + tranche.investment,
    0,
  );
}

function FundingOfferProjection({
  day,
  capital,
  round,
  offer,
  projection: suppliedProjection,
  initiallyOpen,
}: {
  readonly day: number;
  readonly capital: Readonly<CompanyCapitalState>;
  readonly round: Readonly<FundingRound>;
  readonly offer: Readonly<FundingRoundOffer>;
  readonly projection?: FundingRoundProjection;
  readonly initiallyOpen: boolean;
}) {
  const projection: FundingRoundProjection =
    suppliedProjection ??
    buildFundingRoundProjection({
      day,
      capital,
      roundId: round.id,
      offerId: offer.id,
    });
  if (projection.kind === 'unavailable') {
    return <div className="dim">{projection.reason}</div>;
  }
  return (
    <FundingProjectionDetails
      view={projection.view}
      initiallyOpen={initiallyOpen}
    />
  );
}

function percentExact(fraction: number): string {
  return `${(fraction * 100).toFixed(2)}%`;
}

function runway(days: number | null): string {
  return days === null ? 'unbounded' : `${days.toFixed(1)} days`;
}

function ratio(value: number): string {
  return `${(value * 100).toFixed(2)}%`;
}

function FundingProjectionDetails({
  view,
  initiallyOpen,
}: {
  readonly view: FundingRoundView;
  readonly initiallyOpen: boolean;
}) {
  return (
    <details open={initiallyOpen} style={{ marginTop: 10 }}>
      <summary>
        REVIEW {view.investorId} TERMS · {money(view.terms.investment)} TOTAL
      </summary>
      <div style={{ display: 'grid', gap: 14, marginTop: 12 }}>
        <ProjectionSnapshot view={view} />
        <ProjectionValuation view={view} />
        <ProjectionRunway view={view} />
        <ProjectionTerms view={view} />
        <ProjectionCapTable view={view} />
        <ProjectionTranches view={view} />
        <ProjectionExit view={view} />
      </div>
    </details>
  );
}

function MetricGrid({ children }: { readonly children: ReactNode }) {
  return (
    <dl
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
        gap: 8,
        margin: 0,
      }}
    >
      {children}
    </dl>
  );
}

function Metric({
  label,
  value,
}: {
  readonly label: string;
  readonly value: ReactNode;
}) {
  return (
    <div>
      <dt className="dim">{label}</dt>
      <dd className="num" style={{ margin: 0 }}>
        {value}
      </dd>
    </div>
  );
}

function ProjectionSnapshot({ view }: { readonly view: FundingRoundView }) {
  const snapshot = view.financeSnapshot;
  return (
    <section aria-label="Published finance snapshot">
      <div className="panel-title">PUBLIC FINANCE SNAPSHOT</div>
      <MetricGrid>
        <Metric
          label="Revenue run rate"
          value={money(snapshot.revenueRunRate)}
        />
        <Metric label="Gross margin" value={ratio(snapshot.grossMargin)} />
        <Metric label="Growth" value={ratio(snapshot.growth)} />
        <Metric label="Weekly active users" value={num(snapshot.wau)} />
        <Metric label="Monthly active users" value={num(snapshot.mau)} />
        <Metric label="Retention" value={ratio(snapshot.retention)} />
        <Metric
          label="Research assets"
          value={money(snapshot.researchAssetValue)}
        />
        <Metric
          label="Frontier position"
          value={ratio(snapshot.frontierPosition)}
        />
        <Metric label="Risk" value={ratio(snapshot.risk)} />
        <Metric label="Cash" value={money(snapshot.cash)} />
        <Metric
          label="Recurring burn/day"
          value={money(snapshot.recurringBurn)}
        />
      </MetricGrid>
    </section>
  );
}

function ProjectionValuation({ view }: { readonly view: FundingRoundView }) {
  return (
    <section aria-label="Valuation explanation">
      <div className="panel-title">VALUATION RANGE</div>
      <MetricGrid>
        <Metric label="Low" value={money(view.valuation.low)} />
        <Metric label="Base" value={money(view.valuation.base)} />
        <Metric label="High" value={money(view.valuation.high)} />
      </MetricGrid>
      <details style={{ marginTop: 8 }}>
        <summary>VALUATION REASONS</summary>
        <ul>
          {view.valuation.reasons.map((reason, index) => (
            <li key={`${reason.source}-${index}`}>
              {reason.label}:{' '}
              <span className="num">{signedMoney(reason.amount)}</span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

function ProjectionRunway({ view }: { readonly view: FundingRoundView }) {
  return (
    <section aria-label="Runway projection">
      <div className="panel-title">RUNWAY</div>
      <MetricGrid>
        <Metric label="Current" value={runway(view.runway.currentDays)} />
        <Metric label="After close" value={runway(view.runway.immediateDays)} />
        <Metric
          label="After all milestones"
          value={runway(view.runway.fullyFundedDays)}
        />
      </MetricGrid>
    </section>
  );
}

function ProjectionTerms({ view }: { readonly view: FundingRoundView }) {
  return (
    <section aria-label="Legal and governance terms">
      <div className="panel-title">TERMS AND GOVERNANCE</div>
      <MetricGrid>
        <Metric
          label="Pre-money valuation"
          value={money(view.terms.preMoneyValuation)}
        />
        <Metric label="Investment" value={money(view.terms.investment)} />
        <Metric
          label="Post-money valuation"
          value={money(view.terms.postMoneyValuation)}
        />
        <Metric
          label="Price per share"
          value={`$${view.terms.pricePerShare.toFixed(4)}`}
        />
        <Metric
          label="Liquidation preference"
          value={`${view.terms.liquidationPreference.multiple}x ${view.terms.liquidationPreference.participation}`}
        />
        <Metric label="Anti-dilution" value={view.terms.antiDilution} />
      </MetricGrid>
      <div style={{ marginTop: 8 }}>
        Board: {view.governance.founderSeats} founder /{' '}
        {view.governance.investorSeats} investor /{' '}
        {view.governance.independentSeats} independent.
      </div>
      <div className="panel-title" style={{ marginTop: 8 }}>
        PROTECTED DECISIONS
      </div>
      {view.protectedDecisions.length > 0 ? (
        <ul>
          {view.protectedDecisions.map((decision) => (
            <li key={decision}>{decision}</li>
          ))}
        </ul>
      ) : (
        <div className="dim">None</div>
      )}
    </section>
  );
}

function ownershipByHolder(
  ownership: OwnershipBreakdown,
): ReadonlyMap<string, number> {
  return new Map(
    ownership.positions.map((position) => [
      position.holderId,
      position.ownershipFraction,
    ]),
  );
}

function ProjectionCapTable({ view }: { readonly view: FundingRoundView }) {
  const before = ownershipByHolder(view.capTable.before);
  const proFormaPreMoney = ownershipByHolder(view.capTable.proFormaPreMoney);
  const immediate = ownershipByHolder(view.capTable.immediate);
  const fullyFunded = ownershipByHolder(view.capTable.fullyFunded);
  const holders = [
    ...new Set([
      ...before.keys(),
      ...proFormaPreMoney.keys(),
      ...immediate.keys(),
      ...fullyFunded.keys(),
    ]),
  ];
  return (
    <section aria-label="Cap table and dilution projection">
      <div className="panel-title">CAP TABLE AND DILUTION</div>
      <div style={{ marginBottom: 8 }}>
        Founder dilution:{' '}
        <span className="num">{percentExact(view.dilution.immediate)}</span> on
        close /{' '}
        <span className="num">{percentExact(view.dilution.fullyFunded)}</span>{' '}
        after all milestones.
      </div>
      {view.optionPool ? (
        <section aria-label="Option pool top-up" style={{ marginBottom: 12 }}>
          <div className="panel-title">OPTION POOL TOP-UP</div>
          <MetricGrid>
            <Metric
              label="Target pre-money ownership"
              value={percentExact(
                view.optionPool.targetPreMoneyOwnershipFraction,
              )}
            />
            <Metric
              label="Added option shares"
              value={view.optionPool.addedShares.toLocaleString('en-US')}
            />
            <Metric
              label="Dilution borne by"
              value={view.optionPool.dilutionBearerHolderIds.join(', ')}
            />
          </MetricGrid>
        </section>
      ) : null}
      <TableRegion label="Projected cap table">
        <table className="data-table">
          <caption>Projected cap table</caption>
          <thead>
            <tr>
              <th>HOLDER</th>
              <th className="num">BEFORE</th>
              <th className="num">PRO FORMA PRE-MONEY</th>
              <th className="num">ON CLOSE</th>
              <th className="num">ALL MILESTONES</th>
            </tr>
          </thead>
          <tbody>
            {holders.map((holderId) => (
              <tr key={holderId}>
                <td>{holderId}</td>
                <td className="num">
                  {percentExact(before.get(holderId) ?? 0)}
                </td>
                <td className="num">
                  {percentExact(proFormaPreMoney.get(holderId) ?? 0)}
                </td>
                <td className="num">
                  {percentExact(immediate.get(holderId) ?? 0)}
                </td>
                <td className="num">
                  {percentExact(fullyFunded.get(holderId) ?? 0)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableRegion>
    </section>
  );
}

function milestoneCondition(tranche: FundingTrancheView): string {
  if (tranche.kind === 'on-close') return 'On close';
  const comparator = tranche.comparator === 'at-least' ? '≥' : '≤';
  return `${tranche.metricId} ${comparator} ${num(tranche.threshold)} by D${tranche.deadlineDay}`;
}

function fundingCondition(
  tranche: Readonly<FundingRoundOffer['tranches'][number]>,
): string {
  if (tranche.condition.kind === 'on-close') return 'On close';
  const milestone = tranche.condition.milestone;
  const comparator = milestone.comparator === 'at-least' ? '≥' : '≤';
  return `${milestone.metricId} ${comparator} ${num(milestone.threshold)} by D${milestone.deadlineDay}`;
}

function ProjectionTranches({ view }: { readonly view: FundingRoundView }) {
  return (
    <section aria-label="Funding tranches and deadlines">
      <div className="panel-title">TRANCHES</div>
      <TableRegion label="Offer tranches and deadlines">
        <table className="data-table">
          <caption>Offer tranches and deadlines</caption>
          <thead>
            <tr>
              <th>TRANCHE</th>
              <th>CONDITION</th>
              <th className="num">INVESTMENT</th>
            </tr>
          </thead>
          <tbody>
            {view.tranches.map((tranche) => (
              <tr key={tranche.id}>
                <td>{tranche.id}</td>
                <td>{milestoneCondition(tranche)}</td>
                <td className="num">{money(tranche.investment)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableRegion>
      <div style={{ marginTop: 8 }}>
        Offer expires D{view.deadlines.offerExpiresDay}. Round closes D
        {view.deadlines.roundClosesDay}.
      </div>
    </section>
  );
}

function ProjectionExit({ view }: { readonly view: FundingRoundView }) {
  return (
    <section aria-label="Exit payout example">
      <div className="panel-title">EXIT EXAMPLE</div>
      <div>
        At a <span className="num">{money(view.exitExample.proceeds)}</span>{' '}
        company exit, each preferred class chooses its canonical election.
      </div>
      <div className="dim" style={{ marginTop: 6 }}>
        Elections:{' '}
        {view.exitExample.elections
          .map((election) => `${election.securityClassId} ${election.election}`)
          .join(', ') || 'common only'}
      </div>
      <TableRegion label="Exit payout example">
        <table className="data-table">
          <caption>Exit payout example</caption>
          <thead>
            <tr>
              <th>HOLDER</th>
              <th>SECURITY</th>
              <th className="num">PAYOUT</th>
            </tr>
          </thead>
          <tbody>
            {view.exitExample.payouts.map((payout, index) => (
              <tr key={`${payout.holderId}-${payout.securityClassId}-${index}`}>
                <td>{payout.holderId}</td>
                <td>{payout.securityClassId}</td>
                <td className="num">{money(payout.amount)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={2}>TOTAL</th>
              <td className="num">{money(view.exitExample.totalPayout)}</td>
            </tr>
          </tfoot>
        </table>
      </TableRegion>
    </section>
  );
}

function TableRegion({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      style={{ overflowX: 'auto', marginTop: 8 }}
    >
      {children}
    </div>
  );
}

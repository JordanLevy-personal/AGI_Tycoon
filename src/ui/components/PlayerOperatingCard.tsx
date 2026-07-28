import { money, num, pct, signed, signedMoney, tokens } from '../format';
import { buildPlayerOperatingCard } from '../playerOperatingCard';
import { useGame, useToday } from '../store';
import { LabLink } from './LabProfile';
import {
  CARD_BOOKS_HEADING_STYLE,
  CARD_CAPITAL_STYLE,
  CARD_HEADER_STYLE,
  CARD_OPERATIONS_STYLE,
  CARD_ROW_STYLE,
  CARD_STYLE,
  CARD_VITALS_STYLE,
} from './operatingCard';

/**
 * Your lab, on the rival cards' shape, at the head of their row.
 *
 * A rival's CORE/PROGRAM pair has no player equivalent — you have no fixed
 * archetype and no autonomous policy switching — so the pair collapses to the
 * one thing that plays the same role: the guidance focus you chose.
 */
export function PlayerOperatingCard() {
  const state = useGame((store) => store.state);
  const dailySeries = useGame((store) => store.dailySeries);
  const guidanceFocus = useGame((store) => store.guidanceFocus);
  const latestReport = useGame((store) => store.reports.at(-1));
  const { day: lastDay } = useToday();
  const card = buildPlayerOperatingCard({
    state,
    lastDay,
    dailySeries,
    latestReport,
    guidanceFocus,
  });
  const operations = card.operations;
  const capital = card.capital;

  return (
    <section className="panel player-operating-card" style={CARD_STYLE}>
      <div style={CARD_HEADER_STYLE}>
        <div>
          <div className="panel-title">
            <LabLink actorId="player" label={card.lab} />{' '}
            <span className="chip pos">YOU</span>
          </div>
          <div className="dim">{card.tagline}</div>
        </div>
        <div style={{ display: 'grid', gap: 4, justifyItems: 'end' }}>
          <div className="dim">FOCUS</div>
          <div className="chip pos">{card.focusChip}</div>
        </div>
      </div>

      <div>
        <div>{card.flagship.model}</div>
        <div className="num" style={{ fontSize: 28 }}>
          {num(card.flagship.capability)}
        </div>
        <div className="num dim">{money(card.flagship.price)}/1M tokens</div>
      </div>

      <div style={CARD_VITALS_STYLE}>
        <div>
          <div className="dim">SHARE</div>
          <div className="num">
            {card.share === undefined ? '--' : `${(card.share * 100).toFixed(1)}%`}
          </div>
          <div className="dim">
            {card.strongestSegment
              ? `${card.strongestSegment.segment} ${(card.strongestSegment.share * 100).toFixed(1)}%`
              : 'segment --'}
          </div>
        </div>
        <div>
          <div className="dim">TRUST</div>
          <div className="num">{num(card.trust)}</div>
          <div className={`dim ${card.trustTone}`} title={card.trustReason}>
            {card.trustDelta === undefined
              ? 'awaiting tick'
              : `${signed(card.trustDelta)} today`}
          </div>
        </div>
        <div>
          <div className="dim">UPTIME</div>
          <div className="num">
            {card.uptime === undefined ? '--' : pct(card.uptime)}
          </div>
          <div className="dim">30d delivered</div>
        </div>
        <div>
          <div className="dim">ECOSYSTEM</div>
          <div className="num">{num(card.ecosystem)}</div>
        </div>
        <div>
          <div className="dim">CASH</div>
          <div className="num">{money(card.cash)}</div>
        </div>
        <div>
          <div className="dim">FLEET</div>
          <div className="num">{num(card.fleet)}</div>
        </div>
        <div>
          <div className="dim">ASSETS</div>
          <div className="num">{card.dataCount} data</div>
          <div className="dim">{card.researchCount} R&amp;D</div>
        </div>
        <div>
          <div className="dim">VALUE</div>
          <div className="num">{money(card.valuation)}</div>
        </div>
        <div>
          <div className="dim">FOUNDER</div>
          <div className="num">{pct(card.ownershipFraction)}</div>
        </div>
        <div>
          <div className="dim">RUNWAY</div>
          <div className="num">
            {card.runwayQuarters === undefined
              ? '--'
              : card.runwayQuarters === null
                ? 'not burning'
                : `${card.runwayQuarters.toFixed(1)} qtrs`}
          </div>
        </div>
      </div>

      <div style={CARD_OPERATIONS_STYLE}>
        <div className="panel-title">LIVE OPERATIONS</div>
        {operations ? (
          <>
            <div>
              <div style={CARD_ROW_STYLE}>
                <span className="dim">SERVICE</span>
                <span className={`num ${operations.degraded ? 'warn' : 'pos'}`}>
                  {pct(operations.servedFraction)} served
                </span>
              </div>
              <div className="dim">
                {tokens(operations.servedTokens)} /{' '}
                {tokens(operations.demandTokens)} demand
              </div>
            </div>
            <div>
              <div style={CARD_ROW_STYLE}>
                <span className="dim">COMPUTE</span>
                <span className="num">{num(operations.gpusServing)} serving</span>
              </div>
              <div className="dim">
                {num(operations.idleGpus)} idle ·{' '}
                {num(operations.reservedGpus)} training
              </div>
            </div>
            <div>
              <div style={CARD_ROW_STYLE}>
                <span className="dim">REVENUE</span>
                <span className="num pos">
                  {money(operations.revenueToday)}/day
                </span>
              </div>
              <div className={`num ${operations.netToday >= 0 ? 'pos' : 'neg'}`}>
                NET {signedMoney(operations.netToday)}/day
              </div>
            </div>
          </>
        ) : (
          <div className="dim">Awaiting first operating day</div>
        )}
      </div>

      {card.dataProgram ? (
        <div className="dim">DATA · {card.dataProgram}</div>
      ) : null}

      {capital ? (
        <div style={CARD_CAPITAL_STYLE}>
          <div style={CARD_BOOKS_HEADING_STYLE}>
            <div className="panel-title">CAPITAL</div>
            <div className="num dim">
              Q{capital.quarter} books · D{capital.closedDay}
            </div>
          </div>
          <div className={`num ${capital.realizedNet >= 0 ? 'pos' : 'neg'}`}>
            {capital.realizedNet >= 0 ? 'PROFIT ' : 'BURN '}
            {money(Math.abs(capital.realizedNet))}
          </div>
          <div className="dim">
            {money(capital.revenue)} revenue ·{' '}
            {money(capital.recurringCostsTotal)} recurring cost
          </div>
        </div>
      ) : null}
    </section>
  );
}

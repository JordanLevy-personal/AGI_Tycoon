import { buildMarketBoard } from '../marketBoard';
import { money, num, pct, price, tokens } from '../format';
import { useGame, useToday } from '../store';
import { LabLink } from './LabProfile';

const STATUS_LABEL: Record<string, string> = {
  windingDown: 'WINDING DOWN',
  exited: 'EXITED',
};

/** Anything under a nine is a lab turning customers away. */
function _uptimeTone(uptime: number): string {
  if (uptime >= 0.99) return 'pos';
  if (uptime >= 0.9) return 'warn';
  return 'neg';
}

/** You and the field on one row shape — the at-a-glance "how am I doing
 * against these people" the rival cards could never give. */
export function MarketBoard() {
  const state = useGame((store) => store.state);
  const { day: lastDay } = useToday();
  const dailySeries = useGame((store) => store.dailySeries);
  const rows = buildMarketBoard(state, lastDay, dailySeries);

  return (
    <div className="market-board-scroll">
      <table className="data-table market-board">
        <thead>
          <tr>
            <th>LAB</th>
            <th>FLAGSHIP</th>
            <th className="num">CAP</th>
            <th className="num">PRICE</th>
            <th className="num">CAP/$</th>
            <th className="num">SERVED</th>
            <th className="num">SHARE</th>
            <th className="num">REV/DAY</th>
            <th className="num">GPUS</th>
            <th className="num">TRUST</th>
            <th className="num">UPTIME</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.actorId}
              className={row.isPlayer ? 'market-board-you' : undefined}
            >
              <td>
                <span className="lab-swatch" style={{ background: row.color }} aria-hidden="true" />
                <LabLink actorId={row.actorId} label={row.lab} />
                {row.isPlayer ? <span className="chip pos">YOU</span> : null}
                {STATUS_LABEL[row.status] ? (
                  <span className="chip warn">{STATUS_LABEL[row.status]}</span>
                ) : null}
              </td>
              <td className="dim">{row.model}</td>
              <td className="num">{row.capability.toFixed(1)}</td>
              <td className="num">{price(row.price)}</td>
              <td className="num">{row.capabilityPerDollar.toFixed(2)}</td>
              <td className="num">{tokens(row.servedTokens)}</td>
              <td className="num">{(row.share * 100).toFixed(1)}%</td>
              <td className="num">{money(row.revenuePerDay)}</td>
              <td className="num">{num(row.gpus)}</td>
              <td className="num">{num(row.trust)}</td>
              <td className={`num ${_uptimeTone(row.uptime)}`}>{pct(row.uptime)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

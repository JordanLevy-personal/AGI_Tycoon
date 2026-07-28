import { buildMarketBoard } from '../marketBoard';
import { money, num, tokens } from '../format';
import { useGame } from '../store';

const STATUS_LABEL: Record<string, string> = {
  windingDown: 'WINDING DOWN',
  exited: 'EXITED',
};

/** You and the field on one row shape — the at-a-glance "how am I doing
 * against these people" the rival cards could never give. */
export function MarketBoard() {
  const state = useGame((store) => store.state);
  const lastDay = useGame((store) => store.lastDay);
  const rows = buildMarketBoard(state, lastDay);

  return (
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
              {row.lab}
              {row.isPlayer ? <span className="chip pos">YOU</span> : null}
              {STATUS_LABEL[row.status] ? (
                <span className="chip warn">{STATUS_LABEL[row.status]}</span>
              ) : null}
            </td>
            <td className="dim">{row.model}</td>
            <td className="num">{row.capability.toFixed(1)}</td>
            <td className="num">{money(row.price)}</td>
            <td className="num">{row.capabilityPerDollar.toFixed(2)}</td>
            <td className="num">{tokens(row.servedTokens)}</td>
            <td className="num">{(row.share * 100).toFixed(1)}%</td>
            <td className="num">{money(row.revenuePerDay)}</td>
            <td className="num">{num(row.gpus)}</td>
            <td className="num">{num(row.trust)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

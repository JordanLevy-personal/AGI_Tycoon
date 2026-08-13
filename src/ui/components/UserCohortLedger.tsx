import { num, pct, signed } from '../format';
import type { UserCohortView } from '../usersDataView';

export interface UserCohortLedgerProps {
  readonly cohorts: readonly UserCohortView[];
}

function effectsText(effects: Readonly<Record<string, number>>): string {
  return Object.entries(effects)
    .map(([metric, value]) => `${metric} ${signed(value, 3)}`)
    .join(' · ');
}

export function UserCohortLedger({ cohorts }: UserCohortLedgerProps) {
  return (
    <section className="panel">
      <div className="users-data-scroll">
        <table className="data-table">
          <caption>USER COHORT LEDGER</caption>
          <thead>
            <tr>
              <th>SEGMENT / MODEL</th>
              <th className="num">USERS</th>
              <th className="num">ACTIVE TODAY</th>
              <th className="num">WAU</th>
              <th className="num">MAU</th>
              <th className="num">ACQUIRED</th>
              <th className="num">SWITCHED IN</th>
              <th className="num">SWITCHED OUT</th>
              <th className="num">CHURNED</th>
              <th className="num">LOYALTY</th>
              <th className="num">SATISFACTION</th>
              <th className="num">AWARENESS</th>
              <th className="num">SWITCHING FRICTION</th>
              <th>WHY</th>
            </tr>
          </thead>
          <tbody>
            {cohorts.map((cohort) => {
              const users = cohort.users;
              const activeToday = cohort.activeToday;
              const wau = cohort.wau;
              const mau = cohort.mau;
              const acquired = cohort.flow.acquired;
              const switchedIn = cohort.flow.switchedIn;
              const switchedOut = cohort.flow.switchedOut;
              const churned = cohort.flow.churned;
              const loyalty = cohort.loyalty;
              const satisfaction = cohort.satisfaction;
              const awareness = cohort.awareness;
              const switchingFriction = cohort.switchingFriction;
              const reasonTerms = cohort.reasonTerms;
              return (
                <tr key={cohort.cohortId}>
                  <th scope="row">
                    <div>{cohort.segmentId}</div>
                    <div className="dim">
                      {cohort.modelLabel} · {cohort.subscriptionPlanId}
                    </div>
                  </th>
                  <td className="num">{num(users, 0)}</td>
                  <td className="num">{num(activeToday, 0)}</td>
                  <td className="num">{num(wau, 0)}</td>
                  <td className="num">{num(mau, 0)}</td>
                  <td className="num pos">{num(acquired, 0)}</td>
                  <td className="num pos">{num(switchedIn, 0)}</td>
                  <td className="num neg">{num(switchedOut, 0)}</td>
                  <td className="num neg">{num(churned, 0)}</td>
                  <td className="num">{pct(loyalty)}</td>
                  <td className="num">{pct(satisfaction)}</td>
                  <td className="num">{pct(awareness)}</td>
                  <td className="num">{pct(switchingFriction)}</td>
                  <td>
                    {reasonTerms.length === 0 ? (
                      <span className="dim">no settled terms</span>
                    ) : (
                      <details>
                        <summary>{reasonTerms.length} stored terms</summary>
                        <ul>
                          {reasonTerms.map((reason, index) => (
                            <li
                              key={`${reason.category}:${reason.sourceKind}:${reason.sourceId}:${index}`}
                            >
                              <div>{reason.message}</div>
                              <div className="num dim">
                                {reason.sourceKind} · signal {num(reason.signal, 3)} ·{' '}
                                {effectsText(reason.effects)}
                              </div>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {cohorts.length === 0 ? (
        <div className="dim">No users are allocated to this lab.</div>
      ) : null}
    </section>
  );
}

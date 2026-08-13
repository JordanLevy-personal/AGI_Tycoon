import type { QuarterReport } from '../engine/types';

export interface PlayerQuarterFinancials {
  revenue: number;
  recurringCostsTotal: number;
  realizedNet: number;
  netBurn: number;
  /** `null` means the quarter was not burning. */
  runwayQuarters: number | null;
}

const RECURRING_CASH_SOURCES = new Set([
  'opex',
  'research',
  'talent:salary',
  'rent',
  'dataLicenses',
]);

/**
 * One shared UI projection of the player's canonical quarter settlement.
 *
 * The trace fallback keeps pre-Cycle-11 reports readable, but deliberately
 * includes only serving revenue and recurring costs. Funding, GPU capex, and
 * data acquisitions remain visible in cash-flow traces without becoming P&L.
 */
export function playerQuarterFinancials(
  report: QuarterReport,
): PlayerQuarterFinancials {
  const player = report.actorFinance?.find(
    (entry) => entry.actorId === 'player',
  );
  if (player) {
    return {
      revenue: player.revenue,
      recurringCostsTotal: player.recurringCostsTotal,
      realizedNet: player.realizedNet,
      netBurn: player.netBurn,
      runwayQuarters: player.runwayQuarters,
    };
  }

  const cash = report.traces.find(
    (trace) => trace.metric === 'cash',
  );
  const revenue =
    cash?.contributions
      .filter((entry) => entry.source.startsWith('serving:'))
      .reduce((sum, entry) => sum + entry.amount, 0) ?? 0;
  const recurringCostsTotal =
    cash?.contributions
      .filter(
        (entry) =>
          entry.amount < 0 &&
          (RECURRING_CASH_SOURCES.has(entry.source) ||
            entry.source.startsWith('research:')),
      )
      .reduce((sum, entry) => sum - entry.amount, 0) ?? 0;
  const realizedNet = revenue - recurringCostsTotal;
  const netBurn = Math.max(0, -realizedNet);
  const runwayQuarters =
    netBurn > 0
      ? Math.max(0, cash?.after ?? 0) / netBurn
      : null;

  return {
    revenue,
    recurringCostsTotal,
    realizedNet,
    netBurn,
    runwayQuarters,
  };
}

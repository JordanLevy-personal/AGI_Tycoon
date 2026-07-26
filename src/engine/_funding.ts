import {
  HYPE_VALUATION_WEIGHT,
  MIN_VALUATION,
  OFFER_EQUITY_FRACTION,
  OFFER_HYPE_THRESHOLD,
  OFFER_RUNWAY_THRESHOLD,
  REVENUE_MULTIPLE,
} from './constants';
import type {
  FundingOffer,
  QuarterFinanceLedger,
} from './types';

/** Positive realized expenses booked during one completed quarter. Keeping the
 * streams named prevents a caller from silently dropping rent or licenses from
 * runway math. */
export interface QuarterRecurringCosts {
  opex: number;
  research: number;
  rent: number;
  dataLicenses: number;
}

export interface QuarterFinanceInput {
  quarterRevenue: number;
  recurringCosts: QuarterRecurringCosts;
  hype: number;
  cash: number;
  lastRoundValuation?: number;
}

export interface QuarterFinanceSettlement {
  valuation: number;
  recurringCostsTotal: number;
  realizedNet: number;
  netBurn: number;
  /** `null` is a JSON-safe unbounded runway for a non-burning quarter. */
  runwayQuarters: number | null;
  offer?: FundingOffer;
}

export function emptyQuarterFinanceLedger(
  quarter: number,
  complete = true,
): QuarterFinanceLedger {
  return {
    quarter,
    complete,
    revenue: 0,
    opex: 0,
    research: 0,
    rent: 0,
    dataLicenses: 0,
  };
}

/** Purely add one realized day to a quarter book. */
export function accrueQuarterFinance(
  ledger: QuarterFinanceLedger,
  day: {
    revenue: number;
    opex: number;
    research: number;
    rent: number;
    dataLicenses: number;
  },
): QuarterFinanceLedger {
  return {
    quarter: ledger.quarter,
    complete: ledger.complete,
    revenue: ledger.revenue + day.revenue,
    opex: ledger.opex + day.opex,
    research: ledger.research + day.research,
    rent: ledger.rent + day.rent,
    dataLicenses: ledger.dataLicenses + day.dataLicenses,
  };
}

export function computeValuation(quarterRevenue: number, hype: number): number {
  return Math.max(
    MIN_VALUATION,
    4 * quarterRevenue * REVENUE_MULTIPLE * (1 + (hype / 100) * HYPE_VALUATION_WEIGHT),
  );
}

export function maybeGenerateOffer(
  valuation: number,
  hype: number,
  cash: number,
  netBurn: number,
  lastRoundValuation?: number,
): FundingOffer | undefined {
  const runway = netBurn > 0 ? cash / netBurn : Infinity;
  if (
    cash > 0 &&
    hype < OFFER_HYPE_THRESHOLD &&
    runway >= OFFER_RUNWAY_THRESHOLD
  ) {
    return undefined;
  }

  return {
    amount: valuation * OFFER_EQUITY_FRACTION,
    equityFraction: OFFER_EQUITY_FRACTION,
    valuation,
    downRound: lastRoundValuation !== undefined && valuation < lastRoundValuation,
  };
}

/** Resolve one quarter's realized books through the same valuation and offer
 * rules used by every company. This function decides no actions and mutates no
 * state; callers remain responsible for persisting the settlement and
 * accepting an offer through the canonical action executor. */
export function settleQuarterFinance(
  input: QuarterFinanceInput,
): QuarterFinanceSettlement {
  const {
    quarterRevenue,
    recurringCosts,
    hype,
    cash,
    lastRoundValuation,
  } = input;
  const totalRecurringCosts =
    recurringCosts.opex +
    recurringCosts.research +
    recurringCosts.rent +
    recurringCosts.dataLicenses;
  const realizedNet = quarterRevenue - totalRecurringCosts;
  const netBurn = Math.max(0, -realizedNet);
  const runwayQuarters =
    netBurn > 0 ? Math.max(0, cash) / netBurn : null;
  const valuation = computeValuation(quarterRevenue, hype);

  return {
    valuation,
    recurringCostsTotal: totalRecurringCosts,
    realizedNet,
    netBurn,
    runwayQuarters,
    offer: maybeGenerateOffer(
      valuation,
      hype,
      cash,
      netBurn,
      lastRoundValuation,
    ),
  };
}

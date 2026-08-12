import {
  DAYS_PER_QUARTER,
  HYPE_VALUATION_WEIGHT,
  INVESTOR_PATIENCE_RAISES,
  INVESTOR_PATIENCE_VALUATION_DECAY,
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

/**
 * Runway from a *daily* net, in quarters — the same quantity
 * `settleQuarterFinance` reports, read off the day's book instead of the
 * quarter's.
 *
 * A lab deciding today whether it can afford to commit capital cannot wait for
 * the quarter to close, and a detector asking "was this lab starving or merely
 * broke?" has only the day in front of it. `null` is unbounded runway, exactly
 * as the quarterly version means it.
 */
export function runwayQuartersFromDailyNet(
  cash: number,
  netPerDay: number,
): number | null {
  if (!Number.isFinite(netPerDay) || netPerDay >= 0) {
    return null;
  }
  return Math.max(0, cash) / (-netPerDay * DAYS_PER_QUARTER);
}

/** Positive realized expenses booked during one completed quarter. Keeping the
 * streams named prevents a caller from silently dropping rent or licenses from
 * runway math. */
export interface QuarterRecurringCosts {
  opex: number;
  research: number;
  rent: number;
  dataLicenses: number;
}

/** How much rescue capital a cap table has already absorbed. Financing is a
 * relationship with a memory, not a vending machine. */
export interface InvestorPatience {
  distressedRaises: number;
}

export interface QuarterFinanceInput {
  quarterRevenue: number;
  recurringCosts: QuarterRecurringCosts;
  hype: number;
  cash: number;
  lastRoundValuation?: number;
  /** Omitted means "no memory" — the pre-Cycle-2 always-on behaviour. */
  patience?: InvestorPatience;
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

/** What a day's mark needs to know: the quarter book so far, how much of the
 * quarter produced it, and today's hype. */
export interface DailyValuationInput {
  /** Serving revenue booked since the quarter opened. */
  revenueToDate: number;
  /** Days of the quarter elapsed, 1-based (`dayOfQuarter`). */
  daysElapsed: number;
  hype: number;
}

/**
 * Today's read-only mark to market.
 *
 * A valuation that only moves four times a game teaches nothing about the
 * decision that moved it, so the same formula the quarter close uses runs
 * every day against the quarter's *run rate*: the book so far, annualized
 * over the remaining days. On day 90 the annualization is the identity, so
 * the live number lands exactly on the close's number rather than jumping to
 * meet it — the drill-down and the settlement never disagree.
 *
 * This function marks nothing: `company.valuation` remains the last realized
 * round/close, and callers surface the two side by side.
 */
export function markValuationDaily(input: DailyValuationInput): number {
  const days = Math.max(1, Math.floor(input.daysElapsed));
  return computeValuation(
    (input.revenueToDate / days) * DAYS_PER_QUARTER,
    input.hype,
  );
}

/**
 * Have this lab's investors stopped answering the phone?
 *
 * Patience burns on distress, not on history: a cap table that funded three
 * rescues will fund a fourth for a company that has stopped burning cash, and
 * will not fund anything for one that has not.
 */
export function investorsAreDone(
  distressedRaises: number,
  netBurn: number,
): boolean {
  return distressedRaises >= INVESTOR_PATIENCE_RAISES && netBurn > 0;
}

/** Rescue capital is priced as rescue capital: each distressed round re-marks
 * the next one down. */
export function patienceValuationFactor(distressedRaises: number): number {
  return (
    INVESTOR_PATIENCE_VALUATION_DECAY ** Math.max(0, distressedRaises)
  );
}

export function maybeGenerateOffer(
  valuation: number,
  hype: number,
  cash: number,
  netBurn: number,
  lastRoundValuation?: number,
  patience?: InvestorPatience,
): FundingOffer | undefined {
  const runway = netBurn > 0 ? cash / netBurn : Infinity;
  if (
    cash > 0 &&
    hype < OFFER_HYPE_THRESHOLD &&
    runway >= OFFER_RUNWAY_THRESHOLD
  ) {
    return undefined;
  }

  const burned = patience?.distressedRaises ?? 0;
  if (investorsAreDone(burned, netBurn)) {
    return undefined;
  }

  const offeredValuation = valuation * patienceValuationFactor(burned);
  return {
    amount: offeredValuation * OFFER_EQUITY_FRACTION,
    equityFraction: OFFER_EQUITY_FRACTION,
    valuation: offeredValuation,
    downRound:
      lastRoundValuation !== undefined && offeredValuation < lastRoundValuation,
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
    patience,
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
      patience,
    ),
  };
}

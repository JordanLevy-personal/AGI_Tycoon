import {
  HYPE_VALUATION_WEIGHT,
  MIN_VALUATION,
  OFFER_EQUITY_FRACTION,
  OFFER_HYPE_THRESHOLD,
  OFFER_RUNWAY_THRESHOLD,
  REVENUE_MULTIPLE,
} from './constants';
import type { FundingOffer } from './types';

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
  if (hype < OFFER_HYPE_THRESHOLD && runway >= OFFER_RUNWAY_THRESHOLD) {
    return undefined;
  }

  return {
    amount: valuation * OFFER_EQUITY_FRACTION,
    equityFraction: OFFER_EQUITY_FRACTION,
    valuation,
    downRound: lastRoundValuation !== undefined && valuation < lastRoundValuation,
  };
}

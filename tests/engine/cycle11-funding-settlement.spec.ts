import { describe, expect, it } from 'vitest';
import {
  computeValuation,
  maybeGenerateOffer,
  settleQuarterFinance,
  type QuarterRecurringCosts,
} from '../../src/engine/_funding';

const noCosts = (): QuarterRecurringCosts => ({
  opex: 0,
  research: 0,
  rent: 0,
  dataLicenses: 0,
});

describe('Cycle 11: shared quarter-finance settlement', () => {
  it('marks a profitable quarter to revenue and hype without inventing burn or an offer', () => {
    const quarterRevenue = 10_000_000;
    const settlement = settleQuarterFinance({
      quarterRevenue,
      recurringCosts: {
        opex: 2_000_000,
        research: 1_000_000,
        rent: 500_000,
        dataLicenses: 250_000,
      },
      hype: 25,
      cash: 1_000_000,
    });

    expect(settlement).toEqual({
      valuation: computeValuation(quarterRevenue, 25),
      recurringCostsTotal: 3_750_000,
      realizedNet: 6_250_000,
      netBurn: 0,
      runwayQuarters: null,
      offer: undefined,
    });
  });

  it('generates the existing down-round offer for a genuinely distressed company', () => {
    const quarterRevenue = 500_000;
    const recurringCosts: QuarterRecurringCosts = {
      opex: 3_000_000,
      research: 1_000_000,
      rent: 750_000,
      dataLicenses: 250_000,
    };
    const cash = 4_500_000;
    const hype = 20;
    const lastRoundValuation = 50_000_000;
    const valuation = computeValuation(quarterRevenue, hype);
    const netBurn = 4_500_000;

    const settlement = settleQuarterFinance({
      quarterRevenue,
      recurringCosts,
      hype,
      cash,
      lastRoundValuation,
    });

    expect(settlement.valuation).toBe(valuation);
    expect(settlement.recurringCostsTotal).toBe(5_000_000);
    expect(settlement.realizedNet).toBe(-4_500_000);
    expect(settlement.netBurn).toBe(netBurn);
    expect(settlement.runwayQuarters).toBe(1);
    expect(settlement.offer).toEqual(
      maybeGenerateOffer(
        valuation,
        hype,
        cash,
        netBurn,
        lastRoundValuation,
      ),
    );
    expect(settlement.offer).toMatchObject({
      valuation,
      downRound: true,
    });
  });

  it('still offers a lifeline when cash is exhausted after a profitable quarter', () => {
    const settlement = settleQuarterFinance({
      quarterRevenue: 5_000_000,
      recurringCosts: {
        opex: 1_000_000,
        research: 0,
        rent: 0,
        dataLicenses: 0,
      },
      hype: 0,
      cash: 0,
    });

    expect(settlement.realizedNet).toBe(4_000_000);
    expect(settlement.netBurn).toBe(0);
    expect(settlement.runwayQuarters).toBeNull();
    expect(settlement.offer).toBeDefined();
  });

  it.each([
    'opex',
    'research',
    'rent',
    'dataLicenses',
  ] satisfies (keyof QuarterRecurringCosts)[])(
    'includes %s in burn and runway rather than omitting a recurring cost stream',
    (costName) => {
      const recurringCosts = noCosts();
      recurringCosts[costName] = 2_000_000;

      const settlement = settleQuarterFinance({
        quarterRevenue: 1_000_000,
        recurringCosts,
        hype: 0,
        cash: 2_000_000,
      });

      expect(settlement.netBurn).toBe(1_000_000);
      expect(settlement.runwayQuarters).toBe(2);
      expect(settlement.offer).toEqual(
        maybeGenerateOffer(
          settlement.valuation,
          0,
          2_000_000,
          1_000_000,
        ),
      );
    },
  );
});

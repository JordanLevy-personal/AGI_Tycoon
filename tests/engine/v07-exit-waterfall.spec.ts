import { describe, expect, it } from 'vitest';
import { issuePricedShares } from '../../src/engine/company/capTable';
import type {
  CapTable,
  LiquidationPreference,
} from '../../src/engine/company/contracts';
import { calculateExitWaterfall } from '../../src/engine/company/exitWaterfall';

const STANDARD_PREFERENCE = {
  multiple: 1,
  participation: 'non-participating',
} as const satisfies LiquidationPreference;

function founderTable(): CapTable {
  return {
    securityClasses: [{ id: 'common', kind: 'common' }],
    holdings: [
      {
        holderId: 'founder',
        securityClassId: 'common',
        shares: 10_000_000,
      },
    ],
  };
}

function seriesATable(): CapTable {
  return issuePricedShares(founderTable(), {
    holderId: 'series-a-investor',
    preferredClassId: 'series-a-preferred',
    pricePerShare: 4,
    investment: 10_000_000,
    antiDilution: 'broad-based-weighted-average',
    liquidationPreference: STANDARD_PREFERENCE,
  }).capTable;
}

function multiPreferredTable(): CapTable {
  return {
    securityClasses: [
      {
        id: 'rescue-preferred',
        kind: 'preferred',
        originalIssuePrice: 10,
        conversionPrice: 10,
        antiDilution: 'none',
        liquidationPreference: STANDARD_PREFERENCE,
      },
      { id: 'common', kind: 'common' },
      {
        id: 'series-b-preferred',
        kind: 'preferred',
        originalIssuePrice: 2,
        conversionPrice: 2,
        antiDilution: 'none',
        liquidationPreference: STANDARD_PREFERENCE,
      },
      {
        id: 'series-a-preferred',
        kind: 'preferred',
        originalIssuePrice: 1,
        conversionPrice: 1,
        antiDilution: 'none',
        liquidationPreference: STANDARD_PREFERENCE,
      },
    ],
    holdings: [
      {
        holderId: 'series-b-investor',
        securityClassId: 'series-b-preferred',
        shares: 20,
      },
      { holderId: 'founder', securityClassId: 'common', shares: 100 },
      {
        holderId: 'rescue-investor',
        securityClassId: 'rescue-preferred',
        shares: 10,
      },
      {
        holderId: 'series-a-investor',
        securityClassId: 'series-a-preferred',
        shares: 100,
      },
    ],
  };
}

function payoutFor(
  payouts: readonly { holderId: string; amount: number }[],
  holderId: string,
): number {
  return payouts
    .filter((payout) => payout.holderId === holderId)
    .reduce((sum, payout) => sum + payout.amount, 0);
}

function expectDeepFrozen(value: unknown): void {
  if (!value || typeof value !== 'object') return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value as Record<string, unknown>)) {
    expectDeepFrozen(child);
  }
}

describe('v0.7 1x non-participating exit waterfall', () => {
  it.each([
    {
      proceeds: 5_000_000,
      investor: 5_000_000,
      founder: 0,
      election: 'preference',
    },
    {
      proceeds: 20_000_000,
      investor: 10_000_000,
      founder: 10_000_000,
      election: 'preference',
    },
    {
      proceeds: 100_000_000,
      investor: 20_000_000,
      founder: 80_000_000,
      election: 'convert',
    },
  ] as const)(
    'allocates a $$proceeds exit through the preferred $election election',
    ({ proceeds, investor, founder, election }) => {
      const input = seriesATable();
      const before = structuredClone(input);
      const waterfall = calculateExitWaterfall(input, proceeds);
      const payoutKeys = waterfall.payouts.map(
        ({ holderId, securityClassId }) =>
          `${holderId}:${securityClassId}`,
      );

      expect(waterfall.elections).toEqual([
        {
          securityClassId: 'series-a-preferred',
          election,
        },
      ]);
      expect(payoutFor(waterfall.payouts, 'series-a-investor')).toBe(
        investor,
      );
      expect(payoutFor(waterfall.payouts, 'founder')).toBe(founder);
      expect(waterfall.totalPayout).toBe(proceeds);
      expect(
        waterfall.payouts.reduce((sum, payout) => sum + payout.amount, 0),
      ).toBe(proceeds);
      // At $20M, this proves the preferred holder does not double-dip to $12M.
      if (proceeds === 20_000_000) {
        expect(payoutFor(waterfall.payouts, 'series-a-investor')).not.toBe(
          12_000_000,
        );
      }
      expect(payoutKeys).toEqual(payoutKeys.toSorted());
      expect(input).toEqual(before);
      expectDeepFrozen(waterfall);
    },
  );

  it('iterates pari-passu class elections to a stable canonical result', () => {
    const input = multiPreferredTable();
    const reordered: CapTable = {
      securityClasses: input.securityClasses.toReversed(),
      holdings: input.holdings.toReversed(),
    };
    const before = structuredClone(input);

    const waterfall = calculateExitWaterfall(input, 760);

    expect(waterfall).toEqual(calculateExitWaterfall(reordered, 760));
    expect(waterfall.elections).toEqual([
      { securityClassId: 'rescue-preferred', election: 'preference' },
      { securityClassId: 'series-a-preferred', election: 'convert' },
      { securityClassId: 'series-b-preferred', election: 'convert' },
    ]);
    expect(waterfall.payouts).toEqual([
      { holderId: 'founder', securityClassId: 'common', amount: 300 },
      {
        holderId: 'rescue-investor',
        securityClassId: 'rescue-preferred',
        amount: 100,
      },
      {
        holderId: 'series-a-investor',
        securityClassId: 'series-a-preferred',
        amount: 300,
      },
      {
        holderId: 'series-b-investor',
        securityClassId: 'series-b-preferred',
        amount: 60,
      },
    ]);
    expect(
      waterfall.payouts.reduce((sum, payout) => sum + payout.amount, 0),
    ).toBe(waterfall.proceeds);
    expect(waterfall.totalPayout).toBe(waterfall.proceeds);
    expect(input).toEqual(before);
    expectDeepFrozen(waterfall);
  });

  it('shares a proceeds shortfall across non-converting preferred claims', () => {
    const waterfall = calculateExitWaterfall(multiPreferredTable(), 120);

    expect(waterfall.elections).toEqual([
      { securityClassId: 'rescue-preferred', election: 'preference' },
      { securityClassId: 'series-a-preferred', election: 'preference' },
      { securityClassId: 'series-b-preferred', election: 'preference' },
    ]);
    expect(payoutFor(waterfall.payouts, 'founder')).toBe(0);
    expect(payoutFor(waterfall.payouts, 'rescue-investor')).toBe(50);
    expect(payoutFor(waterfall.payouts, 'series-a-investor')).toBe(50);
    expect(payoutFor(waterfall.payouts, 'series-b-investor')).toBe(20);
    expect(
      waterfall.payouts.reduce((sum, payout) => sum + payout.amount, 0),
    ).toBe(waterfall.proceeds);
  });

  it('rejects non-finite and negative proceeds', () => {
    expect(() =>
      calculateExitWaterfall(seriesATable(), Number.NaN),
    ).toThrow(/finite/i);
    expect(() => calculateExitWaterfall(seriesATable(), -1)).toThrow(
      /non-negative/i,
    );
  });
});

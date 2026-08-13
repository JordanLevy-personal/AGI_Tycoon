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

describe('v0.7 one-class 1x non-participating exit waterfall', () => {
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

  it('rejects non-finite, negative, and multi-class waterfall inputs', () => {
    expect(() =>
      calculateExitWaterfall(seriesATable(), Number.NaN),
    ).toThrow(/finite/i);
    expect(() => calculateExitWaterfall(seriesATable(), -1)).toThrow(
      /non-negative/i,
    );

    const twoClassTable = issuePricedShares(seriesATable(), {
      holderId: 'series-b-investor',
      preferredClassId: 'series-b-preferred',
      pricePerShare: 5,
      investment: 5_000_000,
      antiDilution: 'none',
      liquidationPreference: STANDARD_PREFERENCE,
    }).capTable;

    expect(() => calculateExitWaterfall(twoClassTable, 100_000_000)).toThrow(
      /one preferred class/i,
    );
  });
});

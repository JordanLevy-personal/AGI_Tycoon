import { describe, expect, it } from 'vitest';
import {
  issuePricedShares,
  ownershipBreakdown,
  totalAsConvertedShares,
} from '../../src/engine/company/capTable';
import type {
  CapTable,
  LiquidationPreference,
  SecurityClass,
} from '../../src/engine/company/contracts';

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

function freezeFixture<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value as Record<string, unknown>)) {
      freezeFixture(child);
    }
    Object.freeze(value);
  }
  return value;
}

function expectDeepFrozen(value: unknown): void {
  if (!value || typeof value !== 'object') return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value as Record<string, unknown>)) {
    expectDeepFrozen(child);
  }
}

function preferredClass(
  table: CapTable,
  classId: string,
): Extract<SecurityClass, { kind: 'preferred' }> {
  const securityClass = table.securityClasses.find(
    (candidate) => candidate.id === classId,
  );
  if (!securityClass || securityClass.kind !== 'preferred') {
    throw new Error(`Missing preferred class ${classId}`);
  }
  return securityClass;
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

describe('v0.7 pure cap-table contracts', () => {
  it('derives an 80/20 priced Series A without storing ownership percentages', () => {
    const input = freezeFixture(founderTable());
    const before = structuredClone(input);

    const result = issuePricedShares(input, {
      holderId: 'series-a-investor',
      preferredClassId: 'series-a-preferred',
      pricePerShare: 4,
      investment: 10_000_000,
      antiDilution: 'broad-based-weighted-average',
      liquidationPreference: STANDARD_PREFERENCE,
    });

    expect(result.issuedShares).toBe(2_500_000);
    expect(ownershipBreakdown(result.capTable).positions).toEqual([
      {
        holderId: 'founder',
        asConvertedShares: 10_000_000,
        ownershipFraction: 0.8,
      },
      {
        holderId: 'series-a-investor',
        asConvertedShares: 2_500_000,
        ownershipFraction: 0.2,
      },
    ]);
    expect(input).toEqual(before);
    expectDeepFrozen(result);
  });

  it('reconciles all as-converted shares to exactly one ownership ledger', () => {
    const table = seriesATable();
    const breakdown = ownershipBreakdown(table);
    const positionShares = breakdown.positions.reduce(
      (sum, position) => sum + position.asConvertedShares,
      0,
    );
    const fractionTotal = breakdown.positions.reduce(
      (sum, position) => sum + position.ownershipFraction,
      0,
    );

    expect(positionShares).toBe(breakdown.totalAsConvertedShares);
    expect(breakdown.totalAsConvertedShares).toBe(
      totalAsConvertedShares(table),
    );
    expect(fractionTotal).toBeCloseTo(1, 12);
    for (const position of breakdown.positions) {
      expect(Number.isFinite(position.ownershipFraction)).toBe(true);
      expect(position.ownershipFraction).toBeGreaterThanOrEqual(0);
    }
    expectDeepFrozen(breakdown);
  });

  it('applies broad-based weighted-average protection in a priced down round', () => {
    const input = freezeFixture(seriesATable());
    const before = structuredClone(input);

    const result = issuePricedShares(input, {
      holderId: 'series-b-investor',
      preferredClassId: 'series-b-preferred',
      pricePerShare: 2,
      investment: 10_000_000,
      antiDilution: 'broad-based-weighted-average',
      liquidationPreference: STANDARD_PREFERENCE,
    });
    const adjustedSeriesA = preferredClass(
      result.capTable,
      'series-a-preferred',
    );
    const breakdown = ownershipBreakdown(result.capTable);
    const seriesA = breakdown.positions.find(
      (position) => position.holderId === 'series-a-investor',
    );

    // A = 12.5M, B = $10M / $4 = 2.5M, C = $10M / $2 = 5M.
    expect(adjustedSeriesA.conversionPrice).toBeCloseTo(24 / 7, 12);
    expect(
      adjustedSeriesA.originalIssuePrice / adjustedSeriesA.conversionPrice,
    ).toBeCloseTo(7 / 6, 12);
    expect(seriesA?.asConvertedShares).toBeCloseTo(
      2_916_666.666_666_667,
      6,
    );
    expect(
      breakdown.positions.reduce(
        (sum, position) => sum + position.ownershipFraction,
        0,
      ),
    ).toBeCloseTo(1, 12);
    expect(input).toEqual(before);
    expectDeepFrozen(result);
  });

  it.each([4, 5])(
    'does not adjust the old conversion price for a $%s equal or up round',
    (pricePerShare) => {
      const result = issuePricedShares(seriesATable(), {
        holderId: `later-investor-${pricePerShare}`,
        preferredClassId: `later-preferred-${pricePerShare}`,
        pricePerShare,
        investment: 4_000_000,
        antiDilution: 'broad-based-weighted-average',
        liquidationPreference: STANDARD_PREFERENCE,
      });

      expect(
        preferredClass(result.capTable, 'series-a-preferred').conversionPrice,
      ).toBe(4);
    },
  );

  it('returns canonical class and holding order and rejects non-finite values', () => {
    const result = issuePricedShares(seriesATable(), {
      holderId: 'a-investor',
      preferredClassId: 'a-preferred',
      pricePerShare: 5,
      investment: 5_000_000,
      antiDilution: 'none',
      liquidationPreference: STANDARD_PREFERENCE,
    });
    const classIds = result.capTable.securityClasses.map(({ id }) => id);
    const holdingKeys = result.capTable.holdings.map(
      ({ holderId, securityClassId }) => `${holderId}:${securityClassId}`,
    );

    expect(classIds).toEqual(classIds.toSorted());
    expect(holdingKeys).toEqual(holdingKeys.toSorted());
    expect(() =>
      issuePricedShares(founderTable(), {
        holderId: 'investor',
        preferredClassId: 'preferred',
        pricePerShare: 4,
        investment: Number.POSITIVE_INFINITY,
        antiDilution: 'none',
        liquidationPreference: STANDARD_PREFERENCE,
      }),
    ).toThrow(/finite/i);
    expect(() =>
      ownershipBreakdown({
        ...founderTable(),
        holdings: [
          {
            holderId: 'founder',
            securityClassId: 'common',
            shares: Number.NaN,
          },
        ],
      }),
    ).toThrow(/finite/i);
  });
});

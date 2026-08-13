import { describe, expect, it } from 'vitest';
import { ownershipBreakdown } from '../../src/engine/company/capTable';
import type {
  AcceptedTermSheet,
  CapTable,
  LiquidationPreference,
} from '../../src/engine/company/contracts';
import {
  fundTranche,
  priceTermSheet,
  type TrancheFundingResult,
} from '../../src/engine/company/funding';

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

function expectFunded(
  result: TrancheFundingResult,
): Extract<TrancheFundingResult, { status: 'funded' }> {
  expect(result.status).toBe('funded');
  if (result.status !== 'funded') {
    throw new Error(`Expected funded result, received ${result.reason}`);
  }
  return result;
}

function seriesATermSheet(table: CapTable) {
  return priceTermSheet(table, {
    id: 'series-a',
    investorId: 'series-a-investor',
    preMoneyValuation: 40_000_000,
    preferredClassId: 'series-a-preferred',
    antiDilution: 'broad-based-weighted-average',
    liquidationPreference: STANDARD_PREFERENCE,
    // Deliberately reversed. The result must use canonical tranche order.
    tranches: [
      {
        id: 'growth',
        investment: 6_000_000,
        condition: {
          kind: 'milestone',
          milestone: {
            metricId: 'mau',
            comparator: 'at-least',
            threshold: 100_000,
            deadlineDay: 270,
          },
        },
      },
      {
        id: 'close',
        investment: 4_000_000,
        condition: { kind: 'on-close' },
      },
    ],
  });
}

describe('v0.7 pure priced funding and milestone tranches', () => {
  it('prices the offer from fully diluted shares and freezes canonical terms', () => {
    const table = freezeFixture(founderTable());
    const before = structuredClone(table);
    const sheet = seriesATermSheet(table);

    expect(sheet.pricePerShare).toBe(4);
    expect(sheet.tranches.map(({ id }) => id)).toEqual(['close', 'growth']);
    expect(table).toEqual(before);
    expectDeepFrozen(sheet);
  });

  it('funds close and milestone tranches once, at the fixed accepted price', () => {
    const table = freezeFixture(founderTable());
    const agreement = freezeFixture<AcceptedTermSheet>({
      termSheet: seriesATermSheet(table),
      fundedTrancheIds: [],
    });
    const agreementBefore = structuredClone(agreement);

    const close = expectFunded(
      fundTranche(table, agreement, 'close', { day: 1, metrics: {} }),
    );

    expect(close.cashProceeds).toBe(4_000_000);
    expect(close.issuedShares).toBe(1_000_000);
    expect(close.agreement.fundedTrancheIds).toEqual(['close']);

    const tableBeforeBlocked = structuredClone(close.capTable);
    const agreementBeforeBlocked = structuredClone(close.agreement);
    const blocked = fundTranche(close.capTable, close.agreement, 'growth', {
      day: 200,
      metrics: { mau: 99_999 },
    });
    expect(blocked).toEqual({
      status: 'rejected',
      reason: 'milestone-not-met',
    });
    expect(close.capTable).toEqual(tableBeforeBlocked);
    expect(close.agreement).toEqual(agreementBeforeBlocked);

    const growth = expectFunded(
      fundTranche(close.capTable, close.agreement, 'growth', {
        day: 200,
        metrics: { mau: 100_000 },
      }),
    );

    expect(growth.cashProceeds).toBe(6_000_000);
    expect(growth.issuedShares).toBe(1_500_000);
    expect(growth.agreement.fundedTrancheIds).toEqual(['close', 'growth']);
    expect(ownershipBreakdown(growth.capTable).positions).toEqual([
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

    expect(
      fundTranche(growth.capTable, growth.agreement, 'growth', {
        day: 201,
        metrics: { mau: 110_000 },
      }),
    ).toEqual({ status: 'rejected', reason: 'already-funded' });
    expect(table).toEqual(founderTable());
    expect(agreement).toEqual(agreementBefore);
    expectDeepFrozen(close);
    expectDeepFrozen(blocked);
    expectDeepFrozen(growth);
  });

  it('expires an unfunded milestone after its deadline even if evidence qualifies', () => {
    const table = founderTable();
    const agreement: AcceptedTermSheet = {
      termSheet: seriesATermSheet(table),
      fundedTrancheIds: [],
    };

    expect(
      fundTranche(table, agreement, 'growth', {
        day: 271,
        metrics: { mau: 100_000 },
      }),
    ).toEqual({ status: 'rejected', reason: 'milestone-expired' });
  });

  it('supports at-most milestones and rejects unknown, missing, and non-finite evidence', () => {
    const table = founderTable();
    const riskSheet = priceTermSheet(table, {
      id: 'risk-round',
      investorId: 'risk-investor',
      preMoneyValuation: 40_000_000,
      preferredClassId: 'risk-preferred',
      antiDilution: 'none',
      liquidationPreference: STANDARD_PREFERENCE,
      tranches: [
        {
          id: 'risk',
          investment: 1_000_000,
          condition: {
            kind: 'milestone',
            milestone: {
              metricId: 'risk',
              comparator: 'at-most',
              threshold: 0.2,
              deadlineDay: 90,
            },
          },
        },
      ],
    });
    const agreement: AcceptedTermSheet = {
      termSheet: riskSheet,
      fundedTrancheIds: [],
    };

    expect(
      fundTranche(table, agreement, 'missing', { day: 1, metrics: {} }),
    ).toEqual({ status: 'rejected', reason: 'unknown-tranche' });
    expect(
      fundTranche(table, agreement, 'risk', { day: 1, metrics: {} }),
    ).toEqual({ status: 'rejected', reason: 'milestone-not-met' });
    expect(
      fundTranche(table, agreement, 'risk', {
        day: 1,
        metrics: { risk: 0.2 },
      }).status,
    ).toBe('funded');
    expect(() =>
      fundTranche(table, agreement, 'risk', {
        day: 1,
        metrics: { risk: Number.NaN },
      }),
    ).toThrow(/finite/i);
    expect(() =>
      priceTermSheet(table, {
        id: 'bad-round',
        investorId: 'investor',
        preMoneyValuation: Number.POSITIVE_INFINITY,
        preferredClassId: 'bad-preferred',
        antiDilution: 'none',
        liquidationPreference: STANDARD_PREFERENCE,
        tranches: [
          {
            id: 'close',
            investment: 1_000_000,
            condition: { kind: 'on-close' },
          },
        ],
      }),
    ).toThrow(/finite/i);
  });
});

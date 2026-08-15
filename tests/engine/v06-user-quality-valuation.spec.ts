import { describe, expect, it } from 'vitest';
import {
  computeValuation,
  markValuationDaily,
  settleQuarterFinance,
  type UserQualityValuationInput,
} from '../../src/engine/_funding';
import { DAYS_PER_QUARTER } from '../../src/engine/constants';
import { LEGACY_V06_RULESET_ID } from '../../src/engine/core/rules';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';

const QUALITY_RULES = {
  valuePerMonthlyActiveUser: 30,
  relationshipQualityPremium: 0.5,
  maximumUserAssetValue: 15_000_000,
} as const;

function quality(
  overrides: Partial<UserQualityValuationInput> = {},
): UserQualityValuationInput {
  return {
    monthlyActiveUsers: 20_000,
    retainedUsers: 30_000,
    addressableUsers: 50_000,
    averageLoyalty: 0.6,
    averageSatisfaction: 0.7,
    ...QUALITY_RULES,
    ...overrides,
  };
}

describe('v0.6 user-quality valuation law', () => {
  it('preserves the exact legacy valuation when user quality is omitted', () => {
    const legacy = computeValuation(4_000_000, 40);

    expect(computeValuation(4_000_000, 40, undefined)).toBe(legacy);
    expect(
      markValuationDaily({
        revenueToDate: 4_000_000,
        daysElapsed: DAYS_PER_QUARTER,
        hype: 40,
      }),
    ).toBe(legacy);
    expect(
      settleQuarterFinance({
        quarterRevenue: 4_000_000,
        recurringCosts: {
          opex: 1_000_000,
          research: 0,
          rent: 0,
          dataLicenses: 0,
        },
        hype: 40,
        cash: 10_000_000,
      }).valuation,
    ).toBe(legacy);
  });

  it('values better durable activity and relationships without an unbounded multiple', () => {
    const weak = computeValuation(
      4_000_000,
      40,
      quality({
        monthlyActiveUsers: 8_000,
        retainedUsers: 20_000,
        averageLoyalty: 0.25,
        averageSatisfaction: 0.35,
      }),
    );
    const strong = computeValuation(
      4_000_000,
      40,
      quality({
        monthlyActiveUsers: 20_000,
        retainedUsers: 40_000,
        averageLoyalty: 0.8,
        averageSatisfaction: 0.85,
      }),
    );
    const base = computeValuation(4_000_000, 40);

    expect(strong).toBeGreaterThan(weak);
    expect(weak).toBeGreaterThan(base);
    expect(strong - base).toBeLessThanOrEqual(
      QUALITY_RULES.maximumUserAssetValue,
    );
  });

  it('uses the same user-quality value in daily and quarter finance marks', () => {
    const userQuality = quality();
    const expected = computeValuation(4_000_000, 40, userQuality);

    expect(
      markValuationDaily({
        revenueToDate: 4_000_000,
        daysElapsed: DAYS_PER_QUARTER,
        hype: 40,
        userQuality,
      }),
    ).toBe(expected);
    expect(
      settleQuarterFinance({
        quarterRevenue: 4_000_000,
        recurringCosts: {
          opex: 1_000_000,
          research: 0,
          rent: 0,
          dataLicenses: 0,
        },
        hype: 40,
        cash: 10_000_000,
        userQuality,
      }).valuation,
    ).toBe(expected);
  });

  it('feeds v0.6 cohort quality into the live v0.6 mark only', () => {
    const v06 = createInitialState(60_660, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    v06.company.hype = 40;
    const legacy = createInitialState(60_660, { rulesetId: 'v0.5.0' });
    legacy.company.hype = 40;
    const v06Result = runDay(v06, []);
    const legacyResult = runDay(legacy, []);

    expect(v06Result.userEconomy).toBeDefined();
    expect(v06Result.dayStats.valuation).toBeGreaterThan(
      computeValuation(
        v06Result.dayStats.revenueQuarterToDate,
        v06Result.dayStats.hype,
      ),
    );
    expect(legacyResult.dayStats.valuation).toBe(
      markValuationDaily({
        revenueToDate: legacyResult.dayStats.revenueQuarterToDate,
        daysElapsed: 1,
        hype: legacyResult.dayStats.hype,
      }),
    );
  });
});

import { describe, expect, it } from 'vitest';
import { createRunwayModel } from '../../src/engine/company/RunwayModel';
import { createStartupValuationModel } from '../../src/engine/company/StartupValuationModel';
import type {
  FinanceSnapshot,
  StartupValuationRules,
} from '../../src/engine/company/contracts';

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

function valuationRules(): StartupValuationRules {
  return {
    stageBaseValuations: {
      founder: 5_000_000,
      'series-a': 20_000_000,
      'series-b': 50_000_000,
      growth: 100_000_000,
    },
    maximumGrowth: 2,
    revenueRunRateMultiple: 2,
    grossMarginRevenueMultiple: 1,
    growthStageWeight: 0.5,
    weeklyActiveUserValue: 2,
    monthlyActiveUserValue: 1,
    retentionStageWeight: 0.2,
    researchAssetMultiple: 0.5,
    frontierStageWeight: 0.2,
    cashMultiple: 0.5,
    burnPenaltyDays: 30,
    riskStageWeight: 0.5,
    lowDiscount: 0.2,
    highPremium: 0.25,
    minimumValuation: 1_000_000,
    maximumValuation: 200_000_000,
  };
}

function snapshot(
  overrides: Partial<FinanceSnapshot> = {},
): FinanceSnapshot {
  return {
    stage: 'series-a',
    revenueRunRate: 2_000_000,
    grossMargin: 0.6,
    growth: 0.5,
    wau: 100_000,
    mau: 250_000,
    retention: 0.5,
    researchAssetValue: 5_000_000,
    frontierPosition: 0.75,
    risk: 0.2,
    cash: 3_000_000,
    recurringBurn: 100_000,
    ...overrides,
  };
}

function contributionTotal(
  result: ReturnType<ReturnType<typeof createStartupValuationModel>['value']>,
): number {
  return result.contributions.reduce(
    (sum, contribution) => sum + contribution.amount,
    0,
  );
}

describe('v0.7 pure runway model', () => {
  it('uses actual cash and recurring burn without counting an unfunded commitment', () => {
    const model = createRunwayModel();
    const facts = {
      ...snapshot({ cash: 900, recurringBurn: 30 }),
      committedButUnfundedCash: 9_000,
    };

    expect(model.runwayDays(facts)).toBe(30);
    expect(facts.committedButUnfundedCash).toBe(9_000);
  });

  it.each([0, -25])(
    'returns null for self-funding burn %s instead of Infinity',
    (recurringBurn) => {
      expect(
        createRunwayModel().runwayDays({ cash: 900, recurringBurn }),
      ).toBeNull();
    },
  );

  it('returns zero for zero cash with positive burn and validates its boundary', () => {
    const model = createRunwayModel();

    expect(model.runwayDays({ cash: 0, recurringBurn: 30 })).toBe(0);
    expect(() =>
      model.runwayDays({ cash: -1, recurringBurn: 30 }),
    ).toThrow(/cash.*non-negative/i);
    expect(() =>
      model.runwayDays({ cash: Number.NaN, recurringBurn: 30 }),
    ).toThrow(/cash.*finite/i);
    expect(() =>
      model.runwayDays({ cash: 900, recurringBurn: Number.POSITIVE_INFINITY }),
    ).toThrow(/burn.*finite/i);
  });
});

describe('v0.7 pure startup valuation model', () => {
  it('returns a legible bounded range with an exact canonical trace', () => {
    const input = freezeFixture(snapshot());
    const beforeInput = structuredClone(input);
    const rules = freezeFixture(valuationRules());
    const model = createStartupValuationModel(rules);
    const result = model.value(input);

    expect(result).toEqual({
      before: 20_000_000,
      low: 27_720_000,
      base: 34_650_000,
      high: 43_312_500,
      contributions: [
        {
          source: 'revenue-run-rate',
          label: 'Revenue run rate',
          amount: 4_000_000,
        },
        {
          source: 'gross-margin',
          label: 'Gross margin',
          amount: 1_200_000,
        },
        { source: 'growth', label: 'Growth', amount: 5_000_000 },
        {
          source: 'weekly-active-users',
          label: 'Weekly active users',
          amount: 200_000,
        },
        {
          source: 'monthly-active-users',
          label: 'Monthly active users',
          amount: 250_000,
        },
        {
          source: 'retention',
          label: 'Retention',
          amount: 2_000_000,
        },
        {
          source: 'research-assets',
          label: 'Research assets',
          amount: 2_500_000,
        },
        {
          source: 'frontier-position',
          label: 'Frontier position',
          amount: 3_000_000,
        },
        { source: 'cash', label: 'Cash', amount: 1_500_000 },
        {
          source: 'recurring-burn',
          label: 'Recurring burn',
          amount: -3_000_000,
        },
        { source: 'risk', label: 'Risk', amount: -2_000_000 },
        {
          source: 'valuation-bound',
          label: 'Valuation bound',
          amount: 0,
        },
      ],
    });
    expect(result.before + contributionTotal(result)).toBe(result.base);
    expect(input).toEqual(beforeInput);
    expect(Object.isFrozen(model)).toBe(true);
    expectDeepFrozen(result);
  });

  it('increases for revenue, growth, and research and decreases for risk', () => {
    const model = createStartupValuationModel(valuationRules());
    const neutral = snapshot({
      revenueRunRate: 0,
      grossMargin: 0,
      growth: 0,
      wau: 0,
      mau: 0,
      retention: 0,
      researchAssetValue: 0,
      frontierPosition: 0,
      risk: 0,
      cash: 0,
      recurringBurn: 0,
    });
    const baseline = model.value(neutral).base;

    expect(
      model.value({ ...neutral, revenueRunRate: 1_000_000 }).base,
    ).toBeGreaterThan(baseline);
    expect(model.value({ ...neutral, growth: 0.5 }).base).toBeGreaterThan(
      baseline,
    );
    expect(
      model.value({ ...neutral, researchAssetValue: 1_000_000 }).base,
    ).toBeGreaterThan(baseline);
    expect(model.value({ ...neutral, risk: 0.5 }).base).toBeLessThan(
      baseline,
    );
  });

  it('is actor-neutral for identical player and rival snapshots', () => {
    const model = createStartupValuationModel(valuationRules());
    const playerFacts = snapshot();
    const rivalFacts = structuredClone(playerFacts);

    expect(model.value(playerFacts)).toEqual(model.value(rivalFacts));
  });

  it('applies the configured valuation bounds and keeps the trace exact', () => {
    const rules = {
      ...valuationRules(),
      maximumValuation: 30_000_000,
    };
    const result = createStartupValuationModel(rules).value(snapshot());
    const bound = result.contributions.at(-1);

    expect(result.base).toBe(30_000_000);
    expect(result.high).toBe(30_000_000);
    expect(bound).toEqual({
      source: 'valuation-bound',
      label: 'Valuation bound',
      amount: -4_650_000,
    });
    expect(result.before + contributionTotal(result)).toBe(result.base);
  });

  it('detaches coefficient rules before freezing them', () => {
    const rules = structuredClone(valuationRules());
    const model = createStartupValuationModel(rules);
    const expected = model.value(snapshot());

    (rules.stageBaseValuations as Record<string, number>)['series-a'] = 1;
    (rules as { revenueRunRateMultiple: number }).revenueRunRateMultiple = 0;

    expect(model.value(snapshot())).toEqual(expected);
  });

  it('rejects non-finite rules and invalid snapshot ranges', () => {
    expect(() =>
      createStartupValuationModel({
        ...valuationRules(),
        highPremium: Number.NaN,
      }),
    ).toThrow(/high premium.*finite/i);
    expect(() =>
      createStartupValuationModel({
        ...valuationRules(),
        minimumValuation: 300_000_000,
      }),
    ).toThrow(/maximum valuation.*minimum/i);

    const model = createStartupValuationModel(valuationRules());
    expect(() => model.value(snapshot({ grossMargin: 1.01 }))).toThrow(
      /gross margin.*0.*1/i,
    );
    expect(() => model.value(snapshot({ growth: 2.01 }))).toThrow(
      /growth.*range/i,
    );
    expect(() => model.value(snapshot({ wau: 250_001 }))).toThrow(
      /wau.*mau/i,
    );
    expect(() => model.value(snapshot({ risk: Number.NaN }))).toThrow(
      /risk.*finite/i,
    );
    expect(() =>
      model.value(
        snapshot({ stage: 'public-incumbent' }),
      ),
    ).toThrow(/startup.*stage/i);
  });
});

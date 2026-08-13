import type {
  FinanceSnapshot,
  StartupStage,
  StartupValuationRules,
  ValuationContribution,
  ValuationExplanation,
  ValuationModel,
} from './contracts.js';
import { frozenFinanceClone } from './contracts.js';

const STARTUP_STAGES: readonly StartupStage[] = [
  'founder',
  'series-a',
  'series-b',
  'growth',
];

function requireFinite(value: number, label: string): void {
  if (!Number.isFinite(value)) {
    throw new Error(`${label} must be finite`);
  }
}

function requireNonnegative(value: number, label: string): void {
  requireFinite(value, label);
  if (value < 0) {
    throw new Error(`${label} must be non-negative`);
  }
}

function requireUnitRange(value: number, label: string): void {
  requireFinite(value, label);
  if (value < 0 || value > 1) {
    throw new Error(`${label} must be in the range 0 to 1`);
  }
}

function requireStartupStage(stage: FinanceSnapshot['stage']): StartupStage {
  if (stage === 'public-incumbent' || !STARTUP_STAGES.includes(stage)) {
    throw new Error('Startup valuation requires a startup stage');
  }
  return stage;
}

function validateRules(source: StartupValuationRules): StartupValuationRules {
  if (!source || typeof source !== 'object') {
    throw new Error('Startup valuation rules are required');
  }
  for (const stage of STARTUP_STAGES) {
    requireNonnegative(
      source.stageBaseValuations?.[stage],
      `${stage} stage base valuation`,
    );
  }
  requireNonnegative(source.maximumGrowth, 'Maximum growth');
  requireNonnegative(
    source.revenueRunRateMultiple,
    'Revenue run rate multiple',
  );
  requireNonnegative(
    source.grossMarginRevenueMultiple,
    'Gross margin revenue multiple',
  );
  requireNonnegative(source.growthStageWeight, 'Growth stage weight');
  requireNonnegative(source.weeklyActiveUserValue, 'Weekly active user value');
  requireNonnegative(
    source.monthlyActiveUserValue,
    'Monthly active user value',
  );
  requireNonnegative(source.retentionStageWeight, 'Retention stage weight');
  requireNonnegative(source.researchAssetMultiple, 'Research asset multiple');
  requireNonnegative(source.frontierStageWeight, 'Frontier stage weight');
  requireNonnegative(source.cashMultiple, 'Cash multiple');
  requireNonnegative(source.burnPenaltyDays, 'Burn penalty days');
  requireNonnegative(source.riskStageWeight, 'Risk stage weight');
  requireUnitRange(source.lowDiscount, 'Low discount');
  requireNonnegative(source.highPremium, 'High premium');
  requireNonnegative(source.minimumValuation, 'Minimum valuation');
  requireNonnegative(source.maximumValuation, 'Maximum valuation');
  if (source.maximumValuation < source.minimumValuation) {
    throw new Error('Maximum valuation must be at least the minimum valuation');
  }
  return frozenFinanceClone(source);
}

function validateSnapshot(input: FinanceSnapshot): StartupStage {
  const stage = requireStartupStage(input.stage);
  requireNonnegative(input.revenueRunRate, 'Revenue run rate');
  requireUnitRange(input.grossMargin, 'Gross margin');
  requireFinite(input.growth, 'Growth');
  requireNonnegative(input.wau, 'WAU');
  requireNonnegative(input.mau, 'MAU');
  if (input.wau > input.mau) {
    throw new Error('WAU must not exceed MAU');
  }
  requireUnitRange(input.retention, 'Retention');
  requireNonnegative(input.researchAssetValue, 'Research asset value');
  requireUnitRange(input.frontierPosition, 'Frontier position');
  requireUnitRange(input.risk, 'Risk');
  requireNonnegative(input.cash, 'Cash');
  requireFinite(input.recurringBurn, 'Recurring burn');
  return stage;
}

function contribution(
  source: ValuationContribution['source'],
  label: string,
  amount: number,
): ValuationContribution {
  requireFinite(amount, `${label} contribution`);
  return { source, label, amount };
}

function bounded(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function sumContributions(
  contributions: readonly ValuationContribution[],
): number {
  return contributions.reduce(
    (sum, current) => sum + current.amount,
    0,
  );
}

function boundContribution(
  before: number,
  base: number,
  contributions: readonly ValuationContribution[],
): ValuationContribution {
  const contributionSum = sumContributions(contributions);
  let amount = base - before - contributionSum;
  for (let correction = 0; correction < 4; correction += 1) {
    const tracedBase = before + (contributionSum + amount);
    if (tracedBase === base) {
      return contribution('valuation-bound', 'Valuation bound', amount);
    }
    amount += base - tracedBase;
  }
  throw new Error('Valuation contributions do not reconcile');
}

function valuationFor(
  input: FinanceSnapshot,
  rules: StartupValuationRules,
): ValuationExplanation {
  const stage = validateSnapshot(input);
  if (input.growth < -rules.maximumGrowth || input.growth > rules.maximumGrowth) {
    throw new Error('Growth must be in the configured range');
  }
  const before = rules.stageBaseValuations[stage];
  const recurringBurn = Math.max(0, input.recurringBurn);
  const contributions: ValuationContribution[] = [
    contribution(
      'revenue-run-rate',
      'Revenue run rate',
      input.revenueRunRate * rules.revenueRunRateMultiple,
    ),
    contribution(
      'gross-margin',
      'Gross margin',
      input.revenueRunRate *
        input.grossMargin *
        rules.grossMarginRevenueMultiple,
    ),
    contribution(
      'growth',
      'Growth',
      before * input.growth * rules.growthStageWeight,
    ),
    contribution(
      'weekly-active-users',
      'Weekly active users',
      input.wau * rules.weeklyActiveUserValue,
    ),
    contribution(
      'monthly-active-users',
      'Monthly active users',
      input.mau * rules.monthlyActiveUserValue,
    ),
    contribution(
      'retention',
      'Retention',
      before * input.retention * rules.retentionStageWeight,
    ),
    contribution(
      'research-assets',
      'Research assets',
      input.researchAssetValue * rules.researchAssetMultiple,
    ),
    contribution(
      'frontier-position',
      'Frontier position',
      before * input.frontierPosition * rules.frontierStageWeight,
    ),
    contribution('cash', 'Cash', input.cash * rules.cashMultiple),
    contribution(
      'recurring-burn',
      'Recurring burn',
      -recurringBurn * rules.burnPenaltyDays,
    ),
    contribution(
      'risk',
      'Risk',
      -before * input.risk * rules.riskStageWeight,
    ),
  ];
  const unboundedBase = before + sumContributions(contributions);
  requireFinite(unboundedBase, 'Unbounded valuation');
  const base = bounded(
    unboundedBase,
    rules.minimumValuation,
    rules.maximumValuation,
  );
  contributions.push(boundContribution(before, base, contributions));
  const low = bounded(
    base * (1 - rules.lowDiscount),
    rules.minimumValuation,
    rules.maximumValuation,
  );
  const high = bounded(
    base * (1 + rules.highPremium),
    rules.minimumValuation,
    rules.maximumValuation,
  );
  requireFinite(low, 'Low valuation');
  requireFinite(base, 'Base valuation');
  requireFinite(high, 'High valuation');

  return frozenFinanceClone({ before, low, base, high, contributions });
}

export function createStartupValuationModel(
  sourceRules: StartupValuationRules,
): ValuationModel {
  const rules = validateRules(sourceRules);
  return Object.freeze({
    value(input: FinanceSnapshot): ValuationExplanation {
      return valuationFor(input, rules);
    },
  });
}

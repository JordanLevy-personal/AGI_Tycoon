import {
  createOptionPoolTopUpTerms,
  ownershipBreakdown,
} from './capTable.js';
import type {
  FinanceSnapshot,
  FundingPolicy,
  FundingPolicyInput,
  FundingPolicyRules,
  FundingRoundOffer,
  GovernanceTerms,
  ValuationExplanation,
} from './contracts.js';
import { frozenFinanceClone } from './contracts.js';
import { priceTermSheet } from './funding.js';

const STANDARD_PREFERENCE = {
  multiple: 1,
  participation: 'non-participating',
} as const;

const PATIENT_GOVERNANCE = {
  founderSeats: 1,
  investorSeats: 0,
  independentSeats: 0,
  protectedDecisions: [],
} as const satisfies GovernanceTerms;

const PROTECTIVE_GOVERNANCE = {
  founderSeats: 1,
  investorSeats: 1,
  independentSeats: 1,
  protectedDecisions: ['new-financing', 'sale'],
} as const satisfies GovernanceTerms;

function requireFinite(value: number, label: string): void {
  if (!Number.isFinite(value)) {
    throw new Error(`${label} must be finite`);
  }
}

function requirePositive(value: number, label: string): void {
  requireFinite(value, label);
  if (value <= 0) {
    throw new Error(`${label} must be positive`);
  }
}

function requirePositiveInteger(value: number, label: string): void {
  requirePositive(value, label);
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${label} must be a positive safe integer`);
  }
}

type ValidatedFundingPolicyRules = FundingPolicyRules & {
  readonly optionPoolTargetPreMoneyOwnershipFraction: number;
};

function validatedRules(
  source: FundingPolicyRules,
): ValidatedFundingPolicyRules {
  if (!source || typeof source !== 'object') {
    throw new Error('Funding policy rules are required');
  }
  if (source.version !== 'v0.7') {
    throw new Error('Funding policy rules version must be v0.7');
  }
  requirePositiveInteger(source.offerLifetimeDays, 'Offer lifetime days');
  requirePositive(
    source.minimumOnCloseInvestment,
    'Minimum on-close investment',
  );
  requirePositive(
    source.maximumOnCloseInvestment,
    'Maximum on-close investment',
  );
  if (
    source.maximumOnCloseInvestment < source.minimumOnCloseInvestment
  ) {
    throw new Error(
      'Maximum on-close investment must be at least the minimum on-close investment',
    );
  }
  requireFinite(
    source.milestoneInvestmentFraction,
    'Milestone investment fraction',
  );
  if (
    source.milestoneInvestmentFraction <= 0 ||
    source.milestoneInvestmentFraction >= 1
  ) {
    throw new Error('Milestone investment fraction must be between 0 and 1');
  }
  requirePositive(source.minimumTotalInvestment, 'Minimum total investment');
  requirePositive(source.maximumTotalInvestment, 'Maximum total investment');
  if (source.maximumTotalInvestment < source.minimumTotalInvestment) {
    throw new Error(
      'Maximum total investment must be at least the minimum total investment',
    );
  }
  if (source.minimumTotalInvestment <= source.minimumOnCloseInvestment) {
    throw new Error(
      'Minimum total investment must exceed the minimum on-close investment',
    );
  }
  if (source.maximumTotalInvestment <= source.maximumOnCloseInvestment) {
    throw new Error(
      'Maximum total investment must exceed the maximum on-close investment',
    );
  }
  requirePositive(
    source.founderFriendlyValuationFactor,
    'Founder-friendly valuation factor',
  );
  requirePositive(
    source.protectiveValuationFactor,
    'Protective valuation factor',
  );
  if (
    source.founderFriendlyValuationFactor <=
    source.protectiveValuationFactor
  ) {
    throw new Error(
      'Founder-friendly valuation factor must exceed the protective valuation factor',
    );
  }
  requirePositive(
    source.milestoneMonthlyActiveUserGrowthFactor,
    'Milestone monthly active user growth factor',
  );
  if (source.milestoneMonthlyActiveUserGrowthFactor < 1) {
    throw new Error(
      'Milestone monthly active user growth factor must be at least 1',
    );
  }
  requirePositiveInteger(
    source.milestoneDeadlineDays,
    'Milestone deadline days',
  );
  const optionPoolTarget =
    source.optionPoolTargetPreMoneyOwnershipFraction;
  if (optionPoolTarget === undefined) {
    throw new Error('Option-pool target ownership is required');
  }
  requireFinite(optionPoolTarget, 'Option-pool target ownership');
  if (
    optionPoolTarget <= 0 ||
    optionPoolTarget >= 1
  ) {
    throw new Error('Option-pool target ownership must be between 0 and 1');
  }
  return frozenFinanceClone({
    ...source,
    optionPoolTargetPreMoneyOwnershipFraction: optionPoolTarget,
  });
}

function requireUnitRange(value: number, label: string): void {
  requireFinite(value, label);
  if (value < 0 || value > 1) {
    throw new Error(`${label} must be in the range 0 to 1`);
  }
}

function validateSnapshot(snapshot: FinanceSnapshot): void {
  if (snapshot.stage === 'public-incumbent') {
    throw new Error('Funding policy requires a startup finance snapshot');
  }
  for (const [label, value] of [
    ['Revenue run rate', snapshot.revenueRunRate],
    ['WAU', snapshot.wau],
    ['MAU', snapshot.mau],
    ['Research asset value', snapshot.researchAssetValue],
    ['Cash', snapshot.cash],
  ] as const) {
    requireFinite(value, label);
    if (value < 0) throw new Error(`${label} must be non-negative`);
  }
  requireFinite(snapshot.growth, 'Growth');
  requireFinite(snapshot.recurringBurn, 'Recurring burn');
  requireUnitRange(snapshot.grossMargin, 'Gross margin');
  requireUnitRange(snapshot.retention, 'Retention');
  requireUnitRange(snapshot.frontierPosition, 'Frontier position');
  requireUnitRange(snapshot.risk, 'Risk');
  if (snapshot.wau > snapshot.mau) {
    throw new Error('WAU must not exceed MAU');
  }
}

function validateValuation(valuation: ValuationExplanation): void {
  requireFinite(valuation.before, 'Valuation before');
  requirePositive(valuation.low, 'Low valuation');
  requirePositive(valuation.base, 'Base valuation');
  requirePositive(valuation.high, 'High valuation');
  if (valuation.low > valuation.base || valuation.base > valuation.high) {
    throw new Error('Valuation range must be ordered');
  }
  const traced =
    valuation.before +
    valuation.contributions.reduce((sum, row) => sum + row.amount, 0);
  if (traced !== valuation.base) {
    throw new Error('Valuation explanation must reconcile exactly');
  }
}

function requireDraw(rng: () => number): number {
  const draw = rng();
  if (!Number.isFinite(draw) || draw < 0 || draw >= 1) {
    throw new Error('Funding policy RNG must return a value in [0, 1)');
  }
  return draw;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function strength(snapshot: FinanceSnapshot): number {
  const boundedGrowth = clamp(snapshot.growth, 0, 1);
  return (
    boundedGrowth +
    snapshot.retention +
    snapshot.frontierPosition +
    (1 - snapshot.risk)
  ) / 4;
}

function totalInvestment(
  snapshot: FinanceSnapshot,
  rules: ValidatedFundingPolicyRules,
  draw: number,
): number {
  const base =
    rules.minimumTotalInvestment +
    (rules.maximumTotalInvestment - rules.minimumTotalInvestment) *
      strength(snapshot);
  const seedSpan =
    rules.founderFriendlyValuationFactor - rules.protectiveValuationFactor;
  return clamp(
    base * (1 + (draw - 0.5) * seedSpan),
    rules.minimumTotalInvestment,
    rules.maximumTotalInvestment,
  );
}

function splitInvestment(
  total: number,
  milestoneFraction: number,
  rules: FundingPolicyRules,
): { readonly onClose: number; readonly milestone: number } {
  const onClose = clamp(
    total * (1 - milestoneFraction),
    rules.minimumOnCloseInvestment,
    rules.maximumOnCloseInvestment,
  );
  const milestone = total - onClose;
  requirePositive(milestone, 'Milestone investment');
  return { onClose, milestone };
}

function offer(
  input: FundingPolicyInput,
  rules: ValidatedFundingPolicyRules,
  investor: 'patient' | 'protective',
  draw: number,
): FundingRoundOffer {
  const patient = investor === 'patient';
  const valuationFactor = patient
    ? rules.founderFriendlyValuationFactor
    : rules.protectiveValuationFactor;
  const jitterSpan =
    rules.founderFriendlyValuationFactor - rules.protectiveValuationFactor;
  const preMoneyValuation = clamp(
    input.valuation.base *
      valuationFactor *
      (1 + (draw - 0.5) * jitterSpan),
    input.valuation.low,
    input.valuation.high,
  );
  requirePositive(preMoneyValuation, 'Offer pre-money valuation');
  const total = totalInvestment(input.snapshot, rules, draw);
  const split = splitInvestment(
    total,
    patient
      ? rules.milestoneInvestmentFraction
      : rules.milestoneInvestmentFraction / 2,
    rules,
  );
  const prefix = `${input.round.id}-${investor}`;
  const investorId = patient ? 'patient-capital' : 'protective-capital';
  const commonClassId = input.capital.capTable.securityClasses
    .filter(({ kind }) => kind === 'common')
    .map(({ id }) => id)
    .sort()[0];
  if (!commonClassId) {
    throw new Error('Funding policy requires one common security class');
  }
  const optionPool = createOptionPoolTopUpTerms(input.capital.capTable, {
    holderId: 'employee-option-pool',
    securityClassId: commonClassId,
    targetPreMoneyOwnershipFraction:
      rules.optionPoolTargetPreMoneyOwnershipFraction,
  });
  const priced = priceTermSheet(input.capital.capTable, {
    id: `${prefix}-offer`,
    investorId,
    preMoneyValuation,
    preferredClassId: `${prefix}-preferred`,
    antiDilution: 'broad-based-weighted-average',
    liquidationPreference: STANDARD_PREFERENCE,
    optionPool,
    tranches: [
      {
        id: `${prefix}-mau`,
        investment: split.milestone,
        condition: {
          kind: 'milestone',
          milestone: {
            metricId: 'mau',
            comparator: 'at-least',
            threshold: Math.max(
              1,
              input.snapshot.mau *
                rules.milestoneMonthlyActiveUserGrowthFactor,
            ),
            deadlineDay:
              input.round.openedDay + rules.milestoneDeadlineDays,
          },
        },
      },
      {
        id: `${prefix}-close`,
        investment: split.onClose,
        condition: { kind: 'on-close' },
      },
    ],
  });
  return {
    ...priced,
    roundId: input.round.id,
    stage: input.round.stage,
    governance: patient ? PATIENT_GOVERNANCE : PROTECTIVE_GOVERNANCE,
    expiresDay: Math.min(
      input.round.closesDay,
      input.round.openedDay + rules.offerLifetimeDays,
    ),
  };
}

function createOffers(
  input: FundingPolicyInput,
  rules: ValidatedFundingPolicyRules,
): readonly FundingRoundOffer[] {
  validateSnapshot(input.snapshot);
  validateValuation(input.valuation);
  if (
    input.capital.activeRoundId !== input.round.id ||
    input.round.status !== 'preparing' ||
    !input.capital.rounds.some(
      (round) => round.id === input.round.id && round.status === 'preparing',
    )
  ) {
    throw new Error('Funding policy requires the active preparing round');
  }
  if (input.snapshot.stage !== input.capital.stage) {
    throw new Error('Funding snapshot stage must match company capital stage');
  }
  if (input.round.offers.length !== 0) {
    throw new Error('Preparing round must not already contain offers');
  }
  const ownership = ownershipBreakdown(input.capital.capTable);
  if (ownership.totalAsConvertedShares <= 0) {
    throw new Error('Funding policy requires a positive fully diluted cap table');
  }
  const patient = offer(input, rules, 'patient', requireDraw(input.rng));
  const protective = offer(
    input,
    rules,
    'protective',
    requireDraw(input.rng),
  );
  return frozenFinanceClone([patient, protective]);
}

export function createFundingPolicy(
  sourceRules: FundingPolicyRules,
): FundingPolicy {
  const rules = validatedRules(sourceRules);
  return Object.freeze({
    createOffers(input: FundingPolicyInput): readonly FundingRoundOffer[] {
      return createOffers(input, rules);
    },
  });
}

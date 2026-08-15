import type { Segment } from '../types.js';

export type SubscriptionPlanKind =
  | 'free-tier'
  | 'paid-api'
  | 'enterprise-contract';

/**
 * One published, immutable set of access terms.
 *
 * A price change creates a new plan ID. An accepted cohort keeps its original
 * plan ID until that plan expires.
 */
export interface SubscriptionPlan {
  readonly id: string;
  readonly actorId: string;
  readonly modelId: string;
  readonly segmentId: Segment;
  readonly kind: SubscriptionPlanKind;
  readonly pricePerMonth: number;
  readonly includedTokens: number;
  readonly overagePrice: number;
  readonly startsDay: number;
  readonly durationDays: number;
  readonly expiresDay: number;
  readonly dataPolicyId: string;
}

export interface SubscriptionPlanValidationContext {
  readonly actorId: string;
  readonly servingModelIds: readonly string[];
  readonly availableDataPolicyIds: readonly string[];
}

export type SubscriptionPlanValidationIssueCode =
  | 'invalid-plan-id'
  | 'actor-mismatch'
  | 'unknown-model'
  | 'invalid-segment'
  | 'invalid-plan-kind'
  | 'invalid-monthly-price'
  | 'invalid-included-tokens'
  | 'invalid-overage-price'
  | 'invalid-start-day'
  | 'invalid-duration'
  | 'invalid-expiry'
  | 'unknown-data-policy'
  | 'inconsistent-free-tier'
  | 'inconsistent-paid-api'
  | 'inconsistent-enterprise-contract';

export interface SubscriptionPlanValidationIssue {
  readonly code: SubscriptionPlanValidationIssueCode;
  readonly path: string;
  readonly message: string;
}

export interface SubscriptionPlanValidationResult {
  readonly valid: boolean;
  readonly issues: readonly SubscriptionPlanValidationIssue[];
}

export interface SubscriptionPlanValidator {
  validate(
    plan: SubscriptionPlan,
    context: SubscriptionPlanValidationContext,
  ): SubscriptionPlanValidationResult;
}

export interface SubscriptionPriceChangeFactInput {
  readonly previousPlan: SubscriptionPlan;
  readonly currentPlan: SubscriptionPlan;
  readonly effectiveDay: number;
}

/** Public price evidence consumed by the loyalty model. */
export interface SubscriptionPriceChangeFact {
  readonly actorId: string;
  readonly modelId: string;
  readonly segmentId: Segment;
  readonly previousSubscriptionPlanId: string;
  readonly currentSubscriptionPlanId: string;
  readonly effectiveDay: number;
  readonly previousPricePerMonth: number;
  readonly currentPricePerMonth: number;
  readonly absolutePriceChange: number;
  readonly fractionalPriceChange: number;
  readonly previousOveragePrice: number;
  readonly currentOveragePrice: number;
}

const SEGMENTS = new Set<string>([
  'developers',
  'enterprise',
  'massMarket',
]);
const PLAN_KINDS = new Set<string>([
  'free-tier',
  'paid-api',
  'enterprise-contract',
]);
/** Canonical minimum term for every new enterprise-contract plan version. */
export const MINIMUM_ENTERPRISE_TERM_DAYS = 30;

function issue(
  code: SubscriptionPlanValidationIssueCode,
  path: string,
  message: string,
): SubscriptionPlanValidationIssue {
  return Object.freeze({ code, path, message });
}

function isFiniteNonnegative(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

function isPositiveDay(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

function hasValidExpiry(plan: SubscriptionPlan): boolean {
  return (
    isPositiveDay(plan.startsDay) &&
    isPositiveDay(plan.durationDays) &&
    isPositiveDay(plan.expiresDay) &&
    plan.startsDay + plan.durationDays - 1 === plan.expiresDay
  );
}

function validate(
  plan: SubscriptionPlan,
  context: SubscriptionPlanValidationContext,
): SubscriptionPlanValidationResult {
  const issues: SubscriptionPlanValidationIssue[] = [];

  if (plan.id.trim() === '') {
    issues.push(
      issue('invalid-plan-id', 'id', 'The subscription plan needs an ID.'),
    );
  }
  if (plan.actorId !== context.actorId) {
    issues.push(
      issue(
        'actor-mismatch',
        'actorId',
        'The subscription plan must belong to the acting lab.',
      ),
    );
  }
  if (
    plan.modelId.trim() === '' ||
    !context.servingModelIds.includes(plan.modelId)
  ) {
    issues.push(
      issue(
        'unknown-model',
        'modelId',
        'The subscription plan needs an available serving model.',
      ),
    );
  }
  if (!SEGMENTS.has(plan.segmentId)) {
    issues.push(
      issue(
        'invalid-segment',
        'segmentId',
        'The subscription plan needs a known market segment.',
      ),
    );
  }
  if (!PLAN_KINDS.has(plan.kind)) {
    issues.push(
      issue(
        'invalid-plan-kind',
        'kind',
        'The subscription plan needs a supported access kind.',
      ),
    );
  }
  if (!isFiniteNonnegative(plan.pricePerMonth)) {
    issues.push(
      issue(
        'invalid-monthly-price',
        'pricePerMonth',
        'The monthly price must be a finite non-negative number.',
      ),
    );
  }
  if (!isFiniteNonnegative(plan.includedTokens)) {
    issues.push(
      issue(
        'invalid-included-tokens',
        'includedTokens',
        'Included usage must be a finite non-negative number.',
      ),
    );
  }
  if (!isFiniteNonnegative(plan.overagePrice)) {
    issues.push(
      issue(
        'invalid-overage-price',
        'overagePrice',
        'The overage price must be a finite non-negative number.',
      ),
    );
  }
  if (!isPositiveDay(plan.startsDay)) {
    issues.push(
      issue(
        'invalid-start-day',
        'startsDay',
        'The start day must be a positive whole number.',
      ),
    );
  }
  if (!isPositiveDay(plan.durationDays)) {
    issues.push(
      issue(
        'invalid-duration',
        'durationDays',
        'The duration must be a positive whole number.',
      ),
    );
  }
  if (!hasValidExpiry(plan)) {
    issues.push(
      issue(
        'invalid-expiry',
        'expiresDay',
        'The expiry day must equal the inclusive end of the plan term.',
      ),
    );
  }
  if (!context.availableDataPolicyIds.includes(plan.dataPolicyId)) {
    issues.push(
      issue(
        'unknown-data-policy',
        'dataPolicyId',
        'The subscription plan needs an available data policy.',
      ),
    );
  }

  const validPrices =
    isFiniteNonnegative(plan.pricePerMonth) &&
    isFiniteNonnegative(plan.overagePrice);
  if (
    plan.kind === 'free-tier' &&
    validPrices &&
    (plan.pricePerMonth !== 0 || plan.overagePrice !== 0)
  ) {
    issues.push(
      issue(
        'inconsistent-free-tier',
        'kind',
        'A free-tier plan cannot charge a monthly or overage price.',
      ),
    );
  }
  if (
    plan.kind === 'paid-api' &&
    validPrices &&
    plan.pricePerMonth === 0 &&
    plan.overagePrice === 0
  ) {
    issues.push(
      issue(
        'inconsistent-paid-api',
        'kind',
        'A paid API plan must have a monthly or overage price.',
      ),
    );
  }
  if (
    plan.kind === 'enterprise-contract' &&
    isPositiveDay(plan.durationDays) &&
    plan.durationDays < MINIMUM_ENTERPRISE_TERM_DAYS
  ) {
    issues.push(
      issue(
        'inconsistent-enterprise-contract',
        'durationDays',
        'An enterprise contract must have a term of at least 30 days.',
      ),
    );
  }

  const frozenIssues = Object.freeze([...issues]);
  return Object.freeze({
    valid: frozenIssues.length === 0,
    issues: frozenIssues,
  });
}

function finiteNonnegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function finiteDay(value: number): number {
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function cappedDifferenceMagnitude(left: number, right: number): number {
  const larger = Math.max(left, right);
  const smaller = Math.min(left, right);
  return larger - smaller;
}

function fractionalChange(previous: number, current: number): number {
  if (previous === 0) {
    return current === 0 ? 0 : 1;
  }
  const difference = current - previous;
  if (!Number.isFinite(difference)) {
    return difference > 0 ? Number.MAX_VALUE : -Number.MAX_VALUE;
  }
  const fraction = difference / previous;
  if (!Number.isFinite(fraction)) {
    return fraction > 0 ? Number.MAX_VALUE : -Number.MAX_VALUE;
  }
  return fraction;
}

export function createSubscriptionPriceChangeFact(
  input: SubscriptionPriceChangeFactInput,
): SubscriptionPriceChangeFact {
  const previousPricePerMonth = finiteNonnegative(
    input.previousPlan.pricePerMonth,
  );
  const currentPricePerMonth = finiteNonnegative(
    input.currentPlan.pricePerMonth,
  );

  return Object.freeze({
    actorId: input.currentPlan.actorId,
    modelId: input.currentPlan.modelId,
    segmentId: input.currentPlan.segmentId,
    previousSubscriptionPlanId: input.previousPlan.id,
    currentSubscriptionPlanId: input.currentPlan.id,
    effectiveDay: finiteDay(input.effectiveDay),
    previousPricePerMonth,
    currentPricePerMonth,
    absolutePriceChange: cappedDifferenceMagnitude(
      previousPricePerMonth,
      currentPricePerMonth,
    ),
    fractionalPriceChange: fractionalChange(
      previousPricePerMonth,
      currentPricePerMonth,
    ),
    previousOveragePrice: finiteNonnegative(
      input.previousPlan.overagePrice,
    ),
    currentOveragePrice: finiteNonnegative(input.currentPlan.overagePrice),
  });
}

/** Create the shared player/rival offer validator. */
export function createSubscriptionPlanValidator(): SubscriptionPlanValidator {
  return Object.freeze({ validate });
}

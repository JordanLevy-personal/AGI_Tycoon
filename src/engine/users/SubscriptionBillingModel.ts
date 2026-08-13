import type { Segment } from '../types.js';
import type {
  SubscriptionPlan,
  SubscriptionPlanKind,
} from './SubscriptionPlanValidator.js';
import type { UserCohort } from './contracts.js';

export interface SubscriptionServedUsage {
  readonly cohortId: string;
  readonly activeUsers: number;
  readonly servedTokens: number;
}

export interface SubscriptionBillingInput {
  readonly day: number;
  readonly daysPerMonth: number;
  /** Human tokens represented by one serving-engine token unit. */
  readonly tokensPerEngineUnit?: number;
  readonly plans: readonly SubscriptionPlan[];
  readonly cohorts: readonly UserCohort[];
  readonly servedUsage: readonly SubscriptionServedUsage[];
}

export interface SubscriptionBillingRow {
  readonly cohortId: string;
  readonly subscriptionPlanId: string;
  readonly actorId: string;
  readonly modelId: string;
  readonly segmentId: Segment;
  readonly kind: SubscriptionPlanKind;
  readonly activeUsers: number;
  readonly servedTokens: number;
  readonly includedTokensApplied: number;
  readonly overageTokens: number;
  readonly baseRevenue: number;
  readonly overageRevenue: number;
  readonly revenue: number;
}

export interface SubscriptionModelBilling {
  readonly actorId: string;
  readonly modelId: string;
  readonly activeUsers: number;
  readonly servedTokens: number;
  readonly baseRevenue: number;
  readonly overageRevenue: number;
  readonly revenue: number;
}

export interface SubscriptionActorBilling {
  readonly actorId: string;
  readonly activeUsers: number;
  readonly servedTokens: number;
  readonly baseRevenue: number;
  readonly overageRevenue: number;
  readonly revenue: number;
}

export type SubscriptionBillingIssueCode =
  | 'duplicate-plan-id'
  | 'duplicate-cohort-id'
  | 'duplicate-usage-row'
  | 'unknown-cohort'
  | 'missing-subscription-plan'
  | 'subscription-subject-mismatch'
  | 'inactive-subscription';

export interface SubscriptionBillingIssue {
  readonly code: SubscriptionBillingIssueCode;
  readonly subjectId: string;
  readonly message: string;
}

export interface SubscriptionBillingOutcome {
  readonly day: number;
  readonly rows: readonly SubscriptionBillingRow[];
  readonly models: readonly SubscriptionModelBilling[];
  readonly actors: readonly SubscriptionActorBilling[];
  readonly issues: readonly SubscriptionBillingIssue[];
  readonly activeUsers: number;
  readonly servedTokens: number;
  readonly baseRevenue: number;
  readonly overageRevenue: number;
  readonly revenue: number;
}

export interface SubscriptionBillingModel {
  settle(input: SubscriptionBillingInput): SubscriptionBillingOutcome;
}

interface BillingTotals {
  readonly activeUsers: number;
  readonly servedTokens: number;
  readonly baseRevenue: number;
  readonly overageRevenue: number;
  readonly revenue: number;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function finiteNonnegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function finitePositive(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function finiteDay(value: number): number {
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function cappedAdd(left: number, right: number): number {
  return left > Number.MAX_VALUE - right ? Number.MAX_VALUE : left + right;
}

function cappedProduct(left: number, right: number): number {
  if (left === 0 || right === 0) {
    return 0;
  }
  return left > Number.MAX_VALUE / right
    ? Number.MAX_VALUE
    : left * right;
}

function cappedDivide(value: number, divisor: number): number {
  if (value === 0) {
    return 0;
  }
  const result = value / divisor;
  return Number.isFinite(result) ? result : Number.MAX_VALUE;
}

function issue(
  code: SubscriptionBillingIssueCode,
  subjectId: string,
  message: string,
): SubscriptionBillingIssue {
  return Object.freeze({ code, subjectId, message });
}

function mapUniqueById<T extends { readonly id: string }>(
  values: readonly T[],
  duplicateCode: 'duplicate-plan-id' | 'duplicate-cohort-id',
  issues: SubscriptionBillingIssue[],
): Map<string, T> {
  const result = new Map<string, T>();
  for (const value of [...values].sort((left, right) =>
    compareText(left.id, right.id),
  )) {
    if (result.has(value.id)) {
      issues.push(
        issue(
          duplicateCode,
          value.id,
          `The billing input contains more than one ${duplicateCode === 'duplicate-plan-id' ? 'plan' : 'cohort'} with this ID.`,
        ),
      );
      continue;
    }
    result.set(value.id, value);
  }
  return result;
}

function canonicalUsage(
  usage: readonly SubscriptionServedUsage[],
  issues: SubscriptionBillingIssue[],
): readonly SubscriptionServedUsage[] {
  const result = new Map<string, SubscriptionServedUsage>();
  for (const entry of [...usage].sort((left, right) =>
    compareText(left.cohortId, right.cohortId),
  )) {
    if (result.has(entry.cohortId)) {
      issues.push(
        issue(
          'duplicate-usage-row',
          entry.cohortId,
          'The billing input contains more than one usage row for this cohort.',
        ),
      );
      continue;
    }
    result.set(entry.cohortId, entry);
  }
  return Object.freeze([...result.values()]);
}

function emptyTotals(): BillingTotals {
  return {
    activeUsers: 0,
    servedTokens: 0,
    baseRevenue: 0,
    overageRevenue: 0,
    revenue: 0,
  };
}

function addTotals(
  total: BillingTotals,
  value: BillingTotals,
): BillingTotals {
  return {
    activeUsers: cappedAdd(total.activeUsers, value.activeUsers),
    servedTokens: cappedAdd(total.servedTokens, value.servedTokens),
    baseRevenue: cappedAdd(total.baseRevenue, value.baseRevenue),
    overageRevenue: cappedAdd(
      total.overageRevenue,
      value.overageRevenue,
    ),
    revenue: cappedAdd(total.revenue, value.revenue),
  };
}

function subscriptionIsActive(plan: SubscriptionPlan, day: number): boolean {
  return day >= plan.startsDay && day <= plan.expiresDay;
}

function subjectMatches(
  plan: SubscriptionPlan,
  cohort: UserCohort,
): boolean {
  return (
    plan.actorId === cohort.labId &&
    plan.modelId === cohort.modelId &&
    plan.segmentId === cohort.segmentId
  );
}

function billRow(
  plan: SubscriptionPlan,
  cohort: UserCohort,
  usage: SubscriptionServedUsage,
  daysPerMonth: number,
  tokensPerEngineUnit: number,
): SubscriptionBillingRow {
  const activeUsers = Math.min(
    finiteNonnegative(cohort.users),
    finiteNonnegative(usage.activeUsers),
  );
  const servedTokens = finiteNonnegative(usage.servedTokens);
  const pricePerMonth = finiteNonnegative(plan.pricePerMonth);
  const includedTokens = cappedDivide(
    finiteNonnegative(plan.includedTokens),
    tokensPerEngineUnit,
  );
  const overagePrice = finiteNonnegative(plan.overagePrice);

  let includedTokensApplied = 0;
  let baseRevenue = 0;
  if (plan.kind === 'free-tier') {
    includedTokensApplied = servedTokens;
  } else if (plan.kind === 'paid-api') {
    includedTokensApplied = Math.min(
      servedTokens,
      cappedDivide(cappedProduct(activeUsers, includedTokens), daysPerMonth),
    );
    baseRevenue = cappedDivide(
      cappedProduct(activeUsers, pricePerMonth),
      daysPerMonth,
    );
  } else {
    includedTokensApplied = Math.min(
      servedTokens,
      cappedDivide(includedTokens, daysPerMonth),
    );
    baseRevenue = cappedDivide(pricePerMonth, daysPerMonth);
  }

  const overageTokens = Math.max(0, servedTokens - includedTokensApplied);
  const overageRevenue = cappedProduct(overageTokens, overagePrice);
  const revenue = cappedAdd(baseRevenue, overageRevenue);

  return Object.freeze({
    cohortId: cohort.id,
    subscriptionPlanId: plan.id,
    actorId: plan.actorId,
    modelId: plan.modelId,
    segmentId: plan.segmentId,
    kind: plan.kind,
    activeUsers,
    servedTokens,
    includedTokensApplied,
    overageTokens,
    baseRevenue,
    overageRevenue,
    revenue,
  });
}

function aggregateModels(
  rows: readonly SubscriptionBillingRow[],
): readonly SubscriptionModelBilling[] {
  const totals = new Map<string, SubscriptionModelBilling>();
  for (const row of rows) {
    const key = `${row.actorId}\u0000${row.modelId}`;
    const before = totals.get(key) ?? {
      actorId: row.actorId,
      modelId: row.modelId,
      ...emptyTotals(),
    };
    totals.set(key, {
      actorId: row.actorId,
      modelId: row.modelId,
      ...addTotals(before, row),
    });
  }
  return Object.freeze(
    [...totals.values()]
      .sort(
        (left, right) =>
          compareText(left.actorId, right.actorId) ||
          compareText(left.modelId, right.modelId),
      )
      .map((model) => Object.freeze(model)),
  );
}

function aggregateActors(
  models: readonly SubscriptionModelBilling[],
): readonly SubscriptionActorBilling[] {
  const totals = new Map<string, SubscriptionActorBilling>();
  for (const model of models) {
    const before = totals.get(model.actorId) ?? {
      actorId: model.actorId,
      ...emptyTotals(),
    };
    totals.set(model.actorId, {
      actorId: model.actorId,
      ...addTotals(before, model),
    });
  }
  return Object.freeze(
    [...totals.values()]
      .sort((left, right) => compareText(left.actorId, right.actorId))
      .map((actor) => Object.freeze(actor)),
  );
}

function settle(input: SubscriptionBillingInput): SubscriptionBillingOutcome {
  const issues: SubscriptionBillingIssue[] = [];
  const plans = mapUniqueById(
    input.plans,
    'duplicate-plan-id',
    issues,
  );
  const cohorts = mapUniqueById(
    input.cohorts,
    'duplicate-cohort-id',
    issues,
  );
  const usage = canonicalUsage(input.servedUsage, issues);
  const day = finiteDay(input.day);
  const daysPerMonth = finitePositive(input.daysPerMonth, 1);
  const tokensPerEngineUnit = finitePositive(input.tokensPerEngineUnit ?? 1, 1);
  const rows: SubscriptionBillingRow[] = [];

  for (const entry of usage) {
    const cohort = cohorts.get(entry.cohortId);
    if (!cohort) {
      issues.push(
        issue(
          'unknown-cohort',
          entry.cohortId,
          'The served usage row does not match a known user cohort.',
        ),
      );
      continue;
    }
    const plan = plans.get(cohort.subscriptionPlanId);
    if (!plan) {
      issues.push(
        issue(
          'missing-subscription-plan',
          cohort.id,
          'The cohort subscription plan is not present in the billing input.',
        ),
      );
      continue;
    }
    if (!subjectMatches(plan, cohort)) {
      issues.push(
        issue(
          'subscription-subject-mismatch',
          cohort.id,
          'The cohort and its subscription plan name different subjects.',
        ),
      );
      continue;
    }
    if (!subscriptionIsActive(plan, day)) {
      issues.push(
        issue(
          'inactive-subscription',
          cohort.id,
          'The cohort subscription is not active on this billing day.',
        ),
      );
      continue;
    }
    rows.push(
      billRow(plan, cohort, entry, daysPerMonth, tokensPerEngineUnit),
    );
  }

  rows.sort((left, right) => compareText(left.cohortId, right.cohortId));
  issues.sort(
    (left, right) =>
      compareText(left.subjectId, right.subjectId) ||
      compareText(left.code, right.code),
  );
  const frozenRows = Object.freeze([...rows]);
  const models = aggregateModels(frozenRows);
  const actors = aggregateActors(models);
  const totals = actors.reduce(addTotals, emptyTotals());

  return Object.freeze({
    day,
    rows: frozenRows,
    models,
    actors,
    issues: Object.freeze([...issues]),
    ...totals,
  });
}

/** Create the actor-neutral subscription settlement law. */
export function createSubscriptionBillingModel(): SubscriptionBillingModel {
  return Object.freeze({ settle });
}

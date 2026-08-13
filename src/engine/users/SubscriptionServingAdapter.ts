import type { Segment } from '../types.js';
import {
  createSubscriptionBillingModel,
  type SubscriptionBillingModel,
  type SubscriptionBillingOutcome,
} from './SubscriptionBillingModel.js';
import type { SubscriptionPlan } from './SubscriptionPlanValidator.js';
import type {
  CohortDemandOutcome,
  UserCohort,
} from './contracts.js';

/** Capacity already settled by the shared inference allocator. */
export interface ActorModelCapacityRow {
  readonly actorId: string;
  readonly modelId: string;
  readonly requestedTokens: number;
  readonly servedTokens: number;
}

export interface SubscriptionServingInput {
  readonly day: number;
  readonly daysPerMonth: number;
  /** Human tokens represented by one serving-engine token unit. */
  readonly tokensPerEngineUnit?: number;
  /** Complete immutable plan history. Cohorts select terms only by plan ID. */
  readonly plans: readonly SubscriptionPlan[];
  readonly cohorts: readonly UserCohort[];
  readonly cohortDemand: CohortDemandOutcome;
  readonly capacityRows: readonly ActorModelCapacityRow[];
}

export interface CohortServingRow {
  readonly cohortId: string;
  readonly actorId: string;
  readonly modelId: string;
  readonly segmentId: Segment;
  readonly subscriptionPlanId: string;
  readonly activeUsers: number;
  readonly requestedTokens: number;
  readonly servedTokens: number;
  readonly unservedTokens: number;
  readonly serviceRate: number;
}

export interface ActorModelServingReconciliation {
  readonly actorId: string;
  readonly modelId: string;
  readonly cohortRequestedTokens: number;
  readonly capacityRequestedTokens: number;
  readonly capacityServedTokens: number;
  readonly allocatedServedTokens: number;
  readonly unallocatedServedTokens: number;
}

export interface SubscriptionServingOutcome {
  readonly cohorts: readonly CohortServingRow[];
  readonly reconciliations: readonly ActorModelServingReconciliation[];
  readonly billing: SubscriptionBillingOutcome;
  readonly requestedTokens: number;
  readonly capacityRequestedTokens: number;
  readonly capacityServedTokens: number;
  readonly servedTokens: number;
  readonly unservedTokens: number;
  readonly unallocatedServedTokens: number;
}

export interface SubscriptionServingAdapter {
  settle(input: SubscriptionServingInput): SubscriptionServingOutcome;
}

interface CanonicalDemand {
  readonly cohort: UserCohort;
  readonly activeUsers: number;
  readonly requestedTokens: number;
}

interface CapacityTotal {
  readonly actorId: string;
  readonly modelId: string;
  readonly requestedTokens: number;
  readonly servedTokens: number;
}

const MAX_FINITE = Number.MAX_VALUE;

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function groupKey(actorId: string, modelId: string): string {
  return `${actorId}\u0000${modelId}`;
}

function finiteNonnegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function cappedAdd(left: number, right: number): number {
  return left > MAX_FINITE - right ? MAX_FINITE : left + right;
}

function sumFinite(values: readonly number[]): number {
  return values.reduce(
    (total, value) => cappedAdd(total, finiteNonnegative(value)),
    0,
  );
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}

function canonicalCohorts(
  cohorts: readonly UserCohort[],
): ReadonlyMap<string, UserCohort> {
  const byId = new Map<string, UserCohort>();
  for (const cohort of [...cohorts].sort((left, right) =>
    compareText(left.id, right.id),
  )) {
    if (!byId.has(cohort.id)) {
      byId.set(cohort.id, cohort);
    }
  }
  return byId;
}

function canonicalDemandRows(
  input: SubscriptionServingInput,
): readonly CanonicalDemand[] {
  const cohorts = canonicalCohorts(input.cohorts);
  const demandByCohort = new Map<
    string,
    { activeUsers: number; requestedTokens: number }
  >();

  for (const row of [...input.cohortDemand.rows].sort((left, right) =>
    compareText(left.cohortId, right.cohortId),
  )) {
    const current = demandByCohort.get(row.cohortId) ?? {
      activeUsers: 0,
      requestedTokens: 0,
    };
    demandByCohort.set(row.cohortId, {
      activeUsers: cappedAdd(
        current.activeUsers,
        finiteNonnegative(row.activeUsers),
      ),
      requestedTokens: cappedAdd(
        current.requestedTokens,
        finiteNonnegative(row.requestedTokens),
      ),
    });
  }

  const rows: CanonicalDemand[] = [];
  for (const [cohortId, demand] of [...demandByCohort].sort(([left], [right]) =>
    compareText(left, right),
  )) {
    const cohort = cohorts.get(cohortId);
    if (!cohort) continue;
    rows.push({
      cohort,
      activeUsers: Math.min(
        finiteNonnegative(cohort.users),
        demand.activeUsers,
      ),
      requestedTokens: demand.requestedTokens,
    });
  }
  return rows;
}

function canonicalCapacityRows(
  rows: readonly ActorModelCapacityRow[],
): ReadonlyMap<string, CapacityTotal> {
  const totals = new Map<string, CapacityTotal>();
  for (const row of [...rows].sort(
    (left, right) =>
      compareText(left.actorId, right.actorId) ||
      compareText(left.modelId, right.modelId),
  )) {
    const key = groupKey(row.actorId, row.modelId);
    const current = totals.get(key) ?? {
      actorId: row.actorId,
      modelId: row.modelId,
      requestedTokens: 0,
      servedTokens: 0,
    };
    totals.set(key, {
      ...current,
      requestedTokens: cappedAdd(
        current.requestedTokens,
        finiteNonnegative(row.requestedTokens),
      ),
      servedTokens: cappedAdd(
        current.servedTokens,
        finiteNonnegative(row.servedTokens),
      ),
    });
  }
  return totals;
}

function allocateGroup(
  rows: readonly CanonicalDemand[],
  capacityServedTokens: number,
): ReadonlyMap<string, number> {
  const servedByCohort = new Map<string, number>();
  const positiveRows = rows.filter((row) => row.requestedTokens > 0);
  const requestedTokens = sumFinite(
    positiveRows.map((row) => row.requestedTokens),
  );
  const target = Math.min(
    requestedTokens,
    finiteNonnegative(capacityServedTokens),
  );
  let allocated = 0;

  for (const [index, row] of positiveRows.entries()) {
    const last = index === positiveRows.length - 1;
    const proportional = last
      ? Math.max(0, target - allocated)
      : target * (row.requestedTokens / requestedTokens);
    const served = Math.min(row.requestedTokens, proportional);
    servedByCohort.set(row.cohort.id, served);
    allocated = cappedAdd(allocated, served);
  }

  return servedByCohort;
}

function settle(
  input: SubscriptionServingInput,
  billingModel: SubscriptionBillingModel,
): SubscriptionServingOutcome {
  const demandRows = canonicalDemandRows(input);
  const capacityByGroup = canonicalCapacityRows(input.capacityRows);
  const demandByGroup = new Map<string, CanonicalDemand[]>();
  for (const row of demandRows) {
    const key = groupKey(row.cohort.labId, row.cohort.modelId);
    const group = demandByGroup.get(key) ?? [];
    group.push(row);
    demandByGroup.set(key, group);
  }

  const allKeys = [...new Set([
    ...demandByGroup.keys(),
    ...capacityByGroup.keys(),
  ])].sort(compareText);
  const servedByCohort = new Map<string, number>();
  const reconciliations: ActorModelServingReconciliation[] = [];

  for (const key of allKeys) {
    const rows = [...(demandByGroup.get(key) ?? [])].sort((left, right) =>
      compareText(left.cohort.id, right.cohort.id),
    );
    const capacity = capacityByGroup.get(key);
    const [fallbackActorId = '', fallbackModelId = ''] = key.split('\u0000');
    const actorId = capacity?.actorId ?? rows[0]?.cohort.labId ?? fallbackActorId;
    const modelId = capacity?.modelId ?? rows[0]?.cohort.modelId ?? fallbackModelId;
    const cohortRequestedTokens = sumFinite(
      rows.map((row) => row.requestedTokens),
    );
    const capacityRequestedTokens = capacity?.requestedTokens ?? 0;
    const capacityServedTokens = capacity?.servedTokens ?? 0;
    const groupServed = allocateGroup(rows, capacityServedTokens);
    for (const [cohortId, servedTokens] of groupServed) {
      servedByCohort.set(cohortId, servedTokens);
    }
    const allocatedServedTokens = sumFinite([...groupServed.values()]);
    reconciliations.push({
      actorId,
      modelId,
      cohortRequestedTokens,
      capacityRequestedTokens,
      capacityServedTokens,
      allocatedServedTokens,
      unallocatedServedTokens: Math.max(
        0,
        capacityServedTokens - allocatedServedTokens,
      ),
    });
  }

  const cohorts: CohortServingRow[] = demandRows.map((row) => {
    const servedTokens = Math.min(
      row.requestedTokens,
      servedByCohort.get(row.cohort.id) ?? 0,
    );
    return {
      cohortId: row.cohort.id,
      actorId: row.cohort.labId,
      modelId: row.cohort.modelId,
      segmentId: row.cohort.segmentId,
      subscriptionPlanId: row.cohort.subscriptionPlanId,
      activeUsers: row.activeUsers,
      requestedTokens: row.requestedTokens,
      servedTokens,
      unservedTokens: Math.max(0, row.requestedTokens - servedTokens),
      serviceRate:
        row.requestedTokens > 0 ? servedTokens / row.requestedTokens : 1,
    };
  });

  const billing = billingModel.settle({
    day: input.day,
    daysPerMonth: input.daysPerMonth,
    tokensPerEngineUnit: input.tokensPerEngineUnit,
    plans: input.plans,
    cohorts: input.cohorts,
    servedUsage: cohorts.map((row) => ({
      cohortId: row.cohortId,
      activeUsers: row.activeUsers,
      servedTokens: row.servedTokens,
    })),
  });

  return deepFreeze({
    cohorts,
    reconciliations,
    billing,
    requestedTokens: sumFinite(cohorts.map((row) => row.requestedTokens)),
    capacityRequestedTokens: sumFinite(
      reconciliations.map((row) => row.capacityRequestedTokens),
    ),
    capacityServedTokens: sumFinite(
      reconciliations.map((row) => row.capacityServedTokens),
    ),
    servedTokens: sumFinite(cohorts.map((row) => row.servedTokens)),
    unservedTokens: sumFinite(cohorts.map((row) => row.unservedTokens)),
    unallocatedServedTokens: sumFinite(
      reconciliations.map((row) => row.unallocatedServedTokens),
    ),
  });
}

/** Compose capacity settlement with immutable subscription billing. */
export function createSubscriptionServingAdapter(
  billingModel: SubscriptionBillingModel = createSubscriptionBillingModel(),
): SubscriptionServingAdapter {
  return deepFreeze({
    settle(input: SubscriptionServingInput): SubscriptionServingOutcome {
      return settle(input, billingModel);
    },
  });
}

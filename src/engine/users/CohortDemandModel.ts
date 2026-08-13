import type {
  CohortDemandInput,
  CohortDemandModel,
  CohortDemandOutcome,
  CohortDemandRow,
  UserCohort,
} from './contracts.js';

/** Versioned constants for the analytic cohort-to-token projection. */
export interface CohortDemandRules {
  /** Fallback window when a cohort has no completed daily activity evidence. */
  readonly activeWindowDays: number;
  /** Human-readable tokens represented by one serving-engine token unit. */
  readonly tokensPerEngineUnit: number;
  /** Positive scale at which tail growth reaches half of its remaining cap. */
  readonly tailShapeSaturation: number;
  /** Maximum tail shape accepted from one cohort. */
  readonly maximumTailShape: number;
}

interface NormalizedCohortDemandRules {
  readonly activeWindowDays: number;
  readonly tokensPerEngineUnit: number;
  readonly tailShapeSaturation: number;
  readonly maximumTailShape: number;
}

const MAX_FINITE = Number.MAX_VALUE;

function finiteNonNegative(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

function finitePositive(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 1;
}

function normalizedRules(
  rules: CohortDemandRules,
): NormalizedCohortDemandRules {
  return Object.freeze({
    activeWindowDays: finitePositive(rules.activeWindowDays),
    tokensPerEngineUnit: finitePositive(rules.tokensPerEngineUnit),
    tailShapeSaturation: finitePositive(rules.tailShapeSaturation),
    maximumTailShape: finiteNonNegative(rules.maximumTailShape),
  });
}

function saturatingAdd(left: number, right: number): number {
  const sum = left + right;
  return Number.isFinite(sum) ? Math.max(0, sum) : MAX_FINITE;
}

function saturatingProduct(left: number, right: number): number {
  const product = left * right;
  return Number.isFinite(product) ? Math.max(0, product) : MAX_FINITE;
}

function expectedTokensPerActiveUser(
  cohort: UserCohort,
  rules: NormalizedCohortDemandRules,
): number {
  const shape = Math.min(
    rules.maximumTailShape,
    finiteNonNegative(cohort.usage.tailShape),
  );
  const median = finiteNonNegative(
    cohort.usage.medianTokensPerActiveUser,
  );
  const maximum = Math.max(
    median,
    finiteNonNegative(cohort.usage.maximumTokensPerUser),
  );
  const tailFraction = shape / (shape + rules.tailShapeSaturation);
  const projected = median + (maximum - median) * tailFraction;
  return Math.min(maximum, finiteNonNegative(projected));
}

function projectedActiveUsers(
  cohort: UserCohort,
  rules: NormalizedCohortDemandRules,
  day: number,
): number {
  const users = finiteNonNegative(cohort.users);
  const completedDay = Math.floor(day) - 1;
  let hasCompletedDayEvidence = false;
  let completedDayActiveUsers = 0;
  for (const bucket of cohort.activityBuckets) {
    if (!Number.isFinite(bucket.day) || Math.floor(bucket.day) !== completedDay) {
      continue;
    }
    hasCompletedDayEvidence = true;
    completedDayActiveUsers = saturatingAdd(
      completedDayActiveUsers,
      finiteNonNegative(bucket.users),
    );
  }
  if (hasCompletedDayEvidence) {
    return Math.min(users, completedDayActiveUsers);
  }

  // Imported and newly allocated cohorts can have no completed daily bucket.
  // Preserve a bounded WAU average until retention records the first one.
  const active7d = finiteNonNegative(cohort.active7d);
  return Math.min(users, active7d) / rules.activeWindowDays;
}

function requestedEngineTokens(
  activeUsers: number,
  tokensPerActiveUser: number,
  rules: NormalizedCohortDemandRules,
): number {
  const humanTokens = saturatingProduct(activeUsers, tokensPerActiveUser);
  const requested = humanTokens / rules.tokensPerEngineUnit;
  return Number.isFinite(requested) ? Math.max(0, requested) : MAX_FINITE;
}

function canonicalCohortKey(cohort: UserCohort): string {
  return [
    cohort.id,
    cohort.segmentId,
    cohort.labId,
    cohort.modelId,
    String(cohort.acquiredDay),
    String(cohort.users),
    String(cohort.active7d),
    String(cohort.active30d),
    String(cohort.usage.medianTokensPerActiveUser),
    String(cohort.usage.tailShape),
    String(cohort.usage.maximumTokensPerUser),
  ].join('\u0000');
}

function project(
  input: CohortDemandInput,
  rules: NormalizedCohortDemandRules,
): CohortDemandOutcome {
  const cohorts = [...input.cohorts].sort((left, right) =>
    canonicalCohortKey(left).localeCompare(canonicalCohortKey(right)),
  );
  let activeUsers = 0;
  let requestedTokens = 0;
  const rows: CohortDemandRow[] = cohorts.map((cohort) => {
    const rowActiveUsers = projectedActiveUsers(cohort, rules, input.day);
    const rowRequestedTokens = requestedEngineTokens(
      rowActiveUsers,
      expectedTokensPerActiveUser(cohort, rules),
      rules,
    );
    activeUsers = saturatingAdd(activeUsers, rowActiveUsers);
    requestedTokens = saturatingAdd(requestedTokens, rowRequestedTokens);
    return Object.freeze({
      cohortId: cohort.id,
      activeUsers: rowActiveUsers,
      requestedTokens: rowRequestedTokens,
    });
  });

  return Object.freeze({
    rows: Object.freeze(rows),
    activeUsers,
    requestedTokens,
  });
}

/** Create the actor-neutral pure cohort demand projector. */
export function createCohortDemandModel(
  rules: CohortDemandRules,
): CohortDemandModel {
  const normalized = normalizedRules(rules);
  return Object.freeze({
    project(input: CohortDemandInput): CohortDemandOutcome {
      return project(input, normalized);
    },
  });
}

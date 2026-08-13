export interface RetentionSubject {
  readonly actorId: string;
  readonly modelId: string;
  readonly cohortId: string;
}

export interface DailyActivityBucket {
  readonly day: number;
  readonly activeUsers: number;
}

export interface RetentionIncident {
  readonly incidentId: string;
  readonly severity: number;
}

export interface SettledRetentionEvidence {
  readonly reliability: {
    readonly requestedTokens: number;
    readonly servedTokens: number;
  };
  readonly satisfaction: number;
  readonly offerValue: number;
  readonly trust: number;
  readonly incidents: readonly RetentionIncident[];
}

export interface RetentionInput {
  readonly subject: RetentionSubject;
  readonly day: number;
  readonly users: number;
  readonly priorActivity: readonly DailyActivityBucket[];
  readonly evidence: SettledRetentionEvidence;
}

export interface RetentionRules {
  readonly activity: {
    readonly weeklyWindowDays: number;
    readonly monthlyWindowDays: number;
    readonly maximumBuckets: number;
    readonly baseDailyRate: number;
    readonly reliabilityWeight: number;
    readonly satisfactionWeight: number;
    readonly offerValueWeight: number;
    readonly trustWeight: number;
    readonly incidentSeverityWeight: number;
  };
  readonly churn: {
    readonly baseDailyRate: number;
    readonly reliabilityWeight: number;
    readonly satisfactionWeight: number;
    readonly offerValueWeight: number;
    readonly trustWeight: number;
    readonly incidentSeverityWeight: number;
    readonly maximumDailyRate: number;
  };
}

export type RetentionReasonKind =
  | 'reliability'
  | 'satisfaction'
  | 'offer-value'
  | 'trust'
  | 'incidents';

export interface RetentionReason {
  readonly sourceKind: RetentionReasonKind;
  readonly sourceId: string;
  readonly message: string;
  readonly signal: number;
  readonly activityRateDelta: number;
  readonly churnRateDelta: number;
}

export interface RetentionOutcome {
  readonly subject: RetentionSubject;
  readonly day: number;
  readonly usersBefore: number;
  readonly churnedUsers: number;
  readonly usersAfter: number;
  readonly activity: {
    readonly buckets: readonly DailyActivityBucket[];
    readonly activeToday: number;
    readonly active7d: number;
    readonly active30d: number;
  };
  readonly reasons: readonly RetentionReason[];
}

export interface RetentionModel {
  settle(input: RetentionInput): RetentionOutcome;
}

function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, finite(value, minimum)));
}

function nonnegativeInteger(value: number): number {
  return Math.max(0, Math.floor(finite(value)));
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

function serviceRate(evidence: SettledRetentionEvidence): number {
  const requested = Math.max(0, finite(evidence.reliability.requestedTokens));
  const served = Math.max(0, finite(evidence.reliability.servedTokens));
  return requested === 0 ? 1 : clamp(served / requested, 0, 1);
}

function canonicalIncidents(
  incidents: readonly RetentionIncident[],
): RetentionIncident[] {
  return incidents
    .map((incident) => ({
      incidentId: incident.incidentId,
      severity: clamp(incident.severity, 0, 1),
    }))
    .sort(
      (left, right) =>
        left.incidentId.localeCompare(right.incidentId) ||
        left.severity - right.severity,
    );
}

function canonicalPriorBuckets(
  input: RetentionInput,
  maximumBuckets: number,
  monthlyWindowDays: number,
  users: number,
): DailyActivityBucket[] {
  const firstIncludedDay = input.day - monthlyWindowDays + 1;
  const byDay = new Map<number, number>();

  for (const bucket of input.priorActivity) {
    const day = Math.floor(finite(bucket.day));
    if (day < firstIncludedDay || day >= input.day) {
      continue;
    }
    byDay.set(
      day,
      Math.min(
        users,
        (byDay.get(day) ?? 0) + nonnegativeInteger(bucket.activeUsers),
      ),
    );
  }

  return [...byDay]
    .sort(([left], [right]) => left - right)
    .slice(-Math.max(0, maximumBuckets - 1))
    .map(([day, activeUsers]) => ({ day, activeUsers }));
}

function makeReasons(
  evidence: SettledRetentionEvidence,
  rules: RetentionRules,
): RetentionReason[] {
  const reliability = serviceRate(evidence);
  const satisfaction = clamp(evidence.satisfaction, 0, 1);
  const offerValue = clamp(evidence.offerValue - 1, -1, 1);
  const trust = clamp(evidence.trust, 0, 1);
  const incidents = canonicalIncidents(evidence.incidents);
  const incidentSeverity = clamp(
    incidents.reduce((total, incident) => total + incident.severity, 0),
    0,
    1,
  );

  return [
    {
      sourceKind: 'reliability',
      sourceId: 'settled-service-rate',
      message: 'Settled service reliability changes activity and churn.',
      signal: reliability,
      activityRateDelta: rules.activity.reliabilityWeight * (2 * reliability - 1),
      churnRateDelta: rules.churn.reliabilityWeight * (1 - reliability),
    },
    {
      sourceKind: 'satisfaction',
      sourceId: 'settled-satisfaction',
      message: 'Settled satisfaction changes activity and churn.',
      signal: satisfaction,
      activityRateDelta:
        rules.activity.satisfactionWeight * (2 * satisfaction - 1),
      churnRateDelta: rules.churn.satisfactionWeight * (1 - satisfaction),
    },
    {
      sourceKind: 'offer-value',
      sourceId: 'settled-offer-value',
      message: 'The public offer value changes activity and churn.',
      signal: offerValue,
      activityRateDelta: rules.activity.offerValueWeight * offerValue,
      churnRateDelta:
        rules.churn.offerValueWeight * Math.max(0, -offerValue),
    },
    {
      sourceKind: 'trust',
      sourceId: 'settled-trust',
      message: 'Public trust changes activity and churn.',
      signal: trust,
      activityRateDelta: rules.activity.trustWeight * (2 * trust - 1),
      churnRateDelta: rules.churn.trustWeight * (1 - trust),
    },
    {
      sourceKind: 'incidents',
      sourceId:
        incidents.length === 0
          ? 'none'
          : incidents.map((incident) => incident.incidentId).join('+'),
      message: 'Settled incidents reduce activity and increase churn.',
      signal: incidentSeverity,
      activityRateDelta:
        -rules.activity.incidentSeverityWeight * incidentSeverity,
      churnRateDelta: rules.churn.incidentSeverityWeight * incidentSeverity,
    },
  ];
}

function settle(
  input: RetentionInput,
  rules: RetentionRules,
): RetentionOutcome {
  const usersBefore = nonnegativeInteger(input.users);
  const reasons = makeReasons(input.evidence, rules);
  const churnRate = clamp(
    reasons.reduce(
      (rate, reason) => rate + reason.churnRateDelta,
      Math.max(0, finite(rules.churn.baseDailyRate)),
    ),
    0,
    clamp(rules.churn.maximumDailyRate, 0, 1),
  );
  const churnedUsers = Math.min(
    usersBefore,
    Math.round(usersBefore * churnRate),
  );
  const usersAfter = usersBefore - churnedUsers;
  const activityRate = clamp(
    reasons.reduce(
      (rate, reason) => rate + reason.activityRateDelta,
      finite(rules.activity.baseDailyRate),
    ),
    0,
    1,
  );
  const activeToday = Math.min(
    usersAfter,
    Math.round(usersAfter * activityRate),
  );
  const maximumBuckets = Math.max(
    1,
    nonnegativeInteger(rules.activity.maximumBuckets),
  );
  const monthlyWindowDays = Math.max(
    1,
    nonnegativeInteger(rules.activity.monthlyWindowDays),
  );
  const weeklyWindowDays = Math.max(
    1,
    Math.min(
      monthlyWindowDays,
      nonnegativeInteger(rules.activity.weeklyWindowDays),
    ),
  );
  const buckets = [
    ...canonicalPriorBuckets(
      input,
      maximumBuckets,
      monthlyWindowDays,
      usersAfter,
    ),
    { day: Math.floor(finite(input.day)), activeUsers: activeToday },
  ].slice(-maximumBuckets);
  const active7d = Math.min(
    usersAfter,
    buckets
      .filter((bucket) => bucket.day >= input.day - weeklyWindowDays + 1)
      .reduce((total, bucket) => total + bucket.activeUsers, 0),
  );
  const active30d = Math.min(
    usersAfter,
    buckets.reduce((total, bucket) => total + bucket.activeUsers, 0),
  );

  return deepFreeze({
    subject: { ...input.subject },
    day: Math.floor(finite(input.day)),
    usersBefore,
    churnedUsers,
    usersAfter,
    activity: {
      buckets,
      activeToday,
      active7d,
      active30d,
    },
    reasons,
  });
}

export function createRetentionModel(
  rules: RetentionRules,
): RetentionModel {
  return deepFreeze({
    settle(input: RetentionInput): RetentionOutcome {
      return settle(input, rules);
    },
  });
}

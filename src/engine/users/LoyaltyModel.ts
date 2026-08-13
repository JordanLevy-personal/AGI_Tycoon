export interface RelationshipState {
  readonly loyalty: number;
  readonly satisfaction: number;
  readonly switchingFriction: number;
}

export type RelationshipMetric = keyof RelationshipState;

export interface LoyaltySubject {
  readonly actorId: string;
  readonly modelId: string;
  readonly cohortId: string;
}

export interface LoyaltyIncident {
  readonly incidentId: string;
  readonly severity: number;
}

export interface LoyaltyInput {
  readonly subject: LoyaltySubject;
  readonly day: number;
  readonly users: number;
  readonly relationship: RelationshipState;
  readonly evidence: {
    readonly reliability: {
      readonly requestedTokens: number;
      readonly servedTokens: number;
    };
    readonly offerValue: number;
    readonly trust: number;
    readonly identityFit: number;
    readonly incidents: readonly LoyaltyIncident[];
    readonly priceChange: {
      readonly previousPrice: number;
      readonly currentPrice: number;
    };
    readonly dataPolicy: {
      readonly policyId: string;
      readonly harmSeverity: number;
    };
    readonly bestAlternative?: {
      readonly offerId: string;
      readonly valueAdvantage: number;
    };
  };
}

interface RelationshipDeltaRule {
  readonly loyalty: number;
  readonly satisfaction: number;
  readonly switchingFriction: number;
}

export interface LoyaltyRules {
  readonly bounds: {
    readonly minimum: number;
    readonly maximum: number;
    readonly maximumAbsoluteChangePerDay: number;
  };
  readonly reliability: {
    readonly targetServiceRate: number;
    readonly deltaPerSignal: RelationshipDeltaRule;
  };
  readonly value: {
    readonly neutralOfferValue: number;
    readonly maximumAbsoluteSignal: number;
    readonly deltaPerSignal: RelationshipDeltaRule;
  };
  readonly trust: {
    readonly neutralTrust: number;
    readonly maximumAbsoluteSignal: number;
    readonly deltaPerSignal: RelationshipDeltaRule;
  };
  readonly identity: {
    readonly neutralFit: number;
    readonly maximumAbsoluteSignal: number;
    readonly deltaPerSignal: RelationshipDeltaRule;
  };
  readonly incidents: {
    readonly maximumSeverityPerIncident: number;
    readonly deltaPerSeverity: RelationshipDeltaRule;
  };
  readonly abruptPriceIncrease: {
    readonly thresholdFraction: number;
    readonly deltaPerExcessFraction: RelationshipDeltaRule;
  };
  readonly harmfulDataPolicy: {
    readonly deltaPerSeverity: RelationshipDeltaRule;
  };
  readonly switching: {
    readonly minimumMovableFraction: number;
    readonly maximumDecisionDays: number;
    readonly offerAdvantageForMaximumRate: number;
  };
}

export type LoyaltyContributionKind =
  | 'reliability'
  | 'value'
  | 'trust'
  | 'identity'
  | 'incidents'
  | 'price-change'
  | 'data-policy';

export interface LoyaltyContribution {
  readonly sourceKind: LoyaltyContributionKind;
  readonly sourceId: string;
  readonly message: string;
  readonly signal: number;
  readonly requestedDelta: RelationshipState;
  readonly appliedDelta: RelationshipState;
}

export interface LoyaltySwitchingProjection {
  readonly alternativeOfferId?: string;
  readonly minimumMovableUsers: number;
  readonly movableUsers: number;
  readonly projectedSwitchers: number;
  readonly decisionDays: number;
}

export interface LoyaltyOutcome {
  readonly subject: LoyaltySubject;
  readonly day: number;
  readonly before: RelationshipState;
  readonly after: RelationshipState;
  readonly contributions: readonly LoyaltyContribution[];
  readonly switching: LoyaltySwitchingProjection;
}

export interface LoyaltyModel {
  update(input: LoyaltyInput): LoyaltyOutcome;
}

interface ContributionDraft {
  readonly sourceKind: LoyaltyContributionKind;
  readonly sourceId: string;
  readonly message: string;
  readonly signal: number;
  readonly requestedDelta: RelationshipState;
}

const METRICS = [
  'loyalty',
  'satisfaction',
  'switchingFriction',
] as const satisfies readonly RelationshipMetric[];

function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, finite(value, minimum)));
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

function multiply(
  rule: RelationshipDeltaRule,
  signal: number,
): RelationshipState {
  return {
    loyalty: finite(rule.loyalty) * signal,
    satisfaction: finite(rule.satisfaction) * signal,
    switchingFriction: finite(rule.switchingFriction) * signal,
  };
}

function serviceRate(input: LoyaltyInput): number {
  const requested = Math.max(
    0,
    finite(input.evidence.reliability.requestedTokens),
  );
  const served = Math.max(0, finite(input.evidence.reliability.servedTokens));
  return requested === 0 ? 1 : clamp(served / requested, 0, 1);
}

function reliabilitySignal(input: LoyaltyInput, rules: LoyaltyRules): number {
  const rate = serviceRate(input);
  const target = clamp(rules.reliability.targetServiceRate, 0, 1);
  if (rate >= target) {
    return target === 1 ? 0 : clamp((rate - target) / (1 - target), 0, 1);
  }
  return target === 0 ? 0 : clamp((rate - target) / target, -1, 0);
}

function canonicalIncidents(input: LoyaltyInput): LoyaltyIncident[] {
  const maximumSeverity = Math.max(
    0,
    finite(input.evidence.incidents.length > 0 ? 1 : 0),
  );
  return input.evidence.incidents
    .map((incident) => ({
      incidentId: incident.incidentId,
      severity: Math.max(0, finite(incident.severity, maximumSeverity)),
    }))
    .sort(
      (left, right) =>
        left.incidentId.localeCompare(right.incidentId) ||
        left.severity - right.severity,
    );
}

function contributionDrafts(
  input: LoyaltyInput,
  rules: LoyaltyRules,
): ContributionDraft[] {
  const reliability = reliabilitySignal(input, rules);
  const value = clamp(
    finite(input.evidence.offerValue) - finite(rules.value.neutralOfferValue),
    -Math.max(0, finite(rules.value.maximumAbsoluteSignal)),
    Math.max(0, finite(rules.value.maximumAbsoluteSignal)),
  );
  const trust = clamp(
    finite(input.evidence.trust) - finite(rules.trust.neutralTrust),
    -Math.max(0, finite(rules.trust.maximumAbsoluteSignal)),
    Math.max(0, finite(rules.trust.maximumAbsoluteSignal)),
  );
  const identity = clamp(
    finite(input.evidence.identityFit) - finite(rules.identity.neutralFit),
    -Math.max(0, finite(rules.identity.maximumAbsoluteSignal)),
    Math.max(0, finite(rules.identity.maximumAbsoluteSignal)),
  );
  const incidents = canonicalIncidents(input).map((incident) => ({
    ...incident,
    severity: Math.min(
      incident.severity,
      Math.max(0, finite(rules.incidents.maximumSeverityPerIncident)),
    ),
  }));
  const incidentSeverity = incidents.reduce(
    (total, incident) => total + incident.severity,
    0,
  );
  const previousPrice = Math.max(
    0,
    finite(input.evidence.priceChange.previousPrice),
  );
  const currentPrice = Math.max(
    0,
    finite(input.evidence.priceChange.currentPrice),
  );
  const priceIncreaseFraction =
    previousPrice === 0
      ? currentPrice > 0
        ? 1
        : 0
      : Math.max(0, currentPrice / previousPrice - 1);
  const abruptPriceExcess = Math.max(
    0,
    priceIncreaseFraction -
      Math.max(0, finite(rules.abruptPriceIncrease.thresholdFraction)),
  );
  const policyHarm = clamp(input.evidence.dataPolicy.harmSeverity, 0, 1);

  return [
    {
      sourceKind: 'reliability',
      sourceId: 'settled-service-rate',
      message: 'Settled reliability changes the customer relationship.',
      signal: reliability,
      requestedDelta: multiply(rules.reliability.deltaPerSignal, reliability),
    },
    {
      sourceKind: 'value',
      sourceId: 'settled-offer-value',
      message: 'The settled public offer value changes the relationship.',
      signal: value,
      requestedDelta: multiply(rules.value.deltaPerSignal, value),
    },
    {
      sourceKind: 'trust',
      sourceId: 'public-trust',
      message: 'Public trust changes the customer relationship.',
      signal: trust,
      requestedDelta: multiply(rules.trust.deltaPerSignal, trust),
    },
    {
      sourceKind: 'identity',
      sourceId: 'model-identity-fit',
      message: 'Earned model identity fit changes the relationship.',
      signal: identity,
      requestedDelta: multiply(rules.identity.deltaPerSignal, identity),
    },
    {
      sourceKind: 'incidents',
      sourceId:
        incidents.length === 0
          ? 'none'
          : incidents.map((incident) => incident.incidentId).join('+'),
      message: 'Settled incidents spend the customer relationship.',
      signal: incidentSeverity,
      requestedDelta: multiply(
        rules.incidents.deltaPerSeverity,
        incidentSeverity,
      ),
    },
    {
      sourceKind: 'price-change',
      sourceId: `${previousPrice}-to-${currentPrice}`,
      message: 'An abrupt price increase spends the customer relationship.',
      signal: abruptPriceExcess,
      requestedDelta: multiply(
        rules.abruptPriceIncrease.deltaPerExcessFraction,
        abruptPriceExcess,
      ),
    },
    {
      sourceKind: 'data-policy',
      sourceId: input.evidence.dataPolicy.policyId,
      message: 'The visible data policy changes the customer relationship.',
      signal: policyHarm,
      requestedDelta: multiply(
        rules.harmfulDataPolicy.deltaPerSeverity,
        policyHarm,
      ),
    },
  ];
}

function applyContributions(
  before: RelationshipState,
  drafts: readonly ContributionDraft[],
  rules: LoyaltyRules,
): {
  readonly after: RelationshipState;
  readonly contributions: readonly LoyaltyContribution[];
} {
  const minimum = finite(rules.bounds.minimum);
  const maximum = Math.max(minimum, finite(rules.bounds.maximum, minimum));
  const dailyCap = Math.max(
    0,
    finite(rules.bounds.maximumAbsoluteChangePerDay),
  );
  const current: Record<RelationshipMetric, number> = {
    loyalty: clamp(before.loyalty, minimum, maximum),
    satisfaction: clamp(before.satisfaction, minimum, maximum),
    switchingFriction: clamp(before.switchingFriction, minimum, maximum),
  };
  const normalizedBefore: RelationshipState = { ...current };
  const contributions = drafts.map((draft): LoyaltyContribution => {
    const applied: Record<RelationshipMetric, number> = {
      loyalty: 0,
      satisfaction: 0,
      switchingFriction: 0,
    };

    for (const metric of METRICS) {
      const permittedMinimum = Math.max(
        minimum,
        normalizedBefore[metric] - dailyCap,
      );
      const permittedMaximum = Math.min(
        maximum,
        normalizedBefore[metric] + dailyCap,
      );
      const next = clamp(
        current[metric] + finite(draft.requestedDelta[metric]),
        permittedMinimum,
        permittedMaximum,
      );
      applied[metric] = next - current[metric];
      current[metric] = next;
    }

    return {
      ...draft,
      requestedDelta: { ...draft.requestedDelta },
      appliedDelta: { ...applied },
    };
  });

  return {
    after: { ...current },
    contributions,
  };
}

function switchingProjection(
  usersValue: number,
  relationship: RelationshipState,
  input: LoyaltyInput,
  rules: LoyaltyRules,
): LoyaltySwitchingProjection {
  const users = Math.max(0, Math.floor(finite(usersValue)));
  const floorFraction = clamp(
    rules.switching.minimumMovableFraction,
    0,
    1,
  );
  const minimumMovableUsers = Math.min(
    users,
    Math.ceil(users * floorFraction),
  );
  const minimum = finite(rules.bounds.minimum);
  const maximum = Math.max(minimum, finite(rules.bounds.maximum, minimum));
  const range = maximum - minimum;
  const loyalty =
    range === 0 ? 1 : clamp((relationship.loyalty - minimum) / range, 0, 1);
  const friction =
    range === 0
      ? 1
      : clamp((relationship.switchingFriction - minimum) / range, 0, 1);
  const inertia = (loyalty + friction) / 2;
  const movableUsers = Math.min(
    users,
    Math.max(minimumMovableUsers, Math.ceil(users * (1 - inertia))),
  );
  const alternative = input.evidence.bestAlternative;
  const advantage = Math.max(0, finite(alternative?.valueAdvantage ?? 0));
  const maximumAdvantage = Math.max(
    Number.EPSILON,
    finite(rules.switching.offerAdvantageForMaximumRate, Number.EPSILON),
  );
  const normalizedAdvantage = clamp(advantage / maximumAdvantage, 0, 1);
  const projectedSwitchers =
    alternative !== undefined && advantage > 0 && movableUsers > 0
      ? Math.min(
          movableUsers,
          Math.max(1, Math.round(movableUsers * normalizedAdvantage)),
        )
      : 0;
  const maximumDecisionDays = Math.max(
    1,
    Math.floor(finite(rules.switching.maximumDecisionDays, 1)),
  );
  const decisionDays =
    projectedSwitchers === 0
      ? 0
      : Math.max(
          1,
          Math.min(
            maximumDecisionDays,
            Math.ceil(maximumDecisionDays * (1 - normalizedAdvantage)),
          ),
        );

  return {
    ...(alternative === undefined
      ? {}
      : { alternativeOfferId: alternative.offerId }),
    minimumMovableUsers,
    movableUsers,
    projectedSwitchers,
    decisionDays,
  };
}

function update(input: LoyaltyInput, rules: LoyaltyRules): LoyaltyOutcome {
  const before: RelationshipState = {
    loyalty: finite(input.relationship.loyalty),
    satisfaction: finite(input.relationship.satisfaction),
    switchingFriction: finite(input.relationship.switchingFriction),
  };
  const applied = applyContributions(
    before,
    contributionDrafts(input, rules),
    rules,
  );

  return deepFreeze({
    subject: { ...input.subject },
    day: Math.floor(finite(input.day)),
    before,
    after: applied.after,
    contributions: applied.contributions,
    switching: switchingProjection(
      input.users,
      applied.after,
      input,
      rules,
    ),
  });
}

export function createLoyaltyModel(rules: LoyaltyRules): LoyaltyModel {
  return deepFreeze({
    update(input: LoyaltyInput): LoyaltyOutcome {
      return update(input, rules);
    },
  });
}

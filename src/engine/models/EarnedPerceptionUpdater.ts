import type {
  ModelPerceptionId,
  PerceptionVector,
} from './contracts.js';

const PERCEPTIONS = [
  'reliability',
  'steerability',
  'priceFairness',
] as const satisfies readonly ModelPerceptionId[];

export interface PerceptionDeltaBounds {
  readonly minimum: number;
  readonly maximum: number;
  readonly maximumAbsoluteChangePerUpdate: number;
}

export interface PerceptionSignalRule {
  readonly deltaPerSignal: PerceptionVector;
}

export interface EarnedPerceptionRules {
  readonly bounds: PerceptionDeltaBounds;
  readonly reliability: PerceptionSignalRule & {
    readonly targetServiceRate: number;
  };
  readonly usage: PerceptionSignalRule & {
    readonly referenceActiveUsers: number;
    readonly maximumSignal: number;
  };
  readonly value: PerceptionSignalRule & {
    readonly neutralValuePerPrice: number;
    readonly maximumAbsoluteSignal: number;
  };
  readonly incidents: {
    readonly maximumSeverityPerIncident: number;
    readonly deltaPerSeverity: PerceptionVector;
  };
}

export interface ModelPerceptionSubject {
  readonly actorId: string;
  readonly modelId: string;
}

export interface SettledModelPerceptionEvidence {
  readonly subject: ModelPerceptionSubject;
  readonly day: number;
  readonly reliability: {
    readonly requestedTokens: number;
    readonly servedTokens: number;
  };
  /** Optional until the user-cohort system supplies a real active-user count. */
  readonly usage?: {
    readonly activeUsers: number;
  };
  readonly pricingValue: {
    readonly pricePerMillionTokens: number;
    readonly realizedValue: number;
  };
  readonly incidents: readonly {
    readonly incidentId: string;
    readonly severity: number;
  }[];
}

export type PerceptionContributionSourceKind =
  | 'reliability'
  | 'usage'
  | 'value'
  | 'incidents';

export interface EarnedPerceptionContribution {
  readonly sourceKind: PerceptionContributionSourceKind;
  readonly sourceId: string;
  readonly message: string;
  readonly signal: number;
  readonly requestedDelta: PerceptionVector;
  readonly appliedDelta: PerceptionVector;
}

export interface EarnedPerceptionUpdate {
  readonly subject: ModelPerceptionSubject;
  readonly day: number;
  readonly before: PerceptionVector;
  readonly after: PerceptionVector;
  readonly contributions: readonly EarnedPerceptionContribution[];
}

export interface EarnedPerceptionUpdater {
  update(
    current: PerceptionVector,
    evidence: SettledModelPerceptionEvidence,
  ): EarnedPerceptionUpdate;
}

interface RequestedContribution {
  readonly sourceKind: PerceptionContributionSourceKind;
  readonly sourceId: string;
  readonly message: string;
  readonly signal: number;
  readonly requestedDelta: PerceptionVector;
}

function finiteOr(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function nonNegative(value: number): number {
  return Math.max(0, finiteOr(value));
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function freezeVector(vector: PerceptionVector): PerceptionVector {
  return Object.freeze({
    reliability: vector.reliability,
    steerability: vector.steerability,
    priceFairness: vector.priceFairness,
  });
}

function scaledDelta(
  signal: number,
  deltaPerSignal: PerceptionVector,
): PerceptionVector {
  return freezeVector({
    reliability: signal * deltaPerSignal.reliability,
    steerability: signal * deltaPerSignal.steerability,
    priceFairness: signal * deltaPerSignal.priceFairness,
  });
}

function copyDelta(delta: PerceptionVector): PerceptionVector {
  return freezeVector({
    reliability: finiteOr(delta.reliability),
    steerability: finiteOr(delta.steerability),
    priceFairness: finiteOr(delta.priceFairness),
  });
}

function copyRules(rules: EarnedPerceptionRules): EarnedPerceptionRules {
  const minimum = finiteOr(rules.bounds.minimum, -1);
  const maximum = finiteOr(rules.bounds.maximum, 1);
  if (minimum > maximum) {
    throw new Error('Earned perception minimum cannot exceed its maximum.');
  }
  return Object.freeze({
    bounds: Object.freeze({
      minimum,
      maximum,
      maximumAbsoluteChangePerUpdate: nonNegative(
        rules.bounds.maximumAbsoluteChangePerUpdate,
      ),
    }),
    reliability: Object.freeze({
      targetServiceRate: clamp(
        finiteOr(rules.reliability.targetServiceRate),
        0,
        1,
      ),
      deltaPerSignal: copyDelta(rules.reliability.deltaPerSignal),
    }),
    usage: Object.freeze({
      referenceActiveUsers: nonNegative(rules.usage.referenceActiveUsers),
      maximumSignal: nonNegative(rules.usage.maximumSignal),
      deltaPerSignal: copyDelta(rules.usage.deltaPerSignal),
    }),
    value: Object.freeze({
      neutralValuePerPrice: nonNegative(rules.value.neutralValuePerPrice),
      maximumAbsoluteSignal: nonNegative(
        rules.value.maximumAbsoluteSignal,
      ),
      deltaPerSignal: copyDelta(rules.value.deltaPerSignal),
    }),
    incidents: Object.freeze({
      maximumSeverityPerIncident: nonNegative(
        rules.incidents.maximumSeverityPerIncident,
      ),
      deltaPerSeverity: copyDelta(rules.incidents.deltaPerSeverity),
    }),
  });
}

function reliabilityContribution(
  evidence: SettledModelPerceptionEvidence,
  rules: EarnedPerceptionRules,
): RequestedContribution {
  const requestedTokens = nonNegative(evidence.reliability.requestedTokens);
  const servedTokens = Math.min(
    requestedTokens,
    nonNegative(evidence.reliability.servedTokens),
  );
  const serviceRate = requestedTokens > 0 ? servedTokens / requestedTokens : 0;
  const signal =
    requestedTokens > 0
      ? serviceRate - rules.reliability.targetServiceRate
      : 0;
  return {
    sourceKind: 'reliability',
    sourceId: 'service-rate',
    message: 'Settled service delivery changes earned model reliability.',
    signal,
    requestedDelta: scaledDelta(
      signal,
      rules.reliability.deltaPerSignal,
    ),
  };
}

function usageContribution(
  activeUsers: number,
  rules: EarnedPerceptionRules,
): RequestedContribution {
  const reference = rules.usage.referenceActiveUsers;
  const signal =
    reference > 0
      ? clamp(nonNegative(activeUsers) / reference, 0, rules.usage.maximumSignal)
      : 0;
  return {
    sourceKind: 'usage',
    sourceId: 'active-users',
    message: 'Reported active users add public evidence about model use.',
    signal,
    requestedDelta: scaledDelta(signal, rules.usage.deltaPerSignal),
  };
}

function valueContribution(
  evidence: SettledModelPerceptionEvidence,
  rules: EarnedPerceptionRules,
): RequestedContribution {
  const price = nonNegative(evidence.pricingValue.pricePerMillionTokens);
  const neutral = rules.value.neutralValuePerPrice;
  const realizedValue = nonNegative(evidence.pricingValue.realizedValue);
  const valuePerPrice = price > 0 ? realizedValue / price : 0;
  const rawSignal =
    price > 0 && neutral > 0 ? valuePerPrice / neutral - 1 : 0;
  const maximumSignal = rules.value.maximumAbsoluteSignal;
  const signal = clamp(rawSignal, -maximumSignal, maximumSignal);
  return {
    sourceKind: 'value',
    sourceId: 'realized-value-per-price',
    message: 'Settled value relative to price changes earned value perceptions.',
    signal,
    requestedDelta: scaledDelta(signal, rules.value.deltaPerSignal),
  };
}

function incidentContribution(
  evidence: SettledModelPerceptionEvidence,
  rules: EarnedPerceptionRules,
): RequestedContribution {
  const incidents = evidence.incidents
    .map((incident) => ({
      incidentId: incident.incidentId,
      severity: clamp(
        nonNegative(incident.severity),
        0,
        rules.incidents.maximumSeverityPerIncident,
      ),
    }))
    .sort((left, right) =>
      left.incidentId.localeCompare(right.incidentId) ||
      left.severity - right.severity,
    );
  const signal = incidents.reduce(
    (sum, incident) => sum + incident.severity,
    0,
  );
  return {
    sourceKind: 'incidents',
    sourceId:
      incidents.map((incident) => incident.incidentId).join('+') || 'none',
    message: 'Settled incident severity reduces earned model perceptions.',
    signal,
    requestedDelta: scaledDelta(signal, rules.incidents.deltaPerSeverity),
  };
}

function requestedContributions(
  evidence: SettledModelPerceptionEvidence,
  rules: EarnedPerceptionRules,
): readonly RequestedContribution[] {
  const contributions: RequestedContribution[] = [
    reliabilityContribution(evidence, rules),
  ];
  if (evidence.usage !== undefined) {
    contributions.push(
      usageContribution(evidence.usage.activeUsers, rules),
    );
  }
  contributions.push(
    valueContribution(evidence, rules),
    incidentContribution(evidence, rules),
  );
  return contributions;
}

function assertCurrentWithinBounds(
  current: PerceptionVector,
  bounds: PerceptionDeltaBounds,
): void {
  for (const perception of PERCEPTIONS) {
    const value = current[perception];
    if (
      !Number.isFinite(value) ||
      value < bounds.minimum ||
      value > bounds.maximum
    ) {
      throw new Error(
        `Current ${perception} perception is outside the configured bounds.`,
      );
    }
  }
}

function applyContributions(
  before: PerceptionVector,
  requested: readonly RequestedContribution[],
  bounds: PerceptionDeltaBounds,
): {
  readonly after: PerceptionVector;
  readonly contributions: readonly EarnedPerceptionContribution[];
} {
  let running: PerceptionVector = before;
  const lowerByPerception = Object.fromEntries(
    PERCEPTIONS.map((perception) => [
      perception,
      Math.max(
        bounds.minimum,
        before[perception] - bounds.maximumAbsoluteChangePerUpdate,
      ),
    ]),
  ) as Record<ModelPerceptionId, number>;
  const upperByPerception = Object.fromEntries(
    PERCEPTIONS.map((perception) => [
      perception,
      Math.min(
        bounds.maximum,
        before[perception] + bounds.maximumAbsoluteChangePerUpdate,
      ),
    ]),
  ) as Record<ModelPerceptionId, number>;

  const contributions = requested.map((entry) => {
    const next = Object.fromEntries(
      PERCEPTIONS.map((perception) => [
        perception,
        clamp(
          running[perception] + entry.requestedDelta[perception],
          lowerByPerception[perception],
          upperByPerception[perception],
        ),
      ]),
    ) as Record<ModelPerceptionId, number>;
    const appliedDelta = freezeVector({
      reliability: next.reliability - running.reliability,
      steerability: next.steerability - running.steerability,
      priceFairness: next.priceFairness - running.priceFairness,
    });
    running = freezeVector(next);
    return Object.freeze({
      sourceKind: entry.sourceKind,
      sourceId: entry.sourceId,
      message: entry.message,
      signal: entry.signal,
      requestedDelta: entry.requestedDelta,
      appliedDelta,
    });
  });

  return Object.freeze({
    after: running,
    contributions: Object.freeze(contributions),
  });
}

/** Create a pure updater for settled, public model evidence. */
export function createEarnedPerceptionUpdater(
  rules: EarnedPerceptionRules,
): EarnedPerceptionUpdater {
  const snapshot = copyRules(rules);
  return Object.freeze({
    update(
      current: PerceptionVector,
      evidence: SettledModelPerceptionEvidence,
    ): EarnedPerceptionUpdate {
      assertCurrentWithinBounds(current, snapshot.bounds);
      const before = freezeVector(current);
      const applied = applyContributions(
        before,
        requestedContributions(evidence, snapshot),
        snapshot.bounds,
      );
      return Object.freeze({
        subject: Object.freeze({ ...evidence.subject }),
        day: evidence.day,
        before,
        after: applied.after,
        contributions: applied.contributions,
      });
    },
  });
}

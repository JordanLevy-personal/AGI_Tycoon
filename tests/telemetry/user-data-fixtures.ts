export const V06_STREAM_NAMES = [
  'cohortDailyStates',
  'userFlows',
  'dataPolicyOutcomes',
  'corpusSliceStates',
  'syntheticSettlements',
] as const;

export type V06StreamName = (typeof V06_STREAM_NAMES)[number];

export interface V06TelemetryRecords {
  cohortDailyStates: Array<Record<string, unknown>>;
  userFlows: Array<Record<string, unknown>>;
  dataPolicyOutcomes: Array<Record<string, unknown>>;
  corpusSliceStates: Array<Record<string, unknown>>;
  syntheticSettlements: Array<Record<string, unknown>>;
}

/**
 * Stable schema-4 wire examples. These records contain raw inputs and settled
 * outcomes for both the privacy-first and data-flywheel strategies.
 */
export function makeV06TelemetryRecords(): V06TelemetryRecords {
  return {
    cohortDailyStates: [
      {
        day: 9,
        actorId: 'player',
        actorKind: 'player',
        cohortId: 'cohort-enterprise-000001',
        segmentId: 'enterprise',
        modelId: 'nova-private',
        subscriptionPlanId: 'player-enterprise-zero-retention',
        usersBefore: 1_180,
        usersAfter: 1_200,
        activeToday: 810,
        active7d: 1_040,
        active30d: 1_180,
        requestedTokens: 32.4,
        servedTokens: 32.4,
        relationshipBefore: {
          loyalty: 0.62,
          satisfaction: 0.7,
          switchingFriction: 0.58,
        },
        relationshipAfter: {
          loyalty: 0.64,
          satisfaction: 0.715,
          switchingFriction: 0.59,
        },
        retentionReasons: [
          {
            sourceKind: 'reliability',
            sourceId: 'served-usage',
            message: 'The cohort received all requested service.',
            signal: 1,
            activityRateDelta: 0.02,
            churnRateDelta: -0.004,
          },
        ],
        loyaltyContributions: [
          {
            sourceKind: 'data-policy',
            sourceId: 'player-zero-retention',
            message: 'Zero retention protects enterprise interactions.',
            signal: 1,
            requestedDelta: {
              loyalty: 0.02,
              satisfaction: 0.015,
              switchingFriction: 0.01,
            },
            appliedDelta: {
              loyalty: 0.02,
              satisfaction: 0.015,
              switchingFriction: 0.01,
            },
          },
        ],
      },
      {
        day: 10,
        actorId: 'rival-open',
        actorKind: 'rival',
        cohortId: 'cohort-massMarket-000014',
        segmentId: 'massMarket',
        modelId: 'open-free-2',
        subscriptionPlanId: 'open-free-standard-retention',
        usersBefore: 8_400,
        usersAfter: 8_310,
        activeToday: 5_600,
        active7d: 7_240,
        active30d: 8_100,
        requestedTokens: 120,
        servedTokens: 114,
        relationshipBefore: {
          loyalty: 0.44,
          satisfaction: 0.58,
          switchingFriction: 0.31,
        },
        relationshipAfter: {
          loyalty: 0.431,
          satisfaction: 0.566,
          switchingFriction: 0.305,
        },
        retentionReasons: [
          {
            sourceKind: 'reliability',
            sourceId: 'served-usage',
            message: 'The cohort experienced a service shortfall.',
            signal: 0.95,
            activityRateDelta: -0.004,
            churnRateDelta: 0.003,
          },
        ],
        loyaltyContributions: [
          {
            sourceKind: 'data-policy',
            sourceId: 'open-standard-retention',
            message: 'Standard retention reduces relationship quality.',
            signal: 0.5,
            requestedDelta: {
              loyalty: -0.009,
              satisfaction: -0.014,
              switchingFriction: -0.005,
            },
            appliedDelta: {
              loyalty: -0.009,
              satisfaction: -0.014,
              switchingFriction: -0.005,
            },
          },
        ],
      },
    ],
    userFlows: [
      {
        day: 9,
        cohortId: 'cohort-enterprise-000001',
        segmentId: 'enterprise',
        actorId: 'player',
        modelId: 'nova-private',
        subscriptionPlanId: 'player-enterprise-zero-retention',
        usersBefore: 1_180,
        acquiredUsers: 28,
        switchedInUsers: 4,
        switchedOutUsers: 8,
        churnedUsers: 4,
        usersAfter: 1_200,
      },
      {
        day: 10,
        cohortId: 'cohort-massMarket-000014',
        segmentId: 'massMarket',
        actorId: 'rival-open',
        modelId: 'open-free-2',
        subscriptionPlanId: 'open-free-standard-retention',
        usersBefore: 8_400,
        acquiredUsers: 0,
        switchedInUsers: 0,
        switchedOutUsers: 70,
        churnedUsers: 20,
        usersAfter: 8_310,
      },
    ],
    dataPolicyOutcomes: [
      {
        day: 9,
        actorId: 'player',
        actorKind: 'player',
        cohortId: 'cohort-enterprise-000001',
        segmentId: 'enterprise',
        modelId: 'nova-private',
        subscriptionPlanId: 'player-enterprise-zero-retention',
        policyId: 'player-zero-retention',
        retention: 'zero-retention',
        servedTokens: 32.4,
        eligibleTokens: 0,
        retainedTokens: 0,
        corpusTokensB: 0,
        consentRate: 0,
        consentQuality: 1,
        requestedTrustDelta: 0.004,
        appliedTrustDelta: 0.004,
        requestedSatisfactionDelta: 0.003,
        appliedSatisfactionDelta: 0.003,
      },
      {
        day: 10,
        actorId: 'rival-open',
        actorKind: 'rival',
        cohortId: 'cohort-massMarket-000014',
        segmentId: 'massMarket',
        modelId: 'open-free-2',
        subscriptionPlanId: 'open-free-standard-retention',
        policyId: 'open-standard-retention',
        retention: 'standard-retention',
        servedTokens: 114,
        eligibleTokens: 114,
        retainedTokens: 91.2,
        corpusTokensB: 0.0912,
        consentRate: 0.8,
        consentQuality: 0.65,
        requestedTrustDelta: -0.006,
        appliedTrustDelta: -0.005,
        requestedSatisfactionDelta: -0.004,
        appliedSatisfactionDelta: -0.003,
      },
    ],
    corpusSliceStates: [
      {
        day: 9,
        actorId: 'player',
        actorKind: 'player',
        sourceId: 'publisherDeal',
        provenance: 'licensed',
        domain: 'general',
        selected: true,
        tokensB: 4.5,
        tokensAddedB: 0,
        quality: 0.82,
        freshness: 0.78,
        consentQuality: 0.98,
        totalTokensB: 4.5,
        usableTokensB: 4.11,
        usableQuality: 0.84,
        collapseRisk: 0,
        reasons: [
          {
            code: 'consent-quality',
            message: 'Licensed provenance has strong consent quality.',
            appliedFactor: 0.99,
          },
        ],
      },
      {
        day: 10,
        actorId: 'rival-open',
        actorKind: 'rival',
        sourceId: 'usage-open-standard-retention',
        provenance: 'user',
        domain: 'interaction',
        selected: false,
        tokensB: 0.4912,
        tokensAddedB: 0.0912,
        quality: 0.7,
        freshness: 1,
        consentQuality: 0.65,
        totalTokensB: 2.8912,
        usableTokensB: 2.12,
        usableQuality: 0.63,
        collapseRisk: 0.34,
        reasons: [
          {
            code: 'synthetic-collapse-risk',
            message: 'Synthetic growth is ahead of fresh real data.',
            appliedFactor: 0.66,
          },
        ],
      },
    ],
    syntheticSettlements: [
      {
        day: 9,
        actorId: 'player',
        actorKind: 'player',
        programId: 'player-synthetic-private',
        generatorModelId: 'nova-private',
        requestedCompute: 12,
        computeConsumed: 0,
        cashRequested: 6_000,
        cashConsumed: 0,
        baseOutputTokensB: 0,
        outputTokensB: 0,
        outputQuality: 0,
        curationProgramId: 'privacy-review',
        curationStrength: 0.9,
        reasons: [],
      },
      {
        day: 10,
        actorId: 'rival-open',
        actorKind: 'rival',
        programId: 'open-synthetic-flywheel',
        generatorModelId: 'open-free-2',
        requestedCompute: 20,
        computeConsumed: 18,
        cashRequested: 10_000,
        cashConsumed: 9_000,
        baseOutputTokensB: 0.36,
        outputTokensB: 0.31,
        outputQuality: 0.72,
        curationProgramId: 'community-curation',
        curationStrength: 0.65,
        reasons: [
          {
            code: 'curation-strength',
            message: 'Curation removes low-quality generated examples.',
            appliedFactor: 0.86,
          },
        ],
      },
    ],
  };
}

export function sequenceV06TelemetryRecords(
  records: V06TelemetryRecords,
): V06TelemetryRecords {
  return Object.fromEntries(
    V06_STREAM_NAMES.map((stream) => [
      stream,
      records[stream].map((record, seq) => ({ ...structuredClone(record), seq })),
    ]),
  ) as unknown as V06TelemetryRecords;
}

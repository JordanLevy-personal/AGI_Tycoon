import { describe, expect, it } from 'vitest';
import type { DataEconomyState, PlayerAction } from '../../src/engine/types';
import type { UserPopulationState } from '../../src/engine/users/contracts';
import type { UserEconomyDay } from '../../src/engine/users/UserEconomySystem';
import {
  buildMarketUserTotalsView,
  buildUsersDataView,
  createAdjustSyntheticDataProgramAction,
  createPublishSubscriptionOfferAction,
  createRepriceSubscriptionOfferAction,
  createSetCorpusSelectionAction,
  createSetDataPolicyAction,
  createStartSyntheticDataProgramAction,
  createStopSyntheticDataProgramAction,
} from '../../src/ui/usersDataView';

const MARKET = {
  segmentPopulations: [
    {
      segmentId: 'developers',
      totalUsers: 1_200,
      unallocatedUsers: 200,
      initialRelationship: {
        loyalty: 0.3,
        satisfaction: 0.5,
        switchingFriction: 0.2,
      },
      usage: {
        medianTokensPerActiveUser: 1_000,
        tailShape: 1.4,
        maximumTokensPerUser: 10_000,
      },
    },
    {
      segmentId: 'enterprise',
      totalUsers: 800,
      unallocatedUsers: 300,
      initialRelationship: {
        loyalty: 0.4,
        satisfaction: 0.6,
        switchingFriction: 0.4,
      },
      usage: {
        medianTokensPerActiveUser: 2_000,
        tailShape: 1.2,
        maximumTokensPerUser: 20_000,
      },
    },
    {
      segmentId: 'massMarket',
      totalUsers: 2_000,
      unallocatedUsers: 500,
      initialRelationship: {
        loyalty: 0.2,
        satisfaction: 0.5,
        switchingFriction: 0.1,
      },
      usage: {
        medianTokensPerActiveUser: 500,
        tailShape: 1.7,
        maximumTokensPerUser: 8_000,
      },
    },
  ],
  cohorts: [
    {
      id: 'cohort-dev-player',
      segmentId: 'developers',
      labId: 'player',
      modelId: 'model-alpha',
      subscriptionPlanId: 'player-api-1',
      acquiredDay: 1,
      users: 610,
      active7d: 430,
      active30d: 520,
      loyalty: 0.62,
      satisfaction: 0.7,
      awareness: 0.8,
      switchingFriction: 0.35,
      usage: {
        medianTokensPerActiveUser: 1_000,
        tailShape: 1.4,
        maximumTokensPerUser: 10_000,
      },
      activityBuckets: [{ day: 12, users: 150 }],
    },
    {
      id: 'cohort-enterprise-player',
      segmentId: 'enterprise',
      labId: 'player',
      modelId: 'model-alpha',
      subscriptionPlanId: 'player-enterprise-1',
      acquiredDay: 2,
      users: 295,
      active7d: 175,
      active30d: 240,
      loyalty: 0.76,
      satisfaction: 0.82,
      awareness: 0.65,
      switchingFriction: 0.7,
      usage: {
        medianTokensPerActiveUser: 2_000,
        tailShape: 1.2,
        maximumTokensPerUser: 20_000,
      },
      activityBuckets: [{ day: 12, users: 60 }],
    },
    {
      id: 'cohort-dev-rival',
      segmentId: 'developers',
      labId: 'rival-a',
      modelId: 'rival-model',
      subscriptionPlanId: 'rival-api-1',
      acquiredDay: 1,
      users: 390,
      active7d: 300,
      active30d: 350,
      loyalty: 0.5,
      satisfaction: 0.6,
      awareness: 0.75,
      switchingFriction: 0.3,
      usage: {
        medianTokensPerActiveUser: 1_000,
        tailShape: 1.4,
        maximumTokensPerUser: 10_000,
      },
      activityBuckets: [{ day: 12, users: 100 }],
    },
    {
      id: 'cohort-enterprise-rival',
      segmentId: 'enterprise',
      labId: 'rival-a',
      modelId: 'rival-model',
      subscriptionPlanId: 'rival-enterprise-1',
      acquiredDay: 1,
      users: 205,
      active7d: 160,
      active30d: 190,
      loyalty: 0.55,
      satisfaction: 0.65,
      awareness: 0.7,
      switchingFriction: 0.45,
      usage: {
        medianTokensPerActiveUser: 2_000,
        tailShape: 1.2,
        maximumTokensPerUser: 20_000,
      },
      activityBuckets: [{ day: 12, users: 80 }],
    },
    {
      id: 'cohort-mass-rival',
      segmentId: 'massMarket',
      labId: 'rival-a',
      modelId: 'rival-model',
      subscriptionPlanId: 'rival-free-1',
      acquiredDay: 1,
      users: 1_500,
      active7d: 1_000,
      active30d: 1_300,
      loyalty: 0.42,
      satisfaction: 0.58,
      awareness: 0.9,
      switchingFriction: 0.2,
      usage: {
        medianTokensPerActiveUser: 500,
        tailShape: 1.7,
        maximumTokensPerUser: 8_000,
      },
      activityBuckets: [{ day: 12, users: 600 }],
    },
  ],
  nextCohortSequence: 6,
  maximumCohorts: 256,
} as const satisfies UserPopulationState;

const RETENTION_REASON = {
  sourceKind: 'reliability',
  sourceId: 'service-rate',
  message: 'Reliable service improved activity and reduced churn.',
  signal: 0.9,
  activityRateDelta: 0.02,
  churnRateDelta: -0.01,
} as const;

const LOYALTY_REASON = {
  sourceKind: 'price-change',
  sourceId: 'player-api-1',
  message: 'A recent price increase reduced loyalty.',
  signal: 0.25,
  requestedDelta: {
    loyalty: -0.02,
    satisfaction: -0.03,
    switchingFriction: -0.01,
  },
  appliedDelta: {
    loyalty: -0.02,
    satisfaction: -0.03,
    switchingFriction: -0.01,
  },
} as const;

function playerDayRow(overrides: Partial<UserEconomyDay['cohorts'][number]> = {}) {
  return {
    day: 12,
    segmentId: 'developers',
    cohortId: 'cohort-dev-player',
    labId: 'player',
    actorId: 'player',
    modelId: 'model-alpha',
    subscriptionPlanId: 'player-api-1',
    usersBefore: 600,
    acquiredUsers: 20,
    switchedInUsers: 5,
    switchedOutUsers: 10,
    churnedUsers: 5,
    usersAfter: 610,
    activeToday: 150,
    active7d: 430,
    active30d: 520,
    requestedTokens: 1.2,
    servedTokens: 1.1,
    retentionReasons: [RETENTION_REASON],
    loyaltyContributions: [LOYALTY_REASON],
    ...overrides,
  } as UserEconomyDay['cohorts'][number];
}

const USER_DAY = {
  day: 12,
  cohorts: [
    playerDayRow(),
    playerDayRow({
      segmentId: 'enterprise',
      cohortId: 'cohort-enterprise-player',
      subscriptionPlanId: 'player-enterprise-1',
      usersBefore: 300,
      acquiredUsers: 0,
      switchedInUsers: 0,
      switchedOutUsers: 0,
      churnedUsers: 5,
      usersAfter: 295,
      activeToday: 60,
      active7d: 175,
      active30d: 240,
      requestedTokens: 0.8,
      servedTokens: 0.8,
      retentionReasons: [],
      loyaltyContributions: [],
    }),
    playerDayRow({
      segmentId: 'developers',
      cohortId: 'cohort-dev-rival',
      labId: 'rival-a',
      actorId: 'rival-a',
      modelId: 'rival-model',
      subscriptionPlanId: 'rival-api-1',
      usersBefore: 390,
      acquiredUsers: 0,
      switchedInUsers: 0,
      switchedOutUsers: 0,
      churnedUsers: 0,
      usersAfter: 390,
      activeToday: 100,
      active7d: 300,
      active30d: 350,
      retentionReasons: [],
      loyaltyContributions: [],
    }),
    playerDayRow({
      segmentId: 'enterprise',
      cohortId: 'cohort-enterprise-rival',
      labId: 'rival-a',
      actorId: 'rival-a',
      modelId: 'rival-model',
      subscriptionPlanId: 'rival-enterprise-1',
      usersBefore: 205,
      acquiredUsers: 0,
      switchedInUsers: 0,
      switchedOutUsers: 0,
      churnedUsers: 0,
      usersAfter: 205,
      activeToday: 80,
      active7d: 160,
      active30d: 190,
      retentionReasons: [],
      loyaltyContributions: [],
    }),
    playerDayRow({
      segmentId: 'massMarket',
      cohortId: 'cohort-mass-rival',
      labId: 'rival-a',
      actorId: 'rival-a',
      modelId: 'rival-model',
      subscriptionPlanId: 'rival-free-1',
      usersBefore: 1_500,
      acquiredUsers: 0,
      switchedInUsers: 0,
      switchedOutUsers: 0,
      churnedUsers: 0,
      usersAfter: 1_500,
      activeToday: 600,
      active7d: 1_000,
      active30d: 1_300,
      retentionReasons: [],
      loyaltyContributions: [],
    }),
  ],
  flows: [],
  actorSummaries: [
    {
      actorId: 'player',
      users: 905,
      activeToday: 210,
      active7d: 605,
      active30d: 760,
      requestedTokens: 2,
      servedTokens: 1.9,
    },
    {
      actorId: 'rival-a',
      users: 2_095,
      activeToday: 780,
      active7d: 1_460,
      active30d: 1_840,
      requestedTokens: 8,
      servedTokens: 7.8,
    },
  ],
  offerScores: [],
} as const satisfies UserEconomyDay;

const DATA_ECONOMY = {
  actors: [
    {
      actorId: 'player',
      subscriptionPlans: [
        {
          id: 'player-api-1',
          actorId: 'player',
          modelId: 'model-alpha',
          segmentId: 'developers',
          kind: 'paid-api',
          pricePerMonth: 0,
          includedTokens: 0,
          overagePrice: 10,
          startsDay: 1,
          durationDays: 365,
          expiresDay: 365,
          dataPolicyId: 'player-opt-in',
        },
        {
          id: 'player-enterprise-1',
          actorId: 'player',
          modelId: 'model-alpha',
          segmentId: 'enterprise',
          kind: 'enterprise-contract',
          pricePerMonth: 500,
          includedTokens: 2_000_000,
          overagePrice: 8,
          startsDay: 1,
          durationDays: 90,
          expiresDay: 90,
          dataPolicyId: 'player-opt-in',
        },
      ],
      subscriptionPriceChanges: [],
      corpus: {
        labId: 'player',
        policy: { id: 'player-opt-in', retention: 'opt-in-retention' },
        slices: [
          {
            sourceId: 'user-interactions',
            provenance: 'user',
            domain: 'interaction',
            tokensB: 80,
            quality: 0.72,
            freshness: 0.95,
            consentQuality: 0.9,
          },
          {
            sourceId: 'licensed-code',
            provenance: 'licensed',
            domain: 'code',
            tokensB: 100,
            quality: 0.88,
            freshness: 0.7,
            consentQuality: 1,
          },
        ],
      },
      syntheticPrograms: [
        {
          id: 'synthetic-1',
          generatorModelId: 'model-alpha',
          computePerDay: 12,
          cashPerDay: 4_000,
          curationProgramId: 'curation-code',
        },
      ],
      nextSubscriptionPlanSequence: 3,
      nextSyntheticProgramSequence: 2,
      latestCorpusQuality: {
        labId: 'player',
        selectedSourceIds: ['licensed-code', 'user-interactions'],
        totalTokensB: 180,
        realTokensB: 180,
        syntheticTokensB: 0,
        usableTokensB: 130,
        baseQuality: 0.82,
        usableQuality: 0.78,
        freshness: 0.81,
        consentQuality: 0.94,
        collapseRisk: 0.03,
        reasons: [
          {
            code: 'freshness',
            message: 'Recent real data supports the corpus.',
            appliedFactor: 0.98,
          },
        ],
      },
    },
  ],
} as const satisfies DataEconomyState;

const MODELS = [
  { modelId: 'model-alpha', label: 'Alpha', serving: true },
  { modelId: 'model-old', label: 'Old Model', serving: false },
] as const;

describe('v0.6 Users & Data view contract', () => {
  it('builds the player ledger from durable cohorts and the settled day record', () => {
    const input = {
      actorId: 'player',
      day: 12,
      market: MARKET,
      dataEconomy: DATA_ECONOMY,
      latestDay: USER_DAY,
      models: MODELS,
    } as const;
    const before = structuredClone(input);

    const view = buildUsersDataView(input);

    expect(view.totals).toEqual({
      users: 905,
      activeToday: 210,
      wau: 605,
      mau: 760,
      acquired: 20,
      switchedIn: 5,
      switchedOut: 10,
      churned: 10,
      netChange: 5,
    });
    expect(view.segments.map((row) => row.segmentId)).toEqual([
      'developers',
      'enterprise',
      'massMarket',
    ]);
    expect(view.segments[0]).toMatchObject({
      users: 610,
      activeToday: 150,
      wau: 430,
      mau: 520,
      unallocatedUsers: 200,
      acquired: 20,
      switchedIn: 5,
      switchedOut: 10,
      churned: 5,
      netChange: 10,
    });
    expect(view.segments[2]).toMatchObject({
      users: 0,
      activeToday: 0,
      wau: 0,
      mau: 0,
      unallocatedUsers: 500,
    });
    expect(view.cohorts.map((row) => row.cohortId)).toEqual([
      'cohort-dev-player',
      'cohort-enterprise-player',
    ]);
    expect(view.cohorts[0]).toMatchObject({
      segmentId: 'developers',
      modelId: 'model-alpha',
      modelLabel: 'Alpha',
      subscriptionPlanId: 'player-api-1',
      users: 610,
      activeToday: 150,
      wau: 430,
      mau: 520,
      loyalty: 0.62,
      satisfaction: 0.7,
      awareness: 0.8,
      switchingFriction: 0.35,
      flow: {
        usersBefore: 600,
        acquired: 20,
        switchedIn: 5,
        switchedOut: 10,
        churned: 5,
        usersAfter: 610,
        netChange: 10,
      },
    });
    expect(view.cohorts[0].reasonTerms).toEqual([
      {
        category: 'retention',
        sourceKind: 'reliability',
        sourceId: 'service-rate',
        message: RETENTION_REASON.message,
        signal: 0.9,
        effects: { activityRate: 0.02, churnRate: -0.01 },
      },
      {
        category: 'loyalty',
        sourceKind: 'price-change',
        sourceId: 'player-api-1',
        message: LOYALTY_REASON.message,
        signal: 0.25,
        effects: {
          loyalty: -0.02,
          satisfaction: -0.03,
          switchingFriction: -0.01,
        },
      },
    ]);
    expect(input).toEqual(before);
    expect(Object.isFrozen(view)).toBe(true);
    expect(Object.isFrozen(view.cohorts[0])).toBe(true);
    expect(Object.isFrozen(view.cohorts[0].reasonTerms)).toBe(true);
  });

  it('shows immutable offers, the consent choice, corpus quality, and synthetic programs', () => {
    const view = buildUsersDataView({
      actorId: 'player',
      day: 12,
      market: MARKET,
      dataEconomy: DATA_ECONOMY,
      latestDay: USER_DAY,
      models: MODELS,
    });

    expect(view.offers).toHaveLength(2);
    expect(view.offers[0]).toMatchObject({
      id: 'player-api-1',
      modelId: 'model-alpha',
      modelLabel: 'Alpha',
      segmentId: 'developers',
      kind: 'paid-api',
      overagePrice: 10,
      dataPolicyId: 'player-opt-in',
      active: true,
    });
    expect(view.dataPolicy).toMatchObject({
      id: 'player-opt-in',
      retention: 'opt-in-retention',
    });
    expect(view.dataPolicy.options.map((option) => option.id)).toEqual([
      'zero-retention',
      'opt-in-retention',
      'standard-retention',
    ]);
    expect(view.dataPolicy.options.find((option) => option.selected)?.id).toBe(
      'opt-in-retention',
    );
    expect(view.corpus.rows.map((row) => row.sourceId)).toEqual([
      'licensed-code',
      'user-interactions',
    ]);
    expect(view.corpus).toMatchObject({
      totalTokensB: 180,
      usableTokensB: 130,
      usableQuality: 0.78,
      freshness: 0.81,
      consentQuality: 0.94,
      collapseRisk: 0.03,
    });
    expect(view.corpus.reasons).toEqual([
      {
        code: 'freshness',
        message: 'Recent real data supports the corpus.',
        appliedFactor: 0.98,
      },
    ]);
    expect(view.syntheticPrograms).toEqual([
      {
        id: 'synthetic-1',
        generatorModelId: 'model-alpha',
        generatorLabel: 'Alpha',
        computePerDay: 12,
        cashPerDay: 4_000,
        curationProgramId: 'curation-code',
      },
    ]);
    expect(view.generatorOptions).toEqual([
      { modelId: 'model-alpha', label: 'Alpha' },
    ]);
  });

  it('builds compact Market totals for the player and every rival', () => {
    const view = buildMarketUserTotalsView({
      market: MARKET,
      latestDay: USER_DAY,
      actors: [
        { actorId: 'rival-a', label: 'Rival A', isPlayer: false },
        { actorId: 'player', label: 'You', isPlayer: true },
      ],
    });

    expect(view).toEqual({
      populationUsers: 4_000,
      allocatedUsers: 3_000,
      unallocatedUsers: 1_000,
      actors: [
        {
          actorId: 'player',
          label: 'You',
          isPlayer: true,
          users: 905,
          activeToday: 210,
          wau: 605,
          mau: 760,
        },
        {
          actorId: 'rival-a',
          label: 'Rival A',
          isPlayer: false,
          users: 2_095,
          activeToday: 780,
          wau: 1_460,
          mau: 1_840,
        },
      ],
    });
    expect(Object.isFrozen(view)).toBe(true);
    expect(Object.isFrozen(view.actors)).toBe(true);
  });

  it('uses durable activity buckets after load when no transient day is present', () => {
    const users = buildUsersDataView({
      actorId: 'player',
      day: 12,
      market: MARKET,
      dataEconomy: DATA_ECONOMY,
      models: MODELS,
    });
    const market = buildMarketUserTotalsView({
      market: MARKET,
      actors: [
        { actorId: 'player', label: 'You', isPlayer: true },
        { actorId: 'rival-a', label: 'Rival A', isPlayer: false },
      ],
      day: 12,
    });

    expect(users.totals).toEqual({
      users: 905,
      activeToday: 210,
      wau: 605,
      mau: 760,
      acquired: 0,
      switchedIn: 0,
      switchedOut: 0,
      churned: 0,
      netChange: 0,
    });
    expect(users.cohorts.every((cohort) => cohort.reasonTerms.length === 0)).toBe(
      true,
    );
    expect(market.actors.map(({ users, activeToday, wau, mau }) => ({
      users,
      activeToday,
      wau,
      mau,
    }))).toEqual([
      { users: 905, activeToday: 210, wau: 605, mau: 760 },
      { users: 2_095, activeToday: 780, wau: 1_460, mau: 1_840 },
    ]);
  });

  it('emits only complete canonical offer, policy, corpus, and synthetic-program actions', () => {
    const publish = createPublishSubscriptionOfferAction({
      modelId: ' model-alpha ',
      segmentId: 'enterprise',
      kind: 'enterprise-contract',
      pricePerMonth: 500,
      includedTokens: 2_000_000,
      overagePrice: 8,
      durationDays: 90,
      dataPolicyId: ' player-zero-retention ',
    });
    const reprice = createRepriceSubscriptionOfferAction({
      subscriptionPlanId: ' player-enterprise-1 ',
      pricePerMonth: 450,
      includedTokens: 2_000_000,
      overagePrice: 7,
      durationDays: 90,
    });
    const policy = createSetDataPolicyAction({
      retention: 'opt-in-retention',
    });
    const corpus = createSetCorpusSelectionAction({
      selectedSourceIds: [
        ' user-interactions ',
        'licensed-code',
        'licensed-code',
      ],
      curationStrength: 0.75,
    });
    const startSynthetic = createStartSyntheticDataProgramAction({
      generatorModelId: ' model-alpha ',
      computePerDay: 12,
      cashPerDay: 4_000,
      curationProgramId: ' curation-code ',
    });
    const adjustSynthetic = createAdjustSyntheticDataProgramAction({
      programId: ' synthetic-1 ',
      generatorModelId: ' model-alpha ',
      computePerDay: 8,
      cashPerDay: 3_000,
    });
    const stopSynthetic = createStopSyntheticDataProgramAction({
      programId: ' synthetic-1 ',
    });

    const typedActions = [
      publish,
      reprice,
      policy,
      corpus,
      startSynthetic,
      adjustSynthetic,
      stopSynthetic,
    ] satisfies readonly (
      | PlayerAction
      | undefined
    )[];
    expect(typedActions).toEqual([
      {
        type: 'publishSubscriptionOffer',
        modelId: 'model-alpha',
        segmentId: 'enterprise',
        kind: 'enterprise-contract',
        pricePerMonth: 500,
        includedTokens: 2_000_000,
        overagePrice: 8,
        durationDays: 90,
        dataPolicyId: 'player-zero-retention',
      },
      {
        type: 'repriceSubscriptionOffer',
        subscriptionPlanId: 'player-enterprise-1',
        pricePerMonth: 450,
        includedTokens: 2_000_000,
        overagePrice: 7,
        durationDays: 90,
      },
      {
        type: 'setDataPolicy',
        retention: 'opt-in-retention',
      },
      {
        type: 'setCorpusSelection',
        selectedSourceIds: ['licensed-code', 'user-interactions'],
        curationStrength: 0.75,
      },
      {
        type: 'startSyntheticDataProgram',
        generatorModelId: 'model-alpha',
        computePerDay: 12,
        cashPerDay: 4_000,
        curationProgramId: 'curation-code',
      },
      {
        type: 'adjustSyntheticDataProgram',
        programId: 'synthetic-1',
        generatorModelId: 'model-alpha',
        computePerDay: 8,
        cashPerDay: 3_000,
      },
      {
        type: 'stopSyntheticDataProgram',
        programId: 'synthetic-1',
      },
    ]);

    expect(
      createPublishSubscriptionOfferAction({
        modelId: '',
        segmentId: 'developers',
        kind: 'paid-api',
        pricePerMonth: 0,
        includedTokens: 0,
        overagePrice: Number.NaN,
        durationDays: 30,
        dataPolicyId: 'player-opt-in',
      }),
    ).toBeUndefined();
    expect(
      createStartSyntheticDataProgramAction({
        generatorModelId: 'model-alpha',
        computePerDay: -1,
        cashPerDay: 0,
      }),
    ).toBeUndefined();
    expect(createStopSyntheticDataProgramAction({ programId: ' ' })).toBeUndefined();
  });

  it('trims and emits an optional successor data policy when repricing', () => {
    const terms = {
      subscriptionPlanId: ' player-enterprise-1 ',
      pricePerMonth: 450,
      includedTokens: 2_000_000,
      overagePrice: 7,
      durationDays: 90,
    } as const;

    expect(
      createRepriceSubscriptionOfferAction({
        ...terms,
        dataPolicyId: ' player-zero-retention ',
      }),
    ).toEqual({
      type: 'repriceSubscriptionOffer',
      subscriptionPlanId: 'player-enterprise-1',
      pricePerMonth: 450,
      includedTokens: 2_000_000,
      overagePrice: 7,
      durationDays: 90,
      dataPolicyId: 'player-zero-retention',
    });
    expect(createRepriceSubscriptionOfferAction(terms)).toEqual({
      type: 'repriceSubscriptionOffer',
      subscriptionPlanId: 'player-enterprise-1',
      pricePerMonth: 450,
      includedTokens: 2_000_000,
      overagePrice: 7,
      durationDays: 90,
    });
  });
});

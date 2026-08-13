import { describe, expect, it } from 'vitest';
import {
  buildTelemetryDelta,
  createTelemetryCheckpoint,
  restoreTelemetryCursor,
  telemetryCheckpointExceedsSession,
  telemetryCheckpointLatestDay,
  type TelemetryCheckpoint,
  type TelemetryCursor,
  type TelemetryDayRecord,
  type TelemetryRivalDecisionRecord,
  type TelemetrySessionInput,
  type TelemetryTerminalState,
} from '../../src/telemetry/payload';
import type {
  ActorQuarterFinanceStats,
  EndingEvaluation,
} from '../../src/engine/types';

const EMPTY_CURSOR: TelemetryCursor = {
  days: 0,
  actions: 0,
  events: 0,
  reports: 0,
  rivalDecisions: 0,
};

function makeDay(
  day: number,
  cash: number,
  overrides: Partial<TelemetryDayRecord> = {},
): TelemetryDayRecord {
  return {
    day,
    cash,
    revenueToday: 420_000,
    costToday: 350_000,
    netToday: 70_000,
    degradation: 0.04,
    gpusServing: 21,
    freeGpus: 14,
    reservedGpus: 15,
    rentedGpus: 0,
    hype: 48,
    trust: 53,
    marketShare: 0.4,
    tam: 100,
    shares: [
      {
        actorId: 'player',
        lab: 'Nova Labs',
        share: 0.4,
        demandTokens: 40,
        segmentShares: {
          developers: 0.55,
          enterprise: 0.3,
          massMarket: 0.25,
        },
        isPlayer: true,
      },
      {
        actorId: 'rival-enterprise',
        lab: 'EnterpriseAI',
        strategy: 'enterprise',
        share: 0.6,
        demandTokens: 60,
        segmentShares: {
          developers: 0.45,
          enterprise: 0.7,
          massMarket: 0.75,
        },
        isPlayer: false,
      },
    ],
    actorStats: [
      {
        day,
        actorId: 'player',
        actorKind: 'player',
        labName: 'Nova Labs',
        cash,
        demandTokens: 40,
        servedTokens: 38.4,
        segmentDemand: {
          developers: 12,
          enterprise: 12,
          massMarket: 16,
        },
        revenueToday: 420_000,
        costToday: 350_000,
        netToday: 70_000,
        degradation: 0.04,
        ownedGpus: 50,
        rentedGpus: 0,
        reservedGpus: 15,
        freeGpus: 35,
        gpusServing: 21,
        trust: 53,
        trustDelta: -0.1,
        sentiment: 49.9,
        momentum: -0.01,
      },
      {
        day,
        actorId: 'rival-enterprise',
        actorKind: 'rival',
        labName: 'EnterpriseAI',
        strategyId: 'enterprise',
        cash: 30_000_000,
        demandTokens: 60,
        servedTokens: 60,
        segmentDemand: {
          developers: 18,
          enterprise: 30,
          massMarket: 12,
        },
        revenueToday: 600_000,
        costToday: 260_000,
        netToday: 340_000,
        models: [
          {
            modelId: 'enterprise-v2',
            revenue: 600_000,
            cost: 220_000,
          },
        ],
        degradation: 0,
        ownedGpus: 80,
        rentedGpus: 10,
        reservedGpus: 25,
        freeGpus: 65,
        gpusServing: 30,
        trust: 72,
        trustDelta: 0.02,
        sentiment: 55,
        momentum: 0.2,
      },
    ],
    ...overrides,
  };
}

function makeRivalDecision(
  overrides: Partial<TelemetryRivalDecisionRecord> = {},
): TelemetryRivalDecisionRecord {
  return {
    day: 91,
    actorId: 'rival-enterprise',
    coreStrategy: 'enterprise',
    previousProgram: 'enterprise',
    activeProgram: 'frontier',
    responseRuleId: 'benchmark-deficit',
    evidenceDay: 90,
    operatingRuleId: 'unprofitable-service-repair',
    operatingEvidenceDay: 90,
    operatingRationale:
      'EnterpriseAI protects serving compute and unit economics.',
    fundingRuleId: 'distressed-offer-accept',
    fundingEvidenceDay: 90,
    fundingEvidenceQuarter: 1,
    fundingRunwayQuarters: 1.5,
    fundingRationale:
      'EnterpriseAI accepts its standing offer with 1.5 quarters of runway.',
    rationale:
      'EnterpriseAI trails the benchmark leader and funds a frontier catch-up program.',
    ...overrides,
  };
}

function makeActorQuarterFinance(
  overrides: Partial<ActorQuarterFinanceStats> = {},
): ActorQuarterFinanceStats {
  return {
    quarter: 1,
    actorId: 'rival-enterprise',
    actorKind: 'rival',
    labName: 'EnterpriseAI',
    strategyId: 'enterprise',
    closedDay: 90,
    revenue: 6_000_000,
    opex: 2_000_000,
    research: 1_000_000,
    rent: 500_000,
    dataLicenses: 250_000,
    recurringCostsTotal: 3_750_000,
    realizedNet: 2_250_000,
    netBurn: 0,
    runwayQuarters: null,
    valuation: 210_000_000,
    cash: 12_000_000,
    offer: {
      amount: 31_500_000,
      equityFraction: 0.15,
      valuation: 210_000_000,
      downRound: false,
    },
    ownershipFraction: 0.85,
    lastRoundValuation: 180_000_000,
    ...overrides,
  };
}

const baseSession: TelemetrySessionInput = {
  runId: 'run-delta-contract',
  startedAt: '2026-07-26T08:00:00.000Z',
  seed: 95192,
  eventMode: 'off',
  guidanceFocusHistory: [{ day: 1, focus: 'frontier' }],
  days: [makeDay(1, 24_500_000)],
  actions: [
    {
      day: 1,
      actorId: 'player',
      origin: 'human',
      action: { type: 'buyGpus', count: 5 },
      status: 'accepted',
      warnings: [],
    },
    {
      day: 1,
      actorId: 'rival-frontier',
      origin: 'ai',
      action: {
        type: 'startPretrain',
        name: 'FM-2',
        targetGpuDays: 2_000,
        reservedGpus: 50,
      },
      status: 'rejected',
      reason: 'insufficient free GPUs',
      warnings: ['startPretrain: insufficient free GPUs'],
    },
  ],
  events: [{ day: 1, kind: 'gpusOnline', message: '5 GPUs ordered.' }],
  reports: [{
    quarter: 1,
    headlines: ['The race begins.'],
    actorFinance: [makeActorQuarterFinance()],
  }],
  rivalDecisions: [
    makeRivalDecision(),
    makeRivalDecision({
      actorId: 'rival-open',
      coreStrategy: 'open',
      previousProgram: 'open',
      activeProgram: 'cheap',
      responseRuleId: 'cash-runway-pressure',
      rationale:
        'OpenForge protects runway with a temporary efficiency program.',
    }),
  ],
};

describe('buildTelemetryDelta', () => {
  it('preserves actor-attributed outcomes and assigns stable absolute action sequences', () => {
    const snapshot = structuredClone(baseSession);

    const result = buildTelemetryDelta(baseSession, EMPTY_CURSOR);

    expect(result.payload).toMatchObject({
      runId: baseSession.runId,
      startedAt: baseSession.startedAt,
      seed: baseSession.seed,
      eventMode: 'off',
      guidanceFocusHistory: [{ day: 1, focus: 'frontier' }],
      days: baseSession.days,
      events: baseSession.events,
      reports: baseSession.reports,
      rivalDecisions: baseSession.rivalDecisions,
    });
    expect(result.payload.actions).toEqual([
      { ...baseSession.actions[0], seq: 0 },
      { ...baseSession.actions[1], seq: 1 },
    ]);
    expect(result.payload.reports[0].actorFinance).toEqual(
      baseSession.reports[0].actorFinance,
    );
    expect(result.payload.reports[0].actorFinance).not.toBe(
      baseSession.reports[0].actorFinance,
    );
    expect(result.payload.reports[0].actorFinance?.[0].offer).not.toBe(
      baseSession.reports[0].actorFinance?.[0].offer,
    );
    expect(result.cursor).toEqual({
      days: 1,
      actions: 2,
      events: 1,
      reports: 1,
      rivalDecisions: 2,
    });
    expect(baseSession).toEqual(snapshot);
  });

  it('carries per-lab demand shares in immutable daily snapshots', () => {
    const session = structuredClone(baseSession);

    const result = buildTelemetryDelta(session, EMPTY_CURSOR);
    const playerShare = result.payload.days[0].shares[0];
    const enterpriseShare = result.payload.days[0].shares[1];

    expect(result.payload.days[0].shares).toEqual(session.days[0].shares);
    expect(playerShare).toMatchObject({
      actorId: 'player',
      share: 0.4,
      demandTokens: 40,
      isPlayer: true,
    });
    expect(enterpriseShare).toMatchObject({
      actorId: 'rival-enterprise',
      strategy: 'enterprise',
      share: 0.6,
      demandTokens: 60,
      isPlayer: false,
    });
    expect(result.payload.days[0].shares).not.toBe(session.days[0].shares);
    expect(playerShare).not.toBe(session.days[0].shares[0]);
    expect(playerShare.segmentShares).not.toBe(
      session.days[0].shares[0].segmentShares,
    );

    session.days[0].shares[0].demandTokens = 0;
    session.days[0].shares[0].segmentShares.enterprise = 0;
    expect(playerShare.demandTokens).toBe(40);
    expect(playerShare.segmentShares.enterprise).toBe(0.3);
  });

  it('carries actor operating books once per daily cursor and deep-clones them', () => {
    const session = structuredClone(baseSession);

    const first = buildTelemetryDelta(session, EMPTY_CURSOR);
    const player = first.payload.days[0].actorStats[0];
    const enterprise = first.payload.days[0].actorStats[1];

    expect(first.payload.days[0].actorStats).toEqual(
      session.days[0].actorStats,
    );
    expect(player).toMatchObject({
      actorId: 'player',
      actorKind: 'player',
      servedTokens: 38.4,
      degradation: 0.04,
      trustDelta: -0.1,
    });
    expect(enterprise).toMatchObject({
      actorId: 'rival-enterprise',
      actorKind: 'rival',
      strategyId: 'enterprise',
      revenueToday: 600_000,
      netToday: 340_000,
      models: [
        {
          modelId: 'enterprise-v2',
          revenue: 600_000,
          cost: 220_000,
        },
      ],
    });
    expect(first.payload.days[0].actorStats).not.toBe(
      session.days[0].actorStats,
    );
    expect(enterprise).not.toBe(session.days[0].actorStats[1]);

    session.days[0].actorStats[1].cash = 0;
    session.days[0].actorStats[1].models![0].revenue = 0;
    expect(enterprise.cash).toBe(30_000_000);
    expect(enterprise.models![0].revenue).toBe(600_000);

    const afterFirst = buildTelemetryDelta(session, first.cursor);
    expect(afterFirst.payload.days).toEqual([]);
  });

  it('carries the complete advisory-focus history and event mode on every delta', () => {
    const first = buildTelemetryDelta(baseSession, EMPTY_CURSOR);
    const switched: TelemetrySessionInput = {
      ...baseSession,
      guidanceFocusHistory: [
        ...baseSession.guidanceFocusHistory,
        { day: 47, focus: 'open' },
      ],
    };

    const result = buildTelemetryDelta(switched, first.cursor);

    expect(result.payload).toMatchObject({
      eventMode: 'off',
      guidanceFocusHistory: [
        { day: 1, focus: 'frontier' },
        { day: 47, focus: 'open' },
      ],
    });
    expect(result.payload.days).toEqual([]);
    expect(result.payload.actions).toEqual([]);
    expect(result.payload.events).toEqual([]);
    expect(result.payload.reports).toEqual([]);
    expect(result.payload.rivalDecisions).toEqual([]);

    switched.guidanceFocusHistory[1].focus = 'enterprise';
    expect(result.payload.guidanceFocusHistory[1].focus).toBe('open');
  });

  it('sends factual rival decisions once per cursor and keeps their evidence immutable', () => {
    const first = buildTelemetryDelta(baseSession, EMPTY_CURSOR);
    const replay = buildTelemetryDelta(baseSession, EMPTY_CURSOR);

    expect(first.payload.rivalDecisions).toEqual(baseSession.rivalDecisions);
    expect(replay.payload.rivalDecisions).toEqual(
      first.payload.rivalDecisions,
    );
    expect(first.payload.rivalDecisions).not.toBe(baseSession.rivalDecisions);
    expect(first.payload.rivalDecisions[0]).not.toBe(
      baseSession.rivalDecisions[0],
    );
    expect(first.payload.rivalDecisions[0]).toEqual({
      day: 91,
      actorId: 'rival-enterprise',
      coreStrategy: 'enterprise',
      previousProgram: 'enterprise',
      activeProgram: 'frontier',
      responseRuleId: 'benchmark-deficit',
      evidenceDay: 90,
      operatingRuleId: 'unprofitable-service-repair',
      operatingEvidenceDay: 90,
      operatingRationale:
        'EnterpriseAI protects serving compute and unit economics.',
      fundingRuleId: 'distressed-offer-accept',
      fundingEvidenceDay: 90,
      fundingEvidenceQuarter: 1,
      fundingRunwayQuarters: 1.5,
      fundingRationale:
        'EnterpriseAI accepts its standing offer with 1.5 quarters of runway.',
      rationale:
        'EnterpriseAI trails the benchmark leader and funds a frontier catch-up program.',
    });

    const afterFirst = buildTelemetryDelta(baseSession, first.cursor);
    expect(afterFirst.payload.rivalDecisions).toEqual([]);

    const appendedDecision = makeRivalDecision({
      day: 181,
      actorId: 'rival-cheap',
      coreStrategy: 'cheap',
      previousProgram: 'cheap',
      activeProgram: 'enterprise',
      responseRuleId: 'trust-deficit',
      evidenceDay: 180,
      rationale:
        'CheapMind restores trust after enterprise demand shifts toward reliable labs.',
    });
    const extended: TelemetrySessionInput = {
      ...baseSession,
      rivalDecisions: [...baseSession.rivalDecisions, appendedDecision],
    };
    const next = buildTelemetryDelta(extended, first.cursor);

    expect(next.payload.rivalDecisions).toEqual([appendedDecision]);
    expect(next.cursor.rivalDecisions).toBe(3);

    extended.rivalDecisions[2].rationale = 'mutated after transport';
    expect(next.payload.rivalDecisions[0].rationale).toContain(
      'restores trust',
    );
  });

  it('sends only appended records and carries terminal metadata after close', () => {
    const first = buildTelemetryDelta(baseSession, EMPTY_CURSOR);
    const ending: EndingEvaluation = {
      primary: 'frontierLab',
      achieved: ['frontierLab', 'trustedEnterprise'],
    };
    const terminalState: TelemetryTerminalState = {
      day: 1080,
      quarter: 12,
      cash: 3_000_000,
      valuation: 12_700_000,
      marketShare: 0.013,
      benchmarkRank: 4,
      pricePerfRank: 4,
      trust: 50,
      ecosystem: 0,
      ownershipFraction: 0.68,
      achievedEndings: ['frontierLab', 'trustedEnterprise'],
      player: {
        cash: 3_000_000,
        valuation: 12_700_000,
        gpus: 125,
        trust: 50,
        hype: 62,
        ecosystem: 0,
        marketShare: 0.013,
        ownershipFraction: 0.68,
      },
      rivals: [
        {
          actorId: 'rival-enterprise',
          name: 'EnterpriseAI',
          strategy: 'enterprise',
          cash: 31_000_000,
          gpus: 230,
          rentedGpus: 35,
          model: 'EA-4',
          capability: 76,
          price: 18,
          trust: 82,
          ecosystem: 6,
          marketShare: 0.28,
          dataSources: ['publisherDeal'],
          researchUnlocked: ['rlhfStack', 'mixtureOfExperts'],
        },
      ],
    };
    const extended: TelemetrySessionInput = {
      ...baseSession,
      days: [...baseSession.days, makeDay(2, 24_000_000)],
      actions: [
        ...baseSession.actions,
        {
          day: 2,
          actorId: 'rival-open',
          origin: 'ai',
          action: { type: 'releaseOpenWeights', modelId: 'open-model-2' },
          status: 'accepted',
          warnings: [],
        },
      ],
      events: [
        ...baseSession.events,
        { day: 2, kind: 'rivalRelease', message: 'OpenForge opened OF-2.' },
      ],
      reports: [
        ...baseSession.reports,
        { quarter: 2, headlines: ['Open weights reshape the market.'] },
      ],
    };

    const result = buildTelemetryDelta(extended, first.cursor, {
      ending,
      terminalState,
    });

    expect(result.payload.days).toEqual([extended.days[1]]);
    expect(result.payload.actions).toEqual([
      { ...extended.actions[2], seq: 2 },
    ]);
    expect(result.payload.events).toEqual([
      { ...extended.events[1], seq: 1 },
    ]);
    expect(result.payload.reports).toEqual([extended.reports[1]]);
    expect(result.payload.ending).toEqual(ending);
    expect(result.payload.terminalState).toEqual(terminalState);
    expect(result.payload.ending).not.toBe(ending);
    expect(result.payload.ending?.achieved).not.toBe(ending.achieved);
    expect(result.payload.terminalState).not.toBe(terminalState);
    expect(result.payload.terminalState?.rivals[0]).toMatchObject({
      name: 'EnterpriseAI',
      strategy: 'enterprise',
      trust: 82,
      ecosystem: 6,
      marketShare: 0.28,
      dataSources: ['publisherDeal'],
      researchUnlocked: ['rlhfStack', 'mixtureOfExperts'],
    });
    expect(result.payload.terminalState?.rivals[0].dataSources).not.toBe(
      terminalState.rivals[0].dataSources,
    );
    expect(result.payload.terminalState?.rivals[0].researchUnlocked).not.toBe(
      terminalState.rivals[0].researchUnlocked,
    );
    expect(result.cursor).toEqual({
      days: 2,
      actions: 3,
      events: 2,
      reports: 2,
      rivalDecisions: 2,
    });

    ending.achieved.push('efficientUtility');
    terminalState.trust = 0;
    terminalState.rivals[0].trust = 0;
    terminalState.rivals[0].dataSources.push('codeArchive');
    terminalState.rivals[0].researchUnlocked.length = 0;
    expect(result.payload.ending?.achieved).toEqual([
      'frontierLab',
      'trustedEnterprise',
    ]);
    expect(result.payload.terminalState?.trust).toBe(50);
    expect(result.payload.terminalState?.rivals[0]).toMatchObject({
      trust: 82,
      dataSources: ['publisherDeal'],
      researchUnlocked: ['rlhfStack', 'mixtureOfExperts'],
    });
  });
});

describe('telemetry checkpoint recovery', () => {
  const extendedSession: TelemetrySessionInput = {
    ...baseSession,
    days: [
      ...baseSession.days,
      makeDay(2, 24_000_000),
      makeDay(3, 23_500_000),
    ],
    actions: [
      ...baseSession.actions,
      {
        day: 2,
        actorId: 'rival-open',
        origin: 'ai',
        action: { type: 'releaseOpenWeights', modelId: 'open-model-2' },
        status: 'accepted',
        warnings: [],
      },
    ],
    events: [
      ...baseSession.events,
      { day: 2, kind: 'rivalRelease', message: 'OpenForge opened OF-2.' },
    ],
    reports: [
      ...baseSession.reports,
      { quarter: 2, headlines: ['Open weights reshape the market.'] },
    ],
  };

  it('creates a persistable run-scoped checkpoint without retaining cursor aliases', () => {
    const cursor: TelemetryCursor = {
      days: 2,
      actions: 2,
      events: 1,
      reports: 1,
      rivalDecisions: 2,
    };

    const checkpoint = createTelemetryCheckpoint(extendedSession.runId, cursor);

    expect(checkpoint).toEqual({
      runId: extendedSession.runId,
      cursor,
    });
    expect(checkpoint.cursor).not.toBe(cursor);

    checkpoint.cursor.days = 0;
    expect(cursor.days).toBe(2);
  });

  it('records a validated remote high-water day without trusting another run', () => {
    const checkpoint = createTelemetryCheckpoint(
      extendedSession.runId,
      EMPTY_CURSOR,
      201,
    );

    expect(checkpoint.latestDay).toBe(201);
    expect(
      telemetryCheckpointLatestDay(extendedSession.runId, checkpoint),
    ).toBe(201);
    expect(telemetryCheckpointLatestDay('another-run', checkpoint)).toBe(0);
    expect(
      telemetryCheckpointLatestDay(extendedSession.runId, {
        ...checkpoint,
        latestDay: Number.NaN,
      }),
    ).toBe(0);
  });

  it('detects accepted remote sequence counts beyond the local recovery copy', () => {
    const checkpoint = createTelemetryCheckpoint(extendedSession.runId, {
      days: extendedSession.days.length,
      actions: extendedSession.actions.length + 1,
      events: extendedSession.events.length,
      reports: extendedSession.reports.length,
      rivalDecisions: extendedSession.rivalDecisions.length,
    });

    expect(
      telemetryCheckpointExceedsSession(extendedSession, checkpoint),
    ).toBe(true);
    expect(
      telemetryCheckpointExceedsSession(extendedSession, {
        ...checkpoint,
        runId: 'another-run',
      }),
    ).toBe(false);
  });

  it('restores only the matching run, clamps stale counts, and resumes with appended records', () => {
    const persisted: TelemetryCheckpoint = {
      runId: extendedSession.runId,
      cursor: {
        days: 2,
        actions: 2,
        events: 99,
        reports: 1,
        rivalDecisions: 99,
      },
    };

    const restored = restoreTelemetryCursor(extendedSession, persisted);
    const next = buildTelemetryDelta(extendedSession, restored);

    expect(restored).toEqual({
      days: 2,
      actions: 2,
      events: extendedSession.events.length,
      reports: 1,
      rivalDecisions: extendedSession.rivalDecisions.length,
    });
    expect(next.payload.days).toEqual([extendedSession.days[2]]);
    expect(next.payload.actions).toEqual([
      { ...extendedSession.actions[2], seq: 2 },
    ]);
    expect(next.payload.events).toEqual([]);
    expect(next.payload.reports).toEqual([extendedSession.reports[1]]);
    expect(next.payload.rivalDecisions).toEqual([]);
  });

  it.each([
    ['another run', { runId: 'run-from-another-tab', cursor: EMPTY_CURSOR }],
    ['null', null],
    ['missing cursor', { runId: extendedSession.runId }],
    [
      'missing cursor field',
      {
        runId: extendedSession.runId,
        cursor: { days: 1, actions: 2, events: 1, reports: 1 },
      },
    ],
    [
      'negative count',
      {
        runId: extendedSession.runId,
        cursor: {
          days: -1,
          actions: 2,
          events: 1,
          reports: 1,
          rivalDecisions: 1,
        },
      },
    ],
    [
      'fractional count',
      {
        runId: extendedSession.runId,
        cursor: {
          days: 1.5,
          actions: 2,
          events: 1,
          reports: 1,
          rivalDecisions: 1,
        },
      },
    ],
    [
      'non-numeric count',
      {
        runId: extendedSession.runId,
        cursor: {
          days: 1,
          actions: '2',
          events: 1,
          reports: 1,
          rivalDecisions: 1,
        },
      },
    ],
  ])('rejects a malformed or mismatched %s checkpoint to zero', (_label, checkpoint) => {
    expect(restoreTelemetryCursor(extendedSession, checkpoint)).toEqual(EMPTY_CURSOR);
  });
});

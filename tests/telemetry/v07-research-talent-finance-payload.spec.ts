import { describe, expect, it } from 'vitest';
import {
  buildTelemetryDelta,
  createTelemetryCheckpoint,
  restoreTelemetryCursor,
  telemetryCheckpointExceedsSession,
  type TelemetryCursor,
  type TelemetrySessionInput,
} from '../../src/telemetry/payload';
import {
  createTelemetryEnvelope,
  decodeTelemetryEnvelope,
} from '../../src/telemetry/envelope';
import { TELEMETRY_SCHEMA_VERSION } from '../../src/version';
import { V07_RULESET_ID } from '../../src/engine/core/rules';

const V07_STREAM_NAMES = [
  'researchProgramDays',
  'researchEffectApplications',
  'talentDomainStates',
  'fundingEvents',
  'capitalSnapshots',
] as const;

type V07StreamName = (typeof V07_STREAM_NAMES)[number];
type TelemetryRecord = Record<string, unknown>;
type V07TelemetryRecords = Record<V07StreamName, TelemetryRecord[]>;
type V07Cursor = TelemetryCursor & Record<V07StreamName, number>;
type V07Session = TelemetrySessionInput & V07TelemetryRecords;

const EMPTY_CURSOR: V07Cursor = {
  days: 0,
  actions: 0,
  events: 0,
  reports: 0,
  rivalDecisions: 0,
  modelLabEvents: 0,
  modelPerceptionUpdates: 0,
  cohortDailyStates: 0,
  userFlows: 0,
  dataPolicyOutcomes: 0,
  corpusSliceStates: 0,
  syntheticSettlements: 0,
  researchProgramDays: 0,
  researchEffectApplications: 0,
  talentDomainStates: 0,
  fundingEvents: 0,
  capitalSnapshots: 0,
};

function makeV07Records(): V07TelemetryRecords {
  const player = {
    researchProgramDays: {
      day: 9,
      actorId: 'player',
      actorKind: 'player',
      programId: 'player:research:000001',
      definitionId: 'architecture-search',
      definitionVersion: 1,
      status: 'compute-limited',
      cash: { requested: 100_000, consumed: 100_000, ratio: 1 },
      compute: { requested: 8, consumed: 4, ratio: 0.5 },
      talent: { requested: 12, consumed: 12, ratio: 1 },
      limiting: ['compute'],
      progressTrace: {
        before: 10,
        contributions: [
          { source: 'research:player:research:000001', amount: 0.5 },
        ],
        after: 10.5,
      },
      completedThisDay: false,
    },
    researchEffectApplications: {
      day: 9,
      actorId: 'player',
      actorKind: 'player',
      programId: 'player:research:000000',
      completedDay: 9,
      effect: {
        id: 'training.algorithmic-efficiency',
        operation: 'multiply',
        value: 1.05,
      },
      metricTrace: {
        before: 1,
        contributions: [
          {
            source: 'research:player:research:000000',
            operation: 'multiply',
            configuredValue: 1.05,
            amount: 0.05,
          },
        ],
        after: 1.05,
      },
    },
    talentDomainStates: {
      day: 9,
      actorId: 'player',
      actorKind: 'player',
      domain: 'architectures',
      headcount: 12,
      quality: 1,
      capacityPerHead: 1,
      availableCapacity: 12,
      requestedCapacity: 16,
      assignedCapacity: 12,
      idleCapacity: 0,
      overcommittedCapacity: 4,
      salaryPerHeadPerDay: 1_000,
      salaryCost: 12_000,
      pendingHires: [
        {
          id: 'player:hire:000001',
          headcount: 2,
          arrivesDay: 11,
          recruitingCost: 50_000,
        },
      ],
    },
    fundingEvents: {
      day: 9,
      actorId: 'player',
      actorKind: 'player',
      kind: 'tranche-funded',
      roundId: 'player:round:000001',
      offerId: 'offer-series-a',
      investorId: 'northstar',
      trancheId: 'milestone-1',
      cashProceeds: 3_000_000,
      issuedShares: 150_000,
      cashTrace: {
        before: 2_000_000,
        contributions: [
          { source: 'funding', amount: 3_000_000 },
        ],
        after: 5_000_000,
      },
    },
    capitalSnapshots: {
      day: 9,
      actorId: 'player',
      actorKind: 'player',
      stage: 'series-a',
      activeRoundId: 'player:round:000001',
      capTable: {
        securityClasses: [
          { id: 'founder-common', kind: 'common' },
          {
            id: 'series-a',
            kind: 'preferred',
            originalIssuePrice: 20,
            conversionPrice: 20,
          },
        ],
        holdings: [
          {
            holderId: 'founder',
            securityClassId: 'founder-common',
            shares: 1_000_000,
          },
          {
            holderId: 'northstar',
            securityClassId: 'series-a',
            shares: 150_000,
          },
        ],
      },
      fullyDilutedShares: 1_150_000,
      ownership: [
        { holderId: 'founder', ownershipFraction: 1_000_000 / 1_150_000 },
        { holderId: 'northstar', ownershipFraction: 150_000 / 1_150_000 },
      ],
      governance: {
        founderSeats: 1,
        investorSeats: 1,
        independentSeats: 1,
        protectedDecisions: ['new-financing', 'sale'],
      },
      valuation: {
        inputs: { revenueRunRate: 4_000_000, cash: 5_000_000, risk: 0.2 },
        explanation: {
          before: 16_000_000,
          contributions: [
            { source: 'revenue-run-rate', amount: 4_000_000 },
          ],
          low: 18_000_000,
          base: 20_000_000,
          high: 24_000_000,
        },
      },
    },
  } satisfies Record<V07StreamName, TelemetryRecord>;

  return Object.fromEntries(
    V07_STREAM_NAMES.map((stream) => [
      stream,
      [
        structuredClone(player[stream]),
        {
          ...structuredClone(player[stream]),
          day: 10,
          actorId: 'rival-frontier',
          actorKind: 'rival',
        },
      ],
    ]),
  ) as V07TelemetryRecords;
}

function makeSession(): V07Session {
  return {
    runId: 'run-v07-research-talent-finance',
    startedAt: '2026-08-13T08:00:00.000Z',
    seed: 70_705,
    rulesetId: V07_RULESET_ID,
    difficultyId: 'challenger',
    eventMode: 'off',
    guidanceFocusHistory: [],
    days: [],
    actions: [],
    events: [],
    reports: [],
    rivalDecisions: [],
    modelLabEvents: [],
    modelPerceptionUpdates: [],
    cohortDailyStates: [],
    userFlows: [],
    dataPolicyOutcomes: [],
    corpusSliceStates: [],
    syntheticSettlements: [],
    ...makeV07Records(),
  };
}

function v07Records(value: unknown): V07TelemetryRecords {
  return value as V07TelemetryRecords;
}

function v07Cursor(value: TelemetryCursor): V07Cursor {
  return value as V07Cursor;
}

describe('schema-5 research, talent, and finance telemetry', () => {
  it('provides one initializer and actor-day normalization seam for current sessions', async () => {
    const modulePath = `../../src/telemetry/${'researchTalentFinance'}.ts`;
    const mapper = (await import(/* @vite-ignore */ modulePath)) as {
      createResearchTalentFinanceTelemetry: () => V07TelemetryRecords;
      mapActorResearchTalentFinanceDayToTelemetry: (
        input: unknown,
      ) => V07TelemetryRecords;
    };

    expect(mapper.createResearchTalentFinanceTelemetry()).toMatchObject(
      Object.fromEntries(V07_STREAM_NAMES.map((stream) => [stream, []])),
    );
    expect(mapper.mapActorResearchTalentFinanceDayToTelemetry).toBeTypeOf(
      'function',
    );
  });

  it('sequences, clones, slices, and exports every schema-5 stream independently', () => {
    const session = makeSession();
    const source = structuredClone(session);
    const first = buildTelemetryDelta(session, EMPTY_CURSOR);
    const payload = v07Records(first.payload);

    for (const stream of V07_STREAM_NAMES) {
      expect(payload[stream], stream).toEqual(
        source[stream].map((record, seq) => ({ ...record, seq })),
      );
      expect(payload[stream], stream).not.toBe(session[stream]);
      expect(payload[stream][0], stream).not.toBe(session[stream][0]);
      expect(v07Cursor(first.cursor)[stream], stream).toBe(2);
    }
    expect(session).toEqual(source);

    const second = buildTelemetryDelta(session, {
      ...EMPTY_CURSOR,
      ...Object.fromEntries(V07_STREAM_NAMES.map((stream) => [stream, 1])),
    } as V07Cursor);
    for (const stream of V07_STREAM_NAMES) {
      expect(v07Records(second.payload)[stream], stream).toEqual([
        { ...structuredClone(session[stream][1]), seq: 1 },
      ]);
    }

    const exported = JSON.parse(
      JSON.stringify(createTelemetryEnvelope(first.payload)),
    ) as { schemaVersion: number; payload: V07TelemetryRecords };
    expect(exported.schemaVersion).toBe(5);
    for (const stream of V07_STREAM_NAMES) {
      expect(exported.payload[stream], stream).toHaveLength(2);
    }
  });

  it('keeps absolute cursors through compact recovery tails and detects rewind gaps', () => {
    const session: V07Session = {
      ...makeSession(),
      recoveryBaseCursor: {
        ...EMPTY_CURSOR,
        ...Object.fromEntries(
          V07_STREAM_NAMES.map((stream, index) => [stream, 11 + index * 3]),
        ),
      } as V07Cursor,
    };
    const result = buildTelemetryDelta(session, EMPTY_CURSOR);

    for (const [index, stream] of V07_STREAM_NAMES.entries()) {
      const base = 11 + index * 3;
      expect(
        v07Records(result.payload)[stream].map((record) => record.seq),
        stream,
      ).toEqual([base, base + 1]);
      expect(v07Cursor(result.cursor)[stream], stream).toBe(base + 2);
    }

    const remoteCursor = {
      ...v07Cursor(result.cursor),
      capitalSnapshots: v07Cursor(result.cursor).capitalSnapshots + 1,
    };
    const checkpoint = createTelemetryCheckpoint(
      session.runId,
      remoteCursor,
      10,
    );
    expect(telemetryCheckpointExceedsSession(session, checkpoint)).toBe(true);
    expect(v07Cursor(restoreTelemetryCursor(session, checkpoint))).toEqual({
      ...v07Cursor(result.cursor),
    });
  });

  it('decodes schema 5 but leaves a frozen schema-4 envelope sparse and unchanged', () => {
    const session = makeSession();
    const current = {
      ...createTelemetryEnvelope(
        buildTelemetryDelta(session, EMPTY_CURSOR).payload,
      ),
      schemaVersion: 5,
    };
    expect(TELEMETRY_SCHEMA_VERSION).toBe(5);
    expect(decodeTelemetryEnvelope(structuredClone(current))).toEqual(current);

    const { researchProgramDays: _researchProgramDays,
      researchEffectApplications: _researchEffectApplications,
      talentDomainStates: _talentDomainStates,
      fundingEvents: _fundingEvents,
      capitalSnapshots: _capitalSnapshots,
      ...schema4Payload } = session;
    const frozenSchema4 = {
      schemaVersion: 4,
      gameVersion: '0.6.0-alpha.1',
      runId: schema4Payload.runId,
      rulesetId: 'v0.6.0',
      difficultyId: schema4Payload.difficultyId,
      payload: { ...schema4Payload, rulesetId: 'v0.6.0' },
    };
    const source = structuredClone(frozenSchema4);
    const decoded = decodeTelemetryEnvelope(structuredClone(source));

    expect(decoded).toEqual(source);
    for (const stream of V07_STREAM_NAMES) {
      expect(Object.hasOwn(decoded.payload, stream), stream).toBe(false);
    }
    expect(source).toEqual(frozenSchema4);
  });
});

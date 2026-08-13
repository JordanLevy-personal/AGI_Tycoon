import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createTelemetryStore,
  type TelemetryDatabase,
  type TelemetrySession,
} from '../../telemetry/plugin';
import { createTelemetryEnvelope } from '../../src/telemetry/envelope';
import {
  type SequencedTelemetryCapitalSnapshot,
  type SequencedTelemetryFundingEvent,
  type SequencedTelemetryResearchEffectApplication,
  type SequencedTelemetryResearchProgramDay,
  type SequencedTelemetryTalentDomainState,
} from '../../src/telemetry/researchTalentFinance';
import { V07_RULESET_ID } from '../../src/engine/core/rules';

type Row = Record<string, unknown>;

interface TestStatement {
  run(...params: unknown[]): void;
  all(...params: unknown[]): Row[];
  get(...params: unknown[]): Row | undefined;
}

interface TestDatabase extends TelemetryDatabase {
  prepare(sql: string): TestStatement;
  close(): void;
}

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3') as new (
  filename: string,
) => TestDatabase;

const STREAM_TABLES = {
  researchProgramDays: 'research_program_days',
  researchEffectApplications: 'research_effect_applications',
  talentDomainStates: 'talent_domain_states',
  fundingEvents: 'funding_events',
  capitalSnapshots: 'capital_snapshots',
} as const;

type V07TelemetrySession = TelemetrySession & {
  rulesetId: string;
  difficultyId: 'challenger';
  researchProgramDays: SequencedTelemetryResearchProgramDay[];
  researchEffectApplications: SequencedTelemetryResearchEffectApplication[];
  talentDomainStates: SequencedTelemetryTalentDomainState[];
  fundingEvents: SequencedTelemetryFundingEvent[];
  capitalSnapshots: SequencedTelemetryCapitalSnapshot[];
};

function makeSession(
  overrides: Partial<V07TelemetrySession> = {},
): V07TelemetrySession {
  return {
    runId: 'run-v07-sqlite',
    startedAt: '2026-08-13T16:00:00.000Z',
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
    researchProgramDays: [
      {
        seq: 0,
        day: 9,
        actorId: 'player',
        actorKind: 'player',
        programId: 'player:research:000001',
        definitionId: 'architecture-search',
        definitionVersion: 1,
        configuredCashPerDay: 100_000,
        configuredComputePerDay: 8,
        requestedTalentCapacity: 12,
        settlement: {
          programId: 'player:research:000001',
          definitionId: 'architecture-search',
          status: 'compute-limited',
          cash: {
            requested: 100_000,
            available: 140_000,
            consumed: 100_000,
            minimum: 50_000,
            useful: 100_000,
            ratio: 1,
            idle: 40_000,
            overcommitted: 0,
          },
          compute: {
            requested: 8,
            available: 4,
            consumed: 4,
            minimum: 2,
            useful: 8,
            ratio: 0.5,
            idle: 0,
            overcommitted: 4,
          },
          talent: {
            requested: 12,
            available: 12,
            consumed: 12,
            minimum: 4,
            useful: 12,
            ratio: 1,
            idle: 0,
            overcommitted: 0,
          },
          throughputRatio: 0.5,
          talentQualityFactor: 1,
          dailyWork: 0.5,
          limiting: ['compute'],
          progressTrace: {
            before: 10,
            contributions: [
              {
                source: 'research:player:research:000001',
                label: 'Funded program work',
                amount: 0.5,
              },
            ],
            after: 10.5,
          },
          completedThisDay: false,
        },
      },
    ],
    researchEffectApplications: [
      {
        seq: 0,
        day: 10,
        actorId: 'player',
        actorKind: 'player',
        programId: 'player:research:000001',
        completedDay: 10,
        effect: {
          id: 'training.algorithmic-efficiency',
          operation: 'multiply',
          value: 1.05,
        },
        metricTrace: {
          effectId: 'training.algorithmic-efficiency',
          before: 1,
          contributions: [
            {
              source: 'research:player:research:000001',
              label: 'Architecture Search',
              operation: 'multiply',
              configuredValue: 1.05,
              before: 1,
              amount: 0.05,
              after: 1.05,
            },
          ],
          after: 1.05,
        },
      },
    ],
    talentDomainStates: [
      {
        seq: 0,
        day: 11,
        actorId: 'player',
        actorKind: 'player',
        domain: 'architectures',
        headcount: 12,
        quality: 1,
        capacityPerHead: 1,
        salaryPerHeadPerDay: 1_000,
        salaryCost: 12_000,
        allocation: {
          domain: 'architectures',
          availableCapacity: 12,
          requestedCapacity: 16,
          assignedCapacity: 12,
          idleCapacity: 0,
          overcommittedCapacity: 4,
        },
        pendingHires: [
          {
            id: 'player:hire:000001',
            domain: 'architectures',
            headcount: 2,
            arrivesDay: 13,
            recruitingCost: 50_000,
          },
        ],
      },
    ],
    fundingEvents: [
      {
        seq: 0,
        day: 12,
        actorId: 'player',
        actorKind: 'player',
        kind: 'tranche-funded',
        roundId: 'player:round:000001',
        offerId: 'offer-series-a',
        investorId: 'northstar',
        trancheId: 'milestone-1',
        cashProceeds: 3_000_000,
        issuedShares: 150_000,
        milestone: {
          metricId: 'released-model',
          comparator: 'at-least',
          threshold: 1,
          actual: 1,
          deadlineDay: 14,
        },
        cashTrace: {
          before: 4_500_000,
          contributions: [
            {
              source: 'funding',
              label: 'Milestone funding milestone-1 from northstar',
              amount: 3_000_000,
            },
          ],
          after: 7_500_000,
        },
      },
    ],
    capitalSnapshots: [
      {
        seq: 0,
        day: 13,
        actorId: 'player',
        actorKind: 'player',
        cash: 7_500_000,
        valuation: 42_000_000,
        ownershipFraction: 0.625,
        stage: 'series-a',
        activeRoundId: 'player:round:000001',
        capTable: {
          securityClasses: [{ id: 'founder-common', kind: 'common' }],
          holdings: [
            {
              holderId: 'founder',
              securityClassId: 'founder-common',
              shares: 1_000_000,
            },
          ],
        },
        totalAsConvertedShares: 1_000_000,
        ownership: [
          {
            holderId: 'founder',
            asConvertedShares: 1_000_000,
            ownershipFraction: 1,
          },
        ],
        governance: {
          founderSeats: 1,
          investorSeats: 0,
          independentSeats: 0,
          protectedDecisions: [],
        },
        rounds: [],
        acceptedAgreements: [],
      },
    ],
    ...overrides,
  };
}

function readRows(db: TestDatabase, table: string): Row[] {
  return db.prepare(`SELECT * FROM ${table} ORDER BY seq`).all();
}

describe('schema-5 research, talent, and finance SQLite ingest', () => {
  let db: TestDatabase;
  let store: ReturnType<typeof createTelemetryStore>;

  beforeEach(() => {
    db = new Database(':memory:');
    store = createTelemetryStore(db);
  });

  afterEach(() => {
    db.close();
  });

  it('creates normalized tables and the quarter-finance talent column', () => {
    for (const table of Object.values(STREAM_TABLES)) {
      const columns = db
        .prepare(`PRAGMA table_info(${table})`)
        .all()
        .map((column) => column.name);
      expect(columns).toContain('run_id');
      expect(columns).toContain('seq');
      expect(columns).toContain('day');
      expect(columns).toContain('actor_id');
      expect(columns).toContain('actor_kind');
      expect(columns).toContain('record');
    }

    const financeColumns = db
      .prepare('PRAGMA table_info(actor_quarter_finance)')
      .all()
      .map((column) => column.name);
    expect(financeColumns).toContain('talent');
  });

  it('stores and reconstructs all five streams without duplicating replayed sequences', () => {
    const session = makeSession();
    const envelope = createTelemetryEnvelope(session);

    store.writeSession(envelope);
    store.writeSession(envelope);

    for (const [stream, table] of Object.entries(STREAM_TABLES)) {
      const rows = readRows(db, table);
      expect(rows, stream).toHaveLength(1);
      expect(JSON.parse(String(rows[0]!.record)), stream).toEqual(
        session[stream as keyof typeof STREAM_TABLES][0],
      );
    }

    expect(readRows(db, STREAM_TABLES.researchProgramDays)[0]).toMatchObject({
      status: 'compute-limited',
      cash_requested: 100_000,
      cash_consumed: 100_000,
      compute_requested: 8,
      compute_consumed: 4,
      talent_requested: 12,
      talent_consumed: 12,
      throughput_ratio: 0.5,
    });
    expect(readRows(db, STREAM_TABLES.talentDomainStates)[0]).toMatchObject({
      headcount: 12,
      available_capacity: 12,
      requested_capacity: 16,
      assigned_capacity: 12,
      overcommitted_capacity: 4,
      salary_cost: 12_000,
    });
    expect(readRows(db, STREAM_TABLES.fundingEvents)[0]).toMatchObject({
      kind: 'tranche-funded',
      cash_proceeds: 3_000_000,
      issued_shares: 150_000,
      milestone_metric_id: 'released-model',
      milestone_comparator: 'at-least',
      milestone_threshold: 1,
      milestone_actual: 1,
      milestone_deadline_day: 14,
      cash_before: 4_500_000,
      cash_after: 7_500_000,
      cash_contributions: JSON.stringify(
        session.fundingEvents[0]!.cashTrace?.contributions,
      ),
    });
    expect(readRows(db, STREAM_TABLES.capitalSnapshots)[0]).toMatchObject({
      stage: 'series-a',
      cash: 7_500_000,
      valuation: 42_000_000,
      ownership_fraction: 0.625,
      total_as_converted_shares: 1_000_000,
    });

    const exported = store.readSession(session.runId);
    const payload = exported?.payload as V07TelemetrySession | undefined;
    expect(exported?.schemaVersion).toBe(5);
    for (const stream of Object.keys(STREAM_TABLES) as Array<
      keyof typeof STREAM_TABLES
    >) {
      expect(payload?.[stream], stream).toEqual(session[stream]);
    }
    expect(
      db.prepare('SELECT last_day FROM runs WHERE id = ?').get(session.runId)
        ?.last_day,
    ).toBe(13);

    const corrected = makeSession({
      researchProgramDays: [
        {
          ...session.researchProgramDays[0]!,
          settlement: {
            ...session.researchProgramDays[0]!.settlement,
            status: 'talent-limited',
          },
        },
      ],
    });
    store.writeSession(createTelemetryEnvelope(corrected));
    expect(readRows(db, STREAM_TABLES.researchProgramDays)).toHaveLength(1);
    expect(readRows(db, STREAM_TABLES.researchProgramDays)[0]!.status).toBe(
      'talent-limited',
    );
  });

  it('keeps schema-4 sessions sparse instead of fabricating schema-5 streams', () => {
    const source = makeSession({ runId: 'run-schema-4' });
    const { researchProgramDays: _researchProgramDays,
      researchEffectApplications: _researchEffectApplications,
      talentDomainStates: _talentDomainStates,
      fundingEvents: _fundingEvents,
      capitalSnapshots: _capitalSnapshots,
      ...payload } = source;
    store.writeSession({
      schemaVersion: 4,
      gameVersion: '0.6.0-alpha.1',
      runId: payload.runId,
      rulesetId: payload.rulesetId,
      difficultyId: payload.difficultyId,
      payload,
    });

    for (const table of Object.values(STREAM_TABLES)) {
      expect(readRows(db, table)).toEqual([]);
    }
    const exported = store.readSession(payload.runId);
    for (const stream of Object.keys(STREAM_TABLES)) {
      expect(exported?.payload).not.toHaveProperty(stream);
    }
  });

  it('migrates pre-evidence schema-5 tables before writing normalized facts', () => {
    db.exec(`
      DROP TABLE funding_events;
      DROP TABLE capital_snapshots;
      CREATE TABLE funding_events(
        run_id TEXT,
        seq INTEGER,
        day INTEGER,
        actor_id TEXT,
        actor_kind TEXT,
        kind TEXT,
        round_id TEXT,
        offer_id TEXT,
        investor_id TEXT,
        tranche_id TEXT,
        cash_proceeds REAL,
        issued_shares REAL,
        record TEXT NOT NULL,
        PRIMARY KEY(run_id, seq)
      );
      CREATE TABLE capital_snapshots(
        run_id TEXT,
        seq INTEGER,
        day INTEGER,
        actor_id TEXT,
        actor_kind TEXT,
        stage TEXT,
        active_round_id TEXT,
        total_as_converted_shares REAL,
        cap_table TEXT NOT NULL,
        ownership TEXT NOT NULL,
        governance TEXT NOT NULL,
        rounds TEXT NOT NULL,
        accepted_agreements TEXT NOT NULL,
        record TEXT NOT NULL,
        PRIMARY KEY(run_id, seq)
      );
    `);
    store = createTelemetryStore(db);

    const fundingColumns = db
      .prepare('PRAGMA table_info(funding_events)')
      .all()
      .map((column) => column.name);
    expect(fundingColumns).toEqual(
      expect.arrayContaining([
        'milestone_metric_id',
        'milestone_comparator',
        'milestone_threshold',
        'milestone_actual',
        'milestone_deadline_day',
        'cash_before',
        'cash_after',
        'cash_contributions',
      ]),
    );
    const capitalColumns = db
      .prepare('PRAGMA table_info(capital_snapshots)')
      .all()
      .map((column) => column.name);
    expect(capitalColumns).toEqual(
      expect.arrayContaining(['cash', 'valuation', 'ownership_fraction']),
    );

    const session = makeSession({ runId: 'run-v07-migrated-evidence' });
    store.writeSession(createTelemetryEnvelope(session));

    expect(readRows(db, STREAM_TABLES.fundingEvents)[0]).toMatchObject({
      milestone_metric_id: 'released-model',
      milestone_actual: 1,
      cash_before: 4_500_000,
      cash_after: 7_500_000,
      cash_contributions: JSON.stringify(
        session.fundingEvents[0]!.cashTrace?.contributions,
      ),
    });
    expect(readRows(db, STREAM_TABLES.capitalSnapshots)[0]).toMatchObject({
      cash: 7_500_000,
      valuation: 42_000_000,
      ownership_fraction: 0.625,
    });
    expect(
      JSON.parse(String(readRows(db, STREAM_TABLES.fundingEvents)[0]!.record)),
    ).toEqual(session.fundingEvents[0]);
    expect(
      JSON.parse(
        String(readRows(db, STREAM_TABLES.capitalSnapshots)[0]!.record),
      ),
    ).toEqual(session.capitalSnapshots[0]);
  });

  it('migrates and writes aggregate-talent quarter spend', () => {
    db.exec('DROP TABLE actor_quarter_finance');
    db.exec(`
      CREATE TABLE actor_quarter_finance(
        run_id TEXT,
        quarter INTEGER,
        actor_id TEXT,
        actor_kind TEXT,
        lab_name TEXT,
        strategy_id TEXT,
        closed_day INTEGER,
        revenue REAL,
        opex REAL,
        research REAL,
        rent REAL,
        data_licenses REAL,
        recurring_costs_total REAL,
        realized_net REAL,
        net_burn REAL,
        runway_quarters REAL,
        valuation REAL,
        cash REAL,
        offer_amount REAL,
        offer_equity_fraction REAL,
        offer_valuation REAL,
        offer_down_round INTEGER,
        ownership_fraction REAL,
        last_round_valuation REAL,
        PRIMARY KEY(run_id, quarter, actor_id)
      )
    `);
    store = createTelemetryStore(db);

    const session = makeSession({
      runId: 'run-v07-quarter-talent',
      reports: [
        {
          quarter: 1,
          actorFinance: [
            {
              quarter: 1,
              actorId: 'player',
              actorKind: 'player',
              labName: 'Nova Labs',
              closedDay: 90,
              revenue: 4_200_000,
              opex: 2_100_000,
              research: 500_000,
              talent: 270_000,
              rent: 120_000,
              dataLicenses: 60_000,
              recurringCostsTotal: 3_050_000,
              realizedNet: 1_150_000,
              netBurn: -1_150_000,
              runwayQuarters: null,
              valuation: 60_000_000,
              cash: 24_000_000,
              ownershipFraction: 0.9,
            },
          ],
        },
      ],
    });
    store.writeSession(createTelemetryEnvelope(session));

    const columns = db
      .prepare('PRAGMA table_info(actor_quarter_finance)')
      .all()
      .map((column) => column.name);
    expect(columns).toContain('talent');
    expect(
      db.prepare('SELECT talent FROM actor_quarter_finance').get()?.talent,
    ).toBe(270_000);
  });
});

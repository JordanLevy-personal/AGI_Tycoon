import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createTelemetryStore,
  type TelemetryDatabase,
  type TelemetrySession,
} from '../../telemetry/plugin';
import { createTelemetryEnvelope } from '../../src/telemetry/envelope';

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
  incumbentFinanceEvents: 'incumbent_finance_events',
  incumbentFinanceSnapshots: 'incumbent_finance_snapshots',
} as const;

type IncumbentSession = TelemetrySession & {
  rulesetId: string;
  difficultyId: 'challenger';
  incumbentFinanceEvents: Array<Record<string, unknown>>;
  incumbentFinanceSnapshots: Array<Record<string, unknown>>;
};

function makeSession(overrides: Partial<IncumbentSession> = {}): IncumbentSession {
  return {
    runId: 'run-v07-incumbent-sqlite',
    startedAt: '2026-08-13T18:30:00.000Z',
    seed: 70_732,
    rulesetId: 'v0.7.0',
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
    researchProgramDays: [],
    researchEffectApplications: [],
    talentDomainStates: [],
    fundingEvents: [],
    capitalSnapshots: [],
    incumbentFinanceEvents: [
      {
        seq: 0,
        day: 31,
        actorId: 'enterpriseai',
        actorKind: 'rival',
        kind: 'obligations-settled',
        amount: 100_000,
        operatingCashTrace: {
          metric: 'operating-cash',
          before: 80_000_000,
          contributions: [
            {
              source: 'operating-cash:legacy-products',
              label: 'Legacy product revenue',
              amount: 250_000,
            },
            {
              source: 'obligation:legacy-support',
              label: 'Legacy product support',
              amount: -100_000,
            },
          ],
          after: 80_150_000,
        },
      },
      {
        seq: 1,
        day: 31,
        actorId: 'enterpriseai',
        actorKind: 'rival',
        kind: 'budget-approved',
        amount: 10_000_000,
        requestId: 'capital-budget-request-000001',
        capitalBudgetTrace: {
          metric: 'approved-capital-budget',
          before: 15_000_000,
          contributions: [
            {
              source: 'capital-budget-approval:capital-budget-request-000001',
              label: 'Approved capital budget request capital-budget-request-000001',
              amount: 10_000_000,
            },
          ],
          after: 25_000_000,
        },
      },
    ],
    incumbentFinanceSnapshots: [
      {
        seq: 0,
        day: 31,
        actorId: 'enterpriseai',
        actorKind: 'rival',
        cash: 80_150_000,
        valuation: 2_000_000_000,
        stage: 'public-incumbent',
        approvalDecisionDelayDays: 30,
        capitalBudget: {
          approvedAmount: 25_000_000,
          committedAmount: 100_000,
          approvedDay: 31,
        },
        availableCapitalBudget: 24_900_000,
        obligations: [
          {
            id: 'legacy-support',
            label: 'Legacy product support',
            amountPerDay: 100_000,
          },
        ],
        obligationsPerDay: 100_000,
        commitments: [
          {
            programId: 'enterpriseai-research-000001',
            committedDay: 31,
            amount: 100_000,
          },
        ],
        nextBudgetRequestSequence: 2,
        lastSettledDay: 31,
      },
    ],
    ...overrides,
  };
}

function rows(db: TestDatabase, table: string): Row[] {
  return db.prepare(`SELECT * FROM ${table} ORDER BY seq`).all();
}

describe('schema-5 public-incumbent SQLite ingest', () => {
  let db: TestDatabase;
  let store: ReturnType<typeof createTelemetryStore>;

  beforeEach(() => {
    db = new Database(':memory:');
    store = createTelemetryStore(db);
  });

  afterEach(() => {
    db.close();
  });

  it('creates separate normalized event and sparse snapshot tables', () => {
    for (const table of Object.values(STREAM_TABLES)) {
      const columns = db
        .prepare(`PRAGMA table_info(${table})`)
        .all()
        .map(({ name }) => name);
      expect(columns).toEqual(
        expect.arrayContaining([
          'run_id',
          'seq',
          'day',
          'actor_id',
          'actor_kind',
          'record',
        ]),
      );
    }
    expect(
      db.prepare('PRAGMA table_info(incumbent_finance_events)').all().map(({ name }) => name),
    ).toEqual(
      expect.arrayContaining([
        'kind',
        'amount',
        'request_id',
        'program_id',
        'reason',
        'metric',
        'trace_before',
        'trace_after',
        'trace_contributions',
      ]),
    );
    expect(
      db.prepare('PRAGMA table_info(incumbent_finance_snapshots)').all().map(({ name }) => name),
    ).toEqual(
      expect.arrayContaining([
        'cash',
        'valuation',
        'approved_amount',
        'committed_amount',
        'available_amount',
        'pending_request_id',
        'obligations_per_day',
        'commitment_count',
      ]),
    );
  });

  it('stores and reconstructs both streams without duplicating replayed sequences', () => {
    const session = makeSession();
    const envelope = createTelemetryEnvelope(session);

    store.writeSession(envelope);
    store.writeSession(envelope);

    expect(rows(db, STREAM_TABLES.incumbentFinanceEvents)).toHaveLength(2);
    expect(rows(db, STREAM_TABLES.incumbentFinanceSnapshots)).toHaveLength(1);
    expect(rows(db, STREAM_TABLES.incumbentFinanceEvents)[0]).toMatchObject({
      kind: 'obligations-settled',
      amount: 100_000,
      metric: 'operating-cash',
      trace_before: 80_000_000,
      trace_after: 80_150_000,
    });
    expect(rows(db, STREAM_TABLES.incumbentFinanceEvents)[1]).toMatchObject({
      kind: 'budget-approved',
      request_id: 'capital-budget-request-000001',
      metric: 'approved-capital-budget',
    });
    expect(rows(db, STREAM_TABLES.incumbentFinanceSnapshots)[0]).toMatchObject({
      approved_amount: 25_000_000,
      committed_amount: 100_000,
      available_amount: 24_900_000,
      obligations_per_day: 100_000,
      commitment_count: 1,
    });

    const exported = store.readSession(session.runId);
    expect(exported?.payload.incumbentFinanceEvents).toEqual(
      session.incumbentFinanceEvents,
    );
    expect(exported?.payload.incumbentFinanceSnapshots).toEqual(
      session.incumbentFinanceSnapshots,
    );
    expect(
      db.prepare('SELECT last_day FROM runs WHERE id = ?').get(session.runId)
        ?.last_day,
    ).toBe(31);
  });

  it('keeps schema-four sessions and reconstruction sparse', () => {
    const source = makeSession({ runId: 'run-v06-incumbent-sparse' });
    const {
      incumbentFinanceEvents: _incumbentFinanceEvents,
      incumbentFinanceSnapshots: _incumbentFinanceSnapshots,
      ...payload
    } = source;
    store.writeSession({
      schemaVersion: 4,
      gameVersion: '0.6.0-alpha.1',
      runId: payload.runId,
      rulesetId: 'v0.6.0',
      difficultyId: payload.difficultyId,
      payload: { ...payload, rulesetId: 'v0.6.0' },
    });

    expect(rows(db, STREAM_TABLES.incumbentFinanceEvents)).toEqual([]);
    expect(rows(db, STREAM_TABLES.incumbentFinanceSnapshots)).toEqual([]);
    const exported = store.readSession(payload.runId);
    expect(exported?.payload).not.toHaveProperty('incumbentFinanceEvents');
    expect(exported?.payload).not.toHaveProperty('incumbentFinanceSnapshots');
  });
});

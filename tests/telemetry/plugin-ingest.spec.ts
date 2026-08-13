import { createRequire } from 'node:module';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createTelemetryStore,
  type TelemetryDatabase,
  type TelemetrySession,
} from '../../telemetry/plugin';

// Executed coverage for the SQLite sink: every assertion below runs the real
// ingest against an in-memory database instead of grepping the source.

type Row = Record<string, unknown>;

interface TestStatement {
  run(...params: unknown[]): void;
  all(...params: unknown[]): Row[];
  get(...params: unknown[]): Row | undefined;
}

interface TestDatabase extends TelemetryDatabase {
  prepare(sql: string): TestStatement;
}

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3') as new (
  filename: string,
) => TestDatabase;

function makeSession(overrides: Partial<TelemetrySession> = {}): TelemetrySession {
  return {
    runId: 'run-1',
    startedAt: '2026-07-27T12:00:00.000Z',
    seed: 42,
    eventMode: 'off',
    guidanceFocusHistory: [{ day: 1, focus: 'frontier' }],
    days: [makeDay(1)],
    actions: [],
    events: [],
    ...overrides,
  };
}

function makeDay(day: number, overrides: Record<string, unknown> = {}) {
  return {
    day,
    cash: 24_000_000 - day,
    revenueToday: 420_000,
    costToday: 350_000,
    netToday: 70_000,
    degradation: 0.04,
    gpusServing: 21,
    freeGpus: 14,
    reservedGpus: 15,
    rentedGpus: 3,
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
        segmentShares: { developers: 0.55, enterprise: 0.3, massMarket: 0.25 },
        isPlayer: true,
      },
      {
        actorId: 'rival-enterprise',
        lab: 'EnterpriseAI',
        strategy: 'enterprise' as const,
        share: 0.6,
        demandTokens: 60,
        segmentShares: { developers: 0.45, enterprise: 0.7, massMarket: 0.75 },
        isPlayer: false,
      },
    ],
    actorStats: [
      {
        day,
        actorId: 'player',
        actorKind: 'player' as const,
        labName: 'Nova Labs',
        cash: 24_000_000 - day,
        demandTokens: 40,
        servedTokens: 38.4,
        revenueToday: 420_000,
        costToday: 350_000,
        netToday: 70_000,
        degradation: 0.04,
        ownedGpus: 50,
        rentedGpus: 3,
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
        actorKind: 'rival' as const,
        labName: 'EnterpriseAI',
        strategyId: 'enterprise' as const,
        cash: 30_000_000,
        demandTokens: 60,
        servedTokens: 60,
        revenueToday: 600_000,
        costToday: 260_000,
        netToday: 340_000,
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

function makeActorFinance(overrides: Record<string, unknown> = {}) {
  return {
    quarter: 1,
    actorId: 'player',
    actorKind: 'player' as const,
    labName: 'Nova Labs',
    closedDay: 90,
    revenue: 4_200_000,
    opex: 2_100_000,
    research: 500_000,
    rent: 120_000,
    dataLicenses: 60_000,
    recurringCostsTotal: 2_780_000,
    realizedNet: 1_420_000,
    netBurn: -1_420_000,
    runwayQuarters: 12,
    valuation: 60_000_000,
    cash: 24_000_000,
    ownershipFraction: 0.9,
    ...overrides,
  };
}

function makeRivalDecision(overrides: Record<string, unknown> = {}) {
  return {
    day: 91,
    actorId: 'rival-enterprise',
    coreStrategy: 'enterprise' as const,
    previousProgram: 'enterprise',
    activeProgram: 'cheap',
    responseRuleId: 'undercut-on-price-lead',
    evidenceDay: 88,
    rationale: 'player price lead persisted for two decision cycles',
    ...overrides,
  };
}

describe('telemetry SQLite ingest', () => {
  let db: TestDatabase;
  let store: ReturnType<typeof createTelemetryStore>;

  beforeEach(() => {
    db = new Database(':memory:');
    store = createTelemetryStore(db);
  });

  describe('runs', () => {
    it('upserts the run header with its terminal metadata', () => {
      store.writeSession(
        makeSession({
          ending: { primary: 'frontierLab', achieved: ['frontierLab'] },
          terminalState: {
            day: 1080,
            quarter: 12,
            cash: 42_000_000,
            valuation: 90_000_000,
            marketShare: 0.2,
            benchmarkRank: 1,
            pricePerfRank: 3,
            trust: 55,
            ecosystem: 10,
            ownershipFraction: 0.8,
            achievedEndings: ['frontierLab'],
          },
        }),
      );

      const row = db.prepare('SELECT * FROM runs WHERE id = ?').get('run-1');
      expect(row).toBeDefined();
      expect(row!.seed).toBe(42);
      expect(row!.started_at).toBe('2026-07-27T12:00:00.000Z');
      expect(row!.event_mode).toBe('off');
      expect(row!.ending).toBe('frontierLab');
      expect(JSON.parse(String(row!.guidance_focus_history))).toEqual([
        { day: 1, focus: 'frontier' },
      ]);
      expect(JSON.parse(String(row!.terminal_state)).day).toBe(1080);
      // last_day tracks the terminal day even when no day rows reach it.
      expect(row!.last_day).toBe(1080);
      expect(row!.updated_at).toBeTruthy();
    });

    it('advances last_day monotonically and keeps earlier terminal metadata', () => {
      store.writeSession(
        makeSession({
          days: [makeDay(1), makeDay(2)],
          ending: { primary: 'bankrupt', achieved: [] },
        }),
      );
      // A later delta carries no ending and no terminal state.
      store.writeSession(
        makeSession({ days: [makeDay(3)], eventMode: undefined }),
      );

      const row = db.prepare('SELECT * FROM runs WHERE id = ?').get('run-1')!;
      expect(row.last_day).toBe(3);
      expect(row.ending).toBe('bankrupt');
      expect(row.event_mode).toBe('off');
    });

    it('never rewinds last_day when an older delta is replayed', () => {
      store.writeSession(makeSession({ days: [makeDay(1), makeDay(9)] }));
      store.writeSession(makeSession({ days: [makeDay(1)] }));

      const row = db.prepare('SELECT * FROM runs WHERE id = ?').get('run-1')!;
      expect(row.last_day).toBe(9);
    });
  });

  describe('days and actor days', () => {
    it('writes one row per day with the share snapshot as JSON', () => {
      store.writeSession(makeSession({ days: [makeDay(1), makeDay(2)] }));

      const rows = db
        .prepare('SELECT * FROM days WHERE run_id = ? ORDER BY day')
        .all('run-1');
      expect(rows).toHaveLength(2);
      expect(rows[0]!.revenue).toBe(420_000);
      expect(rows[0]!.cost).toBe(350_000);
      expect(rows[0]!.net).toBe(70_000);
      expect(rows[0]!.rented_gpus).toBe(3);
      expect(rows[0]!.market_share).toBe(0.4);
      expect(rows[0]!.tam).toBe(100);
      const shares = JSON.parse(String(rows[0]!.market_shares));
      expect(shares).toHaveLength(2);
      expect(shares[1].lab).toBe('EnterpriseAI');
      expect(shares[1].segmentShares.enterprise).toBe(0.7);
    });

    it('defaults missing rented GPUs and share snapshots', () => {
      store.writeSession(
        makeSession({
          days: [makeDay(1, { rentedGpus: undefined, shares: undefined })],
        }),
      );

      const row = db.prepare('SELECT * FROM days WHERE day = 1').get()!;
      expect(row.rented_gpus).toBe(0);
      expect(row.market_shares).toBe('[]');
    });

    it('replaces a re-sent day instead of duplicating it', () => {
      store.writeSession(makeSession({ days: [makeDay(1)] }));
      store.writeSession(
        makeSession({ days: [makeDay(1, { marketShare: 0.55 })] }),
      );

      const rows = db.prepare('SELECT * FROM days WHERE day = 1').all();
      expect(rows).toHaveLength(1);
      expect(rows[0]!.market_share).toBe(0.55);
    });

    it('normalizes every nested actor snapshot under run/day/actor', () => {
      store.writeSession(makeSession({ days: [makeDay(1)] }));

      const rows = db
        .prepare('SELECT * FROM actor_days ORDER BY actor_id')
        .all();
      expect(rows.map((row) => row.actor_id)).toEqual([
        'player',
        'rival-enterprise',
      ]);
      const player = rows[0]!;
      expect(player.day).toBe(1);
      expect(player.actor_kind).toBe('player');
      expect(player.lab_name).toBe('Nova Labs');
      expect(player.strategy_id).toBeNull();
      expect(player.cash).toBe(23_999_999);
      expect(player.degradation).toBe(0.04);
      expect(player.owned_gpus).toBe(50);
      expect(player.rented_gpus).toBe(3);
      expect(player.reserved_gpus).toBe(15);
      expect(player.free_gpus).toBe(35);
      expect(player.trust).toBe(53);
      expect(player.demand_tokens).toBe(40);
      expect(player.served_tokens).toBe(38.4);
      expect(player.revenue).toBe(420_000);
      expect(player.cost).toBe(350_000);
      expect(player.net).toBe(70_000);
      expect(player.gpus_serving).toBe(21);
      expect(player.trust_delta).toBe(-0.1);
      expect(player.sentiment).toBe(49.9);
      expect(player.momentum).toBe(-0.01);

      const rival = rows[1]!;
      expect(rival.actor_kind).toBe('rival');
      expect(rival.strategy_id).toBe('enterprise');
      expect(rival.served_tokens).toBe(60);
    });

    it('stores the settled per-model books used by pricing policy', () => {
      const day = makeDay(1);
      const rival = day.actorStats[1] as (typeof day.actorStats)[number] & {
        models: Array<{ modelId: string; revenue: number; cost: number }>;
      };
      rival.models = [
        { modelId: 'enterprise-v2', revenue: 600_000, cost: 220_000 },
      ];

      store.writeSession(makeSession({ days: [day] }));

      const row = db
        .prepare(
          'SELECT model_margins FROM actor_days WHERE actor_id = ?',
        )
        .get('rival-enterprise')!;
      expect(JSON.parse(String(row.model_margins))).toEqual([
        { modelId: 'enterprise-v2', revenue: 600_000, cost: 220_000 },
      ]);
    });

    it('tolerates days with no actor breakdown', () => {
      store.writeSession(
        makeSession({ days: [makeDay(1, { actorStats: undefined })] }),
      );
      expect(db.prepare('SELECT * FROM actor_days').all()).toHaveLength(0);
    });
  });

  describe('actions', () => {
    it('writes each attempted command with its outcome', () => {
      store.writeSession(
        makeSession({
          actions: [
            {
              day: 1,
              seq: 0,
              actorId: 'player',
              origin: 'human',
              action: { type: 'buyGpus', count: 40 },
              status: 'accepted',
              warnings: [],
            },
            {
              day: 1,
              seq: 1,
              actorId: 'rival-enterprise',
              origin: 'ai',
              action: { type: 'setPrice', modelId: 'ea-1', price: 18 },
              status: 'rejected',
              reason: 'insufficient cash',
              warnings: ['price below floor'],
            },
          ],
        }),
      );

      const rows = db.prepare('SELECT * FROM actions ORDER BY seq').all();
      expect(rows).toHaveLength(2);
      expect(rows[0]!.origin).toBe('human');
      expect(rows[0]!.status).toBe('accepted');
      expect(rows[0]!.reason).toBeNull();
      expect(JSON.parse(String(rows[0]!.action))).toEqual({
        type: 'buyGpus',
        count: 40,
      });
      expect(rows[1]!.actor_id).toBe('rival-enterprise');
      expect(rows[1]!.reason).toBe('insufficient cash');
      expect(JSON.parse(String(rows[1]!.warnings))).toEqual([
        'price below floor',
      ]);
    });
  });

  describe('events', () => {
    const event = (day: number, message: string) => ({
      day,
      kind: 'modelReady',
      message,
    });

    it('appends events for a fresh run', () => {
      store.writeSession(
        makeSession({ events: [event(1, 'a'), event(2, 'b')] }),
      );
      expect(db.prepare('SELECT * FROM events').all()).toHaveLength(2);
    });

    it('destructively re-ingests from the earliest replayed day', () => {
      store.writeSession(
        makeSession({ events: [event(1, 'a'), event(2, 'b'), event(3, 'c')] }),
      );
      // A reload replays days 2+ — the old day-2/3 rows must not survive.
      store.writeSession(
        makeSession({ events: [event(2, 'b2'), event(3, 'c2')] }),
      );

      const rows = db
        .prepare('SELECT * FROM events ORDER BY day, message')
        .all();
      expect(rows.map((row) => row.message)).toEqual(['a', 'b2', 'c2']);
    });

    it('leaves stored events untouched when a delta carries none', () => {
      store.writeSession(makeSession({ events: [event(1, 'a')] }));
      store.writeSession(makeSession({ events: [] }));
      expect(db.prepare('SELECT * FROM events').all()).toHaveLength(1);
    });
  });

  describe('quarter reports', () => {
    it('stores the whole report and normalizes each actor book', () => {
      store.writeSession(
        makeSession({
          reports: [
            {
              quarter: 1,
              headlines: ['Nova-1 ships'],
              actorFinance: [
                makeActorFinance(),
                makeActorFinance({
                  actorId: 'rival-enterprise',
                  actorKind: 'rival',
                  labName: 'EnterpriseAI',
                  strategyId: 'enterprise',
                  offer: {
                    amount: 30_000_000,
                    equityFraction: 0.15,
                    valuation: 200_000_000,
                    downRound: true,
                  },
                  lastRoundValuation: 250_000_000,
                }),
              ],
            },
          ],
        }),
      );

      const report = db
        .prepare('SELECT * FROM quarter_reports WHERE quarter = 1')
        .get()!;
      expect(JSON.parse(String(report.report)).headlines).toEqual([
        'Nova-1 ships',
      ]);

      const rows = db
        .prepare('SELECT * FROM actor_quarter_finance ORDER BY actor_id')
        .all();
      expect(rows).toHaveLength(2);
      const player = rows[0]!;
      expect(player.actor_kind).toBe('player');
      expect(player.lab_name).toBe('Nova Labs');
      expect(player.closed_day).toBe(90);
      expect(player.revenue).toBe(4_200_000);
      expect(player.opex).toBe(2_100_000);
      expect(player.research).toBe(500_000);
      expect(player.rent).toBe(120_000);
      expect(player.data_licenses).toBe(60_000);
      expect(player.valuation).toBe(60_000_000);
      expect(player.cash).toBe(24_000_000);
      expect(player.ownership_fraction).toBe(0.9);
      expect(player.recurring_costs_total).toBe(2_780_000);
      expect(player.realized_net).toBe(1_420_000);
      expect(player.net_burn).toBe(-1_420_000);
      expect(player.runway_quarters).toBe(12);
      expect(player.strategy_id).toBeNull();
      // No offer on the table: every offer column stays null, not zero.
      expect(player.offer_amount).toBeNull();
      expect(player.offer_equity_fraction).toBeNull();
      expect(player.offer_valuation).toBeNull();
      expect(player.offer_down_round).toBeNull();
      expect(player.last_round_valuation).toBeNull();

      const rival = rows[1]!;
      expect(rival.strategy_id).toBe('enterprise');
      expect(rival.offer_amount).toBe(30_000_000);
      expect(rival.offer_equity_fraction).toBe(0.15);
      expect(rival.offer_down_round).toBe(1);
      expect(rival.last_round_valuation).toBe(250_000_000);
    });

    it('replaces a re-sent quarter rather than duplicating it', () => {
      const send = (headline: string) =>
        store.writeSession(
          makeSession({
            reports: [
              { quarter: 1, headlines: [headline], actorFinance: [makeActorFinance()] },
            ],
          }),
        );
      send('first');
      send('second');

      expect(db.prepare('SELECT * FROM quarter_reports').all()).toHaveLength(1);
      expect(
        db.prepare('SELECT * FROM actor_quarter_finance').all(),
      ).toHaveLength(1);
      const row = db.prepare('SELECT * FROM quarter_reports').get()!;
      expect(JSON.parse(String(row.report)).headlines).toEqual(['second']);
    });
  });

  describe('rival decisions', () => {
    it('stores the decision with its factual evidence, nulling absent fields', () => {
      store.writeSession(
        makeSession({ rivalDecisions: [makeRivalDecision()] }),
      );

      const row = db.prepare('SELECT * FROM rival_decisions').get()!;
      expect(row.actor_id).toBe('rival-enterprise');
      expect(row.core_strategy).toBe('enterprise');
      expect(row.previous_program).toBe('enterprise');
      expect(row.active_program).toBe('cheap');
      expect(row.response_rule_id).toBe('undercut-on-price-lead');
      expect(row.evidence_day).toBe(88);
      expect(row.operating_rule_id).toBeNull();
      expect(row.operating_evidence_day).toBeNull();
      expect(row.operating_rationale).toBeNull();
      expect(row.funding_rule_id).toBeNull();
      expect(row.funding_evidence_quarter).toBeNull();
      expect(row.funding_runway_quarters).toBeNull();
      expect(row.rationale).toContain('price lead');
    });

    it('stores operating and funding evidence when the rival acted on them', () => {
      store.writeSession(
        makeSession({
          rivalDecisions: [
            makeRivalDecision({
              operatingRuleId: 'repair-service',
              operatingEvidenceDay: 90,
              operatingRationale: 'degradation above 20% for a week',
              fundingRuleId: 'raise-on-short-runway',
              fundingEvidenceDay: 90,
              fundingEvidenceQuarter: 1,
              fundingRunwayQuarters: 1.5,
              fundingRationale: 'runway under two quarters',
            }),
          ],
        }),
      );

      const row = db.prepare('SELECT * FROM rival_decisions').get()!;
      expect(row.operating_rule_id).toBe('repair-service');
      expect(row.operating_evidence_day).toBe(90);
      expect(row.funding_rule_id).toBe('raise-on-short-runway');
      expect(row.funding_evidence_quarter).toBe(1);
      expect(row.funding_runway_quarters).toBe(1.5);
      expect(row.funding_rationale).toBe('runway under two quarters');
    });

    it('keeps one row per run/day/actor across replays', () => {
      store.writeSession(makeSession({ rivalDecisions: [makeRivalDecision()] }));
      store.writeSession(
        makeSession({
          rivalDecisions: [makeRivalDecision({ activeProgram: 'frontier' })],
        }),
      );

      const rows = db.prepare('SELECT * FROM rival_decisions').all();
      expect(rows).toHaveLength(1);
      expect(rows[0]!.active_program).toBe('frontier');
    });
  });

  describe('schema migration', () => {
    it('upgrades a pre-actor database in place', () => {
      const legacy = new Database(':memory:');
      legacy.exec(`
        CREATE TABLE runs(
          id TEXT PRIMARY KEY, started_at TEXT, seed INTEGER,
          last_day INTEGER, ending TEXT, updated_at TEXT
        );
        CREATE TABLE days(
          run_id TEXT, day INTEGER, cash REAL, revenue REAL, cost REAL,
          net REAL, degradation REAL, gpus_serving REAL, free_gpus REAL,
          reserved_gpus REAL, rented_gpus REAL, hype REAL, trust REAL,
          market_share REAL, tam REAL, PRIMARY KEY(run_id, day)
        );
        CREATE TABLE actions(
          run_id TEXT, day INTEGER, seq INTEGER, action TEXT, warnings TEXT,
          PRIMARY KEY(run_id, day, seq)
        );
      `);
      legacy
        .prepare(
          'INSERT INTO runs(id, started_at, seed, last_day) VALUES (?, ?, ?, ?)',
        )
        .run('legacy-run', '2026-01-01T00:00:00.000Z', 7, 5);

      const migrated = createTelemetryStore(legacy);
      migrated.writeSession(
        makeSession({
          runId: 'legacy-run',
          startedAt: '2026-01-01T00:00:00.000Z',
          seed: 7,
          days: [makeDay(6)],
          terminalState: {
            day: 6,
            quarter: 1,
            cash: 1,
          } as TelemetrySession['terminalState'],
        }),
      );

      const row = legacy
        .prepare('SELECT * FROM runs WHERE id = ?')
        .get('legacy-run')!;
      expect(row.last_day).toBe(6);
      expect(JSON.parse(String(row.terminal_state)).quarter).toBe(1);
      expect(
        legacy.prepare('SELECT * FROM days WHERE day = 6').get()!.market_shares,
      ).toContain('EnterpriseAI');
      expect(legacy.prepare('SELECT * FROM actor_days').all()).toHaveLength(2);
    });

    it('adds model margins to an existing actor-day table', () => {
      const legacy = new Database(':memory:');
      legacy.exec(`
        CREATE TABLE actor_days(
          run_id TEXT,
          day INTEGER,
          actor_id TEXT,
          actor_kind TEXT,
          lab_name TEXT,
          strategy_id TEXT,
          cash REAL,
          demand_tokens REAL,
          served_tokens REAL,
          revenue REAL,
          cost REAL,
          net REAL,
          degradation REAL,
          owned_gpus REAL,
          rented_gpus REAL,
          reserved_gpus REAL,
          free_gpus REAL,
          gpus_serving REAL,
          trust REAL,
          trust_delta REAL,
          sentiment REAL,
          momentum REAL,
          PRIMARY KEY(run_id, day, actor_id)
        );
      `);

      createTelemetryStore(legacy);

      const columns = legacy.prepare('PRAGMA table_info(actor_days)').all();
      expect(columns.map((column) => column.name)).toContain('model_margins');
    });

    it('is idempotent when a second store opens the same database', () => {
      store.writeSession(makeSession());
      const second = createTelemetryStore(db);
      second.writeSession(makeSession({ days: [makeDay(2)] }));

      expect(db.prepare('SELECT * FROM days').all()).toHaveLength(2);
    });
  });
});

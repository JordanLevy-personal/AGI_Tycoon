import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import type { Plugin } from 'vite';
import type {
  ActorModelDayStats,
  ActorQuarterFinanceStats,
  EndingEvaluation,
  MarketShareEntry,
  RivalStrategy,
} from '../src/engine/types.js';
import {
  decodeTelemetryEnvelope,
  type TelemetryEnvelope,
} from '../src/telemetry/envelope.js';
import {
  CURRENT_RULESET_ID,
  DEFAULT_DIFFICULTY_ID,
  LEGACY_V031_RULESET_ID,
  type DifficultyId,
} from '../src/engine/core/rules.js';
import type { SequencedTelemetryModelLabEvent } from '../src/telemetry/modelLab.js';
import type { SequencedTelemetryModelPerceptionUpdate } from '../src/telemetry/modelPerception.js';

export interface TelemetryStatement {
  run(...params: unknown[]): void;
  get(...params: unknown[]): unknown;
}

/** The slice of a better-sqlite3 handle the sink actually uses. */
export interface TelemetryDatabase {
  exec(sql: string): void;
  prepare(sql: string): TelemetryStatement;
  transaction<T extends unknown[]>(fn: (...args: T) => void): (...args: T) => void;
}

interface DatabaseConstructor {
  new (filename: string): TelemetryDatabase;
}

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3') as DatabaseConstructor;

export interface TelemetryDay {
  day: number;
  cash: number;
  revenueToday: number;
  costToday: number;
  netToday: number;
  degradation: number;
  gpusServing: number;
  freeGpus: number;
  reservedGpus: number;
  rentedGpus?: number;
  hype: number;
  trust: number;
  marketShare: number;
  tam: number;
  shares?: MarketShareEntry[];
  actorStats?: TelemetryActorDay[];
}

export interface TelemetryActorDay {
  day: number;
  actorId: string;
  actorKind: 'player' | 'rival';
  labName: string;
  strategyId?: RivalStrategy;
  cash: number;
  demandTokens: number;
  servedTokens: number;
  revenueToday: number;
  costToday: number;
  netToday: number;
  degradation: number;
  ownedGpus: number;
  rentedGpus: number;
  reservedGpus: number;
  freeGpus: number;
  gpusServing: number;
  trust: number;
  trustDelta: number;
  sentiment: number;
  momentum: number;
  /** Settled serving economics by model. Policies use these rows instead of
   * the lab-wide book when they decide whether a price cut can pay for itself. */
  models?: ActorModelDayStats[];
}

export interface TelemetryAction {
  day: number;
  seq: number;
  actorId: string;
  origin: 'human' | 'ai';
  action: unknown;
  status: 'accepted' | 'rejected';
  reason?: string;
  warnings: string[];
}

export interface TelemetryEvent {
  day: number;
  kind: string;
  message: string;
}

export interface TelemetrySession {
  runId: string;
  startedAt: string;
  seed: number;
  /** Optional only for legacy unversioned and schema-1 callers. */
  rulesetId?: string;
  difficultyId?: DifficultyId;
  eventMode?: 'off' | 'experimental';
  guidanceFocusHistory?: Array<{
    day: number;
    focus: 'frontier' | 'efficiency' | 'open' | 'enterprise';
  }>;
  ending?: EndingEvaluation;
  days: TelemetryDay[];
  actions: TelemetryAction[];
  events: TelemetryEvent[];
  /** Structured v0.5 model-laboratory records. Absent on schema-2 input. */
  modelLabEvents?: SequencedTelemetryModelLabEvent[];
  /** Settled v0.5 earned-perception changes. Absent on schema-2 input. */
  modelPerceptionUpdates?: SequencedTelemetryModelPerceptionUpdate[];
  reports?: Array<{
    quarter: number;
    actorFinance?: ActorQuarterFinanceStats[];
  }>;
  rivalDecisions?: Array<{
    day: number;
    actorId: string;
    coreStrategy: string;
    previousProgram: string;
    activeProgram: string;
    responseRuleId: string;
    evidenceDay?: number;
    operatingRuleId?: string;
    operatingEvidenceDay?: number;
    operatingRationale?: string;
    fundingRuleId?: string;
    fundingEvidenceDay?: number;
    fundingEvidenceQuarter?: number;
    fundingRunwayQuarters?: number;
    fundingRationale?: string;
    rationale: string;
  }>;
  terminalState?: {
    day: number;
    quarter: number;
    cash: number;
    valuation: number;
    marketShare: number;
    benchmarkRank: number;
    pricePerfRank: number;
    trust: number;
    ecosystem: number;
    ownershipFraction: number;
    achievedEndings: EndingEvaluation['achieved'];
  };
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function send(res: ServerResponse, statusCode: number): void {
  res.statusCode = statusCode;
  res.end();
}

export interface TelemetryStore {
  /** Ingest one session delta. Idempotent for replayed days and quarters. */
  writeSession(
    input: TelemetrySession | TelemetryEnvelope<TelemetrySession>,
  ): void;
}

/**
 * The sink's ingest/write logic, decoupled from Vite so it runs against any
 * better-sqlite3 handle — including an in-memory one under test.
 */
export function createTelemetryStore(db: TelemetryDatabase): TelemetryStore {
  _createSchema(db);
  _migrateSchema(db);

  const upsertRun = db.prepare(`
    INSERT INTO runs(
      id, started_at, seed, telemetry_schema_version, game_version,
      ruleset_id, difficulty_id,
      event_mode, guidance_focus_history,
      last_day, ending, terminal_state, updated_at
    )
    VALUES (
      @id, @started_at, @seed, @telemetry_schema_version, @game_version,
      @ruleset_id, @difficulty_id,
      @event_mode, @guidance_focus_history,
      @last_day, @ending, @terminal_state, @updated_at
    )
    ON CONFLICT(id) DO UPDATE SET
      started_at = excluded.started_at,
      seed = excluded.seed,
      telemetry_schema_version = MAX(
        runs.telemetry_schema_version,
        excluded.telemetry_schema_version
      ),
      game_version = CASE
        WHEN excluded.telemetry_schema_version >= runs.telemetry_schema_version
          THEN excluded.game_version
        ELSE runs.game_version
      END,
      event_mode = COALESCE(excluded.event_mode, runs.event_mode),
      guidance_focus_history = COALESCE(
        excluded.guidance_focus_history,
        runs.guidance_focus_history
      ),
      last_day = MAX(runs.last_day, excluded.last_day),
      ending = COALESCE(excluded.ending, runs.ending),
      terminal_state = COALESCE(excluded.terminal_state, runs.terminal_state),
      updated_at = excluded.updated_at
  `);
  const selectRunIdentity = db.prepare(`
    SELECT telemetry_schema_version, game_version, ruleset_id, difficulty_id
    FROM runs
    WHERE id = ?
  `);
  const upsertDay = db.prepare(`
    INSERT OR REPLACE INTO days(
      run_id, day, cash, revenue, cost, net, degradation, gpus_serving,
      free_gpus, reserved_gpus, rented_gpus, hype, trust, market_share, tam,
      market_shares
    )
    VALUES (
      @run_id, @day, @cash, @revenue, @cost, @net, @degradation, @gpus_serving,
      @free_gpus, @reserved_gpus, @rented_gpus, @hype, @trust, @market_share, @tam,
      @market_shares
    )
  `);
  const upsertAction = db.prepare(`
    INSERT OR REPLACE INTO actions(
      run_id, day, seq, actor_id, origin, action, status, reason, warnings
    )
    VALUES (
      @run_id, @day, @seq, @actor_id, @origin, @action, @status, @reason, @warnings
    )
  `);
  const upsertActorDay = db.prepare(`
    INSERT OR REPLACE INTO actor_days(
      run_id, day, actor_id, actor_kind, lab_name, strategy_id,
      cash, demand_tokens, served_tokens, revenue, cost, net, degradation,
      owned_gpus, rented_gpus, reserved_gpus, free_gpus, gpus_serving,
      trust, trust_delta, sentiment, momentum, model_margins
    )
    VALUES (
      @run_id, @day, @actor_id, @actor_kind, @lab_name, @strategy_id,
      @cash, @demand_tokens, @served_tokens, @revenue, @cost, @net,
      @degradation, @owned_gpus, @rented_gpus, @reserved_gpus, @free_gpus,
      @gpus_serving, @trust, @trust_delta, @sentiment, @momentum,
      @model_margins
    )
  `);
  const deleteEventsFromDay = db.prepare(
    'DELETE FROM events WHERE run_id = ? AND day >= ?',
  );
  const insertEvent = db.prepare(`
    INSERT INTO events(run_id, day, kind, message)
    VALUES (@run_id, @day, @kind, @message)
  `);
  const upsertModelLabEvent = db.prepare(`
    INSERT OR REPLACE INTO model_lab_events(
      run_id, seq, day, kind, actor_id, actor_kind,
      training_run_id, run_sequence, model_id, record
    )
    VALUES (
      @run_id, @seq, @day, @kind, @actor_id, @actor_kind,
      @training_run_id, @run_sequence, @model_id, @record
    )
  `);
  const upsertModelPerceptionUpdate = db.prepare(`
    INSERT OR REPLACE INTO model_perception_updates(
      run_id, seq, day, actor_id, actor_kind, model_id,
      before_values, after_values, contributions, record
    )
    VALUES (
      @run_id, @seq, @day, @actor_id, @actor_kind, @model_id,
      @before_values, @after_values, @contributions, @record
    )
  `);
  const upsertReport = db.prepare(`
    INSERT OR REPLACE INTO quarter_reports(run_id, quarter, report)
    VALUES (@run_id, @quarter, @report)
  `);
  const upsertActorQuarterFinance = db.prepare(`
    INSERT OR REPLACE INTO actor_quarter_finance(
      run_id, quarter, actor_id, actor_kind, lab_name, strategy_id,
      closed_day, revenue, opex, research, rent, data_licenses,
      recurring_costs_total, realized_net, net_burn, runway_quarters,
      valuation, cash, offer_amount, offer_equity_fraction, offer_valuation,
      offer_down_round, ownership_fraction, last_round_valuation
    )
    VALUES (
      @run_id, @quarter, @actor_id, @actor_kind, @lab_name, @strategy_id,
      @closed_day, @revenue, @opex, @research, @rent, @data_licenses,
      @recurring_costs_total, @realized_net, @net_burn, @runway_quarters,
      @valuation, @cash, @offer_amount, @offer_equity_fraction, @offer_valuation,
      @offer_down_round, @ownership_fraction, @last_round_valuation
    )
  `);
  const upsertRivalDecision = db.prepare(`
    INSERT OR REPLACE INTO rival_decisions(
      run_id, day, actor_id,
      core_strategy, previous_program, active_program,
      response_rule_id, evidence_day,
      operating_rule_id, operating_evidence_day, operating_rationale,
      funding_rule_id, funding_evidence_day, funding_evidence_quarter,
      funding_runway_quarters, funding_rationale,
      rationale
    )
    VALUES (
      @run_id, @day, @actor_id,
      @core_strategy, @previous_program, @active_program,
      @response_rule_id, @evidence_day,
      @operating_rule_id, @operating_evidence_day, @operating_rationale,
      @funding_rule_id, @funding_evidence_day, @funding_evidence_quarter,
      @funding_runway_quarters, @funding_rationale,
      @rationale
    )
  `);

  const writeDecodedSession = db.transaction((
    session: TelemetrySession,
    telemetrySchemaVersion: number,
    gameVersion: string,
    rulesetId: string,
    difficultyId: string,
  ) => {
    const lastDay = Math.max(
      session.terminalState?.day ?? 0,
      session.days.reduce((max, day) => Math.max(max, day.day), 0),
      (session.modelLabEvents ?? []).reduce(
        (max, event) => Math.max(max, event.day),
        0,
      ),
      (session.modelPerceptionUpdates ?? []).reduce(
        (max, update) => Math.max(max, update.day),
        0,
      ),
    );
    upsertRun.run({
      id: session.runId,
      started_at: session.startedAt,
      seed: session.seed,
      telemetry_schema_version: telemetrySchemaVersion,
      game_version: gameVersion,
      ruleset_id: rulesetId,
      difficulty_id: difficultyId,
      event_mode: session.eventMode ?? null,
      guidance_focus_history: session.guidanceFocusHistory
        ? JSON.stringify(session.guidanceFocusHistory)
        : null,
      last_day: lastDay,
      ending: session.ending?.primary ?? null,
      terminal_state: session.terminalState
        ? JSON.stringify(session.terminalState)
        : null,
      updated_at: new Date().toISOString(),
    });
    for (const day of session.days) {
      upsertDay.run({
        run_id: session.runId,
        day: day.day,
        cash: day.cash,
        revenue: day.revenueToday,
        cost: day.costToday,
        net: day.netToday,
        degradation: day.degradation,
        gpus_serving: day.gpusServing,
        free_gpus: day.freeGpus,
        reserved_gpus: day.reservedGpus,
        rented_gpus: day.rentedGpus ?? 0,
        hype: day.hype,
        trust: day.trust,
        market_share: day.marketShare,
        tam: day.tam,
        market_shares: JSON.stringify(day.shares ?? []),
      });
      for (const actor of day.actorStats ?? []) {
        upsertActorDay.run({
          run_id: session.runId,
          day: actor.day,
          actor_id: actor.actorId,
          actor_kind: actor.actorKind,
          lab_name: actor.labName,
          strategy_id: actor.strategyId ?? null,
          cash: actor.cash,
          demand_tokens: actor.demandTokens,
          served_tokens: actor.servedTokens,
          revenue: actor.revenueToday,
          cost: actor.costToday,
          net: actor.netToday,
          degradation: actor.degradation,
          owned_gpus: actor.ownedGpus,
          rented_gpus: actor.rentedGpus,
          reserved_gpus: actor.reservedGpus,
          free_gpus: actor.freeGpus,
          gpus_serving: actor.gpusServing,
          trust: actor.trust,
          trust_delta: actor.trustDelta,
          sentiment: actor.sentiment,
          momentum: actor.momentum,
          model_margins: JSON.stringify(actor.models ?? []),
        });
      }
    }
    for (const action of session.actions) {
      upsertAction.run({
        run_id: session.runId,
        day: action.day,
        seq: action.seq,
        actor_id: action.actorId,
        origin: action.origin,
        action: JSON.stringify(action.action),
        status: action.status,
        reason: action.reason ?? null,
        warnings: JSON.stringify(action.warnings),
      });
    }
    for (const event of session.modelLabEvents ?? []) {
      upsertModelLabEvent.run({
        run_id: session.runId,
        seq: event.seq,
        day: event.day,
        kind: event.kind,
        actor_id: event.actorId,
        actor_kind: event.actorKind,
        training_run_id: event.trainingRunId,
        run_sequence: event.runSequence,
        model_id:
          event.kind === 'training-completed' ||
          event.kind === 'posttraining-completed'
            ? event.modelId
            : null,
        record: JSON.stringify(event),
      });
    }
    for (const update of session.modelPerceptionUpdates ?? []) {
      upsertModelPerceptionUpdate.run({
        run_id: session.runId,
        seq: update.seq,
        day: update.day,
        actor_id: update.actorId,
        actor_kind: update.actorKind,
        model_id: update.modelId,
        before_values: JSON.stringify(update.before),
        after_values: JSON.stringify(update.after),
        contributions: JSON.stringify(update.contributions),
        record: JSON.stringify(update),
      });
    }
    if (session.events.length > 0) {
      const firstEventDay = Math.min(...session.events.map((event) => event.day));
      deleteEventsFromDay.run(session.runId, firstEventDay);
      for (const event of session.events) {
        insertEvent.run({
          run_id: session.runId,
          day: event.day,
          kind: event.kind,
          message: event.message,
        });
      }
    }
    for (const report of session.reports ?? []) {
      upsertReport.run({
        run_id: session.runId,
        quarter: report.quarter,
        report: JSON.stringify(report),
      });
      for (const actor of report.actorFinance ?? []) {
        upsertActorQuarterFinance.run({
          run_id: session.runId,
          quarter: actor.quarter,
          actor_id: actor.actorId,
          actor_kind: actor.actorKind,
          lab_name: actor.labName,
          strategy_id: actor.strategyId ?? null,
          closed_day: actor.closedDay,
          revenue: actor.revenue,
          opex: actor.opex,
          research: actor.research,
          rent: actor.rent,
          data_licenses: actor.dataLicenses,
          recurring_costs_total: actor.recurringCostsTotal,
          realized_net: actor.realizedNet,
          net_burn: actor.netBurn,
          runway_quarters: actor.runwayQuarters,
          valuation: actor.valuation,
          cash: actor.cash,
          offer_amount: actor.offer?.amount ?? null,
          offer_equity_fraction:
            actor.offer?.equityFraction ?? null,
          offer_valuation: actor.offer?.valuation ?? null,
          offer_down_round:
            actor.offer ? Number(actor.offer.downRound) : null,
          ownership_fraction: actor.ownershipFraction,
          last_round_valuation:
            actor.lastRoundValuation ?? null,
        });
      }
    }
    for (const decision of session.rivalDecisions ?? []) {
      upsertRivalDecision.run({
        run_id: session.runId,
        day: decision.day,
        actor_id: decision.actorId,
        core_strategy: decision.coreStrategy,
        previous_program: decision.previousProgram,
        active_program: decision.activeProgram,
        response_rule_id: decision.responseRuleId,
        evidence_day: decision.evidenceDay ?? null,
        operating_rule_id: decision.operatingRuleId ?? null,
        operating_evidence_day:
          decision.operatingEvidenceDay ?? null,
        operating_rationale: decision.operatingRationale ?? null,
        funding_rule_id: decision.fundingRuleId ?? null,
        funding_evidence_day: decision.fundingEvidenceDay ?? null,
        funding_evidence_quarter:
          decision.fundingEvidenceQuarter ?? null,
        funding_runway_quarters:
          decision.fundingRunwayQuarters ?? null,
        funding_rationale: decision.fundingRationale ?? null,
        rationale: decision.rationale,
      });
    }
  });

  return {
    writeSession(input) {
      const decoded = decodeTelemetryEnvelope<TelemetrySession>(input);
      const isLegacySchema = decoded.schemaVersion < 2;
      const rulesetId = isLegacySchema
        ? LEGACY_V031_RULESET_ID
        : decoded.rulesetId ?? decoded.payload.rulesetId ?? CURRENT_RULESET_ID;
      const difficultyId = isLegacySchema
        ? DEFAULT_DIFFICULTY_ID
        : decoded.difficultyId ??
          decoded.payload.difficultyId ??
          DEFAULT_DIFFICULTY_ID;
      const existing = selectRunIdentity.get(decoded.runId) as
        | {
            telemetry_schema_version: number;
            game_version: string;
            ruleset_id: string;
            difficulty_id: string;
          }
        | undefined;
      if (
        existing &&
        (existing.telemetry_schema_version !== decoded.schemaVersion ||
          existing.game_version !== decoded.gameVersion)
      ) {
        throw new Error(
          `Telemetry run version mismatch for ${decoded.runId}: ` +
            `stored schema ${existing.telemetry_schema_version} / ${existing.game_version}, ` +
            `received schema ${decoded.schemaVersion} / ${decoded.gameVersion}.`,
        );
      }
      if (
        existing &&
        (existing.ruleset_id !== rulesetId ||
          existing.difficulty_id !== difficultyId)
      ) {
        throw new Error(
          `Telemetry run identity mismatch for ${decoded.runId}: ` +
            `stored ruleset ${existing.ruleset_id} / difficulty ${existing.difficulty_id}, ` +
            `received ruleset ${rulesetId} / difficulty ${difficultyId}.`,
        );
      }
      writeDecodedSession(
        decoded.payload,
        decoded.schemaVersion,
        decoded.gameVersion,
        rulesetId,
        difficultyId,
      );
    },
  };
}

function _createSchema(db: TelemetryDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS runs(
      id TEXT PRIMARY KEY,
      started_at TEXT,
      seed INTEGER,
      telemetry_schema_version INTEGER NOT NULL DEFAULT 0,
      game_version TEXT NOT NULL DEFAULT 'legacy-unversioned',
      ruleset_id TEXT NOT NULL DEFAULT 'v0.3.1',
      difficulty_id TEXT NOT NULL DEFAULT 'challenger',
      strategy_intent TEXT,
      event_mode TEXT,
      guidance_focus_history TEXT,
      last_day INTEGER,
      ending TEXT,
      terminal_state TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS days(
      run_id TEXT,
      day INTEGER,
      cash REAL,
      revenue REAL,
      cost REAL,
      net REAL,
      degradation REAL,
      gpus_serving REAL,
      free_gpus REAL,
      reserved_gpus REAL,
      rented_gpus REAL,
      hype REAL,
      trust REAL,
      market_share REAL,
      tam REAL,
      market_shares TEXT,
      PRIMARY KEY(run_id, day)
    );
    CREATE TABLE IF NOT EXISTS actor_days(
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
      model_margins TEXT NOT NULL DEFAULT '[]',
      PRIMARY KEY(run_id, day, actor_id)
    );
    CREATE TABLE IF NOT EXISTS actions(
      run_id TEXT,
      day INTEGER,
      seq INTEGER,
      actor_id TEXT,
      origin TEXT,
      action TEXT,
      status TEXT,
      reason TEXT,
      warnings TEXT,
      PRIMARY KEY(run_id, day, seq)
    );
    CREATE TABLE IF NOT EXISTS events(
      run_id TEXT,
      day INTEGER,
      kind TEXT,
      message TEXT
    );
    CREATE TABLE IF NOT EXISTS model_lab_events(
      run_id TEXT,
      seq INTEGER,
      day INTEGER,
      kind TEXT,
      actor_id TEXT,
      actor_kind TEXT,
      training_run_id TEXT,
      run_sequence INTEGER,
      model_id TEXT,
      record TEXT NOT NULL,
      PRIMARY KEY(run_id, seq)
    );
    CREATE TABLE IF NOT EXISTS model_perception_updates(
      run_id TEXT,
      seq INTEGER,
      day INTEGER,
      actor_id TEXT,
      actor_kind TEXT,
      model_id TEXT,
      before_values TEXT NOT NULL,
      after_values TEXT NOT NULL,
      contributions TEXT NOT NULL,
      record TEXT NOT NULL,
      PRIMARY KEY(run_id, seq)
    );
    CREATE TABLE IF NOT EXISTS quarter_reports(
      run_id TEXT,
      quarter INTEGER,
      report TEXT,
      PRIMARY KEY(run_id, quarter)
    );
    CREATE TABLE IF NOT EXISTS actor_quarter_finance(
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
    );
    CREATE TABLE IF NOT EXISTS rival_decisions(
      run_id TEXT,
      day INTEGER,
      actor_id TEXT,
      core_strategy TEXT,
      previous_program TEXT,
      active_program TEXT,
      response_rule_id TEXT,
      evidence_day INTEGER,
      operating_rule_id TEXT,
      operating_evidence_day INTEGER,
      operating_rationale TEXT,
      funding_rule_id TEXT,
      funding_evidence_day INTEGER,
      funding_evidence_quarter INTEGER,
      funding_runway_quarters REAL,
      funding_rationale TEXT,
      rationale TEXT,
      PRIMARY KEY(run_id, day, actor_id)
    );
  `);
}

function _migrateSchema(db: TelemetryDatabase): void {
  // Existing local playtest databases predate actor-aware deltas. Keep the
  // migration idempotent so a dev-server restart upgrades them in place.
  for (const statement of [
    'ALTER TABLE runs ADD COLUMN terminal_state TEXT',
    'ALTER TABLE runs ADD COLUMN strategy_intent TEXT',
    'ALTER TABLE runs ADD COLUMN event_mode TEXT',
    'ALTER TABLE runs ADD COLUMN guidance_focus_history TEXT',
    'ALTER TABLE runs ADD COLUMN telemetry_schema_version INTEGER NOT NULL DEFAULT 0',
    "ALTER TABLE runs ADD COLUMN game_version TEXT NOT NULL DEFAULT 'legacy-unversioned'",
    "ALTER TABLE runs ADD COLUMN ruleset_id TEXT NOT NULL DEFAULT 'v0.3.1'",
    "ALTER TABLE runs ADD COLUMN difficulty_id TEXT NOT NULL DEFAULT 'challenger'",
    'ALTER TABLE actions ADD COLUMN actor_id TEXT',
    'ALTER TABLE actions ADD COLUMN origin TEXT',
    'ALTER TABLE actions ADD COLUMN status TEXT',
    'ALTER TABLE actions ADD COLUMN reason TEXT',
    'ALTER TABLE days ADD COLUMN market_shares TEXT',
    'ALTER TABLE rival_decisions ADD COLUMN operating_rule_id TEXT',
    'ALTER TABLE rival_decisions ADD COLUMN operating_evidence_day INTEGER',
    'ALTER TABLE rival_decisions ADD COLUMN operating_rationale TEXT',
    'ALTER TABLE rival_decisions ADD COLUMN funding_rule_id TEXT',
    'ALTER TABLE rival_decisions ADD COLUMN funding_evidence_day INTEGER',
    'ALTER TABLE rival_decisions ADD COLUMN funding_evidence_quarter INTEGER',
    'ALTER TABLE rival_decisions ADD COLUMN funding_runway_quarters REAL',
    'ALTER TABLE rival_decisions ADD COLUMN funding_rationale TEXT',
    "ALTER TABLE actor_days ADD COLUMN model_margins TEXT NOT NULL DEFAULT '[]'",
  ]) {
    try {
      db.exec(statement);
    } catch {
      // Duplicate-column errors mean this migration already ran.
    }
  }
}

export function telemetrySink(): Plugin {
  return {
    name: 'telemetry-sink',
    configureServer(server) {
      const telemetryDir = path.resolve(server.config.root, 'telemetry');
      mkdirSync(telemetryDir, { recursive: true });
      const store = createTelemetryStore(
        new Database(path.join(telemetryDir, 'runs.db')),
      );
      let loggedError = false;

      server.middlewares.use('/__telemetry', async (req, res) => {
        if (req.method !== 'POST') {
          send(res, 404);
          return;
        }
        try {
          const input: unknown = JSON.parse(await readBody(req));
          store.writeSession(
            input as TelemetrySession | TelemetryEnvelope<TelemetrySession>,
          );
          send(res, 204);
        } catch (error) {
          if (!loggedError) {
            loggedError = true;
            server.config.logger.error(
              `[telemetry] ${error instanceof Error ? error.stack : String(error)}`,
            );
          }
          send(res, 500);
        }
      });
    },
  };
}

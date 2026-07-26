import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import type { Plugin } from 'vite';
import type {
  ActorQuarterFinanceStats,
  EndingEvaluation,
  MarketShareEntry,
  RivalStrategy,
} from '../src/engine/types.js';

interface Statement {
  run(...params: unknown[]): void;
}

interface DatabaseConnection {
  exec(sql: string): void;
  prepare(sql: string): Statement;
  transaction<T extends unknown[]>(fn: (...args: T) => void): (...args: T) => void;
}

interface DatabaseConstructor {
  new (filename: string): DatabaseConnection;
}

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3') as DatabaseConstructor;

interface TelemetryDay {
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

interface TelemetryActorDay {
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
}

interface TelemetryAction {
  day: number;
  seq: number;
  actorId: string;
  origin: 'human' | 'ai';
  action: unknown;
  status: 'accepted' | 'rejected';
  reason?: string;
  warnings: string[];
}

interface TelemetryEvent {
  day: number;
  kind: string;
  message: string;
}

interface TelemetrySession {
  runId: string;
  startedAt: string;
  seed: number;
  eventMode?: 'off' | 'experimental';
  guidanceFocusHistory?: Array<{
    day: number;
    focus: 'frontier' | 'efficiency' | 'open' | 'enterprise';
  }>;
  ending?: EndingEvaluation;
  days: TelemetryDay[];
  actions: TelemetryAction[];
  events: TelemetryEvent[];
  reports?: Array<{
    quarter: number;
    actorFinance?: ActorQuarterFinanceStats[];
    [key: string]: unknown;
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
    [key: string]: unknown;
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

export function telemetrySink(): Plugin {
  return {
    name: 'telemetry-sink',
    configureServer(server) {
      const telemetryDir = path.resolve(server.config.root, 'telemetry');
      mkdirSync(telemetryDir, { recursive: true });
      const db = new Database(path.join(telemetryDir, 'runs.db'));
      let loggedError = false;

      db.exec(`
        CREATE TABLE IF NOT EXISTS runs(
          id TEXT PRIMARY KEY,
          started_at TEXT,
          seed INTEGER,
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

      // Existing local playtest databases predate actor-aware deltas. Keep the
      // migration idempotent so a dev-server restart upgrades them in place.
      for (const statement of [
        'ALTER TABLE runs ADD COLUMN terminal_state TEXT',
        'ALTER TABLE runs ADD COLUMN strategy_intent TEXT',
        'ALTER TABLE runs ADD COLUMN event_mode TEXT',
        'ALTER TABLE runs ADD COLUMN guidance_focus_history TEXT',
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
      ]) {
        try {
          db.exec(statement);
        } catch {
          // Duplicate-column errors mean this migration already ran.
        }
      }

      const upsertRun = db.prepare(`
        INSERT INTO runs(
          id, started_at, seed, event_mode, guidance_focus_history,
          last_day, ending, terminal_state, updated_at
        )
        VALUES (
          @id, @started_at, @seed, @event_mode, @guidance_focus_history,
          @last_day, @ending, @terminal_state, @updated_at
        )
        ON CONFLICT(id) DO UPDATE SET
          started_at = excluded.started_at,
          seed = excluded.seed,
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
          trust, trust_delta, sentiment, momentum
        )
        VALUES (
          @run_id, @day, @actor_id, @actor_kind, @lab_name, @strategy_id,
          @cash, @demand_tokens, @served_tokens, @revenue, @cost, @net,
          @degradation, @owned_gpus, @rented_gpus, @reserved_gpus, @free_gpus,
          @gpus_serving, @trust, @trust_delta, @sentiment, @momentum
        )
      `);
      const deleteEventsFromDay = db.prepare(
        'DELETE FROM events WHERE run_id = ? AND day >= ?',
      );
      const insertEvent = db.prepare(`
        INSERT INTO events(run_id, day, kind, message)
        VALUES (@run_id, @day, @kind, @message)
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

      const writeSession = db.transaction((session: TelemetrySession) => {
        const lastDay = Math.max(
          session.terminalState?.day ?? 0,
          session.days.reduce((max, day) => Math.max(max, day.day), 0),
        );
        upsertRun.run({
          id: session.runId,
          started_at: session.startedAt,
          seed: session.seed,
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

      server.middlewares.use('/__telemetry', async (req, res) => {
        if (req.method !== 'POST') {
          send(res, 404);
          return;
        }
        try {
          const session = JSON.parse(await readBody(req)) as TelemetrySession;
          writeSession(session);
          send(res, 204);
        } catch (error) {
          if (!loggedError) {
            loggedError = true;
            server.config.logger.error(`[telemetry] ${error instanceof Error ? error.stack : String(error)}`);
          }
          send(res, 500);
        }
      });
    },
  };
}

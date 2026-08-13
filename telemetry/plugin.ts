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
import type {
  SequencedTelemetryCohortDailyState,
  SequencedTelemetryCorpusSliceState,
  SequencedTelemetryDataPolicyOutcome,
  SequencedTelemetrySyntheticSettlement,
  SequencedTelemetryUserFlow,
} from '../src/telemetry/userData.js';
import type {
  SequencedTelemetryCapitalSnapshot,
  SequencedTelemetryFundingEvent,
  SequencedTelemetryIncumbentFinanceEvent,
  SequencedTelemetryIncumbentFinanceSnapshot,
  SequencedTelemetryResearchEffectApplication,
  SequencedTelemetryResearchProgramDay,
  SequencedTelemetryTalentDomainState,
} from '../src/telemetry/researchTalentFinance.js';

export interface TelemetryStatement {
  run(...params: unknown[]): void;
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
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
  /** Absolute schema-five stream position. Older full sessions omit it. */
  seq?: number;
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
  /** Settled v0.6 cohort state. Absent on schema-3 input. */
  cohortDailyStates?: SequencedTelemetryCohortDailyState[];
  /** Exact v0.6 user movements. Absent on schema-3 input. */
  userFlows?: SequencedTelemetryUserFlow[];
  /** Settled v0.6 data-policy outcomes. Absent on schema-3 input. */
  dataPolicyOutcomes?: SequencedTelemetryDataPolicyOutcome[];
  /** Provenance-aware v0.6 corpus state. Absent on schema-3 input. */
  corpusSliceStates?: SequencedTelemetryCorpusSliceState[];
  /** Settled v0.6 synthetic-data programs. Absent on schema-3 input. */
  syntheticSettlements?: SequencedTelemetrySyntheticSettlement[];
  /** Settled v0.7 funded-research programs. Absent on schemas 0-4. */
  researchProgramDays?: SequencedTelemetryResearchProgramDay[];
  /** One-time v0.7 typed research effects. Absent on schemas 0-4. */
  researchEffectApplications?: SequencedTelemetryResearchEffectApplication[];
  /** Settled v0.7 aggregate-talent state. Absent on schemas 0-4. */
  talentDomainStates?: SequencedTelemetryTalentDomainState[];
  /** Settled v0.7 startup-funding lifecycle events. Absent on schemas 0-4. */
  fundingEvents?: SequencedTelemetryFundingEvent[];
  /** Sparse v0.7 cap-table snapshots. Absent on schemas 0-4. */
  capitalSnapshots?: SequencedTelemetryCapitalSnapshot[];
  /** Public-incumbent authority transitions. Absent on schemas 0-4. */
  incumbentFinanceEvents?: SequencedTelemetryIncumbentFinanceEvent[];
  /** Sparse public-incumbent authority snapshots. Absent on schemas 0-4. */
  incumbentFinanceSnapshots?: SequencedTelemetryIncumbentFinanceSnapshot[];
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

function sendJson(res: ServerResponse, statusCode: number, value: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(value));
}

type SqliteRow = Record<string, unknown>;

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string') return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function parsedRecords<T>(statement: TelemetryStatement, runId: string): T[] {
  return (statement.all(runId) as SqliteRow[]).flatMap((row) =>
    typeof row.record === 'string' ? [JSON.parse(row.record) as T] : [],
  );
}

function parsedCorpusSliceRecords(
  statement: TelemetryStatement,
  runId: string,
): SequencedTelemetryCorpusSliceState[] {
  return (statement.all(runId) as SqliteRow[]).flatMap((row) => {
    if (typeof row.record !== 'string') return [];
    const record = JSON.parse(row.record) as Partial<
      SequencedTelemetryCorpusSliceState
    >;
    return [
      {
        ...record,
        selected:
          typeof record.selected === 'boolean'
            ? record.selected
            : Number(row.selected) !== 0,
      } as SequencedTelemetryCorpusSliceState,
    ];
  });
}

export interface TelemetryStore {
  /** Ingest one session delta. Idempotent for replayed days and quarters. */
  writeSession(
    input: TelemetrySession | TelemetryEnvelope<TelemetrySession>,
  ): void;
  /** Reconstruct one complete rich session from its SQLite rows. */
  readSession(runId: string): TelemetryEnvelope<TelemetrySession> | undefined;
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
      last_day, ending, ending_record, terminal_state, updated_at
    )
    VALUES (
      @id, @started_at, @seed, @telemetry_schema_version, @game_version,
      @ruleset_id, @difficulty_id,
      @event_mode, @guidance_focus_history,
      @last_day, @ending, @ending_record, @terminal_state, @updated_at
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
      ending_record = COALESCE(excluded.ending_record, runs.ending_record),
      terminal_state = COALESCE(excluded.terminal_state, runs.terminal_state),
      updated_at = excluded.updated_at
  `);
  const selectRunIdentity = db.prepare(`
    SELECT started_at, seed, telemetry_schema_version, game_version,
           ruleset_id, difficulty_id
    FROM runs
    WHERE id = ?
  `);
  const upsertDay = db.prepare(`
    INSERT OR REPLACE INTO days(
      run_id, day, cash, revenue, cost, net, degradation, gpus_serving,
      free_gpus, reserved_gpus, rented_gpus, hype, trust, market_share, tam,
      market_shares, record
    )
    VALUES (
      @run_id, @day, @cash, @revenue, @cost, @net, @degradation, @gpus_serving,
      @free_gpus, @reserved_gpus, @rented_gpus, @hype, @trust, @market_share, @tam,
      @market_shares, @record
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
  const deleteAllEvents = db.prepare(
    'DELETE FROM events WHERE run_id = ?',
  );
  const insertEvent = db.prepare(`
    INSERT OR REPLACE INTO events(run_id, seq, day, kind, message)
    VALUES (@run_id, @seq, @day, @kind, @message)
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
  const upsertCohortDailyState = db.prepare(`
    INSERT OR REPLACE INTO cohort_daily_states(
      run_id, seq, day, actor_id, actor_kind, cohort_id, segment_id,
      model_id, subscription_plan_id, users_before, users_after,
      active_today, active_7d, active_30d, requested_tokens, served_tokens,
      relationship_before, relationship_after, retention_reasons,
      loyalty_contributions, record
    )
    VALUES (
      @run_id, @seq, @day, @actor_id, @actor_kind, @cohort_id, @segment_id,
      @model_id, @subscription_plan_id, @users_before, @users_after,
      @active_today, @active_7d, @active_30d, @requested_tokens, @served_tokens,
      @relationship_before, @relationship_after, @retention_reasons,
      @loyalty_contributions, @record
    )
  `);
  const upsertUserFlow = db.prepare(`
    INSERT OR REPLACE INTO user_flows(
      run_id, seq, day, cohort_id, segment_id, actor_id, model_id,
      subscription_plan_id, users_before, acquired_users, switched_in_users,
      switched_out_users, churned_users, users_after, record
    )
    VALUES (
      @run_id, @seq, @day, @cohort_id, @segment_id, @actor_id, @model_id,
      @subscription_plan_id, @users_before, @acquired_users, @switched_in_users,
      @switched_out_users, @churned_users, @users_after, @record
    )
  `);
  const upsertDataPolicyOutcome = db.prepare(`
    INSERT OR REPLACE INTO data_policy_outcomes(
      run_id, seq, day, actor_id, actor_kind, cohort_id, segment_id, model_id,
      subscription_plan_id, policy_id, retention, served_tokens,
      eligible_tokens, retained_tokens, corpus_tokens_b, consent_rate,
      consent_quality, requested_trust_delta, applied_trust_delta,
      requested_satisfaction_delta, applied_satisfaction_delta, record
    )
    VALUES (
      @run_id, @seq, @day, @actor_id, @actor_kind, @cohort_id, @segment_id,
      @model_id, @subscription_plan_id, @policy_id, @retention, @served_tokens,
      @eligible_tokens, @retained_tokens, @corpus_tokens_b, @consent_rate,
      @consent_quality, @requested_trust_delta, @applied_trust_delta,
      @requested_satisfaction_delta, @applied_satisfaction_delta, @record
    )
  `);
  const upsertCorpusSliceState = db.prepare(`
    INSERT OR REPLACE INTO corpus_slice_states(
      run_id, seq, day, actor_id, actor_kind, source_id, provenance, domain,
      selected, tokens_b, tokens_added_b, quality, freshness, consent_quality,
      total_tokens_b, usable_tokens_b, usable_quality, collapse_risk, reasons,
      record
    )
    VALUES (
      @run_id, @seq, @day, @actor_id, @actor_kind, @source_id, @provenance,
      @domain, @selected, @tokens_b, @tokens_added_b, @quality, @freshness,
      @consent_quality, @total_tokens_b, @usable_tokens_b, @usable_quality,
      @collapse_risk, @reasons, @record
    )
  `);
  const upsertSyntheticSettlement = db.prepare(`
    INSERT OR REPLACE INTO synthetic_settlements(
      run_id, seq, day, actor_id, actor_kind, program_id, generator_model_id,
      requested_compute, compute_consumed, cash_requested, cash_consumed,
      base_output_tokens_b, output_tokens_b, output_quality,
      curation_program_id, curation_strength, reasons, record
    )
    VALUES (
      @run_id, @seq, @day, @actor_id, @actor_kind, @program_id,
      @generator_model_id, @requested_compute, @compute_consumed,
      @cash_requested, @cash_consumed, @base_output_tokens_b,
      @output_tokens_b, @output_quality, @curation_program_id,
      @curation_strength, @reasons, @record
    )
  `);
  const upsertResearchProgramDay = db.prepare(`
    INSERT OR REPLACE INTO research_program_days(
      run_id, seq, day, actor_id, actor_kind, program_id, definition_id,
      definition_version, status, configured_cash_per_day,
      configured_compute_per_day, requested_talent_capacity,
      cash_requested, cash_available, cash_consumed, cash_minimum, cash_useful,
      cash_ratio, cash_idle, cash_overcommitted,
      compute_requested, compute_available, compute_consumed, compute_minimum,
      compute_useful, compute_ratio, compute_idle, compute_overcommitted,
      talent_requested, talent_available, talent_consumed, talent_minimum,
      talent_useful, talent_ratio, talent_idle, talent_overcommitted,
      throughput_ratio, talent_quality_factor, daily_work, limiting,
      progress_before, progress_after, progress_trace, completed_this_day,
      record
    )
    VALUES (
      @run_id, @seq, @day, @actor_id, @actor_kind, @program_id, @definition_id,
      @definition_version, @status, @configured_cash_per_day,
      @configured_compute_per_day, @requested_talent_capacity,
      @cash_requested, @cash_available, @cash_consumed, @cash_minimum,
      @cash_useful, @cash_ratio, @cash_idle, @cash_overcommitted,
      @compute_requested, @compute_available, @compute_consumed,
      @compute_minimum, @compute_useful, @compute_ratio, @compute_idle,
      @compute_overcommitted, @talent_requested, @talent_available,
      @talent_consumed, @talent_minimum, @talent_useful, @talent_ratio,
      @talent_idle, @talent_overcommitted, @throughput_ratio,
      @talent_quality_factor, @daily_work, @limiting, @progress_before,
      @progress_after, @progress_trace, @completed_this_day, @record
    )
  `);
  const upsertResearchEffectApplication = db.prepare(`
    INSERT OR REPLACE INTO research_effect_applications(
      run_id, seq, day, actor_id, actor_kind, program_id, completed_day,
      effect_id, effect_operation, effect_value, metric_before, metric_after,
      metric_contributions, record
    )
    VALUES (
      @run_id, @seq, @day, @actor_id, @actor_kind, @program_id, @completed_day,
      @effect_id, @effect_operation, @effect_value, @metric_before,
      @metric_after, @metric_contributions, @record
    )
  `);
  const upsertTalentDomainState = db.prepare(`
    INSERT OR REPLACE INTO talent_domain_states(
      run_id, seq, day, actor_id, actor_kind, domain, headcount, quality,
      capacity_per_head, salary_per_head_per_day, salary_cost,
      available_capacity, requested_capacity, assigned_capacity, idle_capacity,
      overcommitted_capacity, pending_hires, record
    )
    VALUES (
      @run_id, @seq, @day, @actor_id, @actor_kind, @domain, @headcount,
      @quality, @capacity_per_head, @salary_per_head_per_day, @salary_cost,
      @available_capacity, @requested_capacity, @assigned_capacity,
      @idle_capacity, @overcommitted_capacity, @pending_hires, @record
    )
  `);
  const upsertFundingEvent = db.prepare(`
    INSERT OR REPLACE INTO funding_events(
      run_id, seq, day, actor_id, actor_kind, kind, round_id, offer_id,
      investor_id, tranche_id, cash_proceeds, issued_shares,
      cash_before, cash_after, cash_contributions,
      milestone_metric_id, milestone_comparator, milestone_threshold,
      milestone_actual, milestone_deadline_day, record
    )
    VALUES (
      @run_id, @seq, @day, @actor_id, @actor_kind, @kind, @round_id,
      @offer_id, @investor_id, @tranche_id, @cash_proceeds, @issued_shares,
      @cash_before, @cash_after, @cash_contributions,
      @milestone_metric_id, @milestone_comparator, @milestone_threshold,
      @milestone_actual, @milestone_deadline_day, @record
    )
  `);
  const upsertCapitalSnapshot = db.prepare(`
    INSERT OR REPLACE INTO capital_snapshots(
      run_id, seq, day, actor_id, actor_kind, stage, active_round_id,
      cash, valuation, ownership_fraction, total_as_converted_shares,
      cap_table, ownership, governance, rounds, accepted_agreements, record
    )
    VALUES (
      @run_id, @seq, @day, @actor_id, @actor_kind, @stage, @active_round_id,
      @cash, @valuation, @ownership_fraction, @total_as_converted_shares,
      @cap_table, @ownership, @governance, @rounds, @accepted_agreements,
      @record
    )
  `);
  const upsertIncumbentFinanceEvent = db.prepare(`
    INSERT OR REPLACE INTO incumbent_finance_events(
      run_id, seq, day, actor_id, actor_kind, kind, amount,
      request_id, program_id, reason, metric,
      trace_before, trace_after, trace_contributions, record
    )
    VALUES (
      @run_id, @seq, @day, @actor_id, @actor_kind, @kind, @amount,
      @request_id, @program_id, @reason, @metric,
      @trace_before, @trace_after, @trace_contributions, @record
    )
  `);
  const upsertIncumbentFinanceSnapshot = db.prepare(`
    INSERT OR REPLACE INTO incumbent_finance_snapshots(
      run_id, seq, day, actor_id, actor_kind, stage, cash, valuation,
      approval_decision_delay_days, approved_amount, committed_amount,
      available_amount, approved_day, pending_request_id,
      pending_request_amount, pending_decision_day, obligations_per_day,
      commitment_count, capital_budget, pending_request, obligations,
      commitments, next_budget_request_sequence, last_settled_day, record
    )
    VALUES (
      @run_id, @seq, @day, @actor_id, @actor_kind, @stage, @cash, @valuation,
      @approval_decision_delay_days, @approved_amount, @committed_amount,
      @available_amount, @approved_day, @pending_request_id,
      @pending_request_amount, @pending_decision_day, @obligations_per_day,
      @commitment_count, @capital_budget, @pending_request, @obligations,
      @commitments, @next_budget_request_sequence, @last_settled_day, @record
    )
  `);
  const upsertReport = db.prepare(`
    INSERT OR REPLACE INTO quarter_reports(run_id, quarter, report)
    VALUES (@run_id, @quarter, @report)
  `);
  const upsertActorQuarterFinance = db.prepare(`
    INSERT OR REPLACE INTO actor_quarter_finance(
      run_id, quarter, actor_id, actor_kind, lab_name, strategy_id,
      closed_day, revenue, opex, research, talent, rent, data_licenses,
      recurring_costs_total, realized_net, net_burn, runway_quarters,
      valuation, cash, offer_amount, offer_equity_fraction, offer_valuation,
      offer_down_round, ownership_fraction, last_round_valuation
    )
    VALUES (
      @run_id, @quarter, @actor_id, @actor_kind, @lab_name, @strategy_id,
      @closed_day, @revenue, @opex, @research, @talent, @rent, @data_licenses,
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
  const selectRun = db.prepare(`
    SELECT id, started_at, seed, telemetry_schema_version, game_version,
      ruleset_id, difficulty_id, event_mode, guidance_focus_history,
      ending_record, terminal_state
    FROM runs
    WHERE id = ?
  `);
  const selectDays = db.prepare(
    'SELECT * FROM days WHERE run_id = ? ORDER BY day',
  );
  const selectActorDays = db.prepare(
    'SELECT * FROM actor_days WHERE run_id = ? ORDER BY day, actor_id',
  );
  const selectActions = db.prepare(
    'SELECT * FROM actions WHERE run_id = ? ORDER BY seq, day',
  );
  const selectEvents = db.prepare(
    'SELECT day, kind, message FROM events WHERE run_id = ? ' +
      'ORDER BY COALESCE(seq, rowid), rowid',
  );
  const selectModelLabEvents = db.prepare(
    'SELECT record FROM model_lab_events WHERE run_id = ? ORDER BY seq',
  );
  const selectModelPerceptionUpdates = db.prepare(
    'SELECT record FROM model_perception_updates WHERE run_id = ? ORDER BY seq',
  );
  const selectCohortDailyStates = db.prepare(
    'SELECT record FROM cohort_daily_states WHERE run_id = ? ORDER BY seq',
  );
  const selectUserFlows = db.prepare(
    'SELECT record FROM user_flows WHERE run_id = ? ORDER BY seq',
  );
  const selectDataPolicyOutcomes = db.prepare(
    'SELECT record FROM data_policy_outcomes WHERE run_id = ? ORDER BY seq',
  );
  const selectCorpusSliceStates = db.prepare(
    'SELECT selected, record FROM corpus_slice_states WHERE run_id = ? ORDER BY seq',
  );
  const selectSyntheticSettlements = db.prepare(
    'SELECT record FROM synthetic_settlements WHERE run_id = ? ORDER BY seq',
  );
  const selectResearchProgramDays = db.prepare(
    'SELECT record FROM research_program_days WHERE run_id = ? ORDER BY seq',
  );
  const selectResearchEffectApplications = db.prepare(
    'SELECT record FROM research_effect_applications WHERE run_id = ? ORDER BY seq',
  );
  const selectTalentDomainStates = db.prepare(
    'SELECT record FROM talent_domain_states WHERE run_id = ? ORDER BY seq',
  );
  const selectFundingEvents = db.prepare(
    'SELECT record FROM funding_events WHERE run_id = ? ORDER BY seq',
  );
  const selectCapitalSnapshots = db.prepare(
    'SELECT record FROM capital_snapshots WHERE run_id = ? ORDER BY seq',
  );
  const selectIncumbentFinanceEvents = db.prepare(
    'SELECT record FROM incumbent_finance_events WHERE run_id = ? ORDER BY seq',
  );
  const selectIncumbentFinanceSnapshots = db.prepare(
    'SELECT record FROM incumbent_finance_snapshots WHERE run_id = ? ORDER BY seq',
  );
  const selectReports = db.prepare(
    'SELECT report FROM quarter_reports WHERE run_id = ? ORDER BY quarter',
  );
  const selectRivalDecisions = db.prepare(
    'SELECT * FROM rival_decisions WHERE run_id = ? ORDER BY day, actor_id',
  );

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
      (session.cohortDailyStates ?? []).reduce(
        (max, cohort) => Math.max(max, cohort.day),
        0,
      ),
      (session.userFlows ?? []).reduce(
        (max, flow) => Math.max(max, flow.day),
        0,
      ),
      (session.dataPolicyOutcomes ?? []).reduce(
        (max, outcome) => Math.max(max, outcome.day),
        0,
      ),
      (session.corpusSliceStates ?? []).reduce(
        (max, corpus) => Math.max(max, corpus.day),
        0,
      ),
      (session.syntheticSettlements ?? []).reduce(
        (max, settlement) => Math.max(max, settlement.day),
        0,
      ),
      (session.researchProgramDays ?? []).reduce(
        (max, program) => Math.max(max, program.day),
        0,
      ),
      (session.researchEffectApplications ?? []).reduce(
        (max, effect) => Math.max(max, effect.day),
        0,
      ),
      (session.talentDomainStates ?? []).reduce(
        (max, talent) => Math.max(max, talent.day),
        0,
      ),
      (session.fundingEvents ?? []).reduce(
        (max, event) => Math.max(max, event.day),
        0,
      ),
      (session.capitalSnapshots ?? []).reduce(
        (max, snapshot) => Math.max(max, snapshot.day),
        0,
      ),
      (session.incumbentFinanceEvents ?? []).reduce(
        (max, event) => Math.max(max, event.day),
        0,
      ),
      (session.incumbentFinanceSnapshots ?? []).reduce(
        (max, snapshot) => Math.max(max, snapshot.day),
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
      ending_record: session.ending ? JSON.stringify(session.ending) : null,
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
        record: JSON.stringify(day),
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
    for (const cohort of session.cohortDailyStates ?? []) {
      upsertCohortDailyState.run({
        run_id: session.runId,
        seq: cohort.seq,
        day: cohort.day,
        actor_id: cohort.actorId,
        actor_kind: cohort.actorKind,
        cohort_id: cohort.cohortId,
        segment_id: cohort.segmentId,
        model_id: cohort.modelId,
        subscription_plan_id: cohort.subscriptionPlanId,
        users_before: cohort.usersBefore,
        users_after: cohort.usersAfter,
        active_today: cohort.activeToday,
        active_7d: cohort.active7d,
        active_30d: cohort.active30d,
        requested_tokens: cohort.requestedTokens,
        served_tokens: cohort.servedTokens,
        relationship_before: JSON.stringify(cohort.relationshipBefore),
        relationship_after: JSON.stringify(cohort.relationshipAfter),
        retention_reasons: JSON.stringify(cohort.retentionReasons),
        loyalty_contributions: JSON.stringify(cohort.loyaltyContributions),
        record: JSON.stringify(cohort),
      });
    }
    for (const flow of session.userFlows ?? []) {
      upsertUserFlow.run({
        run_id: session.runId,
        seq: flow.seq,
        day: flow.day,
        cohort_id: flow.cohortId,
        segment_id: flow.segmentId,
        actor_id: flow.actorId,
        model_id: flow.modelId,
        subscription_plan_id: flow.subscriptionPlanId,
        users_before: flow.usersBefore,
        acquired_users: flow.acquiredUsers,
        switched_in_users: flow.switchedInUsers,
        switched_out_users: flow.switchedOutUsers,
        churned_users: flow.churnedUsers,
        users_after: flow.usersAfter,
        record: JSON.stringify(flow),
      });
    }
    for (const outcome of session.dataPolicyOutcomes ?? []) {
      upsertDataPolicyOutcome.run({
        run_id: session.runId,
        seq: outcome.seq,
        day: outcome.day,
        actor_id: outcome.actorId,
        actor_kind: outcome.actorKind,
        cohort_id: outcome.cohortId,
        segment_id: outcome.segmentId,
        model_id: outcome.modelId,
        subscription_plan_id: outcome.subscriptionPlanId,
        policy_id: outcome.policyId,
        retention: outcome.retention,
        served_tokens: outcome.servedTokens,
        eligible_tokens: outcome.eligibleTokens,
        retained_tokens: outcome.retainedTokens,
        corpus_tokens_b: outcome.corpusTokensB,
        consent_rate: outcome.consentRate,
        consent_quality: outcome.consentQuality,
        requested_trust_delta: outcome.requestedTrustDelta,
        applied_trust_delta: outcome.appliedTrustDelta,
        requested_satisfaction_delta: outcome.requestedSatisfactionDelta,
        applied_satisfaction_delta: outcome.appliedSatisfactionDelta,
        record: JSON.stringify(outcome),
      });
    }
    for (const corpus of session.corpusSliceStates ?? []) {
      upsertCorpusSliceState.run({
        run_id: session.runId,
        seq: corpus.seq,
        day: corpus.day,
        actor_id: corpus.actorId,
        actor_kind: corpus.actorKind,
        source_id: corpus.sourceId,
        provenance: corpus.provenance,
        domain: corpus.domain,
        selected: corpus.selected ? 1 : 0,
        tokens_b: corpus.tokensB,
        tokens_added_b: corpus.tokensAddedB,
        quality: corpus.quality,
        freshness: corpus.freshness,
        consent_quality: corpus.consentQuality,
        total_tokens_b: corpus.totalTokensB,
        usable_tokens_b: corpus.usableTokensB,
        usable_quality: corpus.usableQuality,
        collapse_risk: corpus.collapseRisk,
        reasons: JSON.stringify(corpus.reasons),
        record: JSON.stringify(corpus),
      });
    }
    for (const settlement of session.syntheticSettlements ?? []) {
      upsertSyntheticSettlement.run({
        run_id: session.runId,
        seq: settlement.seq,
        day: settlement.day,
        actor_id: settlement.actorId,
        actor_kind: settlement.actorKind,
        program_id: settlement.programId,
        generator_model_id: settlement.generatorModelId,
        requested_compute: settlement.requestedCompute,
        compute_consumed: settlement.computeConsumed,
        cash_requested: settlement.cashRequested,
        cash_consumed: settlement.cashConsumed,
        base_output_tokens_b: settlement.baseOutputTokensB,
        output_tokens_b: settlement.outputTokensB,
        output_quality: settlement.outputQuality,
        curation_program_id: settlement.curationProgramId ?? null,
        curation_strength: settlement.curationStrength,
        reasons: JSON.stringify(settlement.reasons),
        record: JSON.stringify(settlement),
      });
    }
    for (const program of session.researchProgramDays ?? []) {
      const { settlement } = program;
      upsertResearchProgramDay.run({
        run_id: session.runId,
        seq: program.seq,
        day: program.day,
        actor_id: program.actorId,
        actor_kind: program.actorKind,
        program_id: program.programId,
        definition_id: program.definitionId,
        definition_version: program.definitionVersion,
        status: settlement.status,
        configured_cash_per_day: program.configuredCashPerDay,
        configured_compute_per_day: program.configuredComputePerDay,
        requested_talent_capacity: program.requestedTalentCapacity,
        cash_requested: settlement.cash.requested,
        cash_available: settlement.cash.available,
        cash_consumed: settlement.cash.consumed,
        cash_minimum: settlement.cash.minimum,
        cash_useful: settlement.cash.useful,
        cash_ratio: settlement.cash.ratio,
        cash_idle: settlement.cash.idle,
        cash_overcommitted: settlement.cash.overcommitted,
        compute_requested: settlement.compute.requested,
        compute_available: settlement.compute.available,
        compute_consumed: settlement.compute.consumed,
        compute_minimum: settlement.compute.minimum,
        compute_useful: settlement.compute.useful,
        compute_ratio: settlement.compute.ratio,
        compute_idle: settlement.compute.idle,
        compute_overcommitted: settlement.compute.overcommitted,
        talent_requested: settlement.talent.requested,
        talent_available: settlement.talent.available,
        talent_consumed: settlement.talent.consumed,
        talent_minimum: settlement.talent.minimum,
        talent_useful: settlement.talent.useful,
        talent_ratio: settlement.talent.ratio,
        talent_idle: settlement.talent.idle,
        talent_overcommitted: settlement.talent.overcommitted,
        throughput_ratio: settlement.throughputRatio,
        talent_quality_factor: settlement.talentQualityFactor,
        daily_work: settlement.dailyWork,
        limiting: JSON.stringify(settlement.limiting),
        progress_before: settlement.progressTrace.before,
        progress_after: settlement.progressTrace.after,
        progress_trace: JSON.stringify(settlement.progressTrace),
        completed_this_day: Number(settlement.completedThisDay),
        record: JSON.stringify(program),
      });
    }
    for (const application of session.researchEffectApplications ?? []) {
      upsertResearchEffectApplication.run({
        run_id: session.runId,
        seq: application.seq,
        day: application.day,
        actor_id: application.actorId,
        actor_kind: application.actorKind,
        program_id: application.programId,
        completed_day: application.completedDay,
        effect_id: application.effect.id,
        effect_operation: application.effect.operation,
        effect_value: Number(application.effect.value),
        metric_before: application.metricTrace?.before ?? null,
        metric_after: application.metricTrace?.after ?? null,
        metric_contributions: application.metricTrace
          ? JSON.stringify(application.metricTrace.contributions)
          : null,
        record: JSON.stringify(application),
      });
    }
    for (const talent of session.talentDomainStates ?? []) {
      upsertTalentDomainState.run({
        run_id: session.runId,
        seq: talent.seq,
        day: talent.day,
        actor_id: talent.actorId,
        actor_kind: talent.actorKind,
        domain: talent.domain,
        headcount: talent.headcount,
        quality: talent.quality,
        capacity_per_head: talent.capacityPerHead,
        salary_per_head_per_day: talent.salaryPerHeadPerDay,
        salary_cost: talent.salaryCost,
        available_capacity: talent.allocation.availableCapacity,
        requested_capacity: talent.allocation.requestedCapacity,
        assigned_capacity: talent.allocation.assignedCapacity,
        idle_capacity: talent.allocation.idleCapacity,
        overcommitted_capacity: talent.allocation.overcommittedCapacity,
        pending_hires: JSON.stringify(talent.pendingHires),
        record: JSON.stringify(talent),
      });
    }
    for (const event of session.fundingEvents ?? []) {
      upsertFundingEvent.run({
        run_id: session.runId,
        seq: event.seq,
        day: event.day,
        actor_id: event.actorId,
        actor_kind: event.actorKind,
        kind: event.kind,
        round_id: event.roundId,
        offer_id: event.offerId ?? null,
        investor_id: event.investorId ?? null,
        tranche_id: event.trancheId ?? null,
        cash_proceeds: event.cashProceeds,
        issued_shares: event.issuedShares,
        cash_before: event.cashTrace?.before ?? null,
        cash_after: event.cashTrace?.after ?? null,
        cash_contributions: event.cashTrace
          ? JSON.stringify(event.cashTrace.contributions)
          : null,
        milestone_metric_id: event.milestone?.metricId ?? null,
        milestone_comparator: event.milestone?.comparator ?? null,
        milestone_threshold: event.milestone?.threshold ?? null,
        milestone_actual: event.milestone?.actual ?? null,
        milestone_deadline_day: event.milestone?.deadlineDay ?? null,
        record: JSON.stringify(event),
      });
    }
    for (const snapshot of session.capitalSnapshots ?? []) {
      upsertCapitalSnapshot.run({
        run_id: session.runId,
        seq: snapshot.seq,
        day: snapshot.day,
        actor_id: snapshot.actorId,
        actor_kind: snapshot.actorKind,
        stage: snapshot.stage,
        active_round_id: snapshot.activeRoundId ?? null,
        cash: snapshot.cash,
        valuation: snapshot.valuation,
        ownership_fraction: snapshot.ownershipFraction,
        total_as_converted_shares: snapshot.totalAsConvertedShares,
        cap_table: JSON.stringify(snapshot.capTable),
        ownership: JSON.stringify(snapshot.ownership),
        governance: JSON.stringify(snapshot.governance),
        rounds: JSON.stringify(snapshot.rounds),
        accepted_agreements: JSON.stringify(snapshot.acceptedAgreements),
        record: JSON.stringify(snapshot),
      });
    }
    for (const event of session.incumbentFinanceEvents ?? []) {
      const trace =
        event.operatingCashTrace ??
        event.capitalBudgetTrace ??
        event.committedCapitalTrace;
      upsertIncumbentFinanceEvent.run({
        run_id: session.runId,
        seq: event.seq,
        day: event.day,
        actor_id: event.actorId,
        actor_kind: event.actorKind,
        kind: event.kind,
        amount: event.amount,
        request_id: event.request?.id ?? event.requestId ?? null,
        program_id: event.programId ?? null,
        reason: event.reason ?? null,
        metric: trace?.metric ?? null,
        trace_before: trace?.before ?? null,
        trace_after: trace?.after ?? null,
        trace_contributions: trace
          ? JSON.stringify(trace.contributions)
          : null,
        record: JSON.stringify(event),
      });
    }
    for (const snapshot of session.incumbentFinanceSnapshots ?? []) {
      upsertIncumbentFinanceSnapshot.run({
        run_id: session.runId,
        seq: snapshot.seq,
        day: snapshot.day,
        actor_id: snapshot.actorId,
        actor_kind: snapshot.actorKind,
        stage: snapshot.stage,
        cash: snapshot.cash,
        valuation: snapshot.valuation,
        approval_decision_delay_days: snapshot.approvalDecisionDelayDays,
        approved_amount: snapshot.capitalBudget.approvedAmount,
        committed_amount: snapshot.capitalBudget.committedAmount,
        available_amount: snapshot.availableCapitalBudget,
        approved_day: snapshot.capitalBudget.approvedDay,
        pending_request_id: snapshot.pendingBudgetRequest?.id ?? null,
        pending_request_amount: snapshot.pendingBudgetRequest?.amount ?? null,
        pending_decision_day:
          snapshot.pendingBudgetRequest?.decisionDay ?? null,
        obligations_per_day: snapshot.obligationsPerDay,
        commitment_count: snapshot.commitments.length,
        capital_budget: JSON.stringify(snapshot.capitalBudget),
        pending_request: snapshot.pendingBudgetRequest
          ? JSON.stringify(snapshot.pendingBudgetRequest)
          : null,
        obligations: JSON.stringify(snapshot.obligations),
        commitments: JSON.stringify(snapshot.commitments),
        next_budget_request_sequence: snapshot.nextBudgetRequestSequence,
        last_settled_day: snapshot.lastSettledDay,
        record: JSON.stringify(snapshot),
      });
    }
    if (session.events.length > 0) {
      const sequencedCount = session.events.filter(
        ({ seq }) => seq !== undefined,
      ).length;
      if (telemetrySchemaVersion >= 5 && sequencedCount === 0) {
        // A direct current-schema envelope is a complete snapshot, not a tail.
        deleteAllEvents.run(session.runId);
      } else if (
        telemetrySchemaVersion >= 5 &&
        sequencedCount !== session.events.length
      ) {
        throw new Error('Schema-five events must all include absolute sequence ids');
      } else if (telemetrySchemaVersion < 5) {
        const firstEventDay = Math.min(
          ...session.events.map((event) => event.day),
        );
        deleteEventsFromDay.run(session.runId, firstEventDay);
      }
      const sequenceIds = new Set<number>();
      for (const [index, event] of session.events.entries()) {
        const seq =
          telemetrySchemaVersion >= 5 ? event.seq ?? index : null;
        if (
          seq !== null &&
          (!Number.isSafeInteger(seq) || seq < 0 || sequenceIds.has(seq))
        ) {
          throw new Error('Telemetry event sequence must be unique and non-negative');
        }
        if (seq !== null) sequenceIds.add(seq);
        insertEvent.run({
          run_id: session.runId,
          seq,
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
          talent: actor.talent ?? null,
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

  const readSession = (
    runId: string,
  ): TelemetryEnvelope<TelemetrySession> | undefined => {
    const run = selectRun.get(runId) as SqliteRow | undefined;
    if (!run) return undefined;

    const actorRows = selectActorDays.all(runId) as SqliteRow[];
    const actorsByDay = new Map<number, TelemetryActorDay[]>();
    for (const row of actorRows) {
      const day = Number(row.day);
      const actor: TelemetryActorDay = {
        day,
        actorId: String(row.actor_id),
        actorKind: row.actor_kind === 'rival' ? 'rival' : 'player',
        labName: String(row.lab_name),
        ...(typeof row.strategy_id === 'string'
          ? { strategyId: row.strategy_id as RivalStrategy }
          : {}),
        cash: Number(row.cash),
        demandTokens: Number(row.demand_tokens),
        servedTokens: Number(row.served_tokens),
        revenueToday: Number(row.revenue),
        costToday: Number(row.cost),
        netToday: Number(row.net),
        degradation: Number(row.degradation),
        ownedGpus: Number(row.owned_gpus),
        rentedGpus: Number(row.rented_gpus),
        reservedGpus: Number(row.reserved_gpus),
        freeGpus: Number(row.free_gpus),
        gpusServing: Number(row.gpus_serving),
        trust: Number(row.trust),
        trustDelta: Number(row.trust_delta),
        sentiment: Number(row.sentiment),
        momentum: Number(row.momentum),
        models: parseJson<ActorModelDayStats[]>(row.model_margins, []),
      };
      const actors = actorsByDay.get(day) ?? [];
      actors.push(actor);
      actorsByDay.set(day, actors);
    }

    const days = (selectDays.all(runId) as SqliteRow[]).map((row) => {
      if (typeof row.record === 'string') {
        return JSON.parse(row.record) as TelemetryDay;
      }
      const day = Number(row.day);
      return {
        day,
        cash: Number(row.cash),
        revenueToday: Number(row.revenue),
        costToday: Number(row.cost),
        netToday: Number(row.net),
        degradation: Number(row.degradation),
        gpusServing: Number(row.gpus_serving),
        freeGpus: Number(row.free_gpus),
        reservedGpus: Number(row.reserved_gpus),
        rentedGpus: Number(row.rented_gpus),
        hype: Number(row.hype),
        trust: Number(row.trust),
        marketShare: Number(row.market_share),
        tam: Number(row.tam),
        shares: parseJson<MarketShareEntry[]>(row.market_shares, []),
        actorStats: actorsByDay.get(day) ?? [],
      } satisfies TelemetryDay;
    });
    const actions = (selectActions.all(runId) as SqliteRow[]).map((row) => ({
      day: Number(row.day),
      seq: Number(row.seq),
      actorId: String(row.actor_id),
      origin: row.origin === 'ai' ? 'ai' as const : 'human' as const,
      action: parseJson<unknown>(row.action, {}),
      status: row.status === 'rejected' ? 'rejected' as const : 'accepted' as const,
      ...(typeof row.reason === 'string' ? { reason: row.reason } : {}),
      warnings: parseJson<string[]>(row.warnings, []),
    }));
    const events = (selectEvents.all(runId) as SqliteRow[]).map((row) => ({
      day: Number(row.day),
      kind: String(row.kind),
      message: String(row.message),
    }));
    const schemaVersion = Number(run.telemetry_schema_version);
    const payload: TelemetrySession = {
      runId: String(run.id),
      startedAt: String(run.started_at),
      seed: Number(run.seed),
      ...(schemaVersion >= 2
        ? {
            rulesetId: String(run.ruleset_id),
            difficultyId: String(run.difficulty_id) as DifficultyId,
          }
        : {}),
      eventMode: run.event_mode === 'experimental' ? 'experimental' : 'off',
      guidanceFocusHistory: parseJson(run.guidance_focus_history, []),
      days,
      actions,
      events,
      reports: (selectReports.all(runId) as SqliteRow[]).flatMap((row) =>
        typeof row.report === 'string'
          ? [JSON.parse(row.report) as NonNullable<TelemetrySession['reports']>[number]]
          : [],
      ),
      rivalDecisions: (selectRivalDecisions.all(runId) as SqliteRow[]).map(
        (row) => ({
          day: Number(row.day),
          actorId: String(row.actor_id),
          coreStrategy: String(row.core_strategy),
          previousProgram: String(row.previous_program),
          activeProgram: String(row.active_program),
          responseRuleId: String(row.response_rule_id),
          ...(typeof row.evidence_day === 'number'
            ? { evidenceDay: row.evidence_day }
            : {}),
          ...(typeof row.operating_rule_id === 'string'
            ? { operatingRuleId: row.operating_rule_id }
            : {}),
          ...(typeof row.operating_evidence_day === 'number'
            ? { operatingEvidenceDay: row.operating_evidence_day }
            : {}),
          ...(typeof row.operating_rationale === 'string'
            ? { operatingRationale: row.operating_rationale }
            : {}),
          ...(typeof row.funding_rule_id === 'string'
            ? { fundingRuleId: row.funding_rule_id }
            : {}),
          ...(typeof row.funding_evidence_day === 'number'
            ? { fundingEvidenceDay: row.funding_evidence_day }
            : {}),
          ...(typeof row.funding_evidence_quarter === 'number'
            ? { fundingEvidenceQuarter: row.funding_evidence_quarter }
            : {}),
          ...(typeof row.funding_runway_quarters === 'number'
            ? { fundingRunwayQuarters: row.funding_runway_quarters }
            : {}),
          ...(typeof row.funding_rationale === 'string'
            ? { fundingRationale: row.funding_rationale }
            : {}),
          rationale: String(row.rationale),
        }),
      ),
      ...(schemaVersion >= 3
        ? {
            modelLabEvents: parsedRecords<SequencedTelemetryModelLabEvent>(
              selectModelLabEvents,
              runId,
            ),
            modelPerceptionUpdates:
              parsedRecords<SequencedTelemetryModelPerceptionUpdate>(
                selectModelPerceptionUpdates,
                runId,
              ),
          }
        : {}),
      ...(schemaVersion >= 4
        ? {
            cohortDailyStates:
              parsedRecords<SequencedTelemetryCohortDailyState>(
                selectCohortDailyStates,
                runId,
              ),
            userFlows: parsedRecords<SequencedTelemetryUserFlow>(
              selectUserFlows,
              runId,
            ),
            dataPolicyOutcomes:
              parsedRecords<SequencedTelemetryDataPolicyOutcome>(
                selectDataPolicyOutcomes,
                runId,
              ),
            corpusSliceStates: parsedCorpusSliceRecords(
              selectCorpusSliceStates,
              runId,
            ),
            syntheticSettlements:
              parsedRecords<SequencedTelemetrySyntheticSettlement>(
                selectSyntheticSettlements,
                runId,
              ),
          }
        : {}),
      ...(schemaVersion >= 5
        ? {
            researchProgramDays:
              parsedRecords<SequencedTelemetryResearchProgramDay>(
                selectResearchProgramDays,
                runId,
              ),
            researchEffectApplications:
              parsedRecords<SequencedTelemetryResearchEffectApplication>(
                selectResearchEffectApplications,
                runId,
              ),
            talentDomainStates:
              parsedRecords<SequencedTelemetryTalentDomainState>(
                selectTalentDomainStates,
                runId,
              ),
            fundingEvents: parsedRecords<SequencedTelemetryFundingEvent>(
              selectFundingEvents,
              runId,
            ),
            capitalSnapshots:
              parsedRecords<SequencedTelemetryCapitalSnapshot>(
                selectCapitalSnapshots,
                runId,
              ),
            incumbentFinanceEvents:
              parsedRecords<SequencedTelemetryIncumbentFinanceEvent>(
                selectIncumbentFinanceEvents,
                runId,
              ),
            incumbentFinanceSnapshots:
              parsedRecords<SequencedTelemetryIncumbentFinanceSnapshot>(
                selectIncumbentFinanceSnapshots,
                runId,
              ),
          }
        : {}),
      ...(typeof run.ending_record === 'string'
        ? { ending: JSON.parse(run.ending_record) as EndingEvaluation }
        : {}),
      ...(typeof run.terminal_state === 'string'
        ? {
            terminalState: JSON.parse(
              run.terminal_state,
            ) as NonNullable<TelemetrySession['terminalState']>,
          }
        : {}),
    };

    return {
      schemaVersion,
      gameVersion: String(run.game_version),
      runId: payload.runId,
      ...(schemaVersion >= 2
        ? {
            rulesetId: payload.rulesetId,
            difficultyId: payload.difficultyId,
          }
        : {}),
      payload,
    };
  };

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
            started_at: string;
            seed: number;
            telemetry_schema_version: number;
            game_version: string;
            ruleset_id: string;
            difficulty_id: string;
          }
        | undefined;
      if (
        existing &&
        (existing.started_at !== decoded.payload.startedAt ||
          existing.seed !== decoded.payload.seed)
      ) {
        throw new Error(
          `Telemetry run identity mismatch for ${decoded.runId}: ` +
            `stored start ${existing.started_at} / seed ${existing.seed}, ` +
            `received start ${decoded.payload.startedAt} / seed ${decoded.payload.seed}.`,
        );
      }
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
    readSession,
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
      ending_record TEXT,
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
      record TEXT,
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
      seq INTEGER,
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
    CREATE TABLE IF NOT EXISTS cohort_daily_states(
      run_id TEXT,
      seq INTEGER,
      day INTEGER,
      actor_id TEXT,
      actor_kind TEXT,
      cohort_id TEXT,
      segment_id TEXT,
      model_id TEXT,
      subscription_plan_id TEXT,
      users_before INTEGER,
      users_after INTEGER,
      active_today INTEGER,
      active_7d INTEGER,
      active_30d INTEGER,
      requested_tokens REAL,
      served_tokens REAL,
      relationship_before TEXT NOT NULL,
      relationship_after TEXT NOT NULL,
      retention_reasons TEXT NOT NULL,
      loyalty_contributions TEXT NOT NULL,
      record TEXT NOT NULL,
      PRIMARY KEY(run_id, seq)
    );
    CREATE TABLE IF NOT EXISTS user_flows(
      run_id TEXT,
      seq INTEGER,
      day INTEGER,
      cohort_id TEXT,
      segment_id TEXT,
      actor_id TEXT,
      model_id TEXT,
      subscription_plan_id TEXT,
      users_before INTEGER,
      acquired_users INTEGER,
      switched_in_users INTEGER,
      switched_out_users INTEGER,
      churned_users INTEGER,
      users_after INTEGER,
      record TEXT NOT NULL,
      PRIMARY KEY(run_id, seq)
    );
    CREATE TABLE IF NOT EXISTS data_policy_outcomes(
      run_id TEXT,
      seq INTEGER,
      day INTEGER,
      actor_id TEXT,
      actor_kind TEXT,
      cohort_id TEXT,
      segment_id TEXT,
      model_id TEXT,
      subscription_plan_id TEXT,
      policy_id TEXT,
      retention TEXT,
      served_tokens REAL,
      eligible_tokens REAL,
      retained_tokens REAL,
      corpus_tokens_b REAL,
      consent_rate REAL,
      consent_quality REAL,
      requested_trust_delta REAL,
      applied_trust_delta REAL,
      requested_satisfaction_delta REAL,
      applied_satisfaction_delta REAL,
      record TEXT NOT NULL,
      PRIMARY KEY(run_id, seq)
    );
    CREATE TABLE IF NOT EXISTS corpus_slice_states(
      run_id TEXT,
      seq INTEGER,
      day INTEGER,
      actor_id TEXT,
      actor_kind TEXT,
      source_id TEXT,
      provenance TEXT,
      domain TEXT,
      selected INTEGER NOT NULL DEFAULT 1,
      tokens_b REAL,
      tokens_added_b REAL,
      quality REAL,
      freshness REAL,
      consent_quality REAL,
      total_tokens_b REAL,
      usable_tokens_b REAL,
      usable_quality REAL,
      collapse_risk REAL,
      reasons TEXT NOT NULL,
      record TEXT NOT NULL,
      PRIMARY KEY(run_id, seq)
    );
    CREATE TABLE IF NOT EXISTS synthetic_settlements(
      run_id TEXT,
      seq INTEGER,
      day INTEGER,
      actor_id TEXT,
      actor_kind TEXT,
      program_id TEXT,
      generator_model_id TEXT,
      requested_compute REAL,
      compute_consumed REAL,
      cash_requested REAL,
      cash_consumed REAL,
      base_output_tokens_b REAL,
      output_tokens_b REAL,
      output_quality REAL,
      curation_program_id TEXT,
      curation_strength REAL,
      reasons TEXT NOT NULL,
      record TEXT NOT NULL,
      PRIMARY KEY(run_id, seq)
    );
    CREATE TABLE IF NOT EXISTS research_program_days(
      run_id TEXT,
      seq INTEGER,
      day INTEGER,
      actor_id TEXT,
      actor_kind TEXT,
      program_id TEXT,
      definition_id TEXT,
      definition_version INTEGER,
      status TEXT,
      configured_cash_per_day REAL,
      configured_compute_per_day REAL,
      requested_talent_capacity REAL,
      cash_requested REAL,
      cash_available REAL,
      cash_consumed REAL,
      cash_minimum REAL,
      cash_useful REAL,
      cash_ratio REAL,
      cash_idle REAL,
      cash_overcommitted REAL,
      compute_requested REAL,
      compute_available REAL,
      compute_consumed REAL,
      compute_minimum REAL,
      compute_useful REAL,
      compute_ratio REAL,
      compute_idle REAL,
      compute_overcommitted REAL,
      talent_requested REAL,
      talent_available REAL,
      talent_consumed REAL,
      talent_minimum REAL,
      talent_useful REAL,
      talent_ratio REAL,
      talent_idle REAL,
      talent_overcommitted REAL,
      throughput_ratio REAL,
      talent_quality_factor REAL,
      daily_work REAL,
      limiting TEXT NOT NULL,
      progress_before REAL,
      progress_after REAL,
      progress_trace TEXT NOT NULL,
      completed_this_day INTEGER,
      record TEXT NOT NULL,
      PRIMARY KEY(run_id, seq)
    );
    CREATE TABLE IF NOT EXISTS research_effect_applications(
      run_id TEXT,
      seq INTEGER,
      day INTEGER,
      actor_id TEXT,
      actor_kind TEXT,
      program_id TEXT,
      completed_day INTEGER,
      effect_id TEXT,
      effect_operation TEXT,
      effect_value REAL,
      metric_before REAL,
      metric_after REAL,
      metric_contributions TEXT,
      record TEXT NOT NULL,
      PRIMARY KEY(run_id, seq)
    );
    CREATE TABLE IF NOT EXISTS talent_domain_states(
      run_id TEXT,
      seq INTEGER,
      day INTEGER,
      actor_id TEXT,
      actor_kind TEXT,
      domain TEXT,
      headcount REAL,
      quality REAL,
      capacity_per_head REAL,
      salary_per_head_per_day REAL,
      salary_cost REAL,
      available_capacity REAL,
      requested_capacity REAL,
      assigned_capacity REAL,
      idle_capacity REAL,
      overcommitted_capacity REAL,
      pending_hires TEXT NOT NULL,
      record TEXT NOT NULL,
      PRIMARY KEY(run_id, seq)
    );
    CREATE TABLE IF NOT EXISTS funding_events(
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
      cash_before REAL,
      cash_after REAL,
      cash_contributions TEXT,
      milestone_metric_id TEXT,
      milestone_comparator TEXT,
      milestone_threshold REAL,
      milestone_actual REAL,
      milestone_deadline_day INTEGER,
      record TEXT NOT NULL,
      PRIMARY KEY(run_id, seq)
    );
    CREATE TABLE IF NOT EXISTS capital_snapshots(
      run_id TEXT,
      seq INTEGER,
      day INTEGER,
      actor_id TEXT,
      actor_kind TEXT,
      stage TEXT,
      active_round_id TEXT,
      cash REAL,
      valuation REAL,
      ownership_fraction REAL,
      total_as_converted_shares REAL,
      cap_table TEXT NOT NULL,
      ownership TEXT NOT NULL,
      governance TEXT NOT NULL,
      rounds TEXT NOT NULL,
      accepted_agreements TEXT NOT NULL,
      record TEXT NOT NULL,
      PRIMARY KEY(run_id, seq)
    );
    CREATE TABLE IF NOT EXISTS incumbent_finance_events(
      run_id TEXT,
      seq INTEGER,
      day INTEGER,
      actor_id TEXT,
      actor_kind TEXT,
      kind TEXT,
      amount REAL,
      request_id TEXT,
      program_id TEXT,
      reason TEXT,
      metric TEXT,
      trace_before REAL,
      trace_after REAL,
      trace_contributions TEXT,
      record TEXT NOT NULL,
      PRIMARY KEY(run_id, seq)
    );
    CREATE TABLE IF NOT EXISTS incumbent_finance_snapshots(
      run_id TEXT,
      seq INTEGER,
      day INTEGER,
      actor_id TEXT,
      actor_kind TEXT,
      stage TEXT,
      cash REAL,
      valuation REAL,
      approval_decision_delay_days INTEGER,
      approved_amount REAL,
      committed_amount REAL,
      available_amount REAL,
      approved_day INTEGER,
      pending_request_id TEXT,
      pending_request_amount REAL,
      pending_decision_day INTEGER,
      obligations_per_day REAL,
      commitment_count INTEGER,
      capital_budget TEXT NOT NULL,
      pending_request TEXT,
      obligations TEXT NOT NULL,
      commitments TEXT NOT NULL,
      next_budget_request_sequence INTEGER,
      last_settled_day INTEGER,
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
      talent REAL,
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
    'ALTER TABLE runs ADD COLUMN ending_record TEXT',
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
    'ALTER TABLE events ADD COLUMN seq INTEGER',
    'ALTER TABLE days ADD COLUMN market_shares TEXT',
    'ALTER TABLE days ADD COLUMN record TEXT',
    'ALTER TABLE rival_decisions ADD COLUMN operating_rule_id TEXT',
    'ALTER TABLE rival_decisions ADD COLUMN operating_evidence_day INTEGER',
    'ALTER TABLE rival_decisions ADD COLUMN operating_rationale TEXT',
    'ALTER TABLE rival_decisions ADD COLUMN funding_rule_id TEXT',
    'ALTER TABLE rival_decisions ADD COLUMN funding_evidence_day INTEGER',
    'ALTER TABLE rival_decisions ADD COLUMN funding_evidence_quarter INTEGER',
    'ALTER TABLE rival_decisions ADD COLUMN funding_runway_quarters REAL',
    'ALTER TABLE rival_decisions ADD COLUMN funding_rationale TEXT',
    "ALTER TABLE actor_days ADD COLUMN model_margins TEXT NOT NULL DEFAULT '[]'",
    'ALTER TABLE data_policy_outcomes ADD COLUMN requested_trust_delta REAL',
    'ALTER TABLE data_policy_outcomes ADD COLUMN applied_trust_delta REAL',
    'ALTER TABLE data_policy_outcomes ADD COLUMN requested_satisfaction_delta REAL',
    'ALTER TABLE data_policy_outcomes ADD COLUMN applied_satisfaction_delta REAL',
    'ALTER TABLE corpus_slice_states ADD COLUMN selected INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE actor_quarter_finance ADD COLUMN talent REAL',
    'ALTER TABLE funding_events ADD COLUMN milestone_metric_id TEXT',
    'ALTER TABLE funding_events ADD COLUMN milestone_comparator TEXT',
    'ALTER TABLE funding_events ADD COLUMN milestone_threshold REAL',
    'ALTER TABLE funding_events ADD COLUMN milestone_actual REAL',
    'ALTER TABLE funding_events ADD COLUMN milestone_deadline_day INTEGER',
    'ALTER TABLE funding_events ADD COLUMN cash_before REAL',
    'ALTER TABLE funding_events ADD COLUMN cash_after REAL',
    'ALTER TABLE funding_events ADD COLUMN cash_contributions TEXT',
    'ALTER TABLE capital_snapshots ADD COLUMN cash REAL',
    'ALTER TABLE capital_snapshots ADD COLUMN valuation REAL',
    'ALTER TABLE capital_snapshots ADD COLUMN ownership_fraction REAL',
  ]) {
    try {
      db.exec(statement);
    } catch {
      // Duplicate-column errors mean this migration already ran.
    }
  }
  try {
    db.exec(
      'CREATE UNIQUE INDEX IF NOT EXISTS events_run_seq ' +
        'ON events(run_id, seq) WHERE seq IS NOT NULL',
    );
  } catch {
    // A future incompatible local table should fail when it is written.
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
        try {
          if (req.method === 'GET') {
            const runId = new URL(
              req.url ?? '/',
              'http://localhost',
            ).searchParams.get('runId');
            if (!runId) {
              send(res, 400);
              return;
            }
            const session = store.readSession(runId);
            if (!session) {
              send(res, 404);
              return;
            }
            sendJson(res, 200, session);
            return;
          }
          if (req.method !== 'POST') {
            send(res, 404);
            return;
          }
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

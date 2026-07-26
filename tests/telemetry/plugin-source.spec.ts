import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pluginSource = readFileSync(
  new URL('../../telemetry/plugin.ts', import.meta.url),
  'utf8',
);

describe('telemetry SQLite source contract', () => {
  it('creates and migrates the daily market-shares column', () => {
    expect(pluginSource).toMatch(
      /CREATE TABLE IF NOT EXISTS days\([\s\S]*?market_shares TEXT,[\s\S]*?PRIMARY KEY\(run_id, day\)/,
    );
    expect(pluginSource).toContain(
      "'ALTER TABLE days ADD COLUMN market_shares TEXT'",
    );
  });

  it('upserts every daily share snapshot as JSON', () => {
    expect(pluginSource).toMatch(
      /INSERT OR REPLACE INTO days\([\s\S]*?market_shares[\s\S]*?\)[\s\S]*?@market_shares/,
    );
    expect(pluginSource).toContain(
      'market_shares: JSON.stringify(day.shares ?? [])',
    );
  });

  it('creates a normalized actor-day table for comparable realized operations', () => {
    expect(pluginSource).toMatch(
      /CREATE TABLE IF NOT EXISTS actor_days\([\s\S]*?run_id TEXT,[\s\S]*?day INTEGER,[\s\S]*?actor_id TEXT,[\s\S]*?actor_kind TEXT,[\s\S]*?lab_name TEXT,[\s\S]*?strategy_id TEXT,[\s\S]*?cash REAL,[\s\S]*?demand_tokens REAL,[\s\S]*?served_tokens REAL,[\s\S]*?revenue REAL,[\s\S]*?cost REAL,[\s\S]*?net REAL,[\s\S]*?degradation REAL,[\s\S]*?owned_gpus REAL,[\s\S]*?rented_gpus REAL,[\s\S]*?reserved_gpus REAL,[\s\S]*?free_gpus REAL,[\s\S]*?gpus_serving REAL,[\s\S]*?trust REAL,[\s\S]*?trust_delta REAL,[\s\S]*?sentiment REAL,[\s\S]*?momentum REAL,[\s\S]*?PRIMARY KEY\(run_id, day, actor_id\)/,
    );
  });

  it('upserts every nested actor operating row under its run/day/actor identity', () => {
    expect(pluginSource).toMatch(
      /INSERT OR REPLACE INTO actor_days\([\s\S]*?run_id, day, actor_id, actor_kind, lab_name, strategy_id,[\s\S]*?cash, demand_tokens, served_tokens, revenue, cost, net, degradation,[\s\S]*?owned_gpus, rented_gpus, reserved_gpus, free_gpus, gpus_serving,[\s\S]*?trust, trust_delta, sentiment, momentum[\s\S]*?\)[\s\S]*?VALUES[\s\S]*?@run_id, @day, @actor_id, @actor_kind, @lab_name, @strategy_id/,
    );
    expect(pluginSource).toContain(
      'for (const actor of day.actorStats ?? [])',
    );
    expect(pluginSource).toContain('day: actor.day');
    expect(pluginSource).toContain('actor_id: actor.actorId');
    expect(pluginSource).toContain('demand_tokens: actor.demandTokens');
    expect(pluginSource).toContain('served_tokens: actor.servedTokens');
    expect(pluginSource).toContain('revenue: actor.revenueToday');
    expect(pluginSource).toContain('cost: actor.costToday');
    expect(pluginSource).toContain('net: actor.netToday');
    expect(pluginSource).toContain('gpus_serving: actor.gpusServing');
    expect(pluginSource).toContain('trust_delta: actor.trustDelta');
  });

  it('creates normalized quarter-finance books for every actor', () => {
    expect(pluginSource).toMatch(
      /CREATE TABLE IF NOT EXISTS actor_quarter_finance\([\s\S]*?run_id TEXT,[\s\S]*?quarter INTEGER,[\s\S]*?actor_id TEXT,[\s\S]*?actor_kind TEXT,[\s\S]*?lab_name TEXT,[\s\S]*?strategy_id TEXT,[\s\S]*?closed_day INTEGER,[\s\S]*?revenue REAL,[\s\S]*?opex REAL,[\s\S]*?research REAL,[\s\S]*?rent REAL,[\s\S]*?data_licenses REAL,[\s\S]*?recurring_costs_total REAL,[\s\S]*?realized_net REAL,[\s\S]*?net_burn REAL,[\s\S]*?runway_quarters REAL,[\s\S]*?valuation REAL,[\s\S]*?cash REAL,[\s\S]*?offer_amount REAL,[\s\S]*?offer_equity_fraction REAL,[\s\S]*?offer_valuation REAL,[\s\S]*?offer_down_round INTEGER,[\s\S]*?ownership_fraction REAL,[\s\S]*?last_round_valuation REAL,[\s\S]*?PRIMARY KEY\(run_id, quarter, actor_id\)/,
    );
  });

  it('upserts every nested actor quarter-finance row with nullable offer terms', () => {
    expect(pluginSource).toMatch(
      /INSERT OR REPLACE INTO actor_quarter_finance\([\s\S]*?run_id, quarter, actor_id, actor_kind, lab_name, strategy_id,[\s\S]*?closed_day, revenue, opex, research, rent, data_licenses,[\s\S]*?recurring_costs_total, realized_net, net_burn, runway_quarters,[\s\S]*?valuation, cash, offer_amount, offer_equity_fraction, offer_valuation,[\s\S]*?offer_down_round, ownership_fraction, last_round_valuation[\s\S]*?\)[\s\S]*?VALUES[\s\S]*?@run_id, @quarter, @actor_id, @actor_kind, @lab_name, @strategy_id/,
    );
    expect(pluginSource).toContain(
      'for (const actor of report.actorFinance ?? [])',
    );
    expect(pluginSource).toContain('closed_day: actor.closedDay');
    expect(pluginSource).toContain(
      'recurring_costs_total: actor.recurringCostsTotal',
    );
    expect(pluginSource).toContain('realized_net: actor.realizedNet');
    expect(pluginSource).toContain('net_burn: actor.netBurn');
    expect(pluginSource).toContain(
      'runway_quarters: actor.runwayQuarters',
    );
    expect(pluginSource).toContain(
      'offer_amount: actor.offer?.amount ?? null',
    );
    expect(pluginSource).toMatch(
      /offer_equity_fraction:\s*actor\.offer\?\.equityFraction \?\? null/,
    );
    expect(pluginSource).toMatch(
      /offer_down_round:\s*actor\.offer \? Number\(actor\.offer\.downRound\) : null/,
    );
    expect(pluginSource).toMatch(
      /last_round_valuation:\s*actor\.lastRoundValuation \?\? null/,
    );
  });

  it('creates an idempotent rival-decision table with factual evidence fields', () => {
    expect(pluginSource).toMatch(
      /CREATE TABLE IF NOT EXISTS rival_decisions\([\s\S]*?run_id TEXT,[\s\S]*?day INTEGER,[\s\S]*?actor_id TEXT,[\s\S]*?core_strategy TEXT,[\s\S]*?previous_program TEXT,[\s\S]*?active_program TEXT,[\s\S]*?response_rule_id TEXT,[\s\S]*?evidence_day INTEGER,[\s\S]*?operating_rule_id TEXT,[\s\S]*?operating_evidence_day INTEGER,[\s\S]*?operating_rationale TEXT,[\s\S]*?funding_rule_id TEXT,[\s\S]*?funding_evidence_day INTEGER,[\s\S]*?funding_evidence_quarter INTEGER,[\s\S]*?funding_runway_quarters REAL,[\s\S]*?funding_rationale TEXT,[\s\S]*?rationale TEXT,[\s\S]*?PRIMARY KEY\(run_id, day, actor_id\)/,
    );
    expect(pluginSource).toContain(
      'ALTER TABLE rival_decisions ADD COLUMN operating_rule_id TEXT',
    );
    expect(pluginSource).toContain(
      'ALTER TABLE rival_decisions ADD COLUMN funding_rule_id TEXT',
    );
    expect(pluginSource).toContain(
      'ALTER TABLE rival_decisions ADD COLUMN funding_evidence_day INTEGER',
    );
    expect(pluginSource).toContain(
      'ALTER TABLE rival_decisions ADD COLUMN funding_evidence_quarter INTEGER',
    );
    expect(pluginSource).toContain(
      'ALTER TABLE rival_decisions ADD COLUMN funding_runway_quarters REAL',
    );
    expect(pluginSource).toContain(
      'ALTER TABLE rival_decisions ADD COLUMN funding_rationale TEXT',
    );
  });

  it('upserts each rival decision under its stable run/day/actor identity', () => {
    expect(pluginSource).toMatch(
      /INSERT OR REPLACE INTO rival_decisions\([\s\S]*?run_id, day, actor_id,[\s\S]*?core_strategy, previous_program, active_program,[\s\S]*?response_rule_id, evidence_day,[\s\S]*?operating_rule_id, operating_evidence_day, operating_rationale,[\s\S]*?funding_rule_id, funding_evidence_day, funding_evidence_quarter,[\s\S]*?funding_runway_quarters, funding_rationale,[\s\S]*?rationale[\s\S]*?\)[\s\S]*?VALUES[\s\S]*?@run_id, @day, @actor_id,[\s\S]*?@core_strategy, @previous_program, @active_program,[\s\S]*?@response_rule_id, @evidence_day,[\s\S]*?@operating_rule_id, @operating_evidence_day, @operating_rationale,[\s\S]*?@funding_rule_id, @funding_evidence_day, @funding_evidence_quarter,[\s\S]*?@funding_runway_quarters, @funding_rationale,[\s\S]*?@rationale/,
    );
    expect(pluginSource).toContain(
      'for (const decision of session.rivalDecisions ?? [])',
    );
    expect(pluginSource).toContain('upsertRivalDecision.run({');
    expect(pluginSource).toContain('actor_id: decision.actorId');
    expect(pluginSource).toContain('core_strategy: decision.coreStrategy');
    expect(pluginSource).toContain(
      'previous_program: decision.previousProgram',
    );
    expect(pluginSource).toContain('active_program: decision.activeProgram');
    expect(pluginSource).toContain(
      'response_rule_id: decision.responseRuleId',
    );
    expect(pluginSource).toContain('evidence_day: decision.evidenceDay');
    expect(pluginSource).toContain(
      'operating_rule_id: decision.operatingRuleId',
    );
    expect(pluginSource).toContain(
      'decision.operatingEvidenceDay ?? null',
    );
    expect(pluginSource).toContain(
      'operating_rationale: decision.operatingRationale',
    );
    expect(pluginSource).toContain(
      'funding_rule_id: decision.fundingRuleId',
    );
    expect(pluginSource).toContain(
      'funding_evidence_day: decision.fundingEvidenceDay',
    );
    expect(pluginSource).toMatch(
      /funding_evidence_quarter:\s*decision\.fundingEvidenceQuarter/,
    );
    expect(pluginSource).toMatch(
      /funding_runway_quarters:\s*decision\.fundingRunwayQuarters/,
    );
    expect(pluginSource).toContain(
      'funding_rationale: decision.fundingRationale',
    );
    expect(pluginSource).toContain('rationale: decision.rationale');
  });
});

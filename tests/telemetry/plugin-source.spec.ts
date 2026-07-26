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

  it('creates an idempotent rival-decision table with factual evidence fields', () => {
    expect(pluginSource).toMatch(
      /CREATE TABLE IF NOT EXISTS rival_decisions\([\s\S]*?run_id TEXT,[\s\S]*?day INTEGER,[\s\S]*?actor_id TEXT,[\s\S]*?core_strategy TEXT,[\s\S]*?previous_program TEXT,[\s\S]*?active_program TEXT,[\s\S]*?response_rule_id TEXT,[\s\S]*?evidence_day INTEGER,[\s\S]*?rationale TEXT,[\s\S]*?PRIMARY KEY\(run_id, day, actor_id\)/,
    );
  });

  it('upserts each rival decision under its stable run/day/actor identity', () => {
    expect(pluginSource).toMatch(
      /INSERT OR REPLACE INTO rival_decisions\([\s\S]*?run_id, day, actor_id,[\s\S]*?core_strategy, previous_program, active_program,[\s\S]*?response_rule_id, evidence_day, rationale[\s\S]*?\)[\s\S]*?VALUES[\s\S]*?@run_id, @day, @actor_id,[\s\S]*?@core_strategy, @previous_program, @active_program,[\s\S]*?@response_rule_id, @evidence_day, @rationale/,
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
    expect(pluginSource).toContain('rationale: decision.rationale');
  });
});

import { describe, expect, it } from 'vitest';
import {
  LEGACY_V031_RULESET_ID,
  LEGACY_V06_RULESET_ID,
} from '../../src/engine/core/rules';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import {
  createSaveEnvelope,
  migrateSave,
} from '../../src/persistence/saveEnvelope';
import { GAME_VERSION, SAVE_SCHEMA_VERSION } from '../../src/version';
import legacyV030Fixture from '../fixtures/saves/v0.3.0.json';

function v031State(seed: number) {
  const state = createInitialState(seed, {
    rulesetId: LEGACY_V06_RULESET_ID,
  });
  delete (state as Partial<typeof state>).rulesetId;
  delete (state as Partial<typeof state>).difficultyId;
  return state;
}

function schemaTwoSave(state: ReturnType<typeof createInitialState>) {
  return {
    schemaVersion: 2,
    gameVersion: GAME_VERSION,
    createdAtIso: '2026-08-12T08:00:00.000Z',
    state,
    presentation: {},
  };
}

describe('current save schema ruleset identity', () => {
  it('publishes the current schema and a named legacy v0.3.1 ruleset identity', () => {
    expect(SAVE_SCHEMA_VERSION).toBe(5);
    expect(LEGACY_V031_RULESET_ID).toEqual(expect.any(String));
    expect(LEGACY_V031_RULESET_ID.length).toBeGreaterThan(0);
  });

  it('immutably migrates a schema 1 v0.3.1 envelope to legacy Challenger', () => {
    const source = {
      schemaVersion: 1,
      gameVersion: '0.3.1-alpha.1',
      createdAtIso: '2026-08-11T20:00:00.000Z',
      state: v031State(4_031),
      presentation: { reports: [], activeTab: 'market' },
    };
    const snapshot = structuredClone(source);

    const migrated = migrateSave(source);

    expect(source).toEqual(snapshot);
    expect(migrated).toMatchObject({
      schemaVersion: SAVE_SCHEMA_VERSION,
      gameVersion: '0.3.1-alpha.1',
      state: {
        rulesetId: LEGACY_V031_RULESET_ID,
        difficultyId: 'challenger',
      },
      presentation: source.presentation,
    });
  });

  it('runs schema 0 through the full chain and assigns the same legacy identity', () => {
    const source = structuredClone(legacyV030Fixture);
    const snapshot = structuredClone(source);

    const migrated = migrateSave(source);

    expect(source).toEqual(snapshot);
    expect(migrated.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(migrated.gameVersion).toBe('0.3.0');
    expect(migrated.state.rulesetId).toBe(LEGACY_V031_RULESET_ID);
    expect(migrated.state.difficultyId).toBe('challenger');
  });

  it('keeps the v0.4 model-margin rival rule out of a migrated v0.3.1 replay', () => {
    const source = {
      schemaVersion: 1,
      gameVersion: '0.3.1-alpha.1',
      createdAtIso: '2026-08-11T20:00:00.000Z',
      state: v031State(4_032),
      presentation: {},
    };
    const snapshot = structuredClone(source);
    let state = migrateSave(source).state;
    const operatingRules: string[] = [];

    for (let day = 0; day < 20; day += 1) {
      const result = runDay(state, []);
      operatingRules.push(
        ...result.rivalDecisions.map((decision) => decision.operatingRuleId),
      );
      state = result.state;
    }

    expect(source).toEqual(snapshot);
    expect(state.rulesetId).toBe(LEGACY_V031_RULESET_ID);
    expect(operatingRules).not.toContain('profitable-margin-cut');
  });

  it('preserves a new state ruleset and selected difficulty across a JSON roundtrip', () => {
    const state = createInitialState(4_040, { difficultyId: 'frontier' });
    expect(state.rulesetId).toEqual(expect.any(String));
    expect(state.rulesetId.length).toBeGreaterThan(0);
    expect(state.difficultyId).toBe('frontier');

    const created = createSaveEnvelope(
      state,
      { reports: [], activeTab: 'compute' },
      '2026-08-12T08:00:00.000Z',
    );
    const restored = migrateSave(JSON.parse(JSON.stringify(created)));

    expect(created.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(created.gameVersion).toBe(GAME_VERSION);
    expect(restored.state.rulesetId).toBe(state.rulesetId);
    expect(restored.state.difficultyId).toBe('frontier');
  });

  it('rejects a legacy schema save whose state omits its identity', () => {
    const state = createInitialState(4_041, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    delete (state as Partial<typeof state>).rulesetId;
    delete (state as Partial<typeof state>).difficultyId;

    expect(() => migrateSave(schemaTwoSave(state))).toThrow(
      /ruleset|difficulty|identity/i,
    );
  });

  it.each([
    ['ruleset', { rulesetId: 'unknown-ruleset', difficultyId: 'challenger' }],
    ['difficulty', { rulesetId: 'v0.4.0', difficultyId: 'impossible' }],
  ])('rejects an invalid legacy-schema %s identity', (_label, identity) => {
    const state = createInitialState(4_042, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    Object.assign(state, identity);

    expect(() => migrateSave(schemaTwoSave(state))).toThrow(
      /ruleset|difficulty|identity/i,
    );
  });

  it('does not execute an identity-free current state under legacy rules', () => {
    const state = createInitialState(4_043);
    delete (state as Partial<typeof state>).rulesetId;
    delete (state as Partial<typeof state>).difficultyId;

    expect(() => runDay(state, [])).toThrow(/ruleset|difficulty|identity/i);
  });
});

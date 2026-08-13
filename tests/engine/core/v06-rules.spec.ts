import { describe, expect, it } from 'vitest';
import {
  CURRENT_BASE_RULESET,
  CURRENT_RULESET_ID,
  DIFFICULTY_PRESETS,
  LEGACY_V05_RULESET_ID,
  resolveRuleset,
  type DifficultyId,
} from '../../../src/engine/core/rules';
import {
  GAME_VERSION,
  SAVE_SCHEMA_VERSION,
  TELEMETRY_SCHEMA_VERSION,
} from '../../../src/version';

const DIFFICULTIES = [
  'founder',
  'challenger',
  'frontier',
] as const satisfies readonly DifficultyId[];

function expectDeepFrozen(value: unknown): void {
  if (value === null || typeof value !== 'object') return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value as Record<string, unknown>)) {
    expectDeepFrozen(child);
  }
}

describe('v0.6 release and rules identity', () => {
  it('keeps the v0.6 gameplay identity while save migration advances independently', () => {
    expect(GAME_VERSION).toBe('0.6.0-alpha.1');
    expect(SAVE_SCHEMA_VERSION).toBe(5);
    expect(TELEMETRY_SCHEMA_VERSION).toBe(5);
    expect(CURRENT_RULESET_ID).toBe('v0.6.0');
  });

  it.each(DIFFICULTIES)(
    'enables deeply frozen user and data-economy rules for %s',
    (difficultyId) => {
      const rules = resolveRuleset({
        rulesetId: CURRENT_RULESET_ID,
        difficultyId,
      });

      expect(rules).toMatchObject({
        id: 'v0.6.0',
        difficulty: difficultyId,
        users: { enabled: true },
        dataEconomy: { enabled: true },
      });
      expectDeepFrozen(rules);
      expect(Object.isFrozen(rules.users)).toBe(true);
      expect(Object.isFrozen(rules.dataEconomy)).toBe(true);
    },
  );

  it('keeps v0.5 resolvable with both new economic systems inert', () => {
    const legacy = resolveRuleset({
      rulesetId: LEGACY_V05_RULESET_ID,
      difficultyId: 'frontier',
    });

    expect(LEGACY_V05_RULESET_ID).toBe('v0.5.0');
    expect(legacy).toMatchObject({
      id: 'v0.5.0',
      difficulty: 'frontier',
      modelLab: { enabled: true },
      users: { enabled: false },
      dataEconomy: { enabled: false },
    });
    expectDeepFrozen(legacy);
  });

  it('resolves all difficulty overlays without mutating the current base or another overlay', () => {
    const baseBefore = structuredClone(CURRENT_BASE_RULESET);
    const resolved = DIFFICULTIES.map((difficultyId) =>
      resolveRuleset({ rulesetId: CURRENT_RULESET_ID, difficultyId }),
    );
    const snapshots = resolved.map((rules) => structuredClone(rules));

    expect(CURRENT_BASE_RULESET).toEqual(baseBefore);
    expect(new Set(resolved).size).toBe(DIFFICULTIES.length);
    for (const [index, rules] of resolved.entries()) {
      expect(rules).toEqual(snapshots[index]);
      expect(rules.difficulty).toBe(DIFFICULTIES[index]);
      expectDeepFrozen(rules);
      expect(Object.isFrozen(DIFFICULTY_PRESETS[rules.difficulty])).toBe(true);
    }
  });
});

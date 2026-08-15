import { describe, expect, it } from 'vitest';
import {
  DIFFICULTY_PRESETS,
  LEGACY_V05_RULESET_ID,
  LEGACY_V06_RULESET,
  LEGACY_V06_RULESET_ID,
  resolveRuleset,
  type DifficultyId,
} from '../../../src/engine/core/rules';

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
  it('keeps the frozen v0.6 gameplay identity explicitly resolvable', () => {
    expect(LEGACY_V06_RULESET_ID).toBe('v0.6.0');
    expect(LEGACY_V06_RULESET.id).toBe(LEGACY_V06_RULESET_ID);
  });

  it.each(DIFFICULTIES)(
    'enables deeply frozen user and data-economy rules for %s',
    (difficultyId) => {
      const rules = resolveRuleset({
        rulesetId: LEGACY_V06_RULESET_ID,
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

  it('resolves all difficulty overlays without mutating the frozen v0.6 base or another overlay', () => {
    const baseBefore = structuredClone(LEGACY_V06_RULESET);
    const resolved = DIFFICULTIES.map((difficultyId) =>
      resolveRuleset({ rulesetId: LEGACY_V06_RULESET_ID, difficultyId }),
    );
    const snapshots = resolved.map((rules) => structuredClone(rules));

    expect(LEGACY_V06_RULESET).toEqual(baseBefore);
    expect(new Set(resolved).size).toBe(DIFFICULTIES.length);
    for (const [index, rules] of resolved.entries()) {
      expect(rules).toEqual(snapshots[index]);
      expect(rules.difficulty).toBe(DIFFICULTIES[index]);
      expectDeepFrozen(rules);
      expect(Object.isFrozen(DIFFICULTY_PRESETS[rules.difficulty])).toBe(true);
    }
  });
});

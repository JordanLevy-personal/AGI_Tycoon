import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  CURRENT_BASE_RULESET,
  CURRENT_RULESET_ID,
  LEGACY_V06_RULESET_ID,
  resolveRuleset,
  V07_BASE_RULESET,
  V07_RULESET_ID,
} from '../../../src/engine/core/rules';
import { createInitialState } from '../../../src/engine/state';
import {
  GAME_VERSION,
  SAVE_SCHEMA_VERSION,
  TELEMETRY_SCHEMA_VERSION,
} from '../../../src/version';

describe('v0.7 current release identity', () => {
  it('uses v0.7 for new games while durable schema versions stay at five', () => {
    expect(GAME_VERSION).toBe('0.7.0-alpha.1');
    expect(SAVE_SCHEMA_VERSION).toBe(5);
    expect(TELEMETRY_SCHEMA_VERSION).toBe(5);
    expect(CURRENT_RULESET_ID).toBe(V07_RULESET_ID);
    expect(CURRENT_BASE_RULESET).toBe(V07_BASE_RULESET);
    expect(createInitialState(70_700).rulesetId).toBe(V07_RULESET_ID);
  });

  it('keeps explicit v0.6 games on the frozen legacy research, talent, and finance modes', () => {
    const state = createInitialState(60_700, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const rules = resolveRuleset(state);

    expect(state.rulesetId).toBe(LEGACY_V06_RULESET_ID);
    expect(rules.research.mode).toBe('legacy-nodes');
    expect(rules.talent.mode).toBe('inert');
    expect(rules.finance.mode).toBe('legacy-offer');
  });

  it('keeps package and public engine versions identical', () => {
    const packageJson = JSON.parse(
      readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
    ) as { readonly version?: unknown };
    const packageLock = JSON.parse(
      readFileSync(new URL('../../../package-lock.json', import.meta.url), 'utf8'),
    ) as {
      readonly version?: unknown;
      readonly packages?: Readonly<Record<string, { readonly version?: unknown }>>;
    };

    expect(packageJson.version).toBe(GAME_VERSION);
    expect(packageLock.version).toBe(GAME_VERSION);
    expect(packageLock.packages?.['']?.version).toBe(GAME_VERSION);
  });
});

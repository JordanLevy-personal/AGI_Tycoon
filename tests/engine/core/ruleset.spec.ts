import { describe, expect, it } from 'vitest';
import {
  DAYS_PER_QUARTER,
  LEGACY_V031_PARAMS_CAPABILITY_EXPONENT,
  MARKET_CONTEST_SHARPNESS,
  REFERENCE_PARAMS_B,
  RESEARCH_DOLLARS_PER_POINT,
} from '../../../src/engine/constants';
import {
  BASE_RULESET,
  DIFFICULTY_PRESETS,
  type DifficultyId,
} from '../../../src/engine/core/rules';

describe('v0.3.1 ruleset contracts', () => {
  it('captures the unchanged v0.3.0 opening and economic laws', () => {
    expect(BASE_RULESET.difficulty).toBe('challenger');
    expect(BASE_RULESET.finance.openingCash).toBe(25_000_000);
    expect(BASE_RULESET.compute.openingOwnedGpus).toBe(100);
    expect(BASE_RULESET.market.contestSharpness).toBe(MARKET_CONTEST_SHARPNESS);
    expect(BASE_RULESET.training.referenceParamsB).toBe(REFERENCE_PARAMS_B);
    expect(BASE_RULESET.training.paramsCapabilityExponent).toBe(
      LEGACY_V031_PARAMS_CAPABILITY_EXPONENT,
    );
    expect(BASE_RULESET.research.dollarsPerPoint).toBe(RESEARCH_DOLLARS_PER_POINT);
    expect(BASE_RULESET.research.daysPerQuarter).toBe(DAYS_PER_QUARTER);
  });

  it('keeps Challenger as the only valid overlay for the frozen v0.3.1 rules', () => {
    const before = structuredClone(BASE_RULESET);
    const applied = DIFFICULTY_PRESETS.challenger.apply(BASE_RULESET);

    expect(BASE_RULESET).toEqual(before);
    expect(applied).not.toBe(BASE_RULESET);
    expect(applied).toEqual(BASE_RULESET);
    expect(Object.isFrozen(applied)).toBe(true);
  });

  it.each(['founder', 'frontier'] as DifficultyId[])(
    'rejects an invented v0.3.1 %s difficulty identity',
    (difficulty) => {
      expect(() => DIFFICULTY_PRESETS[difficulty].apply(BASE_RULESET)).toThrow(
        /v0\.3\.1.*challenger only/i,
      );
    },
  );
});

import { describe, expect, it } from 'vitest';
import { createArchitectureCatalog } from '../../../src/engine/models/ArchitectureCatalog';
import {
  createModelIdentityGenerator,
  deriveCompatibilityCapability,
} from '../../../src/engine/models/ModelIdentityGenerator';
import { deepFreeze, expectDeepFrozen } from '../training/fixtures';
import {
  ARCHITECTURES,
  GENERATOR_RULES,
  identityInput,
} from './fixtures';

describe('v0.5 ModelIdentityGenerator contract', () => {
  it('replays one identity for the same seed, actor, and durable run sequence', () => {
    const generator = createModelIdentityGenerator(
      createArchitectureCatalog(ARCHITECTURES),
      GENERATOR_RULES,
    );
    const input = identityInput('developer', 42, 17);

    const first = generator.create(input);
    const replay = generator.create(structuredClone(input));

    expect(replay).toEqual(first);
    expect(first.provenance).toMatchObject({
      actorId: 'player',
      runSequence: 17,
      planId: 'plan-developer',
      architectureId: 'developer-transformer',
      rulesetId: 'v0.5.0',
      seed: 42,
    });
  });

  it('uses only bounded seeded variation for generated trait strength', () => {
    const generator = createModelIdentityGenerator(
      createArchitectureCatalog(ARCHITECTURES),
      GENERATOR_RULES,
    );
    const seed42 = generator.create(identityInput('developer', 42));
    const seed43 = generator.create(identityInput('developer', 43));
    const baseStrength = ARCHITECTURES[0].traits[0].baseStrength;

    expect(seed43.architectureTraits).not.toEqual(seed42.architectureTraits);
    for (const identity of [seed42, seed43]) {
      const strength = identity.architectureTraits[0].strength;
      expect(strength).toBeGreaterThanOrEqual(
        baseStrength * (1 - GENERATOR_RULES.maximumTraitVariationFraction),
      );
      expect(strength).toBeLessThanOrEqual(
        baseStrength * (1 + GENERATOR_RULES.maximumTraitVariationFraction),
      );
    }
  });

  it('keeps realized benchmarks unchanged and derives the legacy compatibility value', () => {
    const input = identityInput('enterprise');
    const identity = createModelIdentityGenerator(
      createArchitectureCatalog(ARCHITECTURES),
      GENERATOR_RULES,
    ).create(input);
    const compatibility =
      (identity.benchmarks.knowledge + identity.benchmarks.alignment) / 2;

    expect(identity.benchmarks).toEqual(input.realizedBenchmarks);
    expect(identity.compatibilityCapability).toBeCloseTo(compatibility, 10);
    expect(identity.compatibilityCapability).toBe(
      deriveCompatibilityCapability(identity.benchmarks),
    );
  });

  it('does not mutate inputs and deeply freezes identity and provenance', () => {
    const definitions = deepFreeze(structuredClone(ARCHITECTURES));
    const rules = deepFreeze(structuredClone(GENERATOR_RULES));
    const input = deepFreeze(identityInput('massMarket'));
    const before = structuredClone({ definitions, rules, input });

    const identity = createModelIdentityGenerator(
      createArchitectureCatalog(definitions),
      rules,
    ).create(input);

    expect({ definitions, rules, input }).toEqual(before);
    expect(identity.provenance.dataset).toEqual(input.dataset.selection);
    expect(identity.provenance.dataset).not.toBe(input.dataset.selection);
    expectDeepFrozen(identity);
  });
});

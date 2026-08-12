import { describe, expect, it } from 'vitest';
import { createArchitectureCatalog } from '../../../src/engine/models/ArchitectureCatalog';
import {
  createModelIdentityGenerator,
  deriveCompatibilityCapability,
} from '../../../src/engine/models/ModelIdentityGenerator';
import { resnapshotPosttrainedIdentity } from '../../../src/engine/models/ModelIdentityResnapshot';
import { deepFreeze, expectDeepFrozen } from '../training/fixtures';
import {
  ARCHITECTURES,
  GENERATOR_RULES,
  identityInput,
} from './fixtures';

describe('v0.5 post-training identity resnapshot', () => {
  it('replaces compatibility benches without changing durable identity evidence', () => {
    const generated = createModelIdentityGenerator(
      createArchitectureCatalog(ARCHITECTURES),
      GENERATOR_RULES,
    ).create(identityInput('developer'));
    const identity = deepFreeze({
      ...generated,
      earnedPerceptions: {
        reliability: 0.4,
        steerability: -0.2,
        priceFairness: 0.1,
      },
    });
    const updated = deepFreeze({ knowledge: 74, alignment: 92 });
    const before = structuredClone({ identity, updated });

    const result = resnapshotPosttrainedIdentity(identity, updated);

    expect({ identity, updated }).toEqual(before);
    expect(result.benchmarks).toEqual({
      knowledge: 74,
      reasoning: identity.benchmarks.reasoning,
      coding: identity.benchmarks.coding,
      alignment: 92,
    });
    expect(result.compatibilityCapability).toBe(
      deriveCompatibilityCapability(result.benchmarks),
    );
    expect(result.provenance).toEqual(identity.provenance);
    expect(result.datasetEffects).toEqual(identity.datasetEffects);
    expect(result.architectureTraits).toEqual(identity.architectureTraits);
    expect(result.earnedPerceptions).toEqual(identity.earnedPerceptions);
    expect(result.provenance).not.toBe(identity.provenance);
    expect(result.datasetEffects).not.toBe(identity.datasetEffects);
    expect(result.architectureTraits).not.toBe(identity.architectureTraits);
    expect(result.earnedPerceptions).not.toBe(identity.earnedPerceptions);
    expectDeepFrozen(result);
  });
});

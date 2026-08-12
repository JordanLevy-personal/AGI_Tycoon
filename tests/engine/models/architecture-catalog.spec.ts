import { describe, expect, it } from 'vitest';
import { createArchitectureCatalog } from '../../../src/engine/models/ArchitectureCatalog';
import type { ArchitectureDefinition } from '../../../src/engine/models/contracts';
import { deepFreeze, expectDeepFrozen } from '../training/fixtures';
import { ARCHITECTURES } from './fixtures';

describe('v0.5 ArchitectureCatalog contract', () => {
  it('publishes an injected, canonical, deeply immutable catalog', () => {
    const definitions = deepFreeze(structuredClone(ARCHITECTURES));
    const before = structuredClone(definitions);
    const catalog = createArchitectureCatalog(definitions);

    expect(catalog.list().map((entry) => entry.id)).toEqual([
      'audited-dense',
      'developer-transformer',
      'efficient-moe',
    ]);
    expect(catalog.get('developer-transformer')).toMatchObject({
      label: 'Developer Transformer',
      traits: [expect.objectContaining({ id: 'tool-use' })],
    });
    expect(catalog.get('missing')).toBeUndefined();
    expect(definitions).toEqual(before);
    expect(catalog.list()).not.toBe(definitions);
    expectDeepFrozen(catalog.list());
    expectDeepFrozen(catalog.get('developer-transformer'));
  });

  it('rejects duplicate architecture and trait identifiers', () => {
    const duplicateArchitecture = [
      ARCHITECTURES[0],
      { ...ARCHITECTURES[0], label: 'Duplicate' },
    ] satisfies readonly ArchitectureDefinition[];
    const duplicateTrait = [
      {
        ...ARCHITECTURES[0],
        traits: [ARCHITECTURES[0].traits[0], ARCHITECTURES[0].traits[0]],
      },
    ] satisfies readonly ArchitectureDefinition[];

    expect(() => createArchitectureCatalog(duplicateArchitecture)).toThrow(
      /duplicate architecture/i,
    );
    expect(() => createArchitectureCatalog(duplicateTrait)).toThrow(
      /duplicate trait/i,
    );
  });
});

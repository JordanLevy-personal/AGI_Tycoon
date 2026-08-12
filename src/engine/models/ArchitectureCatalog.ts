import type {
  ArchitectureCatalog,
  ArchitectureDefinition,
  ArchitectureTraitDefinition,
} from './contracts';

function freezeTrait(
  definition: ArchitectureTraitDefinition,
): ArchitectureTraitDefinition {
  return Object.freeze({
    id: definition.id,
    label: definition.label,
    description: definition.description,
    baseStrength: definition.baseStrength,
    segmentFactors: Object.freeze({ ...(definition.segmentFactors ?? {}) }),
  });
}

function freezeDefinition(
  definition: ArchitectureDefinition,
): ArchitectureDefinition {
  return Object.freeze({
    id: definition.id,
    label: definition.label,
    description: definition.description,
    benchmarkFactors: Object.freeze({
      knowledge: definition.benchmarkFactors.knowledge,
      reasoning: definition.benchmarkFactors.reasoning,
      coding: definition.benchmarkFactors.coding,
      alignment: definition.benchmarkFactors.alignment,
    }),
    traits: Object.freeze(definition.traits.map(freezeTrait)),
  });
}

function assertUniqueIdentifiers(
  definitions: readonly ArchitectureDefinition[],
): void {
  const architectureIds = new Set<string>();
  for (const definition of definitions) {
    if (architectureIds.has(definition.id)) {
      throw new Error(`Duplicate architecture identifier: ${definition.id}`);
    }
    architectureIds.add(definition.id);

    const traitIds = new Set<string>();
    for (const trait of definition.traits) {
      if (traitIds.has(trait.id)) {
        throw new Error(
          `Duplicate trait identifier in architecture ${definition.id}: ${trait.id}`,
        );
      }
      traitIds.add(trait.id);
    }
  }
}

/** Build a detached catalog snapshot from injected architecture definitions. */
export function createArchitectureCatalog(
  definitions: readonly ArchitectureDefinition[],
): ArchitectureCatalog {
  assertUniqueIdentifiers(definitions);
  const entries = Object.freeze(
    definitions.map(freezeDefinition).sort((left, right) =>
      left.id.localeCompare(right.id),
    ),
  );
  const byId = new Map(entries.map((entry) => [entry.id, entry]));

  return Object.freeze({
    list: () => entries,
    get: (id: string) => byId.get(id),
  });
}

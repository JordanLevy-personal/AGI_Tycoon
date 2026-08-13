import type {
  ResearchEffect,
  ResearchProgramDefinition,
} from './contracts.js';

function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) {
    return value;
  }
  for (const child of Object.values(value as Record<string, unknown>)) {
    deepFreeze(child);
  }
  return Object.freeze(value);
}

function cloneEffect(effect: ResearchEffect): ResearchEffect {
  return { ...effect };
}

function cloneDefinition(
  definition: ResearchProgramDefinition,
): ResearchProgramDefinition {
  return {
    ...definition,
    prerequisiteDefinitionIds: [...definition.prerequisiteDefinitionIds],
    talent: { ...definition.talent },
    effects: definition.effects.map(cloneEffect),
  };
}

/**
 * Version-one opportunities for fresh v0.7 games.
 *
 * These values are catalog inputs, not settlement law. Balance gates may tune
 * them before the v0.7 tag without changing saved definition identity.
 */
export const V07_RESEARCH_PROGRAM_DEFINITIONS = deepFreeze([
  {
    id: 'alignment-control',
    version: 1,
    name: 'Alignment Control Science',
    domain: 'alignment',
    prerequisiteDefinitionIds: [],
    requiredWork: 120,
    minimumCashPerDay: 20_000,
    usefulCashPerDay: 80_000,
    minimumComputePerDay: 2,
    usefulComputePerDay: 8,
    talent: {
      domain: 'alignment',
      minimumCapacity: 2,
      usefulCapacity: 8,
    },
    effects: [
      {
        id: 'alignment.control-confidence',
        operation: 'add',
        value: 0.12,
      },
      { id: 'evaluation.quality', operation: 'multiply', value: 1.08 },
    ],
  },
  {
    id: 'architecture-recipes',
    version: 1,
    name: 'Architecture Scaling Recipes',
    domain: 'architectures',
    prerequisiteDefinitionIds: [],
    requiredWork: 100,
    minimumCashPerDay: 25_000,
    usefulCashPerDay: 100_000,
    minimumComputePerDay: 4,
    usefulComputePerDay: 16,
    talent: {
      domain: 'architectures',
      minimumCapacity: 2,
      usefulCapacity: 10,
    },
    effects: [
      {
        id: 'models.architecture-quality',
        operation: 'multiply',
        value: 1.1,
      },
      {
        id: 'training.algorithmic-efficiency',
        operation: 'multiply',
        value: 1.15,
      },
    ],
  },
  {
    id: 'automation-research',
    version: 1,
    name: 'Research Automation',
    domain: 'automation',
    prerequisiteDefinitionIds: ['architecture-recipes'],
    requiredWork: 180,
    minimumCashPerDay: 35_000,
    usefulCashPerDay: 140_000,
    minimumComputePerDay: 5,
    usefulComputePerDay: 20,
    talent: {
      domain: 'automation',
      minimumCapacity: 3,
      usefulCapacity: 12,
    },
    effects: [
      {
        id: 'automation.research-efficiency',
        operation: 'multiply',
        value: 1.2,
      },
    ],
  },
  {
    id: 'data-synthetic-curricula',
    version: 1,
    name: 'Synthetic Data Curricula',
    domain: 'data',
    prerequisiteDefinitionIds: [],
    requiredWork: 140,
    minimumCashPerDay: 25_000,
    usefulCashPerDay: 100_000,
    minimumComputePerDay: 4,
    usefulComputePerDay: 18,
    talent: { domain: 'data', minimumCapacity: 2, usefulCapacity: 10 },
    effects: [
      {
        id: 'data.synthetic-curation',
        operation: 'multiply',
        value: 1.25,
      },
      { id: 'data.corpus-quality', operation: 'multiply', value: 1.1 },
    ],
  },
  {
    id: 'distillation-methods',
    version: 1,
    name: 'Distillation Methods',
    domain: 'automation',
    prerequisiteDefinitionIds: ['automation-research'],
    requiredWork: 220,
    minimumCashPerDay: 40_000,
    usefulCashPerDay: 160_000,
    minimumComputePerDay: 8,
    usefulComputePerDay: 30,
    talent: {
      domain: 'automation',
      minimumCapacity: 4,
      usefulCapacity: 14,
    },
    effects: [
      { id: 'feature.distillation', operation: 'unlock', value: true },
    ],
  },
  {
    id: 'efficiency-inference',
    version: 1,
    name: 'Efficient Inference Systems',
    domain: 'efficiency',
    prerequisiteDefinitionIds: ['architecture-recipes'],
    requiredWork: 130,
    minimumCashPerDay: 20_000,
    usefulCashPerDay: 90_000,
    minimumComputePerDay: 3,
    usefulComputePerDay: 12,
    talent: {
      domain: 'efficiency',
      minimumCapacity: 2,
      usefulCapacity: 9,
    },
    effects: [
      { id: 'inference.throughput', operation: 'multiply', value: 1.3 },
      {
        id: 'training.token-efficiency',
        operation: 'multiply',
        value: 1.1,
      },
    ],
  },
  {
    id: 'systems-serving',
    version: 1,
    name: 'Large-Scale Serving Systems',
    domain: 'systems',
    prerequisiteDefinitionIds: ['efficiency-inference'],
    requiredWork: 170,
    minimumCashPerDay: 30_000,
    usefulCashPerDay: 120_000,
    minimumComputePerDay: 4,
    usefulComputePerDay: 15,
    talent: { domain: 'systems', minimumCapacity: 3, usefulCapacity: 11 },
    effects: [
      { id: 'inference.throughput', operation: 'multiply', value: 1.15 },
    ],
  },
] as const satisfies readonly ResearchProgramDefinition[]);

export function getResearchProgramDefinition(
  id: string,
  version: number,
): ResearchProgramDefinition | undefined {
  const definition = V07_RESEARCH_PROGRAM_DEFINITIONS.find(
    (candidate) => candidate.id === id && candidate.version === version,
  );
  return definition ? deepFreeze(cloneDefinition(definition)) : undefined;
}

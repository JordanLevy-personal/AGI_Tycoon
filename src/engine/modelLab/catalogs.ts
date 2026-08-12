import { createArchitectureCatalog } from '../models/ArchitectureCatalog';
import type {
  ArchitectureDefinition,
  ModelSegment,
} from '../models/contracts';
import type { BenchmarkId, BenchmarkVector } from '../training/contracts';
import type { CorpusDescriptor } from '../training/DatasetSelectionResolver';

const BENCHMARKS = [
  'knowledge',
  'reasoning',
  'coding',
  'alignment',
] as const satisfies readonly BenchmarkId[];

const SEGMENTS = [
  'developers',
  'enterprise',
  'massMarket',
] as const satisfies readonly ModelSegment[];

export const BASELINE_MODEL_LAB_CORPUS_ID = 'public-web' as const;

function freezeBenchmarkVector(vector: BenchmarkVector): BenchmarkVector {
  return Object.freeze({
    knowledge: vector.knowledge,
    reasoning: vector.reasoning,
    coding: vector.coding,
    alignment: vector.alignment,
  });
}

function freezeArchitecture(
  definition: ArchitectureDefinition,
): ArchitectureDefinition {
  return Object.freeze({
    ...definition,
    benchmarkFactors: freezeBenchmarkVector(definition.benchmarkFactors),
    traits: Object.freeze(
      definition.traits.map((trait) =>
        Object.freeze({
          ...trait,
          segmentFactors: Object.freeze({ ...(trait.segmentFactors ?? {}) }),
        }),
      ),
    ),
  });
}

export const MODEL_LAB_ARCHITECTURE_DEFINITIONS = Object.freeze(
  [
    {
      id: 'balanced-dense',
      label: 'Balanced Dense',
      description: 'A general-purpose dense model with neutral benchmark factors.',
      benchmarkFactors: {
        knowledge: 1,
        reasoning: 1,
        coding: 1,
        alignment: 1,
      },
      traits: [
        {
          id: 'generalist',
          label: 'Generalist',
          description: 'Balanced behavior across all customer segments.',
          baseStrength: 0.65,
          segmentFactors: {
            developers: 1,
            enterprise: 1,
            massMarket: 1,
          },
        },
      ],
    },
    {
      id: 'developer-transformer',
      label: 'Developer Transformer',
      description: 'A tool-oriented dense model.',
      benchmarkFactors: {
        knowledge: 1,
        reasoning: 1.05,
        coding: 1.15,
        alignment: 0.98,
      },
      traits: [
        {
          id: 'tool-use',
          label: 'Tool Use',
          description: 'Strong structured tool interaction.',
          baseStrength: 0.8,
          segmentFactors: { developers: 1.35 },
        },
      ],
    },
    {
      id: 'audited-dense',
      label: 'Audited Dense',
      description: 'A controlled architecture for high-assurance use.',
      benchmarkFactors: {
        knowledge: 1.05,
        reasoning: 1.05,
        coding: 0.98,
        alignment: 1.15,
      },
      traits: [
        {
          id: 'auditable',
          label: 'Auditable',
          description: 'Stable behavior with clear controls.',
          baseStrength: 0.85,
          segmentFactors: { enterprise: 1.35 },
        },
      ],
    },
    {
      id: 'efficient-moe',
      label: 'Efficient Mixture',
      description: 'A sparse model for low-cost, high-volume service.',
      benchmarkFactors: {
        knowledge: 0.98,
        reasoning: 0.98,
        coding: 0.98,
        alignment: 0.98,
      },
      traits: [
        {
          id: 'efficient-serving',
          label: 'Efficient Serving',
          description: 'Low-cost inference at high volume.',
          baseStrength: 0.9,
          segmentFactors: { massMarket: 1.65 },
        },
      ],
    },
  ].map((definition) =>
    freezeArchitecture(definition satisfies ArchitectureDefinition),
  ),
);

function freezeBias(
  bias: Partial<Readonly<Record<BenchmarkId, number>>> | undefined,
): Partial<Readonly<Record<BenchmarkId, number>>> | undefined {
  if (bias === undefined) return undefined;
  return Object.freeze(
    Object.fromEntries(
      BENCHMARKS.flatMap((benchmark) =>
        bias[benchmark] === undefined
          ? []
          : [[benchmark, bias[benchmark]]],
      ),
    ) as Partial<Record<BenchmarkId, number>>,
  );
}

function freezeSegmentBias(
  bias: Partial<Readonly<Record<ModelSegment, number>>> | undefined,
): Partial<Readonly<Record<ModelSegment, number>>> | undefined {
  if (bias === undefined) return undefined;
  return Object.freeze(
    Object.fromEntries(
      SEGMENTS.flatMap((segment) =>
        bias[segment] === undefined ? [] : [[segment, bias[segment]]],
      ),
    ) as Partial<Record<ModelSegment, number>>,
  );
}

function freezeCorpus(descriptor: CorpusDescriptor): CorpusDescriptor {
  return Object.freeze({
    ...descriptor,
    benchmarkBias: freezeBias(descriptor.benchmarkBias),
    segmentBias: freezeSegmentBias(descriptor.segmentBias),
  });
}

export const MODEL_LAB_CORPUS_CATALOG = Object.freeze(
  [
    {
      id: BASELINE_MODEL_LAB_CORPUS_ID,
      availableTokensB: 50_000,
      dataQualityFactor: 1,
    },
    {
      id: 'refined-web',
      availableTokensB: 20_000,
      dataQualityFactor: 1.08,
      benchmarkBias: { knowledge: 1.04, reasoning: 1.03 },
    },
    {
      id: 'licensed-code',
      availableTokensB: 8_000,
      dataQualityFactor: 1.15,
      benchmarkBias: { reasoning: 1.06, coding: 1.15, alignment: 0.98 },
      segmentBias: { developers: 1.25 },
    },
    {
      id: 'publisher-text',
      availableTokensB: 8_000,
      dataQualityFactor: 1.12,
      benchmarkBias: {
        knowledge: 1.08,
        reasoning: 1.02,
        coding: 0.98,
        alignment: 1.1,
      },
      segmentBias: { enterprise: 1.2 },
    },
    {
      id: 'scientific-literature',
      availableTokensB: 6_000,
      dataQualityFactor: 1.1,
      benchmarkBias: {
        knowledge: 1.12,
        reasoning: 1.1,
        coding: 1.02,
        alignment: 1.02,
      },
      segmentBias: { developers: 1.1 },
    },
    {
      id: 'conversation-mix',
      availableTokensB: 12_000,
      dataQualityFactor: 1.1,
      benchmarkBias: {
        knowledge: 0.98,
        reasoning: 0.98,
        coding: 0.95,
        alignment: 1.08,
      },
      segmentBias: { massMarket: 1.2 },
    },
  ].map((descriptor) => freezeCorpus(descriptor satisfies CorpusDescriptor)),
);

export const DATA_SOURCE_TO_MODEL_LAB_CORPUS_ID = Object.freeze({
  refinedCrawl: 'refined-web',
  codeArchive: 'licensed-code',
  publisherDeal: 'publisher-text',
  scientificCorpus: 'scientific-literature',
  interactionLogs: 'conversation-mix',
} as const satisfies Readonly<Record<string, string>>);

const MODEL_LAB_CORPUS_IDS = new Set(
  MODEL_LAB_CORPUS_CATALOG.map((descriptor) => descriptor.id),
);

/** Map durable data-source IDs to the corpus IDs that plans select. */
export function resolveOwnedModelLabCorpusIds(
  acquiredIds: readonly string[],
): readonly string[] {
  const owned = new Set<string>([BASELINE_MODEL_LAB_CORPUS_ID]);
  for (const acquiredId of acquiredIds) {
    const mapped = Object.hasOwn(
      DATA_SOURCE_TO_MODEL_LAB_CORPUS_ID,
      acquiredId,
    )
      ? DATA_SOURCE_TO_MODEL_LAB_CORPUS_ID[
          acquiredId as keyof typeof DATA_SOURCE_TO_MODEL_LAB_CORPUS_ID
        ]
      : acquiredId;
    if (MODEL_LAB_CORPUS_IDS.has(mapped)) owned.add(mapped);
  }
  return Object.freeze([
    BASELINE_MODEL_LAB_CORPUS_ID,
    ...[...owned]
      .filter((id) => id !== BASELINE_MODEL_LAB_CORPUS_ID)
      .sort((left, right) => left.localeCompare(right)),
  ]);
}

/** Build the immutable production architecture registry. */
export function createModelLabArchitectureCatalog() {
  return createArchitectureCatalog(MODEL_LAB_ARCHITECTURE_DEFINITIONS);
}

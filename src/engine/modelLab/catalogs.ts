import { createArchitectureCatalog } from '../models/ArchitectureCatalog';
import type {
  ArchitectureDefinition,
  ModelSegment,
} from '../models/contracts';
import type { BenchmarkId, BenchmarkVector } from '../training/contracts';
import type { CorpusDescriptor } from '../training/DatasetSelectionResolver';
import type { ActorDataEconomyState } from '../types';
import type { DataDomain } from '../data/contracts.js';
import type { AcquiredSourceModelLabCorpusIdRules } from '../core/rules.js';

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

function canonicalSourceIds(sourceIds: readonly string[]): readonly string[] {
  return Object.freeze(
    [...new Set(sourceIds.filter((sourceId) => sourceId.trim() !== ''))].sort(),
  );
}

function sameSourceIds(
  left: readonly string[],
  right: readonly string[],
): boolean {
  return (
    left.length === right.length &&
    left.every((sourceId, index) => sourceId === right[index])
  );
}

function positiveFinite(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function round(value: number): number {
  return Math.round(value * 1_000_000_000_000) / 1_000_000_000_000;
}

interface CorpusDomainIdentity {
  readonly benchmarkBias?: Partial<Readonly<Record<BenchmarkId, number>>>;
  readonly segmentBias?: Partial<Readonly<Record<ModelSegment, number>>>;
}

/** Domain identity is independent of quality. Quality is settled by the data
 * economy; these factors explain what a source teaches and who values it. */
const CORPUS_DOMAIN_IDENTITY: Readonly<
  Record<DataDomain, CorpusDomainIdentity>
> = Object.freeze({
  general: Object.freeze({}),
  code: Object.freeze({
    benchmarkBias: Object.freeze({
      reasoning: 1.06,
      coding: 1.15,
      alignment: 0.98,
    }),
    segmentBias: Object.freeze({ developers: 1.25 }),
  }),
  interaction: Object.freeze({
    benchmarkBias: Object.freeze({
      knowledge: 0.98,
      reasoning: 0.98,
      coding: 0.95,
      alignment: 1.08,
    }),
    segmentBias: Object.freeze({ massMarket: 1.2 }),
  }),
  reasoning: Object.freeze({
    benchmarkBias: Object.freeze({
      knowledge: 1.08,
      reasoning: 1.1,
      coding: 1.02,
      alignment: 1.02,
    }),
    segmentBias: Object.freeze({ developers: 1.1 }),
  }),
});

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

function resolveCorpusIdentity(
  sourceId: string,
  domain: DataDomain,
  acquiredSourceModelLabCorpusIds: AcquiredSourceModelLabCorpusIdRules,
): CorpusDomainIdentity {
  if (Object.hasOwn(acquiredSourceModelLabCorpusIds, sourceId)) {
    const canonicalCorpusId =
      acquiredSourceModelLabCorpusIds[
        sourceId as keyof AcquiredSourceModelLabCorpusIdRules
      ];
    const descriptor = MODEL_LAB_CORPUS_CATALOG.find(
      (candidate) => candidate.id === canonicalCorpusId,
    );
    if (descriptor) return descriptor;
  }
  return CORPUS_DOMAIN_IDENTITY[domain];
}

export interface ModelLabCorpusAccess {
  readonly ownedCorpusIds: readonly string[];
  readonly corpusCatalog: readonly CorpusDescriptor[];
}

/**
 * Adapt one actor's latest settled corpus into per-run catalog descriptors.
 *
 * The data-economy quality model has already applied freshness, consent,
 * curation, and collapse. This adapter preserves each source's relative raw
 * quality while applying that settled aggregate adjustment exactly once.
 */
export function resolveActorModelLabCorpusDescriptors(
  actor: ActorDataEconomyState,
  acquiredSourceModelLabCorpusIds?: AcquiredSourceModelLabCorpusIdRules,
): readonly CorpusDescriptor[] {
  const quality = actor.latestCorpusQuality;
  const selectedSourceIds = canonicalSourceIds(
    actor.corpusSelection.selectedSourceIds,
  );
  if (
    !quality ||
    actor.actorId.trim() === '' ||
    actor.corpus.labId !== actor.actorId ||
    quality.labId !== actor.actorId ||
    selectedSourceIds.length === 0 ||
    !sameSourceIds(
      selectedSourceIds,
      canonicalSourceIds(quality.selectedSourceIds),
    ) ||
    !positiveFinite(quality.totalTokensB) ||
    !positiveFinite(quality.usableTokensB) ||
    !positiveFinite(quality.baseQuality) ||
    !positiveFinite(quality.usableQuality)
  ) {
    return Object.freeze([]);
  }

  const usableTokenRatio = Math.min(
    1,
    quality.usableTokensB / quality.totalTokensB,
  );
  const usableQualityRatio = Math.min(
    1,
    quality.usableQuality / quality.baseQuality,
  );
  if (!positiveFinite(usableTokenRatio) || !positiveFinite(usableQualityRatio)) {
    return Object.freeze([]);
  }

  const selected = new Set(selectedSourceIds);
  const slicesBySource = new Map<
    string,
    {
      tokensB: number;
      qualityTokenProduct: number;
      domainTokens: Map<DataDomain, number>;
    }
  >();
  for (const slice of actor.corpus.slices) {
    if (
      !selected.has(slice.sourceId) ||
      !positiveFinite(slice.tokensB) ||
      !positiveFinite(slice.quality)
    ) {
      continue;
    }
    const aggregate = slicesBySource.get(slice.sourceId) ?? {
      tokensB: 0,
      qualityTokenProduct: 0,
      domainTokens: new Map<DataDomain, number>(),
    };
    aggregate.tokensB += slice.tokensB;
    aggregate.qualityTokenProduct += slice.tokensB * slice.quality;
    aggregate.domainTokens.set(
      slice.domain,
      (aggregate.domainTokens.get(slice.domain) ?? 0) + slice.tokensB,
    );
    slicesBySource.set(slice.sourceId, aggregate);
  }

  return Object.freeze(
    [...slicesBySource]
      .sort(([left], [right]) => left.localeCompare(right))
      .flatMap(([id, aggregate]) => {
        const availableTokensB = round(aggregate.tokensB * usableTokenRatio);
        const rawQuality = aggregate.qualityTokenProduct / aggregate.tokensB;
        const dataQualityFactor = round(rawQuality * usableQualityRatio);
        const domain = [...aggregate.domainTokens]
          .sort(
            ([leftDomain, leftTokens], [rightDomain, rightTokens]) =>
              rightTokens - leftTokens || leftDomain.localeCompare(rightDomain),
          )[0]?.[0] ?? 'general';
        const identity = acquiredSourceModelLabCorpusIds
          ? resolveCorpusIdentity(
              id,
              domain,
              acquiredSourceModelLabCorpusIds,
            )
          : CORPUS_DOMAIN_IDENTITY[domain];
        return positiveFinite(availableTokensB) &&
          positiveFinite(dataQualityFactor)
          ? [
              freezeCorpus({
                id,
                availableTokensB,
                dataQualityFactor,
                benchmarkBias: identity.benchmarkBias,
                segmentBias: identity.segmentBias,
              }),
            ]
          : [];
      }),
  );
}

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

/** Build the exact static plus actor-selected catalog available to one run. */
export function resolveModelLabCorpusAccess(
  acquiredIds: readonly string[],
  actor?: ActorDataEconomyState,
  acquiredSourceModelLabCorpusIds?: AcquiredSourceModelLabCorpusIdRules,
): ModelLabCorpusAccess {
  const dynamicDescriptors = actor
    ? resolveActorModelLabCorpusDescriptors(
        actor,
        acquiredSourceModelLabCorpusIds,
      )
    : Object.freeze([]);
  const catalogById = new Map<string, CorpusDescriptor>(
    MODEL_LAB_CORPUS_CATALOG.map((descriptor) => [descriptor.id, descriptor]),
  );
  for (const descriptor of dynamicDescriptors) {
    catalogById.set(descriptor.id, descriptor);
  }

  // Actor data is the current-ruleset authority. Acquired sources are already
  // reconciled into exact actor-owned slices, then filtered through the stored
  // selection and settled quality evidence. Adding their legacy aliases here
  // would expose one asset twice and bypass consent, freshness, curation, and
  // collapse. Calls without actor data retain the exact v0.5 static mapping.
  const staticOwnedIds = actor
    ? Object.freeze([BASELINE_MODEL_LAB_CORPUS_ID])
    : resolveOwnedModelLabCorpusIds(acquiredIds);
  const ownedCorpusIds = Object.freeze([
    BASELINE_MODEL_LAB_CORPUS_ID,
    ...[...new Set([
      ...staticOwnedIds.filter(
        (id) => id !== BASELINE_MODEL_LAB_CORPUS_ID,
      ),
      ...dynamicDescriptors
        .map((descriptor) => descriptor.id)
        .filter((id) => id !== BASELINE_MODEL_LAB_CORPUS_ID),
    ])].sort((left, right) => left.localeCompare(right)),
  ]);

  return Object.freeze({
    ownedCorpusIds,
    corpusCatalog: Object.freeze([...catalogById.values()]),
  });
}

/** Build the immutable production architecture registry. */
export function createModelLabArchitectureCatalog() {
  return createArchitectureCatalog(MODEL_LAB_ARCHITECTURE_DEFINITIONS);
}

import { streamDraw } from '../rng';
import type {
  BenchmarkVector,
  DatasetSelection,
} from '../training/contracts';
import type {
  ArchitectureCatalog,
  ArchitectureTraitDefinition,
  DatasetIdentityEvidence,
  ModelArchitectureTrait,
  ModelIdentity,
  ModelIdentityGenerator,
  ModelIdentityGeneratorInput,
  ModelIdentityGeneratorRules,
  ModelSegment,
  PerceptionVector,
} from './contracts';

const SEGMENTS = [
  'developers',
  'enterprise',
  'massMarket',
] as const satisfies readonly ModelSegment[];

function round(value: number): number {
  return Math.round(value * 1_000_000_000_000) / 1_000_000_000_000;
}

function freezeVector(vector: BenchmarkVector): BenchmarkVector {
  return Object.freeze({
    knowledge: vector.knowledge,
    reasoning: vector.reasoning,
    coding: vector.coding,
    alignment: vector.alignment,
  });
}

function freezeSelection(selection: DatasetSelection): DatasetSelection {
  return Object.freeze({
    slices: Object.freeze(
      selection.slices.map((slice) =>
        Object.freeze({ corpusId: slice.corpusId, tokensB: slice.tokensB }),
      ),
    ),
    totalTokensB: selection.totalTokensB,
    syntheticShare: selection.syntheticShare,
  });
}

function freezeDataset(
  dataset: DatasetIdentityEvidence,
): DatasetIdentityEvidence {
  return Object.freeze({
    selection: freezeSelection(dataset.selection),
    dataQualityFactor: dataset.dataQualityFactor,
    benchmarkBias: freezeVector(dataset.benchmarkBias),
    segmentBias: Object.freeze({
      developers: dataset.segmentBias.developers,
      enterprise: dataset.segmentBias.enterprise,
      massMarket: dataset.segmentBias.massMarket,
    }),
  });
}

function freezeSegmentFactors(
  definition: ArchitectureTraitDefinition,
): Readonly<Record<ModelSegment, number>> {
  return Object.freeze(
    Object.fromEntries(
      SEGMENTS.map((segment) => [
        segment,
        definition.segmentFactors?.[segment] ?? 1,
      ]),
    ) as Record<ModelSegment, number>,
  );
}

function generatedTrait(
  definition: ArchitectureTraitDefinition,
  input: ModelIdentityGeneratorInput,
  index: number,
  maximumVariation: number,
): ModelArchitectureTrait {
  const draw = streamDraw(
    input.seed,
    `modelIdentityTrait:${input.key.actorId}:${input.planId}:${input.architectureId}:${definition.id}`,
    [input.key.runSequence, index],
  );
  const variation = (draw * 2 - 1) * maximumVariation;
  const lower = definition.baseStrength * (1 - maximumVariation);
  const upper = definition.baseStrength * (1 + maximumVariation);
  const strength = Math.min(
    upper,
    Math.max(lower, round(definition.baseStrength * (1 + variation))),
  );

  return Object.freeze({
    id: definition.id,
    label: definition.label,
    description: definition.description,
    strength,
    segmentFactors: freezeSegmentFactors(definition),
  });
}

function generatedBenchmarks(
  input: ModelIdentityGeneratorInput,
): BenchmarkVector {
  return freezeVector(input.realizedBenchmarks);
}

export function deriveCompatibilityCapability(
  benchmarks: BenchmarkVector,
): number {
  return round((benchmarks.knowledge + benchmarks.alignment) / 2);
}

/** Create identities from injected definitions, rules, and one seeded stream. */
export function createModelIdentityGenerator(
  catalog: ArchitectureCatalog,
  rules: ModelIdentityGeneratorRules,
): ModelIdentityGenerator {
  const maximumVariation = Number.isFinite(
    rules.maximumTraitVariationFraction,
  )
    ? Math.min(1, Math.max(0, rules.maximumTraitVariationFraction))
    : 0;

  return Object.freeze({
    create: (input: ModelIdentityGeneratorInput): ModelIdentity => {
      const architecture = catalog.get(input.architectureId);
      if (architecture === undefined) {
        throw new Error(`Unknown architecture: ${input.architectureId}`);
      }

      const datasetEffects = freezeDataset(input.dataset);
      const benchmarks = generatedBenchmarks(input);
      const architectureTraits = Object.freeze(
        architecture.traits.map((trait, index) =>
          generatedTrait(trait, input, index, maximumVariation),
        ),
      );
      const earnedPerceptions: PerceptionVector = Object.freeze({
        reliability: 0,
        steerability: 0,
        priceFairness: 0,
      });

      return Object.freeze({
        benchmarks,
        compatibilityCapability: deriveCompatibilityCapability(benchmarks),
        architectureTraits,
        earnedPerceptions,
        datasetEffects,
        provenance: Object.freeze({
          actorId: input.key.actorId,
          runSequence: input.key.runSequence,
          planId: input.planId,
          architectureId: input.architectureId,
          rulesetId: input.rulesetId,
          seed: input.seed,
          dataset: freezeSelection(input.dataset.selection),
        }),
      });
    },
  });
}

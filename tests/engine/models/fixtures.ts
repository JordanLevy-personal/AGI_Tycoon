import type { BenchmarkVector } from '../../../src/engine/training/contracts';
import type {
  ArchitectureDefinition,
  DatasetIdentityEvidence,
  ModelDemandRules,
  ModelIdentityGeneratorInput,
  ModelIdentityGeneratorRules,
  ModelSegment,
} from '../../../src/engine/models/contracts';

export const ARCHITECTURES = [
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
    description: 'A sparse model optimized for cheap high-volume serving.',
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
] as const satisfies readonly ArchitectureDefinition[];

export const GENERATOR_RULES = {
  maximumTraitVariationFraction: 0.05,
} as const satisfies ModelIdentityGeneratorRules;

export const DEMAND_RULES = {
  benchmarkReference: 50,
  segments: {
    developers: {
      benchmarkWeights: {
        knowledge: 0.1,
        reasoning: 0.2,
        coding: 0.8,
        alignment: 0.05,
      },
      perceptionWeights: {
        reliability: 0.05,
        steerability: 0.15,
        priceFairness: 0.05,
      },
    },
    enterprise: {
      benchmarkWeights: {
        knowledge: 0.2,
        reasoning: 0.2,
        coding: 0.1,
        alignment: 0.8,
      },
      perceptionWeights: {
        reliability: 0.25,
        steerability: 0.05,
        priceFairness: 0.1,
      },
    },
    massMarket: {
      benchmarkWeights: {
        knowledge: 0.1,
        reasoning: 0.1,
        coding: 0.1,
        alignment: 0.05,
      },
      perceptionWeights: {
        reliability: 0.1,
        steerability: 0.1,
        priceFairness: 0.3,
      },
    },
  },
} as const satisfies ModelDemandRules;

const NEUTRAL_BENCHMARK_BIAS = {
  knowledge: 1,
  reasoning: 1,
  coding: 1,
  alignment: 1,
} as const;

function dataset(
  corpusId: string,
  segment: ModelSegment,
  segmentFactor: number,
  benchmarkBias: Partial<BenchmarkVector> = {},
): DatasetIdentityEvidence {
  return {
    selection: {
      slices: [{ corpusId, tokensB: 200 }],
      totalTokensB: 200,
      syntheticShare: 0,
    },
    dataQualityFactor: 1.1,
    benchmarkBias: { ...NEUTRAL_BENCHMARK_BIAS, ...benchmarkBias },
    segmentBias: {
      developers: 1,
      enterprise: 1,
      massMarket: 1,
      [segment]: segmentFactor,
    },
  };
}

export function identityInput(
  archetype: 'developer' | 'enterprise' | 'massMarket' = 'developer',
  seed = 42,
  runSequence = 17,
): ModelIdentityGeneratorInput {
  const variants = {
    developer: {
      architectureId: 'developer-transformer',
      realizedBenchmarks: {
        knowledge: 62,
        reasoning: 68,
        coding: 88,
        alignment: 52,
      },
      dataset: dataset('licensed-code', 'developers', 1.3, { coding: 1.1 }),
    },
    enterprise: {
      architectureId: 'audited-dense',
      realizedBenchmarks: {
        knowledge: 72,
        reasoning: 72,
        coding: 52,
        alignment: 88,
      },
      dataset: dataset('publisher-text', 'enterprise', 1.3, {
        alignment: 1.1,
      }),
    },
    massMarket: {
      architectureId: 'efficient-moe',
      realizedBenchmarks: {
        knowledge: 56,
        reasoning: 56,
        coding: 56,
        alignment: 56,
      },
      dataset: dataset('conversation-mix', 'massMarket', 1.35),
    },
  } as const;
  const variant = variants[archetype];
  return {
    seed,
    key: { actorId: 'player', runSequence },
    planId: `plan-${archetype}`,
    rulesetId: 'v0.5.0',
    architectureId: variant.architectureId,
    realizedBenchmarks: variant.realizedBenchmarks,
    dataset: variant.dataset,
  };
}

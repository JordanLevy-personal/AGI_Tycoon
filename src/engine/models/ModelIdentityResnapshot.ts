import type {
  BenchmarkVector,
  DatasetSelection,
} from '../training/contracts.js';
import {
  deriveCompatibilityCapability,
} from './ModelIdentityGenerator.js';
import type {
  DatasetIdentityEvidence,
  ModelArchitectureTrait,
  ModelIdentity,
  ModelIdentityProvenance,
  ModelSegment,
  PerceptionVector,
} from './contracts.js';

export type PosttrainingBenchmarkUpdate = Readonly<
  Pick<BenchmarkVector, 'knowledge' | 'alignment'>
>;

function freezeBenchmarks(vector: BenchmarkVector): BenchmarkVector {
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

function freezeSegmentFactors(
  factors: Readonly<Record<ModelSegment, number>>,
): Readonly<Record<ModelSegment, number>> {
  return Object.freeze({
    developers: factors.developers,
    enterprise: factors.enterprise,
    massMarket: factors.massMarket,
  });
}

function freezeTrait(trait: ModelArchitectureTrait): ModelArchitectureTrait {
  return Object.freeze({
    id: trait.id,
    label: trait.label,
    description: trait.description,
    strength: trait.strength,
    segmentFactors: freezeSegmentFactors(trait.segmentFactors),
  });
}

function freezePerceptions(perceptions: PerceptionVector): PerceptionVector {
  return Object.freeze({
    reliability: perceptions.reliability,
    steerability: perceptions.steerability,
    priceFairness: perceptions.priceFairness,
  });
}

function freezeDatasetEffects(
  evidence: DatasetIdentityEvidence,
): DatasetIdentityEvidence {
  return Object.freeze({
    selection: freezeSelection(evidence.selection),
    dataQualityFactor: evidence.dataQualityFactor,
    benchmarkBias: freezeBenchmarks(evidence.benchmarkBias),
    segmentBias: freezeSegmentFactors(evidence.segmentBias),
  });
}

function freezeProvenance(
  provenance: ModelIdentityProvenance,
): ModelIdentityProvenance {
  return Object.freeze({
    actorId: provenance.actorId,
    runSequence: provenance.runSequence,
    planId: provenance.planId,
    architectureId: provenance.architectureId,
    rulesetId: provenance.rulesetId,
    seed: provenance.seed,
    dataset: freezeSelection(provenance.dataset),
  });
}

/**
 * Replace the two compatibility benchmarks after post-training. Keep all
 * original model evidence, and derive the scalar compatibility value through
 * the same adapter used when the identity was first created.
 */
export function resnapshotPosttrainedIdentity(
  identity: ModelIdentity,
  update: PosttrainingBenchmarkUpdate,
): ModelIdentity {
  const benchmarks = freezeBenchmarks({
    knowledge: update.knowledge,
    reasoning: identity.benchmarks.reasoning,
    coding: identity.benchmarks.coding,
    alignment: update.alignment,
  });

  return Object.freeze({
    benchmarks,
    compatibilityCapability: deriveCompatibilityCapability(benchmarks),
    architectureTraits: Object.freeze(
      identity.architectureTraits.map((trait) => freezeTrait(trait)),
    ),
    earnedPerceptions: freezePerceptions(identity.earnedPerceptions),
    datasetEffects: freezeDatasetEffects(identity.datasetEffects),
    provenance: freezeProvenance(identity.provenance),
  });
}

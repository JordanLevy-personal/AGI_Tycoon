import type {
  BenchmarkId,
  BenchmarkVector,
  BenchmarkWeights,
  DatasetSelection,
} from '../training/contracts.js';
import type { TrainingRunKey } from '../training/TrainingCheckpointRecorder.js';

export type ModelSegment = 'developers' | 'enterprise' | 'massMarket';

export type ModelPerceptionId =
  | 'reliability'
  | 'steerability'
  | 'priceFairness';

export type PerceptionVector = Readonly<Record<ModelPerceptionId, number>>;

export interface ArchitectureTraitDefinition {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly baseStrength: number;
  readonly segmentFactors?: Readonly<Partial<Record<ModelSegment, number>>>;
}

export interface ArchitectureDefinition {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly benchmarkFactors: BenchmarkVector;
  readonly traits: readonly ArchitectureTraitDefinition[];
}

export interface ArchitectureCatalog {
  list(): readonly ArchitectureDefinition[];
  get(id: string): ArchitectureDefinition | undefined;
}

export interface DatasetIdentityEvidence {
  readonly selection: DatasetSelection;
  readonly dataQualityFactor: number;
  readonly benchmarkBias: BenchmarkVector;
  readonly segmentBias: Readonly<Record<ModelSegment, number>>;
}

export interface ModelArchitectureTrait {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly strength: number;
  readonly segmentFactors: Readonly<Record<ModelSegment, number>>;
}

export interface ModelIdentityProvenance {
  readonly actorId: string;
  readonly runSequence: number;
  readonly planId: string;
  readonly architectureId: string;
  readonly rulesetId: string;
  readonly seed: number;
  readonly dataset: DatasetSelection;
}

export interface ModelIdentity {
  readonly benchmarks: BenchmarkVector;
  /** Compatibility value for systems that still consume one capability score. */
  readonly compatibilityCapability: number;
  readonly architectureTraits: readonly ModelArchitectureTrait[];
  readonly earnedPerceptions: PerceptionVector;
  readonly datasetEffects: DatasetIdentityEvidence;
  readonly provenance: ModelIdentityProvenance;
}

export interface ModelIdentityGeneratorRules {
  readonly maximumTraitVariationFraction: number;
}

export interface ModelIdentityGeneratorInput {
  readonly seed: number;
  readonly key: TrainingRunKey;
  readonly planId: string;
  readonly rulesetId: string;
  readonly architectureId: string;
  readonly realizedBenchmarks: BenchmarkVector;
  readonly dataset: DatasetIdentityEvidence;
}

export interface ModelIdentityGenerator {
  create(input: ModelIdentityGeneratorInput): ModelIdentity;
}

export interface SegmentDemandRule {
  readonly benchmarkWeights: BenchmarkWeights;
  /** Curvature of capability utility for this segment. Omitted pure fixtures
   * use one; production rules inject the versioned market exponent. */
  readonly capabilityExponent?: number;
  readonly perceptionWeights: Readonly<Record<ModelPerceptionId, number>>;
}

export interface ModelDemandRules {
  readonly benchmarkReference: number;
  readonly segments: Readonly<Record<ModelSegment, SegmentDemandRule>>;
}

export type DemandStrengthSourceKind =
  | 'benchmark'
  | 'trait'
  | 'dataset'
  | 'perception';

export interface DemandStrengthTerm {
  readonly sourceKind: DemandStrengthSourceKind;
  readonly sourceId: BenchmarkId | ModelPerceptionId | string;
  readonly multiplier: number;
  readonly message: string;
}

export interface SegmentStrengthExplanation {
  readonly segment: ModelSegment;
  readonly strength: number;
  readonly terms: readonly DemandStrengthTerm[];
}

export interface ModelDemandExplanation {
  readonly segments: readonly SegmentStrengthExplanation[];
}

export interface ModelDemandExplainer {
  explain(identity: ModelIdentity): ModelDemandExplanation;
}

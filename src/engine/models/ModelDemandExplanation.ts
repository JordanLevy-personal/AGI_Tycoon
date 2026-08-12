import type {
  BenchmarkId,
  BenchmarkWeights,
} from '../training/contracts';
import type {
  DemandStrengthTerm,
  ModelDemandExplainer,
  ModelDemandExplanation as ModelDemandExplanationResult,
  ModelDemandRules,
  ModelIdentity,
  ModelPerceptionId,
  ModelSegment,
  PerceptionVector,
  SegmentDemandRule,
  SegmentStrengthExplanation,
} from './contracts';

const BENCHMARKS = [
  'knowledge',
  'reasoning',
  'coding',
  'alignment',
] as const satisfies readonly BenchmarkId[];

const PERCEPTIONS = [
  'reliability',
  'steerability',
  'priceFairness',
] as const satisfies readonly ModelPerceptionId[];

const SEGMENTS = [
  'developers',
  'enterprise',
  'massMarket',
] as const satisfies readonly ModelSegment[];

function round(value: number): number {
  return Math.round(value * 1_000_000_000_000) / 1_000_000_000_000;
}

function positiveMultiplier(value: number): number {
  return round(Number.isFinite(value) ? Math.max(0.01, value) : 0.01);
}

function freezeBenchmarkWeights(
  weights: BenchmarkWeights,
): BenchmarkWeights {
  return Object.freeze({
    knowledge: weights.knowledge,
    reasoning: weights.reasoning,
    coding: weights.coding,
    alignment: weights.alignment,
  });
}

function freezePerceptionWeights(
  weights: Readonly<Record<ModelPerceptionId, number>>,
): Readonly<Record<ModelPerceptionId, number>> {
  return Object.freeze({
    reliability: weights.reliability,
    steerability: weights.steerability,
    priceFairness: weights.priceFairness,
  });
}

function freezeSegmentRule(rule: SegmentDemandRule): SegmentDemandRule {
  return Object.freeze({
    benchmarkWeights: freezeBenchmarkWeights(rule.benchmarkWeights),
    capabilityExponent: rule.capabilityExponent,
    perceptionWeights: freezePerceptionWeights(rule.perceptionWeights),
  });
}

function freezeRules(rules: ModelDemandRules): ModelDemandRules {
  return Object.freeze({
    benchmarkReference: rules.benchmarkReference,
    segments: Object.freeze({
      developers: freezeSegmentRule(rules.segments.developers),
      enterprise: freezeSegmentRule(rules.segments.enterprise),
      massMarket: freezeSegmentRule(rules.segments.massMarket),
    }),
  });
}

function freezeTerm(term: DemandStrengthTerm): DemandStrengthTerm {
  return Object.freeze(term);
}

function benchmarkTerms(
  identity: ModelIdentity,
  rule: SegmentDemandRule,
  reference: number,
): readonly DemandStrengthTerm[] {
  const safeReference =
    Number.isFinite(reference) && Math.abs(reference) > Number.EPSILON
      ? Math.abs(reference)
      : 1;
  const weights = BENCHMARKS.map((benchmark) =>
    Number.isFinite(rule.benchmarkWeights[benchmark])
      ? Math.max(0, rule.benchmarkWeights[benchmark])
      : 0,
  );
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
  const exponent =
    Number.isFinite(rule.capabilityExponent) &&
    (rule.capabilityExponent ?? 0) > 0
      ? rule.capabilityExponent!
      : 1;
  return BENCHMARKS.map((benchmark, index) => {
    const normalizedWeight =
      weightTotal > Number.EPSILON
        ? weights[index]! / weightTotal
        : 1 / BENCHMARKS.length;
    const relativePerformance = Math.max(
      0.01,
      identity.benchmarks[benchmark] / safeReference,
    );
    return freezeTerm({
      sourceKind: 'benchmark',
      sourceId: benchmark,
      multiplier: positiveMultiplier(
        relativePerformance ** (normalizedWeight * exponent),
      ),
      message: `${benchmark} benchmark contribution for this segment.`,
    });
  });
}

function traitTerms(
  identity: ModelIdentity,
  segment: ModelSegment,
): readonly DemandStrengthTerm[] {
  return identity.architectureTraits.map((trait) =>
    freezeTerm({
      sourceKind: 'trait',
      sourceId: trait.id,
      multiplier: positiveMultiplier(
        1 + trait.strength * (trait.segmentFactors[segment] - 1),
      ),
      message: `${trait.label} architecture trait contribution for ${segment}.`,
    }),
  );
}

function datasetTerm(
  identity: ModelIdentity,
  segment: ModelSegment,
): DemandStrengthTerm {
  const corpusIds = identity.datasetEffects.selection.slices
    .map((slice) => slice.corpusId)
    .sort((left, right) => left.localeCompare(right));
  const sourceId = corpusIds.length > 0 ? corpusIds.join('+') : 'none';
  return freezeTerm({
    sourceKind: 'dataset',
    sourceId,
    multiplier: positiveMultiplier(identity.datasetEffects.segmentBias[segment]),
    message: `Selected dataset contribution for ${segment}.`,
  });
}

function perceptionTerms(
  perceptions: PerceptionVector,
  rule: SegmentDemandRule,
): readonly DemandStrengthTerm[] {
  return PERCEPTIONS.map((perception) =>
    freezeTerm({
      sourceKind: 'perception',
      sourceId: perception,
      multiplier: positiveMultiplier(
        1 + rule.perceptionWeights[perception] * perceptions[perception],
      ),
      message: `${perception} earned-perception contribution for this segment.`,
    }),
  );
}

function explainSegment(
  identity: ModelIdentity,
  segment: ModelSegment,
  rules: ModelDemandRules,
): SegmentStrengthExplanation {
  const rule = rules.segments[segment];
  const terms = Object.freeze([
    ...benchmarkTerms(identity, rule, rules.benchmarkReference),
    ...traitTerms(identity, segment),
    datasetTerm(identity, segment),
    ...perceptionTerms(identity.earnedPerceptions, rule),
  ]);
  return Object.freeze({
    segment,
    strength: terms.reduce(
      (current, term) => current * term.multiplier,
      1,
    ),
    terms,
  });
}

/** Explain demand as named factors whose product is the reported strength. */
export function createModelDemandExplainer(
  rules: ModelDemandRules,
): ModelDemandExplainer {
  const snapshot = freezeRules(rules);
  return Object.freeze({
    explain: (identity: ModelIdentity): ModelDemandExplanationResult =>
      Object.freeze({
        segments: Object.freeze(
          SEGMENTS.map((segment) =>
            explainSegment(identity, segment, snapshot),
          ),
        ),
      }),
  });
}

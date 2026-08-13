import type {
  CorpusQualityInput,
  CorpusQualityModel,
  CorpusQualityOutcome,
  CorpusQualityReason,
  CorpusSlice,
  DataEconomyRules,
} from './contracts.js';

export type { CorpusQualityOutcome } from './contracts.js';

function finiteNonnegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function clamp(value: number, minimum: number, maximum: number): number {
  if (!Number.isFinite(value)) {
    return minimum;
  }
  return Math.min(maximum, Math.max(minimum, value));
}

function cappedAdd(left: number, right: number): number {
  return left > Number.MAX_VALUE - right ? Number.MAX_VALUE : left + right;
}

function cappedProduct(left: number, right: number): number {
  if (left === 0 || right === 0) {
    return 0;
  }
  return left > Number.MAX_VALUE / right
    ? Number.MAX_VALUE
    : left * right;
}

function canonicalSourceIds(sourceIds: readonly string[]): readonly string[] {
  return Object.freeze(
    [...new Set(sourceIds.filter((sourceId) => sourceId.trim() !== ''))].sort(),
  );
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareNumber(left: number, right: number): number {
  return compareText(String(left), String(right));
}

function selectedSlices(
  input: CorpusQualityInput,
  selectedSourceIds: readonly string[],
): readonly CorpusSlice[] {
  const selected = new Set(selectedSourceIds);
  return [...input.corpus.slices]
    .filter((slice) => selected.has(slice.sourceId))
    .sort((left, right) => {
      const comparisons = [
        compareText(left.sourceId, right.sourceId),
        compareText(left.provenance, right.provenance),
        compareText(left.domain, right.domain),
        compareNumber(left.tokensB, right.tokensB),
        compareNumber(left.quality, right.quality),
        compareNumber(left.freshness, right.freshness),
        compareNumber(left.consentQuality, right.consentQuality),
      ];
      for (const comparison of comparisons) {
        if (comparison !== 0) {
          return comparison;
        }
      }
      return 0;
    });
}

function normalizedRules(rules: DataEconomyRules): DataEconomyRules {
  const maximumQuality = finiteNonnegative(rules.maximumQuality) || 1;
  return {
    minimumQuality: clamp(rules.minimumQuality, 0, maximumQuality),
    maximumQuality,
    freshnessWeight: clamp(rules.freshnessWeight, 0, 1),
    consentWeight: clamp(rules.consentWeight, 0, 1),
    freshRealDataThreshold: clamp(rules.freshRealDataThreshold, 0, 1),
    syntheticShareThreshold: clamp(rules.syntheticShareThreshold, 0, 1),
    maximumCollapseRisk: clamp(rules.maximumCollapseRisk, 0, 1),
  };
}

function weightedAverage(
  slices: readonly CorpusSlice[],
  totalTokensB: number,
  value: (slice: CorpusSlice) => number,
): number {
  if (totalTokensB === 0) {
    return 0;
  }
  const weightedTotal = slices.reduce(
    (sum, slice) =>
      cappedAdd(
        sum,
        cappedProduct(finiteNonnegative(slice.tokensB), value(slice)),
      ),
    0,
  );
  return clamp(weightedTotal / totalTokensB, 0, Number.MAX_VALUE);
}

function ratioExcess(value: number, threshold: number): number {
  if (value <= threshold || threshold >= 1) {
    return 0;
  }
  return clamp((value - threshold) / (1 - threshold), 0, 1);
}

function ratioDeficit(value: number, threshold: number): number {
  if (threshold === 0 || value >= threshold) {
    return 0;
  }
  return clamp((threshold - value) / threshold, 0, 1);
}

function reason(
  code: CorpusQualityReason['code'],
  message: string,
  appliedFactor: number,
): CorpusQualityReason {
  return Object.freeze({ code, message, appliedFactor });
}

function evaluate(input: CorpusQualityInput): CorpusQualityOutcome {
  const rules = normalizedRules(input.rules);
  const selectedSourceIds = canonicalSourceIds(input.selectedSourceIds);
  const slices = selectedSlices(input, selectedSourceIds);
  const totalTokensB = slices.reduce(
    (sum, slice) => cappedAdd(sum, finiteNonnegative(slice.tokensB)),
    0,
  );
  const syntheticSlices = slices.filter(
    (slice) => slice.provenance === 'synthetic',
  );
  const realSlices = slices.filter(
    (slice) => slice.provenance !== 'synthetic',
  );
  const syntheticTokensB = syntheticSlices.reduce(
    (sum, slice) => cappedAdd(sum, finiteNonnegative(slice.tokensB)),
    0,
  );
  const realTokensB = realSlices.reduce(
    (sum, slice) => cappedAdd(sum, finiteNonnegative(slice.tokensB)),
    0,
  );
  const baseQuality = totalTokensB === 0
    ? 0
    : clamp(
        weightedAverage(
          slices,
          totalTokensB,
          (slice) => clamp(slice.quality, 0, rules.maximumQuality),
        ),
        rules.minimumQuality,
        rules.maximumQuality,
      );
  const freshness = clamp(
    weightedAverage(
      slices,
      totalTokensB,
      (slice) => clamp(slice.freshness, 0, 1),
    ),
    0,
    1,
  );
  const consentQuality = clamp(
    weightedAverage(
      slices,
      totalTokensB,
      (slice) => clamp(slice.consentQuality, 0, 1),
    ),
    0,
    1,
  );
  const syntheticShare = totalTokensB > 0
    ? clamp(syntheticTokensB / totalTokensB, 0, 1)
    : 0;
  const realFreshness = clamp(
    weightedAverage(
      realSlices,
      realTokensB,
      (slice) => clamp(slice.freshness, 0, 1),
    ),
    0,
    1,
  );
  const freshRealCoverage = totalTokensB > 0
    ? clamp((realTokensB / totalTokensB) * realFreshness, 0, 1)
    : 0;
  const curationStrength = clamp(input.curationStrength, 0, 1);
  const collapseRisk = clamp(
    rules.maximumCollapseRisk *
      ratioExcess(syntheticShare, rules.syntheticShareThreshold) *
      Math.max(
        ratioDeficit(
          freshRealCoverage,
          rules.freshRealDataThreshold,
        ),
        1 - curationStrength,
      ),
    0,
    rules.maximumCollapseRisk,
  );

  const reasons = Object.freeze([
    reason(
      'freshness',
      'Fresh slices preserve more usable information.',
      1 - rules.freshnessWeight * (1 - freshness),
    ),
    reason(
      'consent-quality',
      'Clear consent preserves the corpus quality that can be used safely.',
      1 - rules.consentWeight * (1 - consentQuality),
    ),
    reason(
      'curation',
      'Curation limits noise in the selected synthetic share.',
      1 - syntheticShare * (1 - curationStrength) * 0.2,
    ),
    reason(
      'synthetic-collapse-risk',
      'Fresh real data and curation limit recursive synthetic collapse.',
      1 - collapseRisk * 0.75,
    ),
  ]);
  const usableQuality = reasons.reduce(
    (quality, currentReason) =>
      cappedProduct(quality, currentReason.appliedFactor),
    baseQuality,
  );
  const usableTokensB = cappedProduct(
    totalTokensB,
    1 - collapseRisk * 0.5,
  );

  return Object.freeze({
    labId: input.corpus.labId,
    selectedSourceIds,
    totalTokensB,
    realTokensB,
    syntheticTokensB,
    usableTokensB,
    baseQuality,
    usableQuality,
    freshness,
    consentQuality,
    collapseRisk,
    reasons,
  });
}

export function createCorpusQualityModel(): CorpusQualityModel {
  return Object.freeze({ evaluate });
}

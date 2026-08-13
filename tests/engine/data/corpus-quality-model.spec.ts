import { describe, expect, it } from 'vitest';
import {
  createCorpusQualityModel,
  type CorpusQualityOutcome,
} from '../../../src/engine/data/CorpusQualityModel';
import {
  corpusQualityInput,
  dataCorpus,
  deepFreeze,
  expectDeepFrozen,
} from './fixtures';

function evaluated(
  overrides: Parameters<typeof corpusQualityInput>[0] = {},
): CorpusQualityOutcome {
  return createCorpusQualityModel().evaluate(corpusQualityInput(overrides));
}

function reconciledQuality(outcome: CorpusQualityOutcome): number {
  return outcome.reasons.reduce(
    (quality, reason) => quality * reason.appliedFactor,
    outcome.baseQuality,
  );
}

describe('v0.6 CorpusQualityModel contract', () => {
  it('evaluates selected provenance slices only and reports consent and freshness', () => {
    const input = corpusQualityInput({
      selectedSourceIds: ['licensed-code', 'fresh-user-feedback'],
    });
    const outcome = createCorpusQualityModel().evaluate(input);

    expect(outcome.selectedSourceIds).toEqual([
      'fresh-user-feedback',
      'licensed-code',
    ]);
    expect(outcome.selectedSourceIds).not.toContain('curated-synthetic');
    expect(outcome.totalTokensB).toBe(100);
    expect(outcome.syntheticTokensB).toBe(0);
    expect(outcome.realTokensB).toBe(100);
    expect(outcome.usableTokensB).toBeGreaterThan(0);
    expect(outcome.usableTokensB).toBeLessThanOrEqual(outcome.totalTokensB);
    expect(outcome.freshness).toBeGreaterThan(0);
    expect(outcome.consentQuality).toBeGreaterThan(0);
    expect(outcome.collapseRisk).toBe(0);
    expect(outcome.reasons.map((reason) => reason.code)).toEqual([
      'freshness',
      'consent-quality',
      'curation',
      'synthetic-collapse-risk',
    ]);
    expect(outcome.reasons.every((reason) => reason.message.trim().length > 0)).toBe(true);
  });

  it('reconciles usable quality exactly from ordered named reason factors', () => {
    const outcome = evaluated();

    expect(outcome.usableQuality).toBe(reconciledQuality(outcome));
    expect(outcome.usableQuality).toBeGreaterThanOrEqual(0);
    expect(outcome.usableQuality).toBeLessThanOrEqual(2);
  });

  it('raises collapse risk and reduces usable quality for stale, weakly curated synthetic dominance', () => {
    const healthy = evaluated();
    const weakCorpus = dataCorpus('player', [
      {
        sourceId: 'stale-public',
        provenance: 'public',
        domain: 'general',
        tokensB: 10,
        quality: 1,
        freshness: 0.05,
        consentQuality: 0.8,
      },
      {
        sourceId: 'recursive-synthetic',
        provenance: 'synthetic',
        domain: 'reasoning',
        tokensB: 190,
        quality: 1.25,
        freshness: 0.7,
        consentQuality: 1,
      },
    ]);
    const weak = evaluated({
      corpus: weakCorpus,
      selectedSourceIds: ['recursive-synthetic', 'stale-public'],
      curationStrength: 0.05,
    });

    expect(weak.collapseRisk).toBeGreaterThan(healthy.collapseRisk);
    expect(weak.usableQuality).toBeLessThan(healthy.usableQuality);
    expect(
      weak.reasons.find((reason) => reason.code === 'synthetic-collapse-risk')
        ?.appliedFactor,
    ).toBeLessThan(1);
  });

  it('keeps curated synthetic data from a strong generator beneficial beside fresh real data', () => {
    const withoutSynthetic = evaluated({
      selectedSourceIds: ['fresh-user-feedback', 'licensed-code'],
    });
    const withSynthetic = evaluated();

    expect(withSynthetic.syntheticTokensB).toBeGreaterThan(0);
    expect(withSynthetic.usableTokensB).toBeGreaterThan(
      withoutSynthetic.usableTokensB,
    );
    expect(withSynthetic.usableQuality).toBeGreaterThanOrEqual(
      withoutSynthetic.usableQuality,
    );
    expect(withSynthetic.collapseRisk).toBeLessThan(0.25);
  });

  it('uses the same law for player and rival corpora', () => {
    const player = evaluated();
    const rival = evaluated({ corpus: dataCorpus('frontiermax') });

    expect({ ...rival, labId: 'player' }).toEqual(player);
  });

  it('is canonical, detached, deeply immutable, and finite for hostile numeric input', () => {
    const original = corpusQualityInput();
    const reordered = deepFreeze({
      ...structuredClone(original),
      corpus: {
        ...structuredClone(original.corpus),
        slices: [...original.corpus.slices].reverse(),
      },
      selectedSourceIds: [...original.selectedSourceIds].reverse(),
    });
    const before = structuredClone(reordered);
    const canonical = createCorpusQualityModel().evaluate(reordered);
    const hostile = evaluated({
      corpus: dataCorpus('player', [
        {
          sourceId: 'invalid',
          provenance: 'synthetic',
          domain: 'general',
          tokensB: Number.POSITIVE_INFINITY,
          quality: Number.NaN,
          freshness: -10,
          consentQuality: Number.POSITIVE_INFINITY,
        },
      ]),
      selectedSourceIds: ['invalid'],
      curationStrength: Number.NaN,
    });

    expect(canonical).toEqual(evaluated());
    expect(reordered).toEqual(before);
    expect(canonical.selectedSourceIds).not.toBe(reordered.selectedSourceIds);
    expectDeepFrozen(canonical);
    for (const value of [
      hostile.totalTokensB,
      hostile.realTokensB,
      hostile.syntheticTokensB,
      hostile.usableTokensB,
      hostile.baseQuality,
      hostile.usableQuality,
      hostile.freshness,
      hostile.consentQuality,
      hostile.collapseRisk,
    ]) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
    }
  });
});

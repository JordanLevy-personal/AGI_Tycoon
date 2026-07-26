import { describe, expect, it } from 'vitest';
import type {
  CrownEndingId,
  EndingEvaluation,
  EndingId,
} from '../../src/engine/types';
import type { GuidanceFocus } from '../../src/engine/guidance/types';
import {
  buildEndingPresentation,
  type EndingPresentationInput,
} from '../../src/ui/endingPresentation';

const CROWNS: CrownEndingId[] = [
  'frontierLab',
  'efficientUtility',
  'openEcosystem',
  'trustedEnterprise',
];

const ALL_ENDINGS: EndingId[] = [
  'bankrupt',
  'operatingCollapse',
  'marketIrrelevance',
  ...CROWNS,
  'alsoRan',
];

const EXPECTED_TITLES: Record<EndingId, string> = {
  bankrupt: 'RUNWAY EXHAUSTED',
  operatingCollapse: 'THE SERVICE DEATH SPIRAL',
  marketIrrelevance: 'THE MARKET MOVED ON',
  frontierLab: 'FRONTIER LAB',
  efficientUtility: 'THE EFFICIENT UTILITY',
  openEcosystem: 'THE OPEN ECOSYSTEM',
  trustedEnterprise: 'THE TRUSTED ENTERPRISE',
  alsoRan: 'A LAB, NOT A LEADER',
};

const GUIDANCE_FOCUSES: readonly GuidanceFocus[] = [
  'frontier',
  'efficiency',
  'open',
  'enterprise',
];

function presentation(
  ending: EndingEvaluation,
  overrides: Partial<EndingPresentationInput> = {},
) {
  return buildEndingPresentation({
    ending,
    quarter: 12,
    marketShare: 0.024,
    trust: 23.6,
    ecosystem: 17.8,
    ...overrides,
  });
}

describe('buildEndingPresentation', () => {
  it.each(ALL_ENDINGS)('has an exhaustive title and metric-rich summary for %s', (primary) => {
    const result = presentation({
      primary,
      achieved: CROWNS.includes(primary as CrownEndingId)
        ? [primary as CrownEndingId]
        : [],
    });

    expect(result.title).toBe(EXPECTED_TITLES[primary]);
    expect(result.summary).toContain('2.4%');
    expect(result.summary).toContain('24');
    expect(result.summary).toContain('18');
  });

  it('marks early terminal failures as closed labs', () => {
    expect(
      presentation(
        { primary: 'bankrupt', achieved: [] },
        { quarter: 4 },
      ).eyebrow,
    ).toBe('LAB CLOSED · Q4');
    expect(
      presentation(
        { primary: 'operatingCollapse', achieved: [] },
        { quarter: 7 },
      ).eyebrow,
    ).toBe('LAB CLOSED · Q7');
  });

  it('marks horizon outcomes as completed runs', () => {
    for (const primary of ['marketIrrelevance', 'alsoRan', ...CROWNS] as EndingId[]) {
      expect(presentation({ primary, achieved: [] }).eyebrow).toBe(
        'RUN COMPLETE · Q12',
      );
    }
  });

  it('assigns failure, warning, and success tones', () => {
    for (const primary of [
      'bankrupt',
      'operatingCollapse',
      'marketIrrelevance',
    ] as EndingId[]) {
      expect(presentation({ primary, achieved: [] }).tone).toBe('failure');
    }
    expect(presentation({ primary: 'alsoRan', achieved: [] }).tone).toBe(
      'warning',
    );
    for (const primary of CROWNS) {
      expect(presentation({ primary, achieved: [primary] }).tone).toBe(
        'success',
      );
    }
  });

  it.each(CROWNS)(
    'presents the emergent %s crown identically regardless of advisory guide',
    (crown) => {
      const ending = { primary: crown, achieved: [crown] } as const;
      const canonicalInput: EndingPresentationInput = {
        ending,
        quarter: 12,
        marketShare: 0.024,
        trust: 23.6,
        ecosystem: 17.8,
      };
      const canonical = buildEndingPresentation(canonicalInput);

      expect(canonical).not.toHaveProperty('intendedPathLabel');
      expect(canonical).not.toHaveProperty('intendedPathResult');
      for (const guidanceFocus of GUIDANCE_FOCUSES) {
        const advisoryInput = { ...canonicalInput, guidanceFocus };
        expect(buildEndingPresentation(advisoryInput)).toEqual(canonical);
      }
    },
  );

  it('makes an empty crown list explicit without grading the last guide', () => {
    const result = presentation({ primary: 'marketIrrelevance', achieved: [] });

    expect(result).not.toHaveProperty('intendedPathLabel');
    expect(result).not.toHaveProperty('intendedPathResult');
    expect(result.crownHeading).toBe('NO CROWNS EARNED');
    expect(result.crownLabels).toEqual([]);
  });

  it('labels every earned crown in evaluation order', () => {
    const result = presentation({
      primary: 'frontierLab',
      achieved: CROWNS,
    });

    expect(result.crownHeading).toBe('CROWNS EARNED');
    expect(result.crownLabels).toEqual([
      'FRONTIER LAB',
      'THE EFFICIENT UTILITY',
      'THE OPEN ECOSYSTEM',
      'THE TRUSTED ENTERPRISE',
    ]);
  });

  it('interpolates failure-specific evidence', () => {
    expect(
      presentation(
        { primary: 'operatingCollapse', achieved: [] },
        {
          quarter: 6,
          marketShare: 0.004,
          trust: 24,
          ecosystem: 7,
        },
      ).summary,
    ).toBe(
      'By Q6, repeated service failures drove trust to 24 and market share to 0.4%. The lab closed with 7 ecosystem.',
    );
    expect(
      presentation(
        { primary: 'marketIrrelevance', achieved: [] },
        { marketShare: 0.013 },
      ).summary,
    ).toContain('held only 1.3% market share and earned no crown');
  });
});

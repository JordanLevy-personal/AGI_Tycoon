import { describe, expect, it } from 'vitest';
import { modelSegmentDemandUtility } from '../../src/engine/_demand';
import { SEGMENTS } from '../../src/engine/constants';
import type { ModelEntity, Segment } from '../../src/engine/types';
import { makeModel } from './fixtures';

const SEGMENT_IDS = Object.keys(SEGMENTS) as Segment[];

function neutralRichModel(capability: number): ModelEntity {
  return makeModel({
    stats: {
      knowledge: capability,
      reasoning: capability,
      coding: capability,
      alignment: capability,
      capability,
      efficiency: 50,
      safety: 50,
    },
    price: 10,
    identity: {
      benchmarks: {
        knowledge: capability,
        reasoning: capability,
        coding: capability,
        alignment: capability,
      },
      compatibilityCapability: capability,
      architectureTraits: [],
      earnedPerceptions: {
        reliability: 0,
        steerability: 0,
        priceFairness: 0,
      },
      datasetEffects: {
        selection: {
          slices: [{ corpusId: 'public-web', tokensB: 200 }],
          totalTokensB: 200,
          syntheticShare: 0,
        },
        dataQualityFactor: 1,
        benchmarkBias: {
          knowledge: 1,
          reasoning: 1,
          coding: 1,
          alignment: 1,
        },
        segmentBias: {
          developers: 1,
          enterprise: 1,
          massMarket: 1,
        },
      },
      provenance: {
        actorId: 'player',
        runSequence: 1,
        planId: 'neutral-parity',
        architectureId: 'balanced-dense',
        rulesetId: 'v0.5.0',
        seed: 505_600,
        dataset: {
          slices: [{ corpusId: 'public-web', tokensB: 200 }],
          totalTokensB: 200,
          syntheticShare: 0,
        },
      },
    },
  });
}

describe('v0.5 rich-model demand compatibility', () => {
  it.each([35, 50, 75, 95])(
    'keeps a neutral %s-point identity on the proven segment utility curve',
    (capability) => {
      const rich = neutralRichModel(capability);
      const legacy = makeModel({
        stats: { ...rich.stats },
        price: rich.price,
      });

      for (const segment of SEGMENT_IDS) {
        expect(
          modelSegmentDemandUtility(rich, segment),
          `${segment} must preserve neutral compatibility utility`,
        ).toBeCloseTo(modelSegmentDemandUtility(legacy, segment), 10);
      }
    },
  );
});

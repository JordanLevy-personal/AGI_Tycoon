import {
  CAPABILITY_DEMAND_EXPONENT,
  DEMAND_GROWTH_PER_TRUST,
  ECOSYSTEM_DEMAND_WEIGHT,
  HYPE_DEMAND_WEIGHT,
  MOMENTUM_RIVAL_SHARE_WEIGHT,
  REFERENCE_PRICE,
  RIVAL_DEMAND_SCALE,
  RIVAL_ALIGNMENT_RATIO,
  RIVAL_KNOWLEDGE_RATIO,
  SEGMENTS,
  SENTIMENT_DEMAND_GROWTH,
  TAM_START,
} from '../constants';
import { benchmarkLeaderHalo, trustedLabHalo } from '../_contest';
import {
  CURRENT_BASE_RULESET,
  type MarketRules,
} from '../core/rules';
import {
  emptySegments,
  modelSegmentDemandUtility,
} from '../_demand';
import type {
  MarketState,
  ModelEntity,
  Rival,
  Segment,
} from '../types';

const SERVABLE_STATUSES = new Set<ModelEntity['status']>([
  'serving',
  'openWeights',
]);

const REFERENCE_CAPABILITY = 50;

export interface RivalMarketContext {
  market: MarketState;
  benchmarkLeaderLab?: string;
  /** Public capability held by the current leader. When supplied, the rival
   * receives the same smooth capability-gap halo as the player. */
  benchmarkLeaderCapability?: number;
  marketRules?: MarketRules;
}

export type RivalMarketLawContext = Pick<
  RivalMarketContext,
  'benchmarkLeaderCapability' | 'marketRules'
>;

export interface RivalMarketFactors {
  portfolio: number;
  hype: number;
  trust: number;
  ecosystem: number;
  sentiment: number;
  momentum: number;
  benchmark: number;
  reliability: number;
  tam: number;
}

/**
 * Since Cycle 1 these numbers are *appeal weights*, not tokens: the contested
 * market (`_contest.ts`) normalizes every actor's appeal against one segment
 * pool to produce the tokens anybody is actually asked to serve. The units are
 * unchanged (M tokens/day of a neutral portfolio) so the levers stay legible,
 * but nothing here is revenue until it has been through the contest.
 */
export interface RivalMarketEstimate {
  tokens: number;
  tokensBySegment: Record<Segment, number>;
  /** Scale-free product quality per segment; 1.0 = capability 50 at $10. */
  qualityBySegment: Record<Segment, number>;
  /** Benchmark-leader x trusted-lab preference multiplier. Deliberately not
   * folded into `tokens`: a halo moves customers between labs, it does not
   * grow the market, so the contest applies it to the split only. */
  halo: number;
  /** Appeal assigned to the strongest offer for each segment. */
  modelDemand: RivalModelDemandAllocation[];
  factors: RivalMarketFactors;
}

export interface RivalModelDemandAllocation {
  modelId: string;
  demandTokens: number;
  demandBySegment: Record<Segment, number>;
}

/**
 * Substitutable market-model seam. Rival policy owns what a lab decides;
 * this interface owns how the resulting portfolio and company state compete.
 */
export interface RivalMarketEstimator {
  estimate(rival: Rival, context: RivalMarketContext): RivalMarketEstimate;
}

function segmentKeys(): Segment[] {
  return Object.keys(SEGMENTS) as Segment[];
}

function servablePortfolio(rival: Rival): ModelEntity[] {
  const models = rival.models.filter((model) =>
    SERVABLE_STATUSES.has(model.status),
  );
  if (models.length > 0) {
    return models;
  }

  const published = rival.models.find((model) => model.name === rival.modelName);
  return published ? [published] : [];
}

function strongestPortfolioModel(
  portfolio: readonly ModelEntity[],
  segment: Segment,
): ModelEntity | undefined {
  let strongest: ModelEntity | undefined;
  let strongestUtility = Number.NEGATIVE_INFINITY;

  for (const model of portfolio) {
    const utility = modelSegmentDemandUtility(model, segment);
    if (
      utility > strongestUtility ||
      (utility === strongestUtility &&
        strongest !== undefined &&
        model.id.localeCompare(strongest.id) < 0)
    ) {
      strongest = model;
      strongestUtility = utility;
    }
  }

  return strongest;
}

function boundedLevelFactor(value: number): number {
  return Math.max(0.5, value);
}

function referenceUtility(segment: Segment): number {
  const config = SEGMENTS[segment];
  const knowledge = REFERENCE_CAPABILITY * RIVAL_KNOWLEDGE_RATIO;
  const alignment = REFERENCE_CAPABILITY * RIVAL_ALIGNMENT_RATIO;
  const score =
    config.knowledgeWeight * knowledge +
    config.alignmentWeight * alignment;
  return (
    (score / REFERENCE_CAPABILITY) **
      (config.capabilityExponent ?? CAPABILITY_DEMAND_EXPONENT) *
    (REFERENCE_PRICE / REFERENCE_PRICE) ** config.elasticity
  );
}

/**
 * Real-portfolio implementation. Each segment chooses the rival's strongest
 * currently servable offer, avoiding a model-spam bonus while allowing a
 * distilled utility model and a premium model to serve different customers.
 */
export const portfolioRivalMarketEstimator: RivalMarketEstimator = {
  estimate(rival, context) {
    const portfolio = servablePortfolio(rival);
    const strongestBySegment = Object.fromEntries(
      segmentKeys().map((segment) => [
        segment,
        strongestPortfolioModel(portfolio, segment),
      ]),
    ) as Record<Segment, ModelEntity | undefined>;
    const rawSegmentUtility = Object.fromEntries(
      segmentKeys().map((segment) => [
        segment,
        SEGMENTS[segment].tamShare *
          ((strongestBySegment[segment]
            ? modelSegmentDemandUtility(
                strongestBySegment[segment],
                segment,
              )
            : 0) /
            referenceUtility(segment)),
      ]),
    ) as Record<Segment, number>;
    const totalUtility = segmentKeys().reduce(
      (sum, segment) => sum + rawSegmentUtility[segment],
      0,
    );
    const marketRules = context.marketRules ?? CURRENT_BASE_RULESET.market;
    const factors: RivalMarketFactors = {
      // A neutral capability-50, price-$10 portfolio evaluates to exactly 1.
      portfolio: totalUtility,
      hype: 1 + (rival.company.hype / 100) * HYPE_DEMAND_WEIGHT,
      trust: boundedLevelFactor(
        1 + (rival.company.trust - 50) * DEMAND_GROWTH_PER_TRUST,
      ),
      ecosystem:
        1 +
        (rival.company.ecosystem / 100) * ECOSYSTEM_DEMAND_WEIGHT,
      sentiment: boundedLevelFactor(
        1 + (rival.company.sentiment - 50) * SENTIMENT_DEMAND_GROWTH,
      ),
      momentum: boundedLevelFactor(
        1 + rival.company.momentum * MOMENTUM_RIVAL_SHARE_WEIGHT,
      ),
      // The same two halo helpers the player's appeal goes through.
      benchmark:
        context.benchmarkLeaderCapability !== undefined
          ? benchmarkLeaderHalo(
              rival.capability - context.benchmarkLeaderCapability,
              marketRules,
            )
          : benchmarkLeaderHalo(
              context.benchmarkLeaderLab === rival.name,
              marketRules,
            ),
      reliability: trustedLabHalo(rival.company.trust, marketRules),
      tam: context.market.tamTokens / TAM_START,
    };
    // Halos are excluded here on purpose — see `RivalMarketEstimate.halo`.
    const commonFactor =
      RIVAL_DEMAND_SCALE *
      factors.tam *
      factors.hype *
      factors.trust *
      factors.ecosystem *
      factors.sentiment *
      factors.momentum;
    const tokensBySegment = Object.fromEntries(
      segmentKeys().map((segment) => [
        segment,
        commonFactor * rawSegmentUtility[segment],
      ]),
    ) as Record<Segment, number>;
    const tokens = segmentKeys().reduce(
      (sum, segment) => sum + tokensBySegment[segment],
      0,
    );
    const demandByModel = new Map<
      string,
      RivalModelDemandAllocation
    >();
    for (const segment of segmentKeys()) {
      const model = strongestBySegment[segment];
      if (!model) {
        continue;
      }
      const allocation = demandByModel.get(model.id) ?? {
        modelId: model.id,
        demandTokens: 0,
        demandBySegment: emptySegments(),
      };
      allocation.demandTokens += tokensBySegment[segment];
      allocation.demandBySegment[segment] += tokensBySegment[segment];
      demandByModel.set(model.id, allocation);
    }
    const modelDemand = [...demandByModel.values()].sort((left, right) =>
      left.modelId.localeCompare(right.modelId),
    );
    const qualityBySegment = Object.fromEntries(
      segmentKeys().map((segment) => [
        segment,
        strongestBySegment[segment]
          ? modelSegmentDemandUtility(strongestBySegment[segment], segment)
          : 0,
      ]),
    ) as Record<Segment, number>;

    return {
      tokens,
      tokensBySegment,
      qualityBySegment,
      halo: factors.benchmark * factors.reliability,
      modelDemand,
      factors,
    };
  },
};

/** Stable function entry point for engine, tests, and future telemetry tools. */
export function estimateRivalDemand(
  rival: Rival,
  market: MarketState,
  benchmarkLeaderLab?: string,
  lawContext: RivalMarketLawContext = {},
): RivalMarketEstimate {
  return portfolioRivalMarketEstimator.estimate(rival, {
    market,
    benchmarkLeaderLab,
    ...lawContext,
  });
}

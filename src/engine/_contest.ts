import {
  DAYS_PER_QUARTER,
  SEGMENTS,
  SEGMENT_ADOPTION_HALF_QUALITY,
  SEGMENT_ADOPTION_RELEASE_PER_DAY,
} from './constants';
import { CURRENT_BASE_RULESET, type MarketRules } from './core/rules';
import type { Segment } from './types';

/**
 * The contested market (Cycle 1).
 *
 * Every serving actor-model puts one *offer* in front of each customer
 * segment. An offer carries two numbers:
 *
 * - `appeal`, the actor's own demand math (installed base, capability, price,
 *   hype, ecosystem, momentum, sentiment, and the competitive halos). It is a
 *   share weight, not a token count.
 * - `quality`, the scale-free product score for that segment (1.0 = a
 *   capability-50 model at the reference price). Quality sizes the market;
 *   appeal divides it.
 *
 * The segment pool is `min(total appeal, TAM x adoption)`: labs together never
 * sell more than the addressable market absorbs, and once they collectively
 * ask for more, every extra token one lab wins is a token another lab loses.
 * The whole pool is then split by `appeal^MARKET_CONTEST_SHARPNESS` *per lab*
 * — a lab's offers are pooled first, so a portfolio is neither a spam bonus
 * nor a self-inflicted split — and handed back to its offers pro rata. Share
 * is zero-sum by construction and conservation is exact.
 */

/** One servable offer in one actor's portfolio. */
export interface MarketOffer {
  actorId: string;
  modelId: string;
  /** Organic appeal per segment, before the competitive halos. Never
   * negative. This is what the market would ask for uncontested, so it also
   * bounds the pool: halos move customers, they do not conjure them. */
  appealBySegment: Record<Segment, number>;
  /** Scale-free product quality per segment; sizes the addressable pool. */
  qualityBySegment: Record<Segment, number>;
  /** Preference multiplier from `competitiveHaloMultiplier`. Splits the pool,
   * never grows it. Defaults to 1. */
  halo?: number;
}

/** What one offer is asked to serve today, in M tokens/day. */
export interface MarketOfferAllocation {
  actorId: string;
  modelId: string;
  tokens: number;
  tokensBySegment: Record<Segment, number>;
}

export interface ContestedMarketInput {
  offers: readonly MarketOffer[];
  /** TAM in M tokens per quarter. */
  tamTokens: number;
  /** Yesterday's adoption per segment — the ratchet's memory. */
  adoption?: Record<Segment, number>;
  /**
   * Cycle 3: a seeded, mean-preserving multiplier on how much of a segment the
   * market can absorb *today*. Customers arrive in a lumpy stream. It scales
   * the addressable side only, never what labs asked for, so the pool is still
   * bounded by requested demand and conservation is still exact — the pool is
   * wobbled, then split.
   */
  demandWobble?: (segment: Segment) => number;
}

export interface ContestedMarketOutcome {
  /** Today's contested pool per segment, in M tokens/day. */
  poolBySegment: Record<Segment, number>;
  /** Today's adoption per segment, after the ratchet. Store it for tomorrow. */
  adoption: Record<Segment, number>;
  /** Best available product quality per segment — what sized the pool. */
  frontierQuality: Record<Segment, number>;
  allocations: MarketOfferAllocation[];
}

/**
 * Preference from public capability distance to the benchmark leader.
 *
 * The boolean input remains as a compatibility adapter for callers that have
 * not yet supplied a public capability gap. New rule-aware paths use the
 * numeric form, which is continuous and bounded between one and the published
 * maximum.
 */
export function benchmarkLeaderHalo(
  capabilityGap: number | boolean,
  marketRules: MarketRules = CURRENT_BASE_RULESET.market,
): number {
  if (typeof capabilityGap === 'boolean') {
    return capabilityGap ? marketRules.benchmarkHaloMax : 1;
  }
  if (marketRules.benchmarkHaloRange <= 0) {
    return capabilityGap >= 0 ? marketRules.benchmarkHaloMax : 1;
  }
  const progress = _smoothstep(
    (capabilityGap + marketRules.benchmarkHaloRange) /
      marketRules.benchmarkHaloRange,
  );
  return 1 + (marketRules.benchmarkHaloMax - 1) * progress;
}

/** Reliability preference across the configured public trust band. */
export function trustedLabHalo(
  trust: number,
  marketRules: MarketRules = CURRENT_BASE_RULESET.market,
): number {
  if (marketRules.trustHaloRange <= 0) {
    return trust >= marketRules.trustHaloCenter
      ? marketRules.trustHaloMax
      : 1;
  }
  const lower = marketRules.trustHaloCenter - marketRules.trustHaloRange / 2;
  const progress = _smoothstep((trust - lower) / marketRules.trustHaloRange);
  return 1 + (marketRules.trustHaloMax - 1) * progress;
}

/**
 * The one halo every actor's appeal is multiplied by. Player and rival paths
 * both call this; there is no display-only variant.
 */
export function competitiveHaloMultiplier(input: {
  benchmarkLeader?: boolean;
  capabilityGap?: number;
  trust: number;
  marketRules?: MarketRules;
}): number {
  const marketRules = input.marketRules ?? CURRENT_BASE_RULESET.market;
  const benchmark =
    input.capabilityGap !== undefined
      ? benchmarkLeaderHalo(input.capabilityGap, marketRules)
      : benchmarkLeaderHalo(input.benchmarkLeader ?? false, marketRules);
  return benchmark * trustedLabHalo(input.trust, marketRules);
}

/** Addressable fraction of a segment's TAM at a given frontier quality. */
export function segmentAdoptionTarget(frontierQuality: number): number {
  const quality = Math.max(0, frontierQuality);
  if (quality === 0) {
    return 0;
  }
  return quality / (quality + SEGMENT_ADOPTION_HALF_QUALITY);
}

/** Adoption rises the day it is earned and only leaks back down. */
export function advanceSegmentAdoption(current: number, target: number): number {
  const held = Math.max(0, current);
  if (target >= held) {
    return target;
  }
  return held + (target - held) * SEGMENT_ADOPTION_RELEASE_PER_DAY;
}

export function resolveContestedMarket(
  input: ContestedMarketInput,
  marketRules: MarketRules = CURRENT_BASE_RULESET.market,
): ContestedMarketOutcome {
  const poolBySegment = emptySegmentRecord();
  const adoption = emptySegmentRecord();
  const frontierQuality = emptySegmentRecord();
  const allocations = input.offers.map((offer) => ({
    actorId: offer.actorId,
    modelId: offer.modelId,
    tokens: 0,
    tokensBySegment: emptySegmentRecord(),
  }));

  for (const segment of _segmentKeys()) {
    const pool = _segmentPool(input, segment, frontierQuality, adoption);
    poolBySegment[segment] = pool;
    if (pool <= 0) {
      continue;
    }

    // Labs contest each other, not their own shelf. Appeal is pooled per actor
    // before the sharpness curve — so shipping the same demand as one model or
    // three neither helps nor hurts — and the winnings come back pro rata.
    const actorAppeal = new Map<string, number>();
    for (const offer of input.offers) {
      const appeal = Math.max(0, offer.appealBySegment[segment]);
      actorAppeal.set(
        offer.actorId,
        (actorAppeal.get(offer.actorId) ?? 0) + appeal,
      );
    }
    const actorHalo = new Map(
      input.offers.map((offer) => [offer.actorId, offer.halo ?? 1] as const),
    );
    let weightTotal = 0;
    const actorWeight = new Map<string, number>();
    for (const [actorId, appeal] of actorAppeal) {
      const weight = _contestWeight(
        appeal * (actorHalo.get(actorId) ?? 1),
        marketRules.contestSharpness,
      );
      actorWeight.set(actorId, weight);
      weightTotal += weight;
    }
    if (weightTotal <= 0) {
      continue;
    }

    for (let index = 0; index < allocations.length; index += 1) {
      const offer = input.offers[index]!;
      const actorId = offer.actorId;
      const actorTokens =
        (pool * (actorWeight.get(actorId) ?? 0)) / weightTotal;
      const appeal = Math.max(0, offer.appealBySegment[segment]);
      const actorTotal = actorAppeal.get(actorId) ?? 0;
      const tokens = actorTotal > 0 ? (actorTokens * appeal) / actorTotal : 0;
      allocations[index]!.tokensBySegment[segment] = tokens;
      allocations[index]!.tokens += tokens;
    }
  }

  return { poolBySegment, adoption, frontierQuality, allocations };
}

/** Segment demand the market can absorb today, capped by what labs asked for. */
function _segmentPool(
  input: ContestedMarketInput,
  segment: Segment,
  frontierQuality: Record<Segment, number>,
  adoption: Record<Segment, number>,
): number {
  const quality = input.offers.reduce(
    (best, offer) => Math.max(best, offer.qualityBySegment[segment]),
    0,
  );
  frontierQuality[segment] = quality;
  adoption[segment] = advanceSegmentAdoption(
    input.adoption?.[segment] ?? 0,
    segmentAdoptionTarget(quality),
  );

  const wobble = Math.max(0, input.demandWobble?.(segment) ?? 1);
  const addressable =
    ((Math.max(0, input.tamTokens) * SEGMENTS[segment].tamShare) /
      DAYS_PER_QUARTER) *
    adoption[segment] *
    wobble;
  const requested = input.offers.reduce(
    (sum, offer) => sum + Math.max(0, offer.appealBySegment[segment]),
    0,
  );
  return Math.min(requested, addressable);
}

function _contestWeight(appeal: number, sharpness: number): number {
  const bounded = Math.max(0, appeal);
  return bounded === 0 ? 0 : bounded ** Math.max(0, sharpness);
}

function _smoothstep(value: number): number {
  const bounded = Math.max(0, Math.min(1, value));
  return bounded * bounded * (3 - 2 * bounded);
}

export function emptySegmentRecord(): Record<Segment, number> {
  return { developers: 0, enterprise: 0, massMarket: 0 };
}

function _segmentKeys(): Segment[] {
  return Object.keys(SEGMENTS) as Segment[];
}

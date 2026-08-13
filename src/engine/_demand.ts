import {
  CAPABILITY_DEMAND_EXPONENT,
  CHURN_PER_UNSERVED,
  DAYS_PER_QUARTER,
  DEMAND_SWITCH_RATE,
  DEMAND_SWITCH_SHARPNESS,
  DEMAND_GROWTH_PER_CAPABILITY,
  DEMAND_GROWTH_PER_TRUST,
  ECOSYSTEM_DEMAND_WEIGHT,
  GPU_OPEX_PER_QUARTER,
  HYPE_DEMAND_WEIGHT,
  MOMENTUM_DEMAND_WEIGHT,
  REFERENCE_PARAMS_B,
  REFERENCE_PRICE,
  SEGMENTS,
  SENTIMENT_DEMAND_GROWTH,
  TOKENS_PER_GPU_QUARTER,
} from './constants';
import { CURRENT_BASE_RULESET } from './core/rules';
import { explainRichModelDemand } from './modelLab/ModelLaboratory';
import type { DemandFactors, ModelEntity, Segment } from './types';

export interface DailyServingInput {
  models: ModelEntity[];
  freeGpus: number;
  hype: number;
  ecosystem: number;
  trust: number;
  sentiment: number;
  momentum: number;
  inferenceThroughput: number;
  tamGrowthPerQuarter: number;
  suppressDemandEvolutionIds?: Set<string>;
  /** Tokens the contested market actually asked each model to serve today.
   * Absent (unit tests, tools) means "nobody else is competing": the model's
   * own uncontested demand estimate stands. */
  requestedBySegment?: ReadonlyMap<string, Record<Segment, number>>;
}

/** One model's requested serving load, independent of how demand was created.
 * Player demand and autonomous-rival demand both pass through this seam. */
export interface ServingCapacityRequest {
  modelId: string;
  demandTokens: number;
  perGpuDaily: number;
  price: number;
}

/** Capacity-constrained realization of one model's requested load. */
export interface ServingCapacityAllocation {
  modelId: string;
  demandTokens: number;
  servedTokens: number;
  unservedTokens: number;
  unservedRatio: number;
  revenue: number;
  gpusUsed: number;
  cost: number;
}

export interface ServingCapacityOutcome {
  models: ServingCapacityAllocation[];
  demandTokens: number;
  servedTokens: number;
  degradation: number;
  /** GPUs the requested book would have needed at full service.
   *
   * The honest name for "how big a fleet did today ask for". Deliberately kept
   * rather than left to be re-derived as `gpusUsed / (1 - degradation)`, which
   * collapses to zero exactly when a lab served nothing — the case that made a
   * rival's serving forecast invisible to its own allocator for two cycles. */
  gpusRequested: number;
}

export interface DailyModelServing {
  modelId: string;
  demandTokens: number;
  servedTokens: number;
  unservedRatio: number;
  revenue: number;
  gpusUsed: number;
  cost: number;
  demandFactors: DemandFactors;
  nextDemandBase: number;
  nextDemandMix: Record<Segment, number>;
  demandBySegment: Record<Segment, number>;
  servedBySegment: Record<Segment, number>;
}

export interface DailyServingOutcome {
  models: DailyModelServing[];
  demandTokens: number;
  servedTokens: number;
  degradation: number;
  /** GPUs the requested book would have needed at full service. */
  gpusRequested: number;
}

export function demandSwitchingDeltas(models: ModelEntity[]): Map<string, Record<Segment, number>> {
  const result = new Map<string, Record<Segment, number>>();
  if (models.length < 2) {
    return result;
  }

  for (const model of models) {
    result.set(model.id, emptySegments());
  }

  for (const segment of segmentKeys()) {
    const pools = models.map((model) => ({
      model,
      pool: model.demandBase * normalizedDemandMix(model.demandMix)[segment],
      utility: modelSegmentDemandUtility(model, segment),
    }));
    const segmentPool = pools.reduce((sum, item) => sum + item.pool, 0);
    const minUtility = Math.min(...pools.map((item) => item.utility));
    const maxUtility = Math.max(...pools.map((item) => item.utility));
    const targetWeightTotal = pools.reduce(
      (sum, item) => sum + item.utility ** DEMAND_SWITCH_SHARPNESS,
      0,
    );

    if (segmentPool <= 0 || targetWeightTotal <= 0 || maxUtility - minUtility < 1e-12) {
      continue;
    }

    for (const item of pools) {
      const targetShare = item.utility ** DEMAND_SWITCH_SHARPNESS / targetWeightTotal;
      const move =
        (DEMAND_SWITCH_RATE / DAYS_PER_QUARTER) * (targetShare * segmentPool - item.pool);
      result.get(item.model.id)![segment] += move;
    }
  }

  return result;
}

/**
 * Resolve finite inference capacity against already-estimated model demand.
 *
 * This deliberately does not know where demand came from or mutate a model.
 * A single market-wide service ratio waterfills capacity across every request,
 * preventing one model from starving while another's serving GPUs sit idle.
 */
export function allocateServingCapacity(
  requests: readonly ServingCapacityRequest[],
  freeGpus: number,
): ServingCapacityOutcome {
  const normalizedFreeGpus = Math.max(0, freeGpus);
  const totalDemand = requests.reduce(
    (sum, request) => sum + Math.max(0, request.demandTokens),
    0,
  );
  const totalGpusNeeded = requests.reduce((sum, request) => {
    const demandTokens = Math.max(0, request.demandTokens);
    return sum + (request.perGpuDaily > 0 ? demandTokens / request.perGpuDaily : 0);
  }, 0);
  const serviceRatio =
    totalGpusNeeded > 0
      ? Math.min(1, normalizedFreeGpus / totalGpusNeeded)
      : 1;
  const effectiveServiceRatio = serviceRatio > 0.999999 ? 1 : serviceRatio;
  let servedTokens = 0;

  const models = requests.map((request) => {
    const demandTokens = Math.max(0, request.demandTokens);
    const served =
      request.perGpuDaily > 0
        ? effectiveServiceRatio * demandTokens
        : 0;
    const gpusUsed =
      request.perGpuDaily > 0
        ? served / request.perGpuDaily
        : 0;
    const unservedTokens = Math.max(0, demandTokens - served);
    const unservedRatio =
      demandTokens > 0 ? unservedTokens / demandTokens : 0;
    servedTokens += served;

    return {
      modelId: request.modelId,
      demandTokens,
      servedTokens: served,
      unservedTokens,
      unservedRatio,
      revenue: served * request.price,
      gpusUsed,
      cost: (gpusUsed * GPU_OPEX_PER_QUARTER) / DAYS_PER_QUARTER,
    };
  });

  return {
    models,
    demandTokens: totalDemand,
    servedTokens,
    degradation:
      totalDemand > 0 ? (totalDemand - servedTokens) / totalDemand : 0,
    gpusRequested: totalGpusNeeded,
  };
}

export function computeDailyServing(input: DailyServingInput): DailyServingOutcome {
  const demand = input.models.map((model) => ({
    model,
    demandBySegment:
      input.requestedBySegment?.get(model.id) ??
      (input.requestedBySegment
        ? emptySegments()
        : dailyDemandBySegment(model, input.hype, input.ecosystem)),
  }));
  const demandWithTotals = demand.map((item) => ({
    ...item,
    demandTokens: sumSegments(item.demandBySegment),
  }));

  const capacity = allocateServingCapacity(
    demandWithTotals.map(({ model, demandTokens }) => ({
      modelId: model.id,
      demandTokens,
      perGpuDaily: perGpuDailyThroughput(
        model,
        input.inferenceThroughput,
      ),
      price: model.price,
    })),
    input.freeGpus,
  );
  const capacityByModel = new Map(
    capacity.models.map((model) => [model.modelId, model] as const),
  );
  const models = demandWithTotals.map(({ model, demandTokens, demandBySegment }) => {
    const allocation = capacityByModel.get(model.id);
    const served = allocation?.servedTokens ?? 0;
    const gpusUsed = allocation?.gpusUsed ?? 0;
    const unservedRatio =
      allocation?.unservedRatio ?? (demandTokens > 0 ? 1 : 0);
    const evolution = evolveDemand(
      model,
      unservedRatio,
      input.trust,
      input.tamGrowthPerQuarter,
      input.sentiment,
      input.momentum,
    );
    const suppressEvolution = input.suppressDemandEvolutionIds?.has(model.id) ?? false;

    return {
      modelId: model.id,
      demandTokens,
      servedTokens: served,
      unservedRatio,
      revenue: allocation?.revenue ?? 0,
      gpusUsed,
      cost: allocation?.cost ?? 0,
      demandFactors: evolution.factors,
      nextDemandBase: suppressEvolution ? model.demandBase : evolution.nextDemandBase,
      nextDemandMix: suppressEvolution ? model.demandMix : evolution.nextDemandMix,
      demandBySegment,
      servedBySegment: scaleSegments(
        demandBySegment,
        demandTokens > 0 ? served / demandTokens : 0,
      ),
    };
  });

  return {
    models,
    demandTokens: capacity.demandTokens,
    servedTokens: capacity.servedTokens,
    degradation: capacity.degradation,
    gpusRequested: capacity.gpusRequested,
  };
}

export function dailyDemandTokens(model: ModelEntity, hype: number, ecosystem: number): number {
  return sumSegments(dailyDemandBySegment(model, hype, ecosystem));
}

export function dailyDemandBySegment(
  model: ModelEntity,
  hype: number,
  ecosystem: number,
): Record<Segment, number> {
  const hypeFactor = 1 + (hype / 100) * HYPE_DEMAND_WEIGHT;
  const ecoFactor = 1 + (ecosystem / 100) * ECOSYSTEM_DEMAND_WEIGHT;
  const mix = normalizedDemandMix(model.demandMix);
  const effectiveDemandBase =
    model.status === 'openWeights' && model.demandRamp && model.demandRamp.remaining < 0
      ? Math.max(0, model.demandBase + model.demandRamp.remaining)
      : model.demandBase;
  const demand = emptySegments();

  for (const segment of segmentKeys()) {
    demand[segment] =
      ((model.demandBase * mix[segment]) / DAYS_PER_QUARTER) *
      (effectiveDemandBase / Math.max(model.demandBase, 1)) *
      modelSegmentDemandUtility(model, segment) *
      hypeFactor *
      ecoFactor;
  }

  return demand;
}

export function modelSegmentDemandUtility(model: ModelEntity, segment: Segment): number {
  const config = SEGMENTS[segment];
  const price = Math.max(model.price, 0.01);
  return (
    modelSegmentProductQuality(model, segment) *
    (REFERENCE_PRICE / price) ** config.elasticity
  );
}

/**
 * Product quality without commercial terms.
 *
 * Legacy demand multiplies this value by ModelEntity.price above. The v0.6
 * user market instead multiplies it by the immutable subscription terms that
 * a cohort can actually accept. Keeping the two parts separate prevents a
 * stale model list price from changing allocation without changing billing.
 */
export function modelSegmentProductQuality(
  model: ModelEntity,
  segment: Segment,
): number {
  const config = SEGMENTS[segment];
  if (model.identity) {
    const explanation =
      model.demandExplanation ??
      explainRichModelDemand(model.identity, CURRENT_BASE_RULESET.modelLab);
    const strength =
      explanation.segments.find((entry) => entry.segment === segment)
        ?.strength ?? 1;
    return strength;
  }
  const score = segmentScore(model, segment);
  const appeal =
    (Math.max(1, score) / 50) **
    (config.capabilityExponent ?? CAPABILITY_DEMAND_EXPONENT);
  return appeal * (model.segmentBias?.[segment] ?? 1);
}

export function perGpuDailyThroughput(
  model: ModelEntity,
  inferenceThroughput: number,
): number {
  return (
    (TOKENS_PER_GPU_QUARTER / DAYS_PER_QUARTER) *
    (model.stats.efficiency / 50) *
    inferenceThroughput *
    (REFERENCE_PARAMS_B / model.paramsB)
  );
}

export function evolveDemandBase(
  model: ModelEntity,
  unservedRatio: number,
  trust: number,
  tamGrowthPerQuarter = 0,
  sentiment = 50,
  momentum = 0,
): number {
  return evolveDemand(model, unservedRatio, trust, tamGrowthPerQuarter, sentiment, momentum)
    .nextDemandBase;
}

export function evolveDemand(
  model: ModelEntity,
  unservedRatio: number,
  trust: number,
  tamGrowthPerQuarter = 0,
  sentiment = 50,
  momentum = 0,
): {
  nextDemandBase: number;
  nextDemandMix: Record<Segment, number>;
  factors: DemandFactors;
} {
  const mix = normalizedDemandMix(model.demandMix);
  const churn = 1 - (CHURN_PER_UNSERVED * unservedRatio) / DAYS_PER_QUARTER;
  const trustGrowth =
    (1 + DEMAND_GROWTH_PER_TRUST * (trust - 50)) ** (1 / DAYS_PER_QUARTER);
  const adoption = (1 + tamGrowthPerQuarter) ** (1 / DAYS_PER_QUARTER);
  const sentimentEdge = sentiment > 60 || sentiment < 40 ? sentiment - 50 : 0;
  const sentimentGrowth = (1 + SENTIMENT_DEMAND_GROWTH * sentimentEdge) ** (1 / DAYS_PER_QUARTER);
  const momentumGrowth = (1 + momentum * MOMENTUM_DEMAND_WEIGHT) ** (1 / DAYS_PER_QUARTER);
  const nextBySegment = emptySegments();
  let nextDemandBase = 0;
  let weightedGrowth = 0;
  let poolTotal = 0;

  for (const segment of segmentKeys()) {
    const pool = model.demandBase * mix[segment];
    const growth =
      (1 + DEMAND_GROWTH_PER_CAPABILITY * (segmentScore(model, segment) - 50)) **
      (1 / DAYS_PER_QUARTER);
    const next = pool * churn * growth * trustGrowth * adoption * sentimentGrowth * momentumGrowth;
    nextBySegment[segment] = next;
    nextDemandBase += next;
    weightedGrowth += pool * growth;
    poolTotal += pool;
  }

  return {
    nextDemandBase,
    nextDemandMix: nextDemandBase > 0 ? normalizeFromTotals(nextBySegment) : mix,
    factors: {
      churn,
      capability: poolTotal > 0 ? weightedGrowth / poolTotal : 1,
      trust: trustGrowth,
      adoption,
      sentiment: sentimentGrowth,
      momentum: momentumGrowth,
    },
  };
}

export function demandFactors(
  model: ModelEntity,
  unservedRatio: number,
  trust: number,
  tamGrowthPerQuarter = 0,
  sentiment = 50,
  momentum = 0,
): DemandFactors {
  return evolveDemand(model, unservedRatio, trust, tamGrowthPerQuarter, sentiment, momentum).factors;
}

export function defaultDemandMix(): Record<Segment, number> {
  return { developers: 0.3, enterprise: 0.3, massMarket: 0.4 };
}

export function normalizedDemandMix(
  mix: Record<Segment, number> | undefined,
): Record<Segment, number> {
  return normalizeFromTotals(mix ?? defaultDemandMix());
}

export function normalizeFromTotals(values: Record<Segment, number>): Record<Segment, number> {
  const total = sumSegments(values);
  if (total <= 0) {
    return defaultDemandMix();
  }

  return {
    developers: values.developers / total,
    enterprise: values.enterprise / total,
    massMarket: values.massMarket / total,
  };
}

export function emptySegments(): Record<Segment, number> {
  return { developers: 0, enterprise: 0, massMarket: 0 };
}

export function scaleSegments(
  values: Record<Segment, number>,
  factor: number,
): Record<Segment, number> {
  return {
    developers: values.developers * factor,
    enterprise: values.enterprise * factor,
    massMarket: values.massMarket * factor,
  };
}

export function addSegmentsInto(
  target: Record<Segment, number>,
  values: Record<Segment, number>,
): void {
  target.developers += values.developers;
  target.enterprise += values.enterprise;
  target.massMarket += values.massMarket;
}

export function segmentScore(model: ModelEntity, segment: Segment): number {
  const config = SEGMENTS[segment];
  return (
    config.knowledgeWeight * model.stats.knowledge +
    config.alignmentWeight * model.stats.alignment
  );
}

export function sumSegments(values: Record<Segment, number>): number {
  return segmentKeys().reduce((sum, segment) => sum + values[segment], 0);
}

function segmentKeys(): Segment[] {
  return Object.keys(SEGMENTS) as Segment[];
}

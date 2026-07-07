import {
  CAPABILITY_DEMAND_EXPONENT,
  CHURN_PER_UNSERVED,
  DAYS_PER_QUARTER,
  DEMAND_GROWTH_PER_CAPABILITY,
  DEMAND_GROWTH_PER_TRUST,
  ECOSYSTEM_DEMAND_WEIGHT,
  GPU_OPEX_PER_QUARTER,
  HYPE_DEMAND_WEIGHT,
  PRICE_ELASTICITY,
  REFERENCE_PARAMS_B,
  REFERENCE_PRICE,
  TOKENS_PER_GPU_QUARTER,
} from './constants';
import type { DemandFactors, ModelEntity } from './types';

export interface DailyServingInput {
  models: ModelEntity[];
  freeGpus: number;
  hype: number;
  ecosystem: number;
  trust: number;
  inferenceThroughput: number;
  tamGrowthPerQuarter: number;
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
}

export interface DailyServingOutcome {
  models: DailyModelServing[];
  demandTokens: number;
  servedTokens: number;
  degradation: number;
}

export function computeDailyServing(input: DailyServingInput): DailyServingOutcome {
  const demand = input.models.map((model) => ({
    model,
    demandTokens: dailyDemandTokens(model, input.hype, input.ecosystem),
  }));
  const totalDemand = demand.reduce((sum, item) => sum + item.demandTokens, 0);

  // Waterfill: scarcity is one market-wide experience. Solve for a single
  // service ratio r so no model starves while another's GPUs sit idle —
  // Σ (r × demand_i / perGpuDaily_i) = freeGpus.
  const totalGpusNeeded = demand.reduce((sum, { model, demandTokens }) => {
    const perGpuDaily = perGpuDailyThroughput(model, input.inferenceThroughput);
    return sum + (perGpuDaily > 0 ? demandTokens / perGpuDaily : 0);
  }, 0);
  const serviceRatio = totalGpusNeeded > 0 ? Math.min(1, input.freeGpus / totalGpusNeeded) : 1;

  let servedTokens = 0;
  const models = demand.map(({ model, demandTokens }) => {
    const perGpuDaily = perGpuDailyThroughput(model, input.inferenceThroughput);
    const served = perGpuDaily > 0 ? serviceRatio * demandTokens : 0;
    const gpusUsed = perGpuDaily > 0 ? served / perGpuDaily : 0;
    const unservedRatio = demandTokens > 0 ? (demandTokens - served) / demandTokens : 0;
    const factors = demandFactors(model, unservedRatio, input.trust, input.tamGrowthPerQuarter);
    const nextDemandBase =
      model.demandBase * factors.churn * factors.capability * factors.trust * factors.adoption;
    servedTokens += served;

    return {
      modelId: model.id,
      demandTokens,
      servedTokens: served,
      unservedRatio,
      revenue: served * model.price,
      gpusUsed,
      cost: (gpusUsed * GPU_OPEX_PER_QUARTER) / DAYS_PER_QUARTER,
      demandFactors: factors,
      nextDemandBase,
    };
  });

  return {
    models,
    demandTokens: totalDemand,
    servedTokens,
    degradation: totalDemand > 0 ? (totalDemand - servedTokens) / totalDemand : 0,
  };
}

export function dailyDemandTokens(model: ModelEntity, hype: number, ecosystem: number): number {
  const price = Math.max(model.price, 0.01);
  return (
    (model.demandBase / DAYS_PER_QUARTER) *
    (Math.max(1, model.stats.capability) / 50) ** CAPABILITY_DEMAND_EXPONENT *
    (REFERENCE_PRICE / price) ** PRICE_ELASTICITY *
    (1 + (hype / 100) * HYPE_DEMAND_WEIGHT) *
    (1 + (ecosystem / 100) * ECOSYSTEM_DEMAND_WEIGHT)
  );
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
): number {
  const factors = demandFactors(model, unservedRatio, trust, tamGrowthPerQuarter);
  return model.demandBase * factors.churn * factors.capability * factors.trust * factors.adoption;
}

export function demandFactors(
  model: ModelEntity,
  unservedRatio: number,
  trust: number,
  tamGrowthPerQuarter = 0,
): DemandFactors {
  const churn = 1 - (CHURN_PER_UNSERVED * unservedRatio) / DAYS_PER_QUARTER;
  const capabilityGrowth =
    (1 + DEMAND_GROWTH_PER_CAPABILITY * (model.stats.capability - 50)) **
    (1 / DAYS_PER_QUARTER);
  const trustGrowth =
    (1 + DEMAND_GROWTH_PER_TRUST * (trust - 50)) ** (1 / DAYS_PER_QUARTER);
  const adoption = (1 + tamGrowthPerQuarter) ** (1 / DAYS_PER_QUARTER);
  return {
    churn,
    capability: capabilityGrowth,
    trust: trustGrowth,
    adoption,
  };
}

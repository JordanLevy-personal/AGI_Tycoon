import {
  BASE_TOKENS_PER_UNIT,
  CHURN_PER_UNSERVED,
  DEMAND_GROWTH_PER_CAPABILITY,
  DEMAND_GROWTH_PER_TRUST,
  ECOSYSTEM_DEMAND_WEIGHT,
  HYPE_DEMAND_WEIGHT,
  PRICE_ELASTICITY,
  REFERENCE_PRICE,
} from './constants';
import type { ModelEntity } from './types';

export interface ServingOutcome {
  demandTokens: number;
  servedTokens: number;
  unservedRatio: number;
  nextDemandBase: number;
}

export function computeServing(
  model: ModelEntity,
  hype: number,
  inferenceThroughputMult: number,
  ecosystem = 0,
  trust = 50,
): ServingOutcome {
  const price = Math.max(model.price, 0.01);
  const demandTokens =
    model.demandBase *
    (REFERENCE_PRICE / price) ** PRICE_ELASTICITY *
    (1 + (hype / 100) * HYPE_DEMAND_WEIGHT) *
    (1 + (ecosystem / 100) * ECOSYSTEM_DEMAND_WEIGHT);
  const serveCapacity =
    model.allocatedCompute *
    BASE_TOKENS_PER_UNIT *
    (model.stats.efficiency / 50) *
    inferenceThroughputMult;
  const servedTokens = Math.min(demandTokens, serveCapacity);
  const unservedRatio = demandTokens > 0 ? (demandTokens - servedTokens) / demandTokens : 0;
  const nextDemandBase =
    model.demandBase *
    (1 - CHURN_PER_UNSERVED * unservedRatio) *
    (1 + DEMAND_GROWTH_PER_CAPABILITY * (model.stats.capability - 50)) *
    (1 + DEMAND_GROWTH_PER_TRUST * (trust - 50));

  return { demandTokens, servedTokens, unservedRatio, nextDemandBase };
}

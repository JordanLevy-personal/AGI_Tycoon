import {
  allocateServingCapacity,
  perGpuDailyThroughput,
  type ServingCapacityAllocation,
} from '../_demand';
import type {
  Rival,
  Segment,
} from '../types';
import type { RivalMarketEstimate } from './RivalMarket';

export interface RivalModelServing extends ServingCapacityAllocation {
  demandBySegment: Record<Segment, number>;
}

/** Pure operating result. Simulation owns all cash, lifetime, and trust mutation. */
export interface RivalServingOutcome {
  actorId: string;
  models: RivalModelServing[];
  demandTokens: number;
  servedTokens: number;
  degradation: number;
  segmentDemand: Record<Segment, number>;
}

/**
 * Turn a rival's calibrated requested market demand into capacity-constrained
 * service, using the exact same waterfill and revenue arithmetic as the player.
 */
export function computeRivalServing(
  rival: Rival,
  estimate: RivalMarketEstimate,
  freeGpus: number,
): RivalServingOutcome {
  const modelsById = new Map(
    rival.models.map((model) => [model.id, model] as const),
  );
  const demandByModel = new Map(
    estimate.modelDemand.map((allocation) => [
      allocation.modelId,
      allocation,
    ] as const),
  );
  const capacity = allocateServingCapacity(
    estimate.modelDemand.map((allocation) => {
      const model = modelsById.get(allocation.modelId);
      return {
        modelId: allocation.modelId,
        demandTokens: allocation.demandTokens,
        perGpuDaily: model
          ? perGpuDailyThroughput(
              model,
              rival.research.multipliers.inferenceThroughput,
            )
          : 0,
        price: model?.price ?? 0,
      };
    }),
    freeGpus,
  );

  return {
    actorId: rival.id,
    models: capacity.models.map((allocation) => ({
      ...allocation,
      demandBySegment: {
        ...(demandByModel.get(allocation.modelId)?.demandBySegment ?? {
          developers: 0,
          enterprise: 0,
          massMarket: 0,
        }),
      },
    })),
    demandTokens: capacity.demandTokens,
    servedTokens: capacity.servedTokens,
    degradation: capacity.degradation,
    segmentDemand: { ...estimate.tokensBySegment },
  };
}

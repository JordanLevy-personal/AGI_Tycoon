import {
  addSegmentsInto,
  allocateServingCapacity,
  emptySegments,
  perGpuDailyThroughput,
  scaleSegments,
  type ServingCapacityAllocation,
} from '../_demand';
import type {
  Rival,
  Segment,
} from '../types';
import type { RivalModelDemandAllocation } from './RivalMarket';

/** Exactly what serving needs to know: how many tokens, for which models.
 * Before Cycle 1 this was the rival's own estimate; it is now the rival's
 * slice of the contested pool. The allocator does not care which. */
export interface RivalDemandRequest {
  tokensBySegment: Record<Segment, number>;
  modelDemand: readonly RivalModelDemandAllocation[];
}

export interface RivalModelServing extends ServingCapacityAllocation {
  demandBySegment: Record<Segment, number>;
  servedBySegment: Record<Segment, number>;
}

/** Pure operating result. Simulation owns all cash, lifetime, and trust mutation. */
export interface RivalServingOutcome {
  actorId: string;
  models: RivalModelServing[];
  demandTokens: number;
  servedTokens: number;
  degradation: number;
  /** GPUs the requested book would have needed at full service — the lab's own
   * serving forecast, and the only one that survives a day it served nothing. */
  gpusRequested: number;
  segmentDemand: Record<Segment, number>;
  segmentServed: Record<Segment, number>;
}

/**
 * Turn a rival's calibrated requested market demand into capacity-constrained
 * service, using the exact same waterfill and revenue arithmetic as the player.
 */
export function computeRivalServing(
  rival: Rival,
  estimate: RivalDemandRequest,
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

  const segmentServed = emptySegments();
  const models = capacity.models.map((allocation) => {
    const demandBySegment = {
      ...(demandByModel.get(allocation.modelId)?.demandBySegment ??
        emptySegments()),
    };
    const servedBySegment = scaleSegments(
      demandBySegment,
      allocation.demandTokens > 0
        ? allocation.servedTokens / allocation.demandTokens
        : 0,
    );
    addSegmentsInto(segmentServed, servedBySegment);
    return { ...allocation, demandBySegment, servedBySegment };
  });

  return {
    actorId: rival.id,
    models,
    demandTokens: capacity.demandTokens,
    servedTokens: capacity.servedTokens,
    degradation: capacity.degradation,
    gpusRequested: capacity.gpusRequested,
    segmentDemand: { ...estimate.tokensBySegment },
    segmentServed,
  };
}

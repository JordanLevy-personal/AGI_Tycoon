import {
  DEPRECATION_MIGRATION_RATE,
  ECOSYSTEM_ON_OPEN_RELEASE,
  HYPE_ON_OPEN_RELEASE,
  OPEN_WEIGHTS_DEMAND_RETENTION,
  TRUST_PENALTY_DEPRECATION,
} from './constants';
import type { ModelEntity } from './types';

export interface DeprecationOutcome {
  migratedDemand: number;
  trustPenalty: number;
}

export function deprecationOutcome(
  deprecatedDemandBase: number,
  totalServingDemandBase: number,
): DeprecationOutcome {
  const migratedDemand = DEPRECATION_MIGRATION_RATE * deprecatedDemandBase;
  const trustPenalty =
    totalServingDemandBase > 0
      ? TRUST_PENALTY_DEPRECATION * (deprecatedDemandBase / totalServingDemandBase)
      : 0;

  return { migratedDemand, trustPenalty };
}

export interface OpenReleaseOutcome {
  ecosystemGain: number;
  hypeSpike: number;
  retainedDemandBase: number;
}

export function openReleaseOutcome(model: ModelEntity): OpenReleaseOutcome {
  const ecosystemGain = ECOSYSTEM_ON_OPEN_RELEASE * (model.stats.capability / 50);
  const hypeSpike = HYPE_ON_OPEN_RELEASE;
  const retainedDemandBase = model.demandBase * OPEN_WEIGHTS_DEMAND_RETENTION;

  return { ecosystemGain, hypeSpike, retainedDemandBase };
}

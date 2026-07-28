import type { GameState, GpuDelivery } from '../engine/types';

/**
 * The shared GPU shelf, over time.
 *
 * Cycle 3 made compute genuinely contested — one shelf, five labs — but the
 * Compute tab only ever showed today's quote, so the player saw the price move
 * without ever seeing the pressure that moved it. These two functions recover
 * the flows from state the store already has.
 *
 * The accounting is exact rather than estimated. Units only ever move between
 * the shelf and the labs:
 *
 *     shelf(t) = shelf(t-1) + production(t) - taken(t)
 *     held(t)  = held(t-1) + taken(t)
 *
 * so `taken` is the change in what every lab holds (negative when rentals go
 * back), and `production` is whatever is left over. No engine change needed:
 * a paid-for order is already off the shelf while it is in transit, which is
 * why `unitsHeld` counts pending deliveries.
 */

export interface GpuMarketSample {
  day: number;
  pricePerGpu: number;
  availableSupply: number;
  leadTimeDays: number;
  rentPerQuarter: number;
  /** Every unit off the shelf: owned, rented, and paid-for in transit, across
   * the player and every rival. */
  unitsHeld: number;
}

export interface GpuMarketFlowPoint {
  day: number;
  /** Trailing mean of units the labs took off the shelf per day. */
  demandPerDay: number;
  /** Trailing mean of new units the fabs put on it per day. */
  supplyPerDay: number;
  pricePerGpu: number;
  availableSupply: number;
  leadTimeDays: number;
}

/** Days of trailing average — long enough to see a quarter's pressure, short
 * enough that a single big order still shows up. */
export const GPU_FLOW_WINDOW_DAYS = 30;

export function sampleGpuMarket(state: GameState, day: number): GpuMarketSample {
  const held =
    _held(state.company.gpus, state.company.rentedGpus, state.pendingGpuDeliveries) +
    state.rivals.reduce(
      (sum, rival) =>
        sum +
        _held(
          rival.company.gpus,
          rival.company.rentedGpus,
          rival.pendingGpuDeliveries,
        ),
      0,
    );

  return {
    day,
    pricePerGpu: state.gpuMarket.pricePerGpu,
    availableSupply: state.gpuMarket.availableSupply,
    leadTimeDays: state.gpuMarket.leadTimeDays,
    rentPerQuarter: state.gpuMarket.rentPerQuarter,
    unitsHeld: held,
  };
}

export function buildGpuMarketFlow(
  samples: readonly GpuMarketSample[],
  windowDays: number = GPU_FLOW_WINDOW_DAYS,
): GpuMarketFlowPoint[] {
  const window = Math.max(1, Math.floor(windowDays));
  const taken: number[] = [];
  const produced: number[] = [];
  const points: GpuMarketFlowPoint[] = [];

  for (let index = 1; index < samples.length; index += 1) {
    const previous = samples[index - 1];
    const current = samples[index];
    const heldDelta = current.unitsHeld - previous.unitsHeld;
    taken.push(heldDelta);
    // Production never goes backwards; a shelf that shrank did so because
    // somebody bought from it, which `heldDelta` has already accounted for.
    produced.push(
      Math.max(0, current.availableSupply - previous.availableSupply + heldDelta),
    );

    points.push({
      day: current.day,
      demandPerDay: _trailingMean(taken, window),
      supplyPerDay: _trailingMean(produced, window),
      pricePerGpu: current.pricePerGpu,
      availableSupply: current.availableSupply,
      leadTimeDays: current.leadTimeDays,
    });
  }

  return points;
}

function _trailingMean(values: readonly number[], window: number): number {
  const slice = values.slice(-window);
  return slice.reduce((sum, value) => sum + value, 0) / slice.length;
}

function _held(
  owned: number,
  rented: number,
  pending: readonly GpuDelivery[] = [],
): number {
  return (
    owned + rented + pending.reduce((sum, delivery) => sum + delivery.count, 0)
  );
}

import { hyperscalerUtilization } from '../engine/_hyperscalers';
import type { GameState } from '../engine/types';

/**
 * The three pools, as a row of cards.
 *
 * They have existed since compute market v2 and never had a surface, which is
 * why Jordan's playtest note was "i don't see the hyperscalers in my new
 * save?". Everything here is read off the pool itself — a card that disagreed
 * with the market it is describing would be worse than no card.
 *
 * The one derived judgement is `isCheapestAvailable`: renting fills
 * cheapest-first among pools with racks left, so the marked card is the one
 * the next rental actually comes out of.
 */

export interface HyperscalerCardModel {
  id: string;
  name: string;
  flavor: string;
  fleet: number;
  rentedOut: number;
  freeRacks: number;
  /** 0..1, today's, not the smoothed one the build rule reads. */
  utilization: number;
  /** The smoothed figure the pool's own build decision is made on. */
  trailingUtilization: number;
  quotePerQuarter: number;
  /** Units this pool has standing in the producer's queue right now. */
  standingOrders: number;
  /** Racks it has shipped and not yet received. */
  inTransit: number;
  /** How many of the player's rented GPUs are this pool's racks. */
  yourRentals: number;
  /** The pool the next rack you rent will come from. */
  isCheapestAvailable: boolean;
}

export function buildHyperscalerCards(state: GameState): HyperscalerCardModel[] {
  const cheapestId = _cheapestWithRacks(state);
  return state.hyperscalers.map((host) => ({
    id: host.id,
    name: host.name,
    flavor: host.flavor,
    fleet: host.fleet,
    rentedOut: host.rentedOut,
    freeRacks: Math.max(0, host.fleet - host.rentedOut),
    utilization: hyperscalerUtilization(host),
    trailingUtilization: host.trailingUtilization,
    quotePerQuarter: host.quotePerQuarter,
    standingOrders: host.standingOrders,
    inTransit: (host.pendingDeliveries ?? []).reduce(
      (sum, delivery) => sum + delivery.count,
      0,
    ),
    yourRentals: state.company.rentals?.[host.id] ?? 0,
    isCheapestAvailable: host.id === cheapestId,
  }));
}

function _cheapestWithRacks(state: GameState): string | undefined {
  const open = state.hyperscalers.filter((host) => host.fleet - host.rentedOut > 1e-9);
  const pool = open.length > 0 ? open : state.hyperscalers;
  return pool.reduce<typeof pool[number] | undefined>(
    (best, host) =>
      best === undefined || host.quotePerQuarter < best.quotePerQuarter ? host : best,
    undefined,
  )?.id;
}

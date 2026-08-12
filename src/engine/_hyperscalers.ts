import {
  GPU_RENT_PER_QUARTER,
  HYPERSCALER_BUILD_MAX_FRACTION,
  HYPERSCALER_OPENING_UTILIZATION,
  HYPERSCALER_RATE_CEILING,
  HYPERSCALER_RATE_CURVE,
  HYPERSCALER_RATE_FLOOR,
  HYPERSCALER_RATE_KNEE,
  HYPERSCALER_TARGET_UTILIZATION,
  HYPERSCALER_UTILIZATION_KNEE,
  HYPERSCALER_UTILIZATION_SMOOTHING,
} from './constants';
import type { Hyperscaler } from './types';

/**
 * Hyperscalers — the other half of compute market v2.
 *
 * Two to three pools that own fleets and rent them out. They are simple state
 * machines, deliberately not agents: fleet, rented-out units, standing orders
 * with the producer, and one pricing rule. What makes them matter is that they
 * are in the *same* production queue as the labs, so a hyperscaler build-out
 * lengthens every lab's ETA and moves the purchase price in a quarter where no
 * lab bought a single GPU.
 *
 * They are unkillable in v2 (no bankruptcy) — a pool that runs out of demand
 * simply gets cheap.
 */

interface HyperscalerSetup {
  id: string;
  name: string;
  fleet: number;
  /** Multiple of `GPU_RENT_PER_QUARTER` this pool lists at. */
  baseRateMultiple: number;
  flavor: string;
}

/**
 * Three pools with genuinely different postures, sized so the market's opening
 * rental appetite (the four rivals' ~104 units ramping toward ~450, plus a
 * frontier player's 150-unit burst) lands around 80% utilization at its peak —
 * expensive, contested, never a refusal.
 */
const HYPERSCALER_SETUPS: readonly HyperscalerSetup[] = [
  {
    id: 'stratus',
    name: 'Stratus Cloud',
    fleet: 130,
    baseRateMultiple: 1.05,
    flavor: 'The incumbent: deepest pool, lists above the market and expects you to pay it.',
  },
  {
    id: 'meridian',
    name: 'Meridian Compute',
    fleet: 110,
    baseRateMultiple: 1,
    flavor: 'The middle of the market, and the one everyone benchmarks against.',
  },
  {
    id: 'nimbus',
    name: 'Nimbus Spot',
    fleet: 80,
    baseRateMultiple: 0.85,
    flavor: 'Cheapest rack in the market, and the first one to sell out.',
  },
];

export function initialHyperscalers(fleetMultiplier = 1): Hyperscaler[] {
  return HYPERSCALER_SETUPS.map((setup) => {
    const baseRatePerQuarter = GPU_RENT_PER_QUARTER * setup.baseRateMultiple;
    return {
      id: setup.id,
      name: setup.name,
      flavor: setup.flavor,
      fleet: Math.max(1, Math.round(setup.fleet * fleetMultiplier)),
      rentedOut: 0,
      baseRatePerQuarter,
      // The market did not start this morning. A pool that opens at zero
      // trailing utilization has no reason to be building, which leaves the
      // fabs with an empty book and the player's first order quoted nothing
      // but its own build time.
      trailingUtilization: HYPERSCALER_OPENING_UTILIZATION,
      standingOrders: 0,
      pendingDeliveries: [],
      quotePerQuarter: hyperscalerQuote(baseRatePerQuarter, 0),
    };
  });
}

// ---------------------------------------------------------------------------
// Pricing
// ---------------------------------------------------------------------------

export function hyperscalerUtilization(host: Pick<Hyperscaler, 'fleet' | 'rentedOut'>): number {
  if (host.fleet <= 0) {
    return 1;
  }
  return Math.min(1, Math.max(0, host.rentedOut / host.fleet));
}

/**
 * The convex utilization curve: cheap while a pool is visibly under-booked,
 * list price at the knee, steep above it. Monotone and bounded by construction,
 * which is what the pricing contract test pins.
 */
export function hyperscalerQuote(baseRatePerQuarter: number, utilization: number): number {
  const bounded = Math.min(1, Math.max(0, utilization));
  if (bounded <= HYPERSCALER_UTILIZATION_KNEE) {
    const progress = bounded / HYPERSCALER_UTILIZATION_KNEE;
    return (
      baseRatePerQuarter *
      (HYPERSCALER_RATE_FLOOR + (HYPERSCALER_RATE_KNEE - HYPERSCALER_RATE_FLOOR) * progress)
    );
  }
  const progress =
    (bounded - HYPERSCALER_UTILIZATION_KNEE) / (1 - HYPERSCALER_UTILIZATION_KNEE);
  return (
    baseRatePerQuarter *
    (HYPERSCALER_RATE_KNEE +
      (HYPERSCALER_RATE_CEILING - HYPERSCALER_RATE_KNEE) * progress ** HYPERSCALER_RATE_CURVE)
  );
}

/** Re-derive every pool's quote from where its utilization actually sits.
 * Runs once a day, so everybody rents on terms quoted at yesterday's close. */
export function refreshHyperscalerQuotes(hyperscalers: Hyperscaler[]): void {
  for (const host of hyperscalers) {
    host.quotePerQuarter = hyperscalerQuote(
      host.baseRatePerQuarter,
      hyperscalerUtilization(host),
    );
  }
}

/** Free units across every pool — what the market could rent you today. */
export function rentableCapacity(hyperscalers: readonly Hyperscaler[]): number {
  return hyperscalers.reduce(
    (sum, host) => sum + Math.max(0, host.fleet - host.rentedOut),
    0,
  );
}

/** The cheapest quote anyone with spare capacity is offering. The headline
 * "rent" number, and what a lab's marginal-token test is measured against. */
export function bestRentQuote(hyperscalers: readonly Hyperscaler[]): number {
  const open = hyperscalers.filter((host) => host.fleet - host.rentedOut > 1e-9);
  const pool = open.length > 0 ? open : hyperscalers;
  return pool.reduce(
    (best, host) => Math.min(best, host.quotePerQuarter),
    Number.POSITIVE_INFINITY,
  );
}

// ---------------------------------------------------------------------------
// Renting
// ---------------------------------------------------------------------------

/** Units taken from (positive) or handed back to (negative) one named pool. */
export type RentalMove = { hostId: string; units: number };

/**
 * Fill a rental request cheapest-first, skipping any pool quoting above
 * `maxRatePerQuarter`. Returns what each pool actually gave; the caller books
 * it against the renting lab. Partial fills are honest: a market can be out of
 * racks even though it is never out of *orders*.
 */
export function rentFromPools(
  hyperscalers: Hyperscaler[],
  units: number,
  maxRatePerQuarter = Number.POSITIVE_INFINITY,
): RentalMove[] {
  let remaining = Math.max(0, Math.floor(units));
  if (remaining <= 0) {
    return [];
  }
  const moves: RentalMove[] = [];
  const candidates = [...hyperscalers]
    .filter((host) => host.quotePerQuarter <= maxRatePerQuarter + 1e-9)
    .sort((left, right) => left.quotePerQuarter - right.quotePerQuarter);

  for (const host of candidates) {
    if (remaining <= 0) break;
    const free = Math.floor(Math.max(0, host.fleet - host.rentedOut));
    const taken = Math.min(free, remaining);
    if (taken <= 0) continue;
    host.rentedOut += taken;
    remaining -= taken;
    moves.push({ hostId: host.id, units: taken });
  }
  return moves;
}

/**
 * Hand units back, most expensive pool first — a lab drops its priciest rack
 * before its cheapest, which is also what makes releasing capacity cool the
 * hottest pool down first.
 */
export function releaseToPools(
  hyperscalers: Hyperscaler[],
  held: Record<string, number>,
  units: number,
): RentalMove[] {
  let remaining = Math.max(0, Math.floor(units));
  if (remaining <= 0) {
    return [];
  }
  const moves: RentalMove[] = [];
  const candidates = [...hyperscalers]
    .filter((host) => (held[host.id] ?? 0) > 0)
    .sort((left, right) => right.quotePerQuarter - left.quotePerQuarter);

  for (const host of candidates) {
    if (remaining <= 0) break;
    const given = Math.min(held[host.id] ?? 0, remaining);
    if (given <= 0) continue;
    host.rentedOut = Math.max(0, host.rentedOut - given);
    remaining -= given;
    moves.push({ hostId: host.id, units: -given });
  }
  return moves;
}

// ---------------------------------------------------------------------------
// Expansion
// ---------------------------------------------------------------------------

/** Roll each pool's trailing utilization forward one day. */
export function advanceHyperscalerUtilization(hyperscalers: Hyperscaler[]): void {
  for (const host of hyperscalers) {
    const today = hyperscalerUtilization(host);
    host.trailingUtilization +=
      (today - host.trailingUtilization) * HYPERSCALER_UTILIZATION_SMOOTHING;
  }
}

/**
 * Units this pool wants to order today, or 0.
 *
 * A hyperscaler is a capacity planner, not a panic buyer. It knows the booking
 * rate it has been running at, it knows the utilization it wants to run at,
 * and it builds the difference — continuously, ahead of demand, and only while
 * the racks are actually renting. That is the shape real life has, and it is
 * what puts somebody in the producer's queue ahead of the player on most days
 * rather than for a few weeks in year two.
 *
 * Two things keep it honest. It counts the racks it has already paid for and
 * not yet received, so it does not order the same datacentre twice while the
 * first one is on a lorry. And it commits at most
 * `HYPERSCALER_BUILD_MAX_FRACTION` of itself per order, because it stands in
 * the producer's line on the same terms as a lab — one place at a time — and a
 * pool that ordered everything at once would be out of the queue for a quarter.
 */
export function hyperscalerExpansionOrder(host: Hyperscaler): number {
  if (host.standingOrders > 0) {
    return 0;
  }
  const inTransit = (host.pendingDeliveries ?? []).reduce(
    (sum, delivery) => sum + delivery.count,
    0,
  );
  const wantedFleet =
    (host.trailingUtilization * host.fleet) / HYPERSCALER_TARGET_UTILIZATION;
  const gap = wantedFleet - host.fleet - inTransit;
  if (gap < 1) {
    return 0;
  }
  return Math.round(Math.min(gap, host.fleet * HYPERSCALER_BUILD_MAX_FRACTION));
}

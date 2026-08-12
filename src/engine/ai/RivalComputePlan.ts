import {
  AUTO_RENT_HEADROOM,
  GPU_OPEX_PER_QUARTER,
  GPU_RENT_PER_QUARTER,
} from '../constants';
import type {
  AutoRentSettings,
  PlayerAction,
  RivalStrategy,
} from '../types';
import {
  DISTRESSED_RUNWAY_QUARTERS,
  type RivalFundingQuarterEvidence,
} from './RivalFundingResponse';

/**
 * Rent for bursts, own for the long haul — the rival half.
 *
 * Compute market v2 shipped with the demand side of the producer's queue
 * missing: the pools bought, the player bought, and no rival lab ever committed
 * a dollar of capital. That was flagged twice in the design notes as both
 * unrealistic (frontier labs own datacentres) and the mechanical reason the
 * order book emptied after Q2 in every run where the player rents lightly.
 *
 * The decision itself is arithmetic a real operator does. A rack costs
 * `spot / horizon + opex` a quarter to own, where the horizon is how long this
 * doctrine expects to keep it; it costs today's quote to rent. Own when the
 * first number is smaller, the fleet is genuinely short, and — the part a
 * balance sheet alone will not tell you — the cash *flow* survives the cheque.
 * A lab sitting on forty million while burning twenty a quarter is not a lab
 * that should be buying datacentres, and the last closed quarter is where that
 * shows.
 *
 * Pure: it returns canonical commands, exactly as every other rival responder
 * does, and the shared action executor owns validation and effects.
 */

export interface RivalComputeDoctrine {
  strategy: RivalStrategy;
  /**
   * Quarters this doctrine expects to keep a rack it buys — the horizon the
   * rent-versus-own comparison is made over. Longer means it owns at a lower
   * rent, which is what "frontier buys early, cheap waits for the volume math"
   * actually means in numbers.
   */
  ownershipHorizonQuarters: number;
  /** Share of its serving need this doctrine wants to own rather than rent. */
  ownedFleetTargetFraction: number;
  /** The cluster this doctrine wants to be able to put on a training run. */
  trainingFleetTargetGpus: number;
  /** Largest single order, as a fraction of the fleet it already operates. */
  maxOrderFleetFraction: number;
  /** Below this, an order is not worth a queue position. */
  minOrderUnits: number;
  /** Quarters of runway that must survive the cheque. */
  minRunwayQuartersAfterBuy: number;
  /** Auto-rent rate cap, as a multiple of the reference rent. */
  rentRateCapMultiple: number;
  /** Auto-rent unit cap, as a multiple of the serving need. */
  autoRentFleetMultiple: number;
}

/**
 * Four postures on the same arithmetic.
 *
 * FrontierMax expects to hold a rack for the rest of the game, so it owns at
 * almost any quote and orders in the largest lumps. CheapMind wants its capital
 * back inside seven quarters, which at reference prices means it only buys once
 * renting has become genuinely dear — the volume math winning, rather than a
 * strategic conviction. EnterpriseAI buys steadily and in small pieces, because
 * a queue position is a long silence and it would rather never be out of the
 * market for long. OpenForge sits between the two, owning what its serving book
 * reliably uses and renting the rest.
 */
export const RIVAL_COMPUTE_DOCTRINES: Readonly<
  Record<RivalStrategy, RivalComputeDoctrine>
> = {
  frontier: {
    strategy: 'frontier',
    ownershipHorizonQuarters: 12,
    ownedFleetTargetFraction: 1,
    trainingFleetTargetGpus: 210,
    maxOrderFleetFraction: 0.35,
    minOrderUnits: 20,
    minRunwayQuartersAfterBuy: 4,
    rentRateCapMultiple: 1.6,
    autoRentFleetMultiple: 0.6,
  },
  cheap: {
    strategy: 'cheap',
    ownershipHorizonQuarters: 7,
    ownedFleetTargetFraction: 0.8,
    trainingFleetTargetGpus: 35,
    maxOrderFleetFraction: 0.2,
    minOrderUnits: 15,
    minRunwayQuartersAfterBuy: 6,
    rentRateCapMultiple: 1,
    autoRentFleetMultiple: 0.5,
  },
  open: {
    strategy: 'open',
    ownershipHorizonQuarters: 9,
    ownedFleetTargetFraction: 0.8,
    trainingFleetTargetGpus: 105,
    maxOrderFleetFraction: 0.25,
    minOrderUnits: 15,
    minRunwayQuartersAfterBuy: 5,
    rentRateCapMultiple: 1.2,
    autoRentFleetMultiple: 0.6,
  },
  enterprise: {
    strategy: 'enterprise',
    ownershipHorizonQuarters: 10,
    ownedFleetTargetFraction: 1,
    trainingFleetTargetGpus: 175,
    maxOrderFleetFraction: 0.15,
    minOrderUnits: 12,
    minRunwayQuartersAfterBuy: 5,
    rentRateCapMultiple: 1.3,
    autoRentFleetMultiple: 0.5,
  },
};

/** What a rival keeps of its rate cap and its rental headroom while the last
 * closed quarter says it is burning through its runway. A squeezed lab does
 * not stop renting — it stops paying scarcity prices to do it. */
export const RIVAL_DISTRESS_RENT_CAP_FACTOR = 0.7;

/** How far an auto-rent cap may drift from what the doctrine would ask for
 * today before the lab bothers to reset it. Without it the switch re-announces
 * itself at every board meeting as the book moves by a rack. */
export const RIVAL_AUTO_RENT_CAP_TOLERANCE = 0.15;

export interface RivalComputePlanInput {
  day: number;
  quarter: number;
  strategy: RivalStrategy;
  cash: number;
  ownedGpus: number;
  rentedGpus: number;
  /** Racks bought, shipped, and not yet online. */
  inTransitGpus: number;
  /** Units standing in the producer's queue under this lab's name. Non-zero
   * means it is holding the one position it is allowed. */
  openOrderUnits: number;
  /** The fleet its serving book asked for, from its own settled day. */
  servingForecastGpus: number;
  spotPricePerGpu: number;
  /** Today's cheapest live quote — the rate it would actually be billed. */
  rentPerQuarter: number;
  /** The last closed quarter: realized net, burn and runway. Absent until one
   * has closed, which is the only honest reading of a lab's cash flow. */
  settledQuarter?: RivalFundingQuarterEvidence;
  /** What auto-rent is set to today, so unchanged settings stay silent. */
  autoRent?: AutoRentSettings;
}

export type RivalComputePlanRule =
  | 'no-settled-quarter'
  | 'queue-position-taken'
  | 'cash-flow-protects-capital'
  | 'renting-is-cheaper'
  | 'fleet-is-sized'
  | 'cannot-afford-the-order'
  | 'own-beats-rent';

export interface RivalComputePlan {
  actions: PlayerAction[];
  ruleId: RivalComputePlanRule;
  rationale: string;
}

/**
 * Decide today's rental posture and, at most, one committed purchase.
 *
 * Auto-rent is decided first and unconditionally: renting is how a lab meets a
 * book it already has, and no state of the balance sheet makes serving
 * customers the wrong thing to do. Buying is decided second, and every gate it
 * has to clear is a reason a competent operator would not sign.
 */
export function selectRivalComputePlan(
  input: RivalComputePlanInput,
): RivalComputePlan {
  const doctrine = RIVAL_COMPUTE_DOCTRINES[input.strategy];
  const actions: PlayerAction[] = [];
  const rentAction = _autoRentAction(input, doctrine);
  if (rentAction) {
    actions.push(rentAction);
  }
  const purchase = _purchaseDecision(input, doctrine);
  if (purchase.action) {
    actions.push(purchase.action);
  }
  return {
    actions,
    ruleId: purchase.ruleId,
    rationale: purchase.rationale,
  };
}

// ---------------------------------------------------------------------------
// Renting
// ---------------------------------------------------------------------------

/** True when the last closed quarter says this lab is running out of road. */
function _isCashFlowSqueezed(input: RivalComputePlanInput): boolean {
  const settled = input.settledQuarter;
  if (!settled) {
    return false;
  }
  if (settled.realizedNet >= 0) {
    return false;
  }
  return (
    settled.runwayQuarters !== null &&
    settled.runwayQuarters < DISTRESSED_RUNWAY_QUARTERS
  );
}

function _autoRentAction(
  input: RivalComputePlanInput,
  doctrine: RivalComputeDoctrine,
): PlayerAction | undefined {
  const squeeze = _isCashFlowSqueezed(input) ? RIVAL_DISTRESS_RENT_CAP_FACTOR : 1;
  const maxRatePerQuarter = Math.round(
    GPU_RENT_PER_QUARTER * doctrine.rentRateCapMultiple * squeeze,
  );
  // The unit cap is a rail, not a target: the daily pass rents the shortfall
  // and no more. It is sized off the book so a lab that grows may rent more,
  // and cut with the rate cap so a squeezed one may not.
  const maxGpus = Math.max(
    doctrine.minOrderUnits,
    Math.ceil(
      Math.max(0, input.servingForecastGpus) *
        doctrine.autoRentFleetMultiple *
        AUTO_RENT_HEADROOM *
        squeeze,
    ),
  );
  const current = input.autoRent;
  // Hysteresis, so a cap that drifts with the book does not re-announce itself
  // at every board meeting. The switch is a standing instruction; a lab does
  // not call a meeting to move a rail by three racks.
  if (
    current?.enabled === true &&
    _within(current.maxRatePerQuarter, maxRatePerQuarter, RIVAL_AUTO_RENT_CAP_TOLERANCE) &&
    _within(current.maxGpus, maxGpus, RIVAL_AUTO_RENT_CAP_TOLERANCE)
  ) {
    return undefined;
  }
  return { type: 'setAutoRent', enabled: true, maxRatePerQuarter, maxGpus };
}

function _within(current: number, wanted: number, tolerance: number): boolean {
  const scale = Math.max(1, Math.abs(wanted));
  return Math.abs(current - wanted) <= scale * tolerance;
}

// ---------------------------------------------------------------------------
// Owning
// ---------------------------------------------------------------------------

/**
 * Cash flow, not cash on hand, is what stops a purchase.
 *
 * A lab whose runway is *already* thinner than the runway it insists on
 * keeping after a purchase has answered the question before the arithmetic
 * starts, however large the balance is. This bar is the doctrine's own rather
 * than financing's three-quarter survival line, because committing capital is a
 * more conservative act than accepting money.
 */
function _purchaseBlockedByCashFlow(
  settled: RivalFundingQuarterEvidence,
  doctrine: RivalComputeDoctrine,
): boolean {
  if (settled.realizedNet >= 0 || settled.runwayQuarters === null) {
    return false;
  }
  return settled.runwayQuarters < doctrine.minRunwayQuartersAfterBuy;
}

function _hold(
  ruleId: RivalComputePlanRule,
  rationale: string,
): { ruleId: RivalComputePlanRule; rationale: string; action?: undefined } {
  return { ruleId, rationale };
}

function _purchaseDecision(
  input: RivalComputePlanInput,
  doctrine: RivalComputeDoctrine,
): {
  ruleId: RivalComputePlanRule;
  rationale: string;
  action?: Extract<PlayerAction, { type: 'buyGpus' }>;
} {
  if (input.openOrderUnits > 0) {
    return _hold(
      'queue-position-taken',
      `${input.strategy} already holds a queue position for ${input.openOrderUnits} GPUs.`,
    );
  }

  const settled = input.settledQuarter;
  if (!settled) {
    return _hold(
      'no-settled-quarter',
      `${input.strategy} has no closed quarter to read its cash flow from and rents rather than commits.`,
    );
  }

  if (_purchaseBlockedByCashFlow(settled, doctrine)) {
    return _hold(
      'cash-flow-protects-capital',
      `${input.strategy} burned $${Math.round(settled.netBurn).toLocaleString('en-US')} in Q${settled.quarter} and rents rather than spend capital it may need to operate.`,
    );
  }

  const ownCostPerQuarter =
    _spot(input) / doctrine.ownershipHorizonQuarters + GPU_OPEX_PER_QUARTER;
  if (input.rentPerQuarter <= ownCostPerQuarter) {
    return _hold(
      'renting-is-cheaper',
      `${input.strategy} rents at $${Math.round(input.rentPerQuarter).toLocaleString('en-US')} against $${Math.round(ownCostPerQuarter).toLocaleString('en-US')} to own over ${doctrine.ownershipHorizonQuarters} quarters.`,
    );
  }

  const wanted = _shortfallUnits(input, doctrine);
  if (wanted < doctrine.minOrderUnits) {
    return _hold(
      'fleet-is-sized',
      `${input.strategy} is within ${doctrine.minOrderUnits} GPUs of the fleet its book and its training program want.`,
    );
  }

  const affordable = _affordableUnits(input, doctrine);
  const units = Math.min(wanted, affordable);
  if (units < doctrine.minOrderUnits) {
    return _hold(
      'cannot-afford-the-order',
      `${input.strategy} wants ${wanted} GPUs but cannot commit that capital and keep ${doctrine.minRunwayQuartersAfterBuy} quarters of runway.`,
    );
  }

  return {
    ruleId: 'own-beats-rent',
    rationale: `${input.strategy} orders ${units} GPUs: renting costs $${Math.round(input.rentPerQuarter).toLocaleString('en-US')} a quarter against $${Math.round(ownCostPerQuarter).toLocaleString('en-US')} to own one over ${doctrine.ownershipHorizonQuarters}.`,
    action: { type: 'buyGpus', count: units },
  };
}

function _spot(input: RivalComputePlanInput): number {
  return Number.isFinite(input.spotPricePerGpu) && input.spotPricePerGpu > 0
    ? input.spotPricePerGpu
    : 1;
}

/**
 * The racks this lab is short of, counting everything it has already committed
 * to. A lab that forgot about its own order would re-buy the same datacentre
 * every quarter it spent waiting for it.
 */
function _shortfallUnits(
  input: RivalComputePlanInput,
  doctrine: RivalComputeDoctrine,
): number {
  const operated = input.ownedGpus + input.rentedGpus;
  // Never target owning more than the lab already operates. This is the rule
  // that keeps a purchase a *financing* decision rather than an expansion one:
  // buying converts racks it is already paying rent on into racks it owns, and
  // cannot ratchet the fleet upward on its own. Sizing off the doctrine's
  // ambition alone compounds — every rack bought raises the fleet, which raises
  // the ambition — and measured at 2.4x rival fleets inside twelve quarters,
  // which is a difficulty change wearing a compute change's clothes.
  const desiredOwned = Math.min(
    operated,
    Math.max(0, input.servingForecastGpus) * doctrine.ownedFleetTargetFraction +
      doctrine.trainingFleetTargetGpus,
  );
  const committed = input.ownedGpus + input.inTransitGpus + input.openOrderUnits;
  const shortfall = Math.ceil(desiredOwned - committed);
  if (shortfall <= 0) {
    return 0;
  }
  const fleet = Math.max(
    input.ownedGpus + input.rentedGpus,
    doctrine.minOrderUnits,
  );
  return Math.min(shortfall, Math.floor(fleet * doctrine.maxOrderFleetFraction));
}

/** Units this lab can pay for with its doctrine's runway still intact. The
 * cash leaves on the day the order is signed, so this is a hard constraint
 * rather than a preference. */
function _affordableUnits(
  input: RivalComputePlanInput,
  doctrine: RivalComputeDoctrine,
): number {
  const burnPerQuarter = Math.max(0, input.settledQuarter?.netBurn ?? 0);
  const reserve = burnPerQuarter * doctrine.minRunwayQuartersAfterBuy;
  const spendable = Math.max(0, input.cash - reserve);
  return Math.floor(spendable / _spot(input));
}

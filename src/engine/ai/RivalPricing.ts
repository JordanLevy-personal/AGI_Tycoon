import {
  REFERENCE_PARAMS_B,
  RIVAL_PRICE_PIVOT_FLOOR,
  RIVAL_PRICE_REPAIR_CEILING,
  RIVAL_PRICE_UNDERCUT_MARGIN,
} from '../constants';
import type { ModelEntity, RivalStrategy } from '../types';

/** One model anybody can buy today, reduced to the two axes a buyer compares.
 * The engine-side equivalent of a point on the Models tab's Pareto chart. */
export interface MarketPriceOffer {
  actorId: string;
  capability: number;
  price: number;
}

type PricedModel = Pick<ModelEntity, 'paramsB'> & {
  stats: Pick<ModelEntity['stats'], 'capability'>;
};

export interface MarginPriceEvidence {
  revenue: number;
  cost: number;
}

const CHEAP_MARGIN_FLOOR = 1.2;
const CHEAP_MARGIN_TARGET = 0.2;
const CHEAP_MARGIN_MAX_CUT_FRACTION = 0.15;

/**
 * One source of truth for what a strategy charges.
 *
 * These are the prices each policy has always deployed at; Cycle 2 names them
 * so a price can also be *reverted* to its doctrine, not only ratcheted away
 * from it. A rival's price tag is the clearest signal the player reads, so it
 * has to mean the same thing on day 900 as it did on day 1.
 */
export function rivalDoctrinePrice(
  strategy: RivalStrategy,
  model: Pick<ModelEntity, 'paramsB'> & { stats: Pick<ModelEntity['stats'], 'capability'> },
): number {
  switch (strategy) {
    case 'cheap':
      return _cheapPrice(model);
    case 'open':
      return _round(Math.max(5, model.stats.capability * 0.18));
    case 'enterprise':
      return _round(Math.max(20, model.stats.capability * 0.42));
    case 'frontier':
      return _round(Math.max(18, model.stats.capability * 0.5));
  }
}

/**
 * The price anchor a lab is actually steering toward today.
 *
 * A recovery program repositions price — that is the whole point of making
 * pivots visible — but only inside the lab's own identity. Without the floor,
 * a frontier lab in a cheap recovery would list a capability-91 model at a
 * distilled utility model's price and take the entire elastic market with it.
 */
export function programAnchorPrice(
  coreStrategy: RivalStrategy,
  activeProgram: RivalStrategy,
  model: Pick<ModelEntity, 'paramsB'> & { stats: Pick<ModelEntity['stats'], 'capability'> },
): number {
  const core = rivalDoctrinePrice(coreStrategy, model);
  if (activeProgram === coreStrategy) {
    return core;
  }
  const target = rivalDoctrinePrice(activeProgram, model);
  return _round(
    Math.min(
      Math.max(target, core * RIVAL_PRICE_PIVOT_FLOOR),
      core * RIVAL_PRICE_REPAIR_CEILING,
    ),
  );
}

/**
 * The cheapest offer that beats `mine` on both axes, if anyone does.
 *
 * The same strict dominance the Models tab's Pareto chart draws
 * (`src/ui/paretoFrontier.ts`), reimplemented here because the engine may not
 * import the UI. Strict on purpose: an identical offer is not a reason to cut,
 * and a lab never dominates itself, so its own catalogue is excluded. Cheapest
 * rather than best, because the cheapest dominator is the offer a customer
 * actually switches to.
 */
export function dominatingOffer(
  mine: MarketPriceOffer,
  offers: readonly MarketPriceOffer[],
): MarketPriceOffer | undefined {
  let best: MarketPriceOffer | undefined;
  for (const offer of offers) {
    if (offer.actorId === mine.actorId) continue;
    if (offer.capability < mine.capability || offer.price > mine.price) continue;
    if (offer.capability === mine.capability && offer.price === mine.price) continue;
    if (
      !best ||
      offer.price < best.price ||
      (offer.price === best.price && offer.capability > best.capability)
    ) {
      best = offer;
    }
  }
  return best;
}

/**
 * The anchor a lab steers toward once the market has an opinion about it.
 *
 * An undominated lab is on doctrine and this changes nothing. A dominated one
 * — somebody is selling more capability for less money, so nobody rational
 * buys its flagship — aims at whichever is lower of matching the dominator's
 * capability per dollar and simply pricing under it, then stops at the same
 * `RIVAL_PRICE_PIVOT_FLOOR` a strategic pivot stops at. That floor is the
 * reason this is an extension of the Cycle 2 anchor rather than a second
 * pricing system: a frontier lab may answer a discounter, it may not become one.
 */
export function competitiveAnchorPrice(
  coreStrategy: RivalStrategy,
  activeProgram: RivalStrategy,
  model: PricedModel,
  dominator: MarketPriceOffer | undefined,
): number {
  const anchor = programAnchorPrice(coreStrategy, activeProgram, model);
  if (!dominator || !(dominator.capability > 0) || !(dominator.price > 0)) {
    return anchor;
  }
  const matchedValue =
    (model.stats.capability * dominator.price) / dominator.capability;
  const underDominator = dominator.price * RIVAL_PRICE_UNDERCUT_MARGIN;
  const floor = rivalDoctrinePrice(coreStrategy, model) * RIVAL_PRICE_PIVOT_FLOOR;
  return _round(
    Math.min(anchor, Math.max(floor, Math.min(matchedValue, underDominator))),
  );
}

/**
 * Emergency margin defence, bounded. Repair may lift price by `fraction`, but
 * never past `RIVAL_PRICE_REPAIR_CEILING` x the doctrine anchor: a crisis
 * changes a lab's price, not its identity.
 */
export function repairedPrice(
  price: number,
  doctrinePrice: number | undefined,
  fraction: number,
): number {
  const repaired = price * (1 + fraction);
  const ceiling =
    doctrinePrice !== undefined && doctrinePrice > 0
      ? doctrinePrice * RIVAL_PRICE_REPAIR_CEILING
      : Infinity;
  return _cents(Math.min(repaired, Math.max(price, ceiling)));
}

/** One gradual step from today's price back toward the doctrine anchor. */
export function reanchoredPrice(
  price: number,
  doctrinePrice: number,
  fraction: number,
): number {
  return _cents(price + (doctrinePrice - price) * fraction);
}

/** Is today's price far enough from the anchor to be worth a public move? */
export function isOffAnchor(
  price: number,
  doctrinePrice: number,
  tolerance = 0.02,
): boolean {
  if (!(price > 0) || !(doctrinePrice > 0)) {
    return false;
  }
  return Math.abs(price - doctrinePrice) / doctrinePrice > tolerance;
}

/**
 * Select one sustainable CheapMind price step from a settled operating book.
 *
 * The target keeps a 20% operating margin, never crosses the strategy floor,
 * and moves at most 15% per review. Returning a value is only a decision; the
 * canonical action executor remains the sole mutation boundary.
 */
export function cheapMarginPriceTarget(
  currentPrice: number,
  doctrinePrice: number,
  evidence: MarginPriceEvidence,
): number | undefined {
  if (
    !Number.isFinite(currentPrice) ||
    currentPrice <= 0 ||
    !Number.isFinite(doctrinePrice) ||
    doctrinePrice <= 0 ||
    !Number.isFinite(evidence.revenue) ||
    evidence.revenue <= 0 ||
    !Number.isFinite(evidence.cost) ||
    evidence.cost < 0
  ) {
    return undefined;
  }

  const realizedMargin = (evidence.revenue - evidence.cost) / evidence.revenue;
  if (realizedMargin <= CHEAP_MARGIN_TARGET) {
    return undefined;
  }

  const sustainablePrice =
    (currentPrice * evidence.cost) /
    evidence.revenue /
    (1 - CHEAP_MARGIN_TARGET);
  const commercialAnchor = Math.max(
    CHEAP_MARGIN_FLOOR,
    Math.min(currentPrice, doctrinePrice, sustainablePrice),
  );
  const boundedStep = Math.max(
    commercialAnchor,
    currentPrice * (1 - CHEAP_MARGIN_MAX_CUT_FRACTION),
  );
  // Round upward to cents. Flooring here can make a nominal 15% bound larger
  // than 15% after currency quantization (for example, $2.89 -> $2.45).
  const price = _ceilCents(boundedStep);
  return price < currentPrice ? price : undefined;
}

function _cheapPrice(model: PricedModel): number {
  if (model.paramsB < REFERENCE_PARAMS_B) {
    // A sub-reference model is cheap to serve, so the value doctrine prices it
    // off that cost rather than off its benchmark — but not at a flat $1.50.
    // Balance pass 2 made small models the cheap lab's *whole* portfolio (it
    // trains at 2-8B now, it does not distil), and a fixed price meant a lab
    // that spent a year improving a model charged the same for it either way.
    // The divisor is 24 rather than the 20 the reference-size branch uses, so a
    // small model is always the cheaper half of the value doctrine, and it is
    // calibrated to CheapMind's actual range (capability 28 at launch, 72 at
    // its ceiling): the anchor leaves its floor immediately and reaches its cap
    // around capability 47. At 32 the anchor never left $1.20 in the lab's
    // first three quarters, and a value lab whose price tag never moves is not
    // running a price campaign.
    return _round(Math.max(1.2, Math.min(1.95, model.stats.capability / 24)));
  }
  return _round(
    Math.max(1.6, Math.min(1.95, model.stats.capability / 20)),
  );
}

function _round(value: number): number {
  return Math.round(value * 100) / 100;
}

function _cents(value: number): number {
  return Math.max(0.01, Math.floor(value * 100) / 100);
}

function _ceilCents(value: number): number {
  return Math.max(0.01, Math.ceil(value * 100 - 1e-9) / 100);
}

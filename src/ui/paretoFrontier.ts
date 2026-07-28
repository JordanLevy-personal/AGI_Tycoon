import { isBoardEligible, pricePerfEligibleRivals } from '../engine/_market';
import { playerLabName } from '../engine/state';
import type { GameState, ModelEntity, Rival } from '../engine/types';
import { labColor } from './shareSeries';

/**
 * The market's whole offer, priced against what it can do.
 *
 * `CAPABILITY PER DOLLAR` charts one number per lab over time — each lab's best
 * value, which is a summary. This is the cross-section: every model anybody can
 * buy today, one point each, price against capability.
 *
 * A point is **dominated** when some other model on sale is at least as capable
 * for no more money. Nobody rational buys a dominated model, so the undominated
 * set — the frontier — is the market's real offer, and everything below and
 * right of it is somebody's mistake. When it is yours, that is the diagnosis:
 * not "your price is high" but "this exact model beats you on both axes".
 *
 * Eligibility is the engine's, not a second opinion: `isBoardEligible` for what
 * is on sale, `pricePerfEligibleRivals` for whose catalogue still trades.
 */

export interface ParetoPoint {
  key: string;
  actorId: string;
  lab: string;
  isPlayer: boolean;
  color: string;
  modelId: string;
  model: string;
  price: number;
  capability: number;
  capabilityPerDollar: number;
  onFrontier: boolean;
  /** The model that beats it on both axes; the cheapest such, since that is
   * the one a customer would actually switch to. */
  dominatedBy?: string;
  dominatedByLab?: string;
}

export interface ParetoMarket {
  points: ParetoPoint[];
  /** The undominated set, ordered by price ascending — the traced line. */
  frontier: ParetoPoint[];
  /** Log-scale x bounds, padded evenly in log space. */
  priceDomain: [number, number];
  /** Round price marks inside that domain — a log axis left to its own devices
   * ticks wherever the data happens to sit, which reads as noise. */
  priceTicks: number[];
  capabilityDomain: [number, number];
  empty: boolean;
}

/** A tenth of a decade of padding either side, so the cheapest and dearest
 * models are not pinned to the axis walls. */
const LOG_PAD = 0.1;

/** Headroom above the best model, so the frontier is not drawn along the lid. */
const CAPABILITY_HEADROOM = 1.08;

export function buildParetoMarket(state: GameState): ParetoMarket {
  const points = _offers(state);
  _markDominance(points);
  const prices = points.map((point) => point.price);
  const capabilities = points.map((point) => point.capability);
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const priceDomain: [number, number] =
    points.length === 0
      ? [1, 10]
      : [10 ** (Math.log10(low) - LOG_PAD), 10 ** (Math.log10(high) + LOG_PAD)];

  return {
    points,
    frontier: points
      .filter((point) => point.onFrontier)
      .sort((a, b) => a.price - b.price || b.capability - a.capability),
    priceDomain,
    priceTicks: _priceTicks(priceDomain),
    capabilityDomain: [
      0,
      points.length === 0
        ? 100
        : Math.ceil((Math.max(...capabilities) * CAPABILITY_HEADROOM) / 10) * 10,
    ],
    empty: points.length === 0,
  };
}

/** 1-2-5 per decade: the ladder a reader already has in their head for prices. */
const TICK_MANTISSAS = [1, 2, 5];

function _priceTicks([low, high]: [number, number]): number[] {
  const ticks: number[] = [];
  for (let decade = -2; decade <= 4; decade += 1) {
    for (const mantissa of TICK_MANTISSAS) {
      const tick = mantissa * 10 ** decade;
      if (tick >= low && tick <= high) ticks.push(tick);
    }
  }
  // A market spanning less than one step still needs an axis; fall back to the
  // bounds themselves rather than drawing a bare line.
  return ticks.length >= 2 ? ticks : [_round(low), _round(high)];
}

function _round(value: number): number {
  return Number(value.toPrecision(2));
}

/** Everything a customer could put on a purchase order today. */
function _offers(state: GameState): ParetoPoint[] {
  return [
    ..._labOffers(state.models, 'player', playerLabName(state), true),
    ...pricePerfEligibleRivals(state.rivals).flatMap((rival: Rival) =>
      _labOffers(rival.models ?? [], rival.id, rival.name, false, rival),
    ),
  ];
}

function _labOffers(
  models: readonly ModelEntity[],
  actorId: string,
  lab: string,
  isPlayer: boolean,
  rival?: Rival,
): ParetoPoint[] {
  return models
    .filter((model) => isBoardEligible(model) && model.price > 0)
    .map((model) => ({
      key: `${actorId}:${model.id}`,
      actorId,
      lab,
      isPlayer,
      color: labColor(actorId, isPlayer, rival?.strategy),
      modelId: model.id,
      model: model.name,
      price: model.price,
      capability: model.stats.capability,
      capabilityPerDollar: model.stats.capability / model.price,
      onFrontier: true,
    }));
}

/**
 * Strict dominance, both ways round.
 *
 * Two models at the same price and the same capability do not dominate each
 * other — neither is a reason not to buy the other — so both stay on the
 * frontier. Dropping the strictness would delete one of them arbitrarily, by
 * whichever happened to be earlier in the array.
 */
function _markDominance(points: ParetoPoint[]): void {
  for (const point of points) {
    const dominators = points.filter(
      (other) =>
        other !== point &&
        other.capability >= point.capability &&
        other.price <= point.price &&
        (other.capability > point.capability || other.price < point.price),
    );
    if (dominators.length === 0) continue;

    const best = dominators.reduce((cheapest, candidate) =>
      candidate.price < cheapest.price ||
      (candidate.price === cheapest.price && candidate.capability > cheapest.capability)
        ? candidate
        : cheapest,
    );
    point.onFrontier = false;
    point.dominatedBy = best.model;
    point.dominatedByLab = best.lab;
  }
}

import {
  REFERENCE_PARAMS_B,
  RIVAL_PRICE_PIVOT_FLOOR,
  RIVAL_PRICE_REPAIR_CEILING,
} from '../constants';
import type { ModelEntity, RivalStrategy } from '../types';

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

function _cheapPrice(
  model: Pick<ModelEntity, 'paramsB'> & { stats: Pick<ModelEntity['stats'], 'capability'> },
): number {
  if (model.paramsB < REFERENCE_PARAMS_B) {
    return 1.5;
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

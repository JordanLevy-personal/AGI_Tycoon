import type { DayStats, ModelEntity, ModelStatus } from '../engine/types';
import { price } from './format';
import type { LabEvent } from './labEvents';

/**
 * One model's book over time: what the market asked for, and what you served.
 *
 * The portfolio table gives each model one number per column for today, which
 * cannot say whether today is the trend or the exception — and, the reason this
 * exists, cannot say what the last price cut did to the curve. Requested
 * against served makes undersupply the visible gap it is; this model's own
 * price moves, marked on the same x axis, make elasticity readable *before*
 * committing to the next reprice.
 *
 * Player models only, by construction: `DayStats.models` is the player's own
 * per-model book. A rival's equivalent does not exist in the day's stats and is
 * not worth inventing an estimate for.
 */

export interface ModelDemandPoint {
  day: number;
  requested: number;
  served: number;
}

export interface ModelDemandMarker {
  key: string;
  day: number;
  direction: 'cut' | 'raise';
  title: string;
  detail: string;
}

export interface ModelDemandChart {
  modelId: string;
  name: string;
  status: ModelStatus;
  statusLabel: string;
  price: number;
  priceLabel: string;
  capability: number;
  /** Undefined when nothing is charged: a free model has no value FOR MONEY,
   * not an infinite one. Same rule as the lab profile's catalogue. */
  capabilityPerDollar?: number;
  capabilityPerDollarLabel: string;
  points: ModelDemandPoint[];
  markers: ModelDemandMarker[];
  /** Delivered over requested across the whole plotted window. */
  fillRate?: number;
  /** Tokens asked for and not served, summed over the window. */
  shortfall: number;
  starved: boolean;
  /** The model has not traded a day yet. */
  empty: boolean;
}

export interface ModelDemandInput {
  model: ModelEntity;
  dailySeries: readonly DayStats[];
  events: readonly LabEvent[];
}

const STATUS_LABEL: Record<ModelStatus, string> = {
  training: 'training',
  ready: 'ready to deploy',
  serving: 'serving',
  openWeights: 'open weights',
  deprecated: 'deprecated',
};

/** Below this, the shortfall is rounding rather than starvation. */
const FILL_EPSILON = 1e-6;

export function buildModelDemandChart(input: ModelDemandInput): ModelDemandChart {
  const { model } = input;
  const points = _points(input);
  const requested = points.reduce((sum, point) => sum + point.requested, 0);
  const served = points.reduce((sum, point) => sum + point.served, 0);
  const perDollar = model.price > 0 ? model.stats.capability / model.price : undefined;

  return {
    modelId: model.id,
    name: model.name,
    status: model.status,
    statusLabel: STATUS_LABEL[model.status],
    price: model.price,
    priceLabel: price(model.price),
    capability: model.stats.capability,
    capabilityPerDollar: perDollar,
    capabilityPerDollarLabel: perDollar === undefined ? '—' : perDollar.toFixed(2),
    points,
    markers: _markers(input),
    // One ratio over the summed window rather than a mean of daily ratios: a
    // tiny perfect day must not cancel out a huge failed one.
    fillRate: requested > 0 ? served / requested : points.length > 0 ? 1 : undefined,
    shortfall: Math.max(0, requested - served),
    starved: requested - served > FILL_EPSILON,
    empty: points.length === 0,
  };
}

/**
 * A day the model was not on the books contributes nothing — not a zero.
 * Charting zero for the fortnight before a launch draws a flat floor and then a
 * cliff, which reads as demand collapsing to nothing before it ever existed.
 */
function _points(input: ModelDemandInput): ModelDemandPoint[] {
  return input.dailySeries.flatMap((day) => {
    const row = day.models?.find((entry) => entry.modelId === input.model.id);
    return row
      ? [{ day: day.day, requested: row.demandTokens, served: row.servedTokens }]
      : [];
  });
}

/**
 * This model's price moves, and only this model's.
 *
 * Both halves of the match are load-bearing: model ids are numbered PER LAB, so
 * a rival's `model-2` and the player's `model-2` are the same string, and a
 * price marker taken from the wrong lab would be a fabricated cause for a curve
 * it never touched.
 */
function _markers(input: ModelDemandInput): ModelDemandMarker[] {
  return input.events
    .filter(
      (event) =>
        event.type === 'price' &&
        event.actorId === 'player' &&
        event.modelId === input.model.id,
    )
    .sort((a, b) => a.day - b.day)
    .map((event) => ({
      key: event.id,
      day: event.day,
      direction: event.title.toLowerCase().includes('cut')
        ? ('cut' as const)
        : ('raise' as const),
      title: event.title,
      detail: event.detail,
    }));
}

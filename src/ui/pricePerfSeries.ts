import { pricePerfEligibleRivals } from '../engine/_market';
import type { GameState, ModelEntity, RivalStrategy } from '../engine/types';
import { labColor } from './shareSeries';
import { playerLabName } from '../engine/state';

/**
 * Capability per dollar, live.
 *
 * The price/perf board used to be a quarter-close leaderboard, which meant the
 * one number that describes whether your pricing is competitive was invisible
 * for eighty-nine days out of ninety. This samples it every day instead: each
 * lab's best value-for-money model, charted over time, so undercutting shows
 * up as the line it is.
 *
 * The board is deliberately about what is *for sale*: unreleased models and
 * exited labs are off it, matching `pricePerfLeaderboard` in the engine.
 */

const SELLABLE = new Set<ModelEntity['status']>(['serving', 'openWeights']);

export interface PricePerfLabSample {
  actorId: string;
  lab: string;
  isPlayer: boolean;
  strategy?: RivalStrategy;
  model: string;
  capability: number;
  price: number;
  /** capability / price — bigger is better value. */
  score: number;
}

export interface PricePerfSample {
  day: number;
  labs: PricePerfLabSample[];
}

/** Identity and colour of one plotted line — the same four fields the stacked
 * chart keys its bands on, without the stack's visibility flag. */
export interface PricePerfLab {
  actorId: string;
  lab: string;
  isPlayer: boolean;
  color: string;
}

export interface PricePerfSeries {
  labs: PricePerfLab[];
  /** One row per sampled day; a lab with nothing for sale is simply absent,
   * which recharts draws as a gap rather than a collapse to zero. */
  points: Array<{ day: number } & Record<string, number>>;
}

export function samplePricePerf(state: GameState, day: number): PricePerfSample {
  const labs: PricePerfLabSample[] = [];
  const best = _bestValueModel(state.models);
  if (best) {
    labs.push({
      actorId: 'player',
      lab: playerLabName(state),
      isPlayer: true,
      model: best.name,
      capability: best.stats.capability,
      price: best.price,
      score: best.stats.capability / best.price,
    });
  }

  for (const rival of pricePerfEligibleRivals(state.rivals)) {
    if (rival.price <= 0) continue;
    labs.push({
      actorId: rival.id,
      lab: rival.name,
      isPlayer: false,
      strategy: rival.strategy,
      model: rival.modelName,
      capability: rival.capability,
      price: rival.price,
      score: rival.capability / rival.price,
    });
  }

  return { day, labs };
}

export function buildPricePerfSeries(
  samples: readonly PricePerfSample[],
): PricePerfSeries {
  const seen = new Map<string, PricePerfLabSample>();
  for (const sample of samples) {
    for (const lab of sample.labs) {
      seen.set(lab.actorId, lab);
    }
  }

  const labs = [...seen.values()]
    .sort((a, b) => Number(b.isPlayer) - Number(a.isPlayer))
    .map((lab) => ({
      actorId: lab.actorId,
      lab: lab.lab,
      isPlayer: lab.isPlayer,
      color: labColor(lab.actorId, lab.isPlayer, lab.strategy),
    }));

  const points = samples.map((sample) => {
    const point = { day: sample.day } as { day: number } & Record<string, number>;
    for (const lab of sample.labs) {
      point[lab.actorId] = +lab.score.toFixed(4);
    }
    return point;
  });

  return { labs, points };
}

/** The best *value*, not the best model: a lab's cheapest route to capability
 * is what its rivals have to answer. */
function _bestValueModel(
  models: readonly ModelEntity[],
): ModelEntity | undefined {
  return models
    .filter((model) => SELLABLE.has(model.status) && model.price > 0)
    .reduce<ModelEntity | undefined>(
      (best, model) =>
        !best ||
        model.stats.capability / model.price >
          best.stats.capability / best.price
          ? model
          : best,
      undefined,
    );
}

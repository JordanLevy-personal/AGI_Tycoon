import { describe, expect, it } from 'vitest';
import { buildParetoMarket } from '../../src/ui/paretoFrontier';
import type { GameState, ModelEntity } from '../../src/engine/types';
import { makeModel, makeRival, makeState } from '../engine/fixtures';

/**
 * Everything you can buy today, priced against what it can do.
 *
 * A model is DOMINATED when another model on sale is at least as capable for
 * no more money — nobody rational buys it, and if it is yours, that is the
 * whole diagnosis. The frontier is what is left: the undominated set, which is
 * the shape of the market's actual offer.
 */

function priced(
  id: string,
  name: string,
  price: number,
  capability: number,
  overrides: Partial<ModelEntity> = {},
): ModelEntity {
  return makeModel({
    id,
    name,
    price,
    status: 'serving',
    stats: {
      capability,
      knowledge: capability,
      alignment: capability,
      efficiency: 50,
      safety: 50,
    },
    ...overrides,
  });
}

function market(models: ModelEntity[], rivalModels: ModelEntity[] = []): GameState {
  return makeState({
    company: { ...makeState().company, name: 'Aurora Labs' },
    models,
    rivals:
      rivalModels.length > 0
        ? [makeRival({ id: 'cheapmind', strategy: 'cheap', models: rivalModels })]
        : [],
  });
}

describe('who is on the frontier', () => {
  it('traces the undominated set, ordered by price', () => {
    const state = market(
      [priced('m1', 'Nova-1', 10, 50)],
      [
        priced('cm-1', 'CM-1', 4, 28),
        priced('cm-2', 'CM-2', 2, 32), // cheaper AND better than CM-1
        priced('cm-3', 'CM-3', 25, 70),
      ],
    );

    const board = buildParetoMarket(state);

    expect(board.frontier.map((point) => point.model)).toEqual([
      'CM-2',
      'Nova-1',
      'CM-3',
    ]);
    expect(board.points.find((point) => point.model === 'CM-1')!.onFrontier).toBe(false);
  });

  it('names the model that dominates a dominated one', () => {
    const state = market([priced('m1', 'Nova-1', 12, 40)], [priced('cm-2', 'CM-2', 6, 55)]);

    const dominated = buildParetoMarket(state).points.find(
      (point) => point.model === 'Nova-1',
    )!;

    expect(dominated.onFrontier).toBe(false);
    expect(dominated.dominatedBy).toBe('CM-2');
    expect(dominated.dominatedByLab).toBe('CheapMind');
  });

  it('at the same price, the weaker model is dominated', () => {
    const state = market([priced('m1', 'Nova-1', 10, 40)], [priced('cm-2', 'CM-2', 10, 55)]);

    const board = buildParetoMarket(state);

    expect(board.frontier.map((point) => point.model)).toEqual(['CM-2']);
  });

  it('at the same capability, the dearer model is dominated', () => {
    const state = market([priced('m1', 'Nova-1', 14, 50)], [priced('cm-2', 'CM-2', 9, 50)]);

    const board = buildParetoMarket(state);

    expect(board.frontier.map((point) => point.model)).toEqual(['CM-2']);
  });

  it('leaves two identical offers both standing — neither beats the other', () => {
    const state = market([priced('m1', 'Nova-1', 10, 50)], [priced('cm-2', 'CM-2', 10, 50)]);

    const board = buildParetoMarket(state);

    expect(board.frontier).toHaveLength(2);
    expect(board.points.every((point) => point.dominatedBy === undefined)).toBe(true);
  });

  it('puts the only model in the market on the frontier', () => {
    const board = buildParetoMarket(market([priced('m1', 'Nova-1', 10, 50)]));

    expect(board.frontier.map((point) => point.model)).toEqual(['Nova-1']);
    expect(board.empty).toBe(false);
  });

  it('has an empty frontier when nothing is for sale', () => {
    const board = buildParetoMarket(market([]));

    expect(board.empty).toBe(true);
    expect(board.frontier).toEqual([]);
    expect(board.points).toEqual([]);
  });
});

describe('what counts as purchasable', () => {
  it('is on the board only once it is actually on sale', () => {
    const state = market([
      priced('m1', 'Nova-1', 10, 50),
      priced('m2', 'Nova-2', 12, 70, { status: 'ready' }),
      priced('m3', 'Nova-0', 6, 20, { status: 'deprecated' }),
      priced('m4', 'Nova-Open', 3, 45, { status: 'openWeights' }),
    ]);

    const board = buildParetoMarket(state);

    // Open weights are still a paid listing; a finished pretrain and a retired
    // model are not offers anybody can take.
    expect(board.points.map((point) => point.model).sort()).toEqual([
      'Nova-1',
      'Nova-Open',
    ]);
  });

  it('drops a model nobody is charged for — free has no price axis', () => {
    const state = market([priced('m1', 'Nova-1', 10, 50), priced('m2', 'Nova-Free', 0, 44)]);

    expect(buildParetoMarket(state).points.map((point) => point.model)).toEqual(['Nova-1']);
  });

  it('takes an exited lab’s catalogue off the market with it', () => {
    const state = makeState({
      models: [priced('m1', 'Nova-1', 10, 50)],
      rivals: [
        makeRival({
          id: 'cheapmind',
          strategy: 'cheap',
          models: [priced('cm-2', 'CM-2', 2, 60)],
          solvency: {
            status: 'exited',
            distressedRaises: 2,
            exitDay: 240,
            legacy: 'shelved',
          },
        }),
      ],
    });

    expect(buildParetoMarket(state).points.map((point) => point.model)).toEqual(['Nova-1']);
  });
});

describe('what the chart needs to draw it', () => {
  it('carries the lab, its doctrine colour, and capability per dollar', () => {
    const state = market([priced('m1', 'Nova-1', 10, 50)], [priced('cm-2', 'CM-2', 2, 32)]);

    const board = buildParetoMarket(state);
    const player = board.points.find((point) => point.isPlayer)!;
    const rival = board.points.find((point) => !point.isPlayer)!;

    expect(player.lab).toBe('Aurora Labs');
    expect(player.color).toBe('#3ddc84');
    expect(player.capabilityPerDollar).toBeCloseTo(5, 6);
    expect(rival.lab).toBe('CheapMind');
    expect(rival.color).toBe('#ffb454');
    expect(rival.capabilityPerDollar).toBeCloseTo(16, 6);
  });

  it('pads the price axis multiplicatively, because it is a log axis', () => {
    const state = market([priced('m1', 'Nova-1', 20, 50)], [priced('cm-2', 'CM-2', 2, 32)]);

    const [low, high] = buildParetoMarket(state).priceDomain;

    expect(low).toBeLessThan(2);
    expect(high).toBeGreaterThan(20);
    // Equal padding in log space, so a $2-to-$27 market is not squashed left.
    expect(Math.log10(2 / low)).toBeCloseTo(Math.log10(high / 20), 6);
  });

  it('gives the capability axis room above the best model and never dips below zero', () => {
    const state = market([priced('m1', 'Nova-1', 20, 50)], [priced('cm-2', 'CM-2', 2, 32)]);

    const [low, high] = buildParetoMarket(state).capabilityDomain;

    expect(low).toBe(0);
    expect(high).toBeGreaterThan(50);
    // A readable tick, not the arithmetic that produced it: an axis reading
    // 69.94342182212269 is the view model leaking into the chrome.
    expect(high % 10).toBe(0);
  });

  it('ticks the price axis at prices, not at whatever the data happened to be', () => {
    const state = market(
      [priced('m1', 'Nova-1', 16.6, 50)],
      [priced('cm-2', 'CM-2', 1.63, 32), priced('cm-3', 'CM-3', 8.04, 35)],
    );

    const board = buildParetoMarket(state);

    expect(board.priceTicks).toEqual([2, 5, 10, 20]);
    // Inside the padded domain, or recharts silently drops them.
    for (const tick of board.priceTicks) {
      expect(tick).toBeGreaterThanOrEqual(board.priceDomain[0]);
      expect(tick).toBeLessThanOrEqual(board.priceDomain[1]);
    }
  });

  it('always offers at least two ticks, however narrow the market', () => {
    const state = market([priced('m1', 'Nova-1', 9.4, 50)], [priced('cm-2', 'CM-2', 9.6, 32)]);

    expect(buildParetoMarket(state).priceTicks.length).toBeGreaterThanOrEqual(2);
  });
});

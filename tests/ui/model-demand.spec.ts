import { describe, expect, it } from 'vitest';
import { buildModelDemandChart } from '../../src/ui/modelDemandSeries';
import type { LabEvent } from '../../src/ui/labEvents';
import { makeModel } from '../engine/fixtures';
import { makeDayModel, makeDayStats } from './fixtures';

/**
 * One model's book, over time.
 *
 * The portfolio table gives a model one number per column for today. What it
 * cannot say is whether today is the trend or the exception, and — the reason
 * this exists — what the last price move did to the curve. Requested against
 * served, with this model's own price moves marked, is price elasticity made
 * readable before you commit to the next reprice.
 */

function day(dayIndex: number, rows: Array<Partial<Parameters<typeof makeDayModel>[0]>>) {
  return makeDayStats({
    day: dayIndex,
    models: rows.map((row) => makeDayModel(row)),
  });
}

function priceEvent(overrides: Partial<LabEvent> = {}): LabEvent {
  return {
    id: `${overrides.day ?? 10}:player:price:${overrides.modelId ?? 'm1'}`,
    day: 10,
    actorId: 'player',
    lab: 'Aurora Labs',
    isPlayer: true,
    type: 'price',
    category: 'pricing',
    title: 'Aurora Labs cut Nova-1',
    detail: '$10.0 → $7.00/1M tok (-30%)',
    modelId: 'm1',
    ...overrides,
  };
}

describe('one model’s demand curve', () => {
  it('plots requested against served, in day order, from that model’s rows alone', () => {
    const chart = buildModelDemandChart({
      model: makeModel({ id: 'm1', name: 'Nova-1' }),
      dailySeries: [
        day(1, [
          { modelId: 'm1', demandTokens: 400, servedTokens: 400 },
          { modelId: 'm2', demandTokens: 999, servedTokens: 1 },
        ]),
        day(2, [{ modelId: 'm1', demandTokens: 500, servedTokens: 320 }]),
      ],
      events: [],
    });

    expect(chart.points).toEqual([
      { day: 1, requested: 400, served: 400 },
      { day: 2, requested: 500, served: 320 },
    ]);
  });

  it('leaves a gap for the days before the model existed rather than drawing zero', () => {
    const chart = buildModelDemandChart({
      model: makeModel({ id: 'm2' }),
      dailySeries: [
        day(1, [{ modelId: 'm1' }]),
        day(2, [{ modelId: 'm1' }, { modelId: 'm2', demandTokens: 90, servedTokens: 90 }]),
      ],
      events: [],
    });

    expect(chart.points.map((point) => point.day)).toEqual([2]);
  });

  it('reads the gap between asked and delivered as the undersupply it is', () => {
    const chart = buildModelDemandChart({
      model: makeModel({ id: 'm1' }),
      dailySeries: [
        day(1, [{ modelId: 'm1', demandTokens: 400, servedTokens: 400 }]),
        day(2, [{ modelId: 'm1', demandTokens: 600, servedTokens: 300 }]),
      ],
      events: [],
    });

    // One ratio over the whole window, not a mean of daily ratios: a tiny
    // perfect day must not cancel a big failed one.
    expect(chart.fillRate).toBeCloseTo(700 / 1000, 6);
    expect(chart.shortfall).toBe(300);
    expect(chart.starved).toBe(true);
  });

  it('is not starved when every token asked for was delivered', () => {
    const chart = buildModelDemandChart({
      model: makeModel({ id: 'm1' }),
      dailySeries: [day(1, [{ modelId: 'm1', demandTokens: 400, servedTokens: 400 }])],
      events: [],
    });

    expect(chart.fillRate).toBe(1);
    expect(chart.starved).toBe(false);
  });

  it('says so when the model has not traded a day yet', () => {
    const chart = buildModelDemandChart({
      model: makeModel({ id: 'm1' }),
      dailySeries: [],
      events: [],
    });

    expect(chart.empty).toBe(true);
    expect(chart.points).toEqual([]);
    expect(chart.fillRate).toBeUndefined();
  });
});

describe('the model’s own price moves, and nobody else’s', () => {
  it('marks this model’s repricing days off the spine', () => {
    const chart = buildModelDemandChart({
      model: makeModel({ id: 'm1' }),
      dailySeries: [day(12, [{ modelId: 'm1' }])],
      events: [
        priceEvent({ day: 12, modelId: 'm1' }),
        // Another model of the player's, and a rival's model that shares the
        // id — model ids are numbered per lab, so both must be excluded.
        priceEvent({ day: 12, modelId: 'm2', id: '12:player:price:m2' }),
        priceEvent({
          day: 12,
          modelId: 'm1',
          actorId: 'cheapmind',
          isPlayer: false,
          id: '12:cheapmind:price:m1',
        }),
      ],
    });

    expect(chart.markers).toHaveLength(1);
    expect(chart.markers[0].day).toBe(12);
    expect(chart.markers[0].direction).toBe('cut');
    expect(chart.markers[0].detail).toContain('$7.00');
  });

  it('marks a rise as a rise, and the launch as neither', () => {
    const chart = buildModelDemandChart({
      model: makeModel({ id: 'm1' }),
      dailySeries: [day(20, [{ modelId: 'm1' }])],
      events: [
        priceEvent({
          day: 20,
          title: 'Aurora Labs raised Nova-1',
          detail: '$7.00 → $12.0/1M tok (+71%)',
          id: '20:player:price:m1',
        }),
        // A release is on the spine for this model too; it is not a price move.
        {
          ...priceEvent({ day: 4, id: '4:player:release:m1' }),
          type: 'release',
          category: 'releases',
          title: 'Aurora Labs released Nova-1',
        },
      ],
    });

    expect(chart.markers.map((marker) => marker.direction)).toEqual(['raise']);
  });

  it('orders the markers by day so the chart draws them left to right', () => {
    const chart = buildModelDemandChart({
      model: makeModel({ id: 'm1' }),
      dailySeries: [day(30, [{ modelId: 'm1' }])],
      events: [
        priceEvent({ day: 30, id: '30:player:price:m1' }),
        priceEvent({ day: 8, id: '8:player:price:m1' }),
      ],
    });

    expect(chart.markers.map((marker) => marker.day)).toEqual([8, 30]);
  });
});

describe('the header says what the model is right now', () => {
  it('carries the live price, capability and capability per dollar', () => {
    const chart = buildModelDemandChart({
      model: makeModel({
        id: 'm1',
        name: 'Nova-1',
        price: 8,
        status: 'serving',
        stats: {
          capability: 64,
          knowledge: 70,
          alignment: 58,
          efficiency: 50,
          safety: 50,
        },
      }),
      dailySeries: [day(3, [{ modelId: 'm1' }])],
      events: [],
    });

    expect(chart.name).toBe('Nova-1');
    expect(chart.priceLabel).toBe('$8.00');
    expect(chart.capability).toBe(64);
    expect(chart.capabilityPerDollar).toBeCloseTo(8, 6);
    expect(chart.statusLabel).toBe('serving');
  });

  it('has no capability per dollar for a model nobody is charged for', () => {
    const chart = buildModelDemandChart({
      model: makeModel({ id: 'm1', price: 0, status: 'openWeights' }),
      dailySeries: [],
      events: [],
    });

    // A free model has no value FOR MONEY, not an infinite one.
    expect(chart.capabilityPerDollar).toBeUndefined();
    expect(chart.capabilityPerDollarLabel).toBe('—');
  });
});

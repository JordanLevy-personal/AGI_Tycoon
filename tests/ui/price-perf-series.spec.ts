import { describe, expect, it } from 'vitest';
import {
  buildPricePerfSeries,
  samplePricePerf,
} from '../../src/ui/pricePerfSeries';
import { makeModel, makeRival, makeState } from '../engine/fixtures';

function stateWithField() {
  return makeState({
    models: [
      makeModel({ id: 'nova-1', name: 'Nova-1', price: 10, status: 'serving' }),
    ],
    rivals: [
      makeRival({ id: 'cheapmind', strategy: 'cheap', capability: 60, price: 4 }),
      makeRival({ id: 'frontiermax', strategy: 'frontier', capability: 80, price: 40 }),
    ],
  });
}

describe('capability-per-dollar sampling', () => {
  it('records every lab’s best value-for-money model on a given day', () => {
    const sample = samplePricePerf(stateWithField(), 12);

    expect(sample.day).toBe(12);
    expect(
      sample.labs.map((lab) => [lab.actorId, lab.score]),
    ).toEqual([
      ['player', 5],
      ['cheapmind', 15],
      ['frontiermax', 2],
    ]);
    expect(sample.labs[0].model).toBe('Nova-1');
    expect(sample.labs[0].capability).toBe(50);
    expect(sample.labs[0].price).toBe(10);
  });

  it('takes your best value model, not your best capability model', () => {
    const state = makeState({
      models: [
        makeModel({ id: 'flag', name: 'Flagship', price: 40, status: 'serving' }),
        makeModel({
          id: 'value',
          name: 'Value',
          price: 5,
          status: 'serving',
          stats: {
            capability: 40,
            knowledge: 40,
            alignment: 40,
            efficiency: 50,
            safety: 50,
          },
        }),
      ],
      rivals: [],
    });

    const [player] = samplePricePerf(state, 1).labs;
    expect(player.model).toBe('Value');
    expect(player.score).toBeCloseTo(8, 9);
  });

  it('leaves a model that is not for sale off the value board', () => {
    const state = makeState({
      models: [
        makeModel({ id: 'ready', name: 'Unreleased', price: 1, status: 'ready' }),
        makeModel({ id: 'serving', name: 'Live', price: 10, status: 'serving' }),
      ],
      rivals: [],
    });
    expect(samplePricePerf(state, 1).labs[0].model).toBe('Live');
  });

  it('drops a lab that has exited: nothing it shipped is for sale', () => {
    const state = stateWithField();
    state.rivals[0].solvency = {
      status: 'exited',
      distressedRaises: 3,
      legacy: 'shelved',
    };
    expect(
      samplePricePerf(state, 5).labs.map((lab) => lab.actorId),
    ).toEqual(['player', 'frontiermax']);
  });

  it('omits a lab with nothing priced rather than dividing by zero', () => {
    const state = makeState({ models: [], rivals: [] });
    expect(samplePricePerf(state, 1).labs).toEqual([]);
  });
});

describe('capability-per-dollar series', () => {
  it('charts one line per lab over the sampled days', () => {
    const series = buildPricePerfSeries([
      samplePricePerf(stateWithField(), 1),
      samplePricePerf(stateWithField(), 2),
    ]);

    expect(series.labs.map((lab) => lab.actorId)).toEqual([
      'player',
      'cheapmind',
      'frontiermax',
    ]);
    expect(series.points).toEqual([
      { day: 1, player: 5, cheapmind: 15, frontiermax: 2 },
      { day: 2, player: 5, cheapmind: 15, frontiermax: 2 },
    ]);
    expect(series.labs[0].isPlayer).toBe(true);
  });

  it('leaves a gap rather than a zero for a day a lab had nothing for sale', () => {
    const first = samplePricePerf(stateWithField(), 1);
    const gone = stateWithField();
    gone.rivals[0].solvency = {
      status: 'exited',
      distressedRaises: 3,
      legacy: 'shelved',
    };
    const series = buildPricePerfSeries([first, samplePricePerf(gone, 2)]);

    expect(series.points[1].cheapmind).toBeUndefined();
    expect('cheapmind' in series.points[0]).toBe(true);
  });

  it('reports empty before the first sample', () => {
    expect(buildPricePerfSeries([])).toEqual({ labs: [], points: [] });
  });
});

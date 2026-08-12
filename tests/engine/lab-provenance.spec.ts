import { describe, expect, it } from 'vitest';
import {
  applyActions,
  applyRivalActions,
  runDay,
} from '../../src/engine/simulation';
import { createInitialState, currentDay, normalizeRival } from '../../src/engine/state';
import { DAYS_PER_QUARTER } from '../../src/engine/constants';
import { makeModel, makeRival, makeState } from './fixtures';

/**
 * Release provenance: a model has to remember the DAY it went live and what it
 * cost on that day.
 *
 * The Wire knows both at the moment they happen and then forgets; `releasedQuarter`
 * survives but is far too coarse for a marker on a daily chart or a lab profile's
 * catalogue. These three fields are the durable record, and they are optional
 * because every model saved before them predates the record and must load anyway.
 */
describe('release provenance', () => {
  it('stamps the launch day and the launch price when a model deploys', () => {
    const state = makeState({
      quarter: 2,
      dayOfQuarter: 15,
      models: [makeModel({ id: 'm2', status: 'ready', price: 10 })],
    });

    const result = applyActions(state, [
      { type: 'deploy', modelId: 'm2', price: 12.5 },
    ]);

    const model = result.state.models.find((entity) => entity.id === 'm2');
    expect(model?.releasedDay).toBe(DAYS_PER_QUARTER + 15);
    expect(model?.launchPrice).toBe(12.5);
    // The launch price is a record of the past, not an alias for the live one.
    expect(model?.price).toBe(12.5);
  });

  it('keeps the launch price frozen when the model is repriced later', () => {
    const deployed = applyActions(
      makeState({ models: [makeModel({ id: 'm2', status: 'ready' })] }),
      [{ type: 'deploy', modelId: 'm2', price: 12.5 }],
    );

    const repriced = applyActions(deployed.state, [
      { type: 'setPrice', modelId: 'm2', price: 4 },
    ]);

    const model = repriced.state.models.find((entity) => entity.id === 'm2');
    expect(model?.launchPrice).toBe(12.5);
    expect(model?.price).toBe(4);
    expect(model?.releasedDay).toBe(1);
  });

  it('stamps the day the weights were opened, separately from the launch', () => {
    const deployed = applyActions(
      makeState({ models: [makeModel({ id: 'm2', status: 'ready' })] }),
      [{ type: 'deploy', modelId: 'm2', price: 12.5 }],
    );
    const later = { ...deployed.state, dayOfQuarter: 40 };

    const opened = applyActions(later, [
      { type: 'releaseOpenWeights', modelId: 'm2' },
    ]);

    const model = opened.state.models.find((entity) => entity.id === 'm2');
    expect(model?.releasedDay).toBe(1);
    expect(model?.openWeightsDay).toBe(40);
  });

  it('records provenance for a rival deploying through the same canonical action', () => {
    const rival = makeRival({
      models: [makeModel({ id: 'r1-model-2', status: 'ready', price: 30 })],
    });
    const state = makeState({ quarter: 1, dayOfQuarter: 9, rivals: [rival] });

    const result = applyRivalActions(state, 'r1', [
      { type: 'deploy', modelId: 'r1-model-2', price: 21 },
    ]);

    const model = result.state.rivals[0].models.find(
      (entity) => entity.id === 'r1-model-2',
    );
    expect(model?.releasedDay).toBe(9);
    expect(model?.launchPrice).toBe(21);
  });

  it('leaves a model that predates the record undefined rather than inventing a day', () => {
    const legacy = makeModel({ id: 'old', status: 'serving' });
    delete (legacy as { releasedDay?: number }).releasedDay;

    const state = makeState({ models: [legacy] });
    const after = runDay(state, []);

    const model = after.state.models.find((entity) => entity.id === 'old');
    expect(model?.releasedDay).toBeUndefined();
    expect(model?.launchPrice).toBeUndefined();
  });

  it('carries provenance through rival save migration untouched', () => {
    const rival = makeRival({
      models: [
        makeModel({
          id: 'r1-model-1',
          releasedDay: 17,
          launchPrice: 33,
          openWeightsDay: 44,
        }),
      ],
    });

    const migrated = normalizeRival(rival, 2, 5);

    expect(migrated.models[0].releasedDay).toBe(17);
    expect(migrated.models[0].launchPrice).toBe(33);
    expect(migrated.models[0].openWeightsDay).toBe(44);
  });
});

describe('currentDay', () => {
  it('is the same absolute day index the day the sim is about to run reports', () => {
    const state = createInitialState(7);
    expect(currentDay(state)).toBe(1);
    expect(runDay(state, []).dayStats.day).toBe(currentDay(state));

    const mid = { ...state, quarter: 3, dayOfQuarter: 12 };
    expect(currentDay(mid)).toBe(2 * DAYS_PER_QUARTER + 12);
  });
});

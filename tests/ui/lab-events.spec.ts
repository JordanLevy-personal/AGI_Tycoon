import { describe, expect, it } from 'vitest';
import {
  collectLabEvents,
  deriveLabEvents,
  labEventCategory,
  labEventsForActor,
  mergeLabEvents,
  resolveFeedLab,
  type LabEvent,
  type LabEventStep,
} from '../../src/ui/labEvents';
import type { ActorActionOutcome, GameState } from '../../src/engine/types';
import { makeModel, makeRival, makeState } from '../engine/fixtures';

function accepted(
  actorId: string,
  origin: 'player' | 'rival',
  action: ActorActionOutcome['action'],
): ActorActionOutcome {
  return { actorId, origin, action, outcome: 'accepted', warnings: [] };
}

function step(overrides: Partial<LabEventStep> & { before: GameState }): LabEventStep {
  return {
    day: 12,
    after: overrides.after ?? overrides.before,
    actorActions: [],
    events: [],
    ...overrides,
  };
}

describe('collectLabEvents', () => {
  it('reads a deploy as a release carrying the model, its capability and its price', () => {
    const before = makeState({
      company: { ...makeState().company, name: 'Aurora Labs' },
      models: [
        makeModel({
          id: 'm2',
          name: 'Nova-2',
          status: 'ready',
          stats: {
            capability: 62,
            knowledge: 66,
            alignment: 58,
            efficiency: 50,
            safety: 50,
          },
        }),
      ],
    });

    const [event] = collectLabEvents([
      step({
        before,
        actorActions: [
          accepted('player', 'player', { type: 'deploy', modelId: 'm2', price: 9 }),
        ],
      }),
    ]);

    expect(event.type).toBe('release');
    expect(event.category).toBe('releases');
    expect(event.day).toBe(12);
    expect(event.actorId).toBe('player');
    expect(event.lab).toBe('Aurora Labs');
    expect(event.isPlayer).toBe(true);
    expect(event.modelId).toBe('m2');
    expect(event.title).toContain('Nova-2');
    expect(event.detail).toContain('62');
    expect(event.detail).toContain('$9');
  });

  it('reads a rival price move as old to new, from the state before the tick', () => {
    const before = makeState({
      rivals: [
        makeRival({
          id: 'cheapmind',
          strategy: 'cheap',
          models: [makeModel({ id: 'cm-1', name: 'CM-1', price: 4 })],
        }),
      ],
    });

    const [event] = collectLabEvents([
      step({
        before,
        actorActions: [
          accepted('cheapmind', 'rival', {
            type: 'setPrice',
            modelId: 'cm-1',
            price: 2.5,
          }),
        ],
      }),
    ]);

    expect(event.type).toBe('price');
    expect(event.category).toBe('pricing');
    expect(event.actorId).toBe('cheapmind');
    expect(event.lab).toBe('CheapMind');
    expect(event.isPlayer).toBe(false);
    expect(event.detail).toContain('$4');
    expect(event.detail).toContain('$2.50');
    expect(event.title.toLowerCase()).toContain('cut');
  });

  it('calls a price rise a rise', () => {
    const before = makeState({
      models: [makeModel({ id: 'm1', name: 'Nova-1', price: 10 })],
    });

    const [event] = collectLabEvents([
      step({
        before,
        actorActions: [
          accepted('player', 'player', { type: 'setPrice', modelId: 'm1', price: 18 }),
        ],
      }),
    ]);

    expect(event.title.toLowerCase()).toContain('raise');
  });

  it('reads an accepted funding round off the offer that was standing', () => {
    const before = makeState({
      pendingOffer: {
        amount: 30_000_000,
        equityFraction: 0.12,
        valuation: 250_000_000,
        downRound: true,
      },
    });

    const [event] = collectLabEvents([
      step({ before, actorActions: [accepted('player', 'player', { type: 'acceptFunding' })] }),
    ]);

    expect(event.type).toBe('funding');
    expect(event.category).toBe('funding');
    expect(event.detail).toContain('12%');
    expect(event.detail.toLowerCase()).toContain('down round');
  });

  it('ignores rejected commands — a refused action never happened', () => {
    const before = makeState({ models: [makeModel({ id: 'm1', price: 10 })] });

    const events = collectLabEvents([
      step({
        before,
        actorActions: [
          {
            actorId: 'player',
            origin: 'player',
            action: { type: 'setPrice', modelId: 'm1', price: -3 },
            outcome: 'rejected',
            warnings: ['setPrice rejected'],
            reason: 'setPrice rejected',
          },
        ],
      }),
    ]);

    expect(events).toEqual([]);
  });

  it('ignores commands that are not events on anybody’s timeline', () => {
    const before = makeState();

    const events = collectLabEvents([
      step({
        before,
        actorActions: [accepted('player', 'player', { type: 'buyGpus', count: 20 })],
      }),
    ]);

    expect(events).toEqual([]);
  });
});

describe('deriveLabEvents', () => {
  it('recovers every release from the provenance the models carry', () => {
    const state = makeState({
      models: [
        makeModel({ id: 'm1', name: 'Nova-1', releasedDay: 0, launchPrice: 15 }),
        makeModel({
          id: 'm2',
          name: 'Nova-2',
          releasedDay: 34,
          launchPrice: 9,
          price: 7,
        }),
      ],
      rivals: [
        makeRival({
          id: 'openforge',
          strategy: 'open',
          models: [
            makeModel({
              id: 'of-2',
              name: 'OF-2',
              status: 'openWeights',
              releasedDay: 20,
              launchPrice: 8,
              openWeightsDay: 51,
            }),
          ],
        }),
      ],
    });

    const events = deriveLabEvents(state);

    expect(events.map((event) => [event.day, event.type, event.modelId])).toEqual([
      [0, 'release', 'm1'],
      [20, 'release', 'of-2'],
      [34, 'release', 'm2'],
      [51, 'openWeights', 'of-2'],
    ]);
  });

  it('skips a model with no recorded launch rather than guessing one', () => {
    const legacy = makeModel({ id: 'old', name: 'Old-1' });
    delete (legacy as { releasedDay?: number }).releasedDay;

    expect(deriveLabEvents(makeState({ models: [legacy] }))).toEqual([]);
  });

  it('announces a wind-down when it starts and an exit only once it happened', () => {
    const winding = makeRival({
      id: 'cheapmind',
      strategy: 'cheap',
      models: [],
      solvency: {
        status: 'windingDown',
        distressedRaises: 2,
        windDownStartedDay: 210,
        exitDay: 240,
      },
    });
    const gone = makeRival({
      id: 'openforge',
      strategy: 'open',
      models: [],
      solvency: {
        status: 'exited',
        distressedRaises: 3,
        windDownStartedDay: 100,
        exitDay: 130,
        legacy: 'openWeights',
      },
    });

    const events = deriveLabEvents(makeState({ models: [], rivals: [winding, gone] }));

    expect(events.map((event) => [event.day, event.actorId, event.type])).toEqual([
      [100, 'openforge', 'windDown'],
      [130, 'openforge', 'exit'],
      [210, 'cheapmind', 'windDown'],
    ]);
    expect(events.every((event) => event.category === 'exits')).toBe(true);
  });
});

describe('mergeLabEvents', () => {
  it('counts one happening once, however many sources reported it', () => {
    const state = makeState({
      models: [makeModel({ id: 'm2', name: 'Nova-2', status: 'ready' })],
    });
    const logged = collectLabEvents([
      step({
        day: 34,
        before: state,
        actorActions: [
          accepted('player', 'player', { type: 'deploy', modelId: 'm2', price: 9 }),
        ],
      }),
    ]);
    const derived = deriveLabEvents(
      makeState({
        models: [
          makeModel({ id: 'm2', name: 'Nova-2', releasedDay: 34, launchPrice: 9 }),
        ],
      }),
    );

    const merged = mergeLabEvents(logged, derived);

    expect(merged).toHaveLength(1);
    expect(merged[0].day).toBe(34);
  });

  it('orders the timeline by day, oldest first', () => {
    const make = (day: number, id: string): LabEvent => ({
      id,
      day,
      actorId: 'player',
      lab: 'You',
      isPlayer: true,
      type: 'price',
      category: 'pricing',
      title: id,
      detail: '',
    });

    expect(
      mergeLabEvents([make(9, 'c'), make(2, 'a')], [make(5, 'b')]).map(
        (event) => event.id,
      ),
    ).toEqual(['a', 'b', 'c']);
  });
});

describe('labEventsForActor', () => {
  it('is one lab’s timeline and nobody else’s', () => {
    const state = makeState({
      models: [makeModel({ id: 'm1', releasedDay: 3, launchPrice: 10 })],
      rivals: [
        makeRival({
          id: 'cheapmind',
          strategy: 'cheap',
          models: [makeModel({ id: 'cm-1', releasedDay: 5, launchPrice: 4 })],
        }),
      ],
    });

    const mine = labEventsForActor(deriveLabEvents(state), 'player');

    expect(mine).toHaveLength(1);
    expect(mine[0].modelId).toBe('m1');
  });
});

describe('labEventCategory', () => {
  it('folds the six kinds onto the four filters the charts offer', () => {
    expect(labEventCategory('release')).toBe('releases');
    expect(labEventCategory('openWeights')).toBe('releases');
    expect(labEventCategory('windDown')).toBe('exits');
    expect(labEventCategory('exit')).toBe('exits');
    expect(labEventCategory('funding')).toBe('funding');
    expect(labEventCategory('price')).toBe('pricing');
  });
});

describe('resolveFeedLab', () => {
  function board(): GameState {
    return makeState({
      models: [makeModel({ id: 'nova-1' })],
      rivals: [
        makeRival({
          id: 'cheapmind',
          strategy: 'cheap',
          models: [makeModel({ id: 'cm-2', name: 'CM-2' })],
        }),
        makeRival({ id: 'openforge', strategy: 'open', models: [] }),
      ],
    });
  }

  it('finds the lab behind a Wire release from the model it names', () => {
    expect(
      resolveFeedLab(board(), {
        day: 30,
        kind: 'rivalRelease',
        message: 'CheapMind deployed CM-2 — capability 51',
        modelId: 'cm-2',
      }),
    ).toBe('cheapmind');
  });

  it('finds the lab behind a wind-down that names no model at all', () => {
    expect(
      resolveFeedLab(board(), {
        day: 210,
        kind: 'rivalWindDown',
        message: 'OpenForge is insolvent and has begun winding down — its investors declined another round.',
      }),
    ).toBe('openforge');
  });

  it('resolves a player-owned model to the player', () => {
    expect(
      resolveFeedLab(board(), { day: 4, kind: 'modelReady', message: 'Nova-1 is ready', modelId: 'nova-1' }),
    ).toBe('player');
  });

  it('leaves an item that names nobody unlinked', () => {
    expect(
      resolveFeedLab(board(), { day: 4, kind: 'gpusOnline', message: '20 GPUs came online' }),
    ).toBeUndefined();
  });
});

describe('post-training on the timeline', () => {
  it('reads a completion event as a training event on that lab’s timeline', () => {
    const before = makeState({
      rivals: [
        makeRival({
          id: 'cheapmind',
          strategy: 'cheap',
          models: [makeModel({ id: 'cm-1', name: 'CM-1' })],
        }),
      ],
    });

    const [labEvent] = collectLabEvents([
      step({
        day: 44,
        before,
        events: [
          {
            kind: 'posttrainComplete',
            actorId: 'cheapmind',
            modelId: 'cm-1',
            message: 'CM-1 post-training complete — alignment 42 → 55',
          },
        ],
      }),
    ]);

    expect(labEvent.type).toBe('posttrain');
    expect(labEvent.category).toBe('training');
    expect(labEvent.actorId).toBe('cheapmind');
    expect(labEvent.lab).toBe('CheapMind');
    expect(labEvent.modelId).toBe('cm-1');
    expect(labEvent.detail).toContain('42');
    expect(labEvent.detail).toContain('55');
  });

  it('ignores the day’s other announcements — they are not lab events', () => {
    expect(
      collectLabEvents([
        step({
          before: makeState(),
          events: [
            { kind: 'gpusOnline', actorId: 'player', message: '25 GPUs came online' },
            { kind: 'offerReceived', actorId: 'player', message: 'Investors are offering a round' },
          ],
        }),
      ]),
    ).toEqual([]);
  });

  it('folds post-training under its own filter, not under releases', () => {
    expect(labEventCategory('posttrain')).toBe('training');
  });
});

/**
 * The compute market was the one thing every lab did daily and no timeline
 * recorded. It is derivable without a single byte of new engine state: an order
 * that appears in the producer's queue between two days was placed that day,
 * and an order that leaves it shipped that day — the queue is FIFO and orders
 * only ever leave it by being fulfilled.
 */
describe('compute events', () => {
  function withOrder(
    state: GameState,
    order: Partial<GameState['gpuMarket']['producer']['queue'][number]> = {},
  ): GameState {
    const next = structuredClone(state);
    next.gpuMarket.producer.queue.push({
      id: 'gpu-order-9',
      buyerId: 'player',
      buyerKind: 'lab',
      units: 120,
      orderedOnDay: 12,
      pricePerUnit: 41_000,
      etaDays: 55,
      estimatedArrivalDay: 67,
      ...order,
    });
    return next;
  }

  it('reads an order joining the queue as that lab placing it', () => {
    const before = makeState({ company: { ...makeState().company, name: 'Aurora Labs' } });

    const [event] = collectLabEvents([
      step({ day: 12, before, after: withOrder(before) }),
    ]);

    expect(event.type).toBe('gpuOrder');
    expect(event.category).toBe('compute');
    expect(event.day).toBe(12);
    expect(event.actorId).toBe('player');
    expect(event.isPlayer).toBe(true);
    expect(event.title).toContain('120');
    expect(event.detail).toContain('55');
  });

  it('reads an order leaving the queue as that lab’s racks landing', () => {
    const before = withOrder(
      makeState({
        rivals: [makeRival({ id: 'cheapmind', strategy: 'cheap' })],
      }),
      { buyerId: 'cheapmind', units: 80 },
    );
    const after = structuredClone(before);
    after.gpuMarket.producer.queue = [];

    const [event] = collectLabEvents([step({ day: 67, before, after })]);

    expect(event.type).toBe('gpuDelivered');
    expect(event.category).toBe('compute');
    expect(event.actorId).toBe('cheapmind');
    expect(event.lab).toBe('CheapMind');
    expect(event.title).toContain('80');
  });

  it('puts a hyperscaler’s build-out on the timeline without pretending it is a lab', () => {
    const before = makeState();
    const pool = before.hyperscalers[0];

    const [event] = collectLabEvents([
      step({
        day: 30,
        before,
        after: withOrder(before, { buyerId: pool.id, buyerKind: 'hyperscaler', units: 54 }),
      }),
    ]);

    expect(event.actorId).toBe(pool.id);
    expect(event.lab).toBe(pool.name);
    expect(event.noProfile).toBe(true);
    expect(event.isPlayer).toBe(false);
  });

  it('recovers the orders still standing in the queue from a save loaded cold', () => {
    const state = withOrder(makeState(), { orderedOnDay: 40 });

    const derived = deriveLabEvents(state).filter((event) => event.type === 'gpuOrder');

    expect(derived.map((event) => event.day)).toEqual([40]);
    // Same happening, same id: the collected log and the cold read agree.
    expect(
      mergeLabEvents(
        collectLabEvents([
          step({ day: 40, before: makeState(), after: state }),
        ]),
        derived,
      ),
    ).toHaveLength(1);
  });

  it('files compute under its own filter', () => {
    expect(labEventCategory('gpuOrder')).toBe('compute');
    expect(labEventCategory('gpuDelivered')).toBe('compute');
  });
});

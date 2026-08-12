import { describe, expect, it } from 'vitest';
import { buildMarketBoard } from '../../src/ui/marketBoard';
import { makeModel, makeRival, makeState } from '../engine/fixtures';
import { makeActorDay, makeDayStats, makeShare } from './fixtures';

function field() {
  return makeState({
    models: [
      makeModel({ id: 'nova-1', name: 'Nova-1', price: 10, status: 'serving' }),
      makeModel({
        id: 'nova-2',
        name: 'Nova-2',
        price: 20,
        status: 'serving',
        stats: {
          capability: 70,
          knowledge: 70,
          alignment: 70,
          efficiency: 50,
          safety: 50,
        },
      }),
    ],
    rivals: [
      makeRival({ id: 'cheapmind', strategy: 'cheap', capability: 60, price: 4 }),
      makeRival({ id: 'frontiermax', strategy: 'frontier', capability: 80, price: 30 }),
    ],
  });
}

function day() {
  return makeDayStats({
    shares: [
      makeShare({ actorId: 'player', lab: 'You', share: 0.2, servedTokens: 200 }),
      makeShare({
        actorId: 'cheapmind',
        lab: 'CheapMind',
        share: 0.5,
        servedTokens: 500,
        isPlayer: false,
      }),
      makeShare({
        actorId: 'frontiermax',
        lab: 'FrontierMax',
        share: 0.3,
        servedTokens: 300,
        isPlayer: false,
      }),
    ],
    actorStats: [
      makeActorDay({ servedTokens: 200, revenueToday: 2_000, trust: 55 }),
      makeActorDay({
        actorId: 'cheapmind',
        actorKind: 'rival',
        labName: 'CheapMind',
        servedTokens: 500,
        revenueToday: 2_500,
        trust: 40,
      }),
      makeActorDay({
        actorId: 'frontiermax',
        actorKind: 'rival',
        labName: 'FrontierMax',
        servedTokens: 300,
        revenueToday: 9_000,
        trust: 65,
      }),
    ],
  });
}

describe('market comparison board', () => {
  it('puts you and every rival on the same row shape, ranked by share', () => {
    const rows = buildMarketBoard(field(), day());

    expect(rows.map((row) => row.lab)).toEqual([
      'CheapMind',
      'FrontierMax',
      'You',
    ]);
    expect(rows.map((row) => row.share)).toEqual([0.5, 0.3, 0.2]);
    expect(rows.filter((row) => row.isPlayer)).toHaveLength(1);
  });

  it('fields your best model as the flagship, with its own price', () => {
    const you = buildMarketBoard(field(), day()).find((row) => row.isPlayer)!;

    expect(you.model).toBe('Nova-2');
    expect(you.capability).toBe(70);
    expect(you.price).toBe(20);
    expect(you.capabilityPerDollar).toBeCloseTo(3.5, 9);
    expect(you.servedTokens).toBe(200);
    expect(you.revenuePerDay).toBe(2_000);
    expect(you.trust).toBe(55);
  });

  it('reads a rival’s published capability, price, and live fleet', () => {
    const state = field();
    state.rivals[0].company.gpus = 300;
    state.rivals[0].company.rentedGpus = 90;
    const cheap = buildMarketBoard(state, day()).find(
      (row) => row.actorId === 'cheapmind',
    )!;

    expect(cheap.capability).toBe(60);
    expect(cheap.price).toBe(4);
    expect(cheap.capabilityPerDollar).toBeCloseTo(15, 9);
    expect(cheap.gpus).toBe(390);
    expect(cheap.strategy).toBe('cheap');
    expect(cheap.status).toBe('active');
  });

  it('counts your rented and in-transit compute in the fleet column', () => {
    const state = field();
    state.company.gpus = 100;
    state.company.rentedGpus = 40;
    state.pendingGpuDeliveries = [{ count: 10, arrivesOnDay: 30 }];

    const you = buildMarketBoard(state, day()).find((row) => row.isPlayer)!;
    expect(you.gpus).toBe(150);
  });

  it('keeps a lab that has announced its wind-down on the board, marked', () => {
    const state = field();
    state.rivals[1].solvency = {
      status: 'windingDown',
      distressedRaises: 3,
      windDownStartedDay: 100,
      exitDay: 130,
    };
    const row = buildMarketBoard(state, day()).find(
      (candidate) => candidate.actorId === 'frontiermax',
    )!;
    expect(row.status).toBe('windingDown');
  });

  it('ranks on capability before the first tick, rather than refusing to draw', () => {
    const rows = buildMarketBoard(field(), undefined);
    expect(rows.map((row) => row.lab)).toEqual([
      'FrontierMax',
      'You',
      'CheapMind',
    ]);
    expect(rows.every((row) => row.share === 0)).toBe(true);
  });

  it('carries each lab’s trailing uptime alongside its trust', () => {
    const history = [
      makeDayStats({
        day: 1,
        actorStats: [
          makeActorDay({ demandTokens: 1_000, servedTokens: 400 }),
          makeActorDay({
            actorId: 'cheapmind',
            actorKind: 'rival',
            labName: 'CheapMind',
            demandTokens: 1_000,
            servedTokens: 1_000,
          }),
        ],
      }),
    ];
    const rows = buildMarketBoard(field(), day(), history);

    expect(rows.find((row) => row.isPlayer)?.uptime).toBeCloseTo(0.4, 9);
    expect(
      rows.find((row) => row.actorId === 'cheapmind')?.uptime,
    ).toBe(1);
  });

  it('falls back to today’s book when there is no history yet', () => {
    const today = makeDayStats({
      actorStats: [makeActorDay({ demandTokens: 400, servedTokens: 300 })],
    });
    const you = buildMarketBoard(field(), today).find((row) => row.isPlayer)!;
    expect(you.uptime).toBeCloseTo(0.75, 9);
  });

  it('reports a lab with nothing for sale as zero, not NaN', () => {
    const state = makeState({ models: [], rivals: [] });
    const [you] = buildMarketBoard(state, undefined);
    expect(you.capability).toBe(0);
    expect(you.price).toBe(0);
    expect(you.capabilityPerDollar).toBe(0);
    expect(you.model).toBe('—');
  });
});

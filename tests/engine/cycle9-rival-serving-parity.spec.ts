import { describe, expect, it } from 'vitest';
import { benchmarkLeaderboard, playerBenchmarkRank } from '../../src/engine/_market';
import {
  competitiveHaloMultiplier,
  resolveContestedMarket,
} from '../../src/engine/_contest';
import {
  dailyDemandBySegment,
  modelSegmentDemandUtility,
} from '../../src/engine/_demand';
import { SEGMENTS } from '../../src/engine/constants';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type {
  GameState,
  ModelEntity,
  Rival,
  RivalStrategy,
  Segment,
  TrainingRun,
} from '../../src/engine/types';
import { estimateRivalDemand } from '../../src/engine/ai/RivalMarket';
import {
  makeCompany,
  makeModel,
  makeRival,
  makeState,
} from './fixtures';

function qualityBySegment(model: ModelEntity): Record<Segment, number> {
  return Object.fromEntries(
    (Object.keys(SEGMENTS) as Segment[]).map((segment) => [
      segment,
      modelSegmentDemandUtility(model, segment),
    ]),
  ) as Record<Segment, number>;
}

interface ExpectedActorDayStats {
  day: number;
  actorId: string;
  actorKind: 'player' | 'rival';
  labName: string;
  strategyId?: RivalStrategy;
  cash: number;
  demandTokens: number;
  servedTokens: number;
  revenueToday: number;
  costToday: number;
  netToday: number;
  degradation: number;
  ownedGpus: number;
  rentedGpus: number;
  reservedGpus: number;
  freeGpus: number;
  gpusServing: number;
  trust: number;
  trustDelta: number;
  sentiment: number;
  momentum: number;
}

function actorStats(result: ReturnType<typeof runDay>): ExpectedActorDayStats[] {
  const value = (
    result.dayStats as typeof result.dayStats & {
      actorStats?: ExpectedActorDayStats[];
    }
  ).actorStats;
  expect(
    value,
    'every daily result must expose comparable player and rival operating books',
  ).toBeInstanceOf(Array);
  return value ?? [];
}

function quietRival(options: {
  id?: string;
  cash?: number;
  gpus?: number;
  reservedGpus?: number;
} = {}): Rival {
  const id = options.id ?? 'quiet-rival';
  const servingModel = makeModel({
    id: `${id}-serving`,
    name: 'Quiet-1',
    status: 'serving',
    stats: {
      capability: 50,
      knowledge: 50,
      alignment: 50,
      efficiency: 50,
      safety: 50,
    },
    baseCapability: 50,
    price: 10,
    demandBase: 0,
  });
  const models: ModelEntity[] = [servingModel];
  const trainingRuns: TrainingRun[] = [];

  if ((options.reservedGpus ?? 0) > 0) {
    const trainingModel = makeModel({
      id: `${id}-training`,
      name: 'Quiet-2',
      status: 'training',
      demandBase: 0,
    });
    models.push(trainingModel);
    trainingRuns.push({
      id: `${id}-run`,
      modelId: trainingModel.id,
      kind: 'pretrain',
      targetGpuDays: 1_000_000,
      investedGpuDays: 0,
      reservedGpus: options.reservedGpus ?? 0,
    });
  }

  return makeRival({
    id,
    name: 'Quiet Labs',
    strategy: 'enterprise',
    modelName: servingModel.name,
    capability: 50,
    price: 10,
    hype: 0,
    company: makeCompany({
      cash: options.cash ?? 25_000_000,
      gpus: options.gpus ?? 100,
      rentedGpus: 0,
      hype: 0,
      trust: 50,
      sentiment: 50,
      momentum: 0,
    }),
    models,
    trainingRuns,
    decision: {
      policyId: 'quiet-policy',
      cadenceDays: 90,
      nextDecisionDay: 999,
      modelCounter: 1,
      activeProgram: 'enterprise',
      marketMemory: [],
    },
  });
}

function stateWith(rival: Rival): GameState {
  return makeState({
    rivals: [rival],
    market: {
      ...makeState().market,
      tamGrowthPerQuarter: 0,
    },
  });
}

describe('Cycle 9: autonomous rivals face the shared serving economy', () => {
  it('publishes one finite, reconciled operating row for the player and every rival', () => {
    const result = runDay(createInitialState(20260726), []);
    const rows = actorStats(result);

    expect(rows).toHaveLength(5);
    expect(new Set(rows.map((row) => row.actorId))).toEqual(
      new Set(['player', ...result.state.rivals.map((rival) => rival.id)]),
    );
    for (const row of rows) {
      for (const value of [
        row.cash,
        row.demandTokens,
        row.servedTokens,
        row.revenueToday,
        row.costToday,
        row.netToday,
        row.degradation,
        row.reservedGpus,
        row.freeGpus,
        row.gpusServing,
        row.trust,
        row.trustDelta,
      ]) {
        expect(Number.isFinite(value), `${row.actorId} emitted a non-finite operating value`).toBe(
          true,
        );
      }
      expect(row.netToday).toBeCloseTo(row.revenueToday - row.costToday, 8);
      expect(row.gpusServing).toBeLessThanOrEqual(row.freeGpus + 1e-8);
      expect(row.degradation).toBeCloseTo(
        row.demandTokens > 0
          ? 1 - row.servedTokens / row.demandTokens
          : 0,
        8,
      );
    }
  });

  it('uses one causal rival demand value for operating books and market share', () => {
    const rival = quietRival();
    const state = stateWith(rival);
    const benchmarkLeaderLab = benchmarkLeaderboard(state)[0]?.lab;
    const estimate = estimateRivalDemand(
      rival,
      state.market,
      benchmarkLeaderLab,
    );
    const player = state.models[0]!;
    // Cycle 1: the rival's tokens are its slice of the contested pool, so the
    // expectation is rebuilt from the public contest — not from a private
    // per-actor demand curve.
    const expected = resolveContestedMarket({
      offers: [
        {
          actorId: 'player',
          modelId: player.id,
          appealBySegment: dailyDemandBySegment(
            player,
            state.company.hype,
            state.company.ecosystem,
          ),
          qualityBySegment: qualityBySegment(player),
          halo: competitiveHaloMultiplier({
            benchmarkLeader: playerBenchmarkRank(state) === 1,
            trust: state.company.trust,
          }),
        },
        ...estimate.modelDemand.map((allocation) => ({
          actorId: rival.id,
          modelId: allocation.modelId,
          appealBySegment: allocation.demandBySegment,
          qualityBySegment: estimate.qualityBySegment,
          halo: estimate.halo,
        })),
      ],
      tamTokens: state.market.tamTokens,
    });
    const expectedDemand = expected.allocations
      .filter((allocation) => allocation.actorId === rival.id)
      .reduce((sum, allocation) => sum + allocation.tokens, 0);
    const result = runDay(state, []);
    const row = actorStats(result).find((entry) => entry.actorId === rival.id);
    const share = result.dayStats.shares.find(
      (entry) => entry.actorId === rival.id,
    );

    expect(benchmarkLeaderLab).toBeDefined();
    expect(row).toBeDefined();
    expect(share).toBeDefined();
    expect(expectedDemand).toBeGreaterThan(0);
    expect(row?.demandTokens).toBeCloseTo(expectedDemand, 8);
    expect(share?.demandTokens).toBeCloseTo(row?.demandTokens ?? 0, 8);
  });

  it('uses the same capacity constraint to turn rival service into realized revenue', () => {
    const fullState = stateWith(quietRival());
    const starvedState = stateWith(quietRival({ reservedGpus: 95 }));
    const full = runDay(fullState, []);
    const starved = runDay(starvedState, []);
    const fullRow = actorStats(full).find((row) => row.actorId === 'quiet-rival');
    const starvedRow = actorStats(starved).find((row) => row.actorId === 'quiet-rival');

    expect(fullRow).toBeDefined();
    expect(starvedRow).toBeDefined();
    expect(starvedRow?.demandTokens).toBeCloseTo(fullRow?.demandTokens ?? 0, 8);
    expect(fullRow?.servedTokens).toBeCloseTo(fullRow?.demandTokens ?? 0, 8);
    expect(starvedRow?.servedTokens).toBeLessThan(starvedRow?.demandTokens ?? 0);
    expect(starvedRow?.gpusServing).toBeCloseTo(5, 8);
    expect(starvedRow?.degradation).toBeCloseTo(
      1 - (starvedRow?.servedTokens ?? 0) / (starvedRow?.demandTokens ?? 1),
      8,
    );
    expect(fullRow?.revenueToday).toBeCloseTo((fullRow?.servedTokens ?? 0) * 10, 8);
    expect(starvedRow?.revenueToday).toBeCloseTo(
      (starvedRow?.servedTokens ?? 0) * 10,
      8,
    );
    expect(starvedRow?.costToday).toBeCloseTo(fullRow?.costToday ?? 0, 8);

    const fullCashDelta =
      (fullRow?.cash ?? 0) - fullState.rivals[0].company.cash;
    const starvedCashDelta =
      (starvedRow?.cash ?? 0) - starvedState.rivals[0].company.cash;
    expect(fullCashDelta - starvedCashDelta).toBeCloseTo(
      (fullRow?.revenueToday ?? 0) - (starvedRow?.revenueToday ?? 0),
      8,
    );
  });

  it('makes unmet rival demand damage trust, sentiment, momentum, and next-day demand', () => {
    const full = runDay(stateWith(quietRival()), []);
    const starved = runDay(stateWith(quietRival({ reservedGpus: 95 })), []);
    const fullRival = full.state.rivals[0];
    const starvedRival = starved.state.rivals[0];
    const fullRow = actorStats(full).find((row) => row.actorId === fullRival.id);
    const starvedRow = actorStats(starved).find((row) => row.actorId === starvedRival.id);

    expect(fullRow?.trustDelta).toBeGreaterThanOrEqual(0);
    expect(starvedRow?.trustDelta).toBeLessThan(0);
    expect(starvedRival.company.trust).toBeLessThan(fullRival.company.trust);
    expect(starvedRival.company.sentiment).toBeLessThan(fullRival.company.sentiment);
    expect(starvedRival.company.momentum).toBeLessThan(fullRival.company.momentum);
    expect(
      estimateRivalDemand(starvedRival, starved.state.market).tokens,
    ).toBeLessThan(estimateRivalDemand(fullRival, full.state.market).tokens);

    expect(fullRival.models[0].lifetime.revenue).toBeGreaterThan(0);
    expect(fullRival.models[0].lifetime.cost).toBeGreaterThan(0);
    expect(starvedRival.models[0].lifetime.revenue).toBeGreaterThan(0);
    expect(starvedRival.models[0].lifetime.cost).toBeGreaterThan(0);
  });

  it('provides no hidden revenue or cash floor when a rival has zero serving capacity', () => {
    const rival = quietRival({
      cash: 1,
      gpus: 100,
      reservedGpus: 100,
    });
    const result = runDay(stateWith(rival), []);
    const row = actorStats(result).find((entry) => entry.actorId === rival.id);

    expect(row?.freeGpus).toBe(0);
    expect(row?.servedTokens).toBe(0);
    expect(row?.revenueToday).toBe(0);
    expect(row?.netToday).toBeLessThan(0);
    expect(row?.cash).toBeLessThan(0);
    expect(result.state.rivals[0].company.cash).toBe(row?.cash);
  });
});

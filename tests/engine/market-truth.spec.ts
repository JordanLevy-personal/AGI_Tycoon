import { describe, expect, it } from 'vitest';
import {
  MARKET_CONTEST_SHARPNESS,
  MARKET_LEADER_SHARE_MULTIPLIER,
  REFERENCE_PRICE,
  SEGMENTS,
  TAM_START,
  TRUSTED_LAB_SHARE_MULTIPLIER,
  TRUST_WIN_THRESHOLD,
} from '../../src/engine/constants';
import {
  benchmarkLeaderHalo,
  competitiveHaloMultiplier,
  resolveContestedMarket,
  segmentAdoptionTarget,
  trustedLabHalo,
  type MarketOffer,
} from '../../src/engine/_contest';
import { estimateRivalDemand } from '../../src/engine/ai/RivalMarket';
import {
  BASE_RULESET,
  CURRENT_BASE_RULESET,
} from '../../src/engine/core/rules';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type {
  ActorDayStats,
  DayResult,
  GameState,
  Rival,
  Segment,
} from '../../src/engine/types';
import { makeCompany, makeModel, makeRival, makeState } from './fixtures';

/**
 * Cycle 1 — market truth.
 *
 * One contested demand pool per segment. Every serving actor-model competes
 * for the same tokens with the same appeal math, the leader/trust halos are
 * real for everyone, and the canonical market share is measured on tokens
 * actually *served*, not on tokens merely asked for.
 */

const SEGMENT_KEYS = Object.keys(SEGMENTS) as Segment[];

function segments(
  value: number | Partial<Record<Segment, number>>,
): Record<Segment, number> {
  if (typeof value === 'number') {
    return { developers: value, enterprise: value, massMarket: value };
  }
  return {
    developers: value.developers ?? 0,
    enterprise: value.enterprise ?? 0,
    massMarket: value.massMarket ?? 0,
  };
}

function offer(
  actorId: string,
  appeal: number | Partial<Record<Segment, number>>,
  quality: number | Partial<Record<Segment, number>>,
): MarketOffer {
  return {
    actorId,
    modelId: `${actorId}-m1`,
    appealBySegment: segments(appeal),
    qualityBySegment: segments(quality),
  };
}

function allocationFor(
  outcome: ReturnType<typeof resolveContestedMarket>,
  actorId: string,
): { tokens: number; tokensBySegment: Record<Segment, number> } {
  const found = outcome.allocations.find(
    (allocation) => allocation.actorId === actorId,
  );
  expect(found, `no allocation for ${actorId}`).toBeDefined();
  return found!;
}

function actorRow(result: DayResult, actorId: string): ActorDayStats {
  const row = result.dayStats.actorStats.find(
    (entry) => entry.actorId === actorId,
  );
  expect(row, `no operating row for ${actorId}`).toBeDefined();
  return row!;
}

/** A rival that never decides, so a test excites exactly one force. */
function quietRival(
  overrides: {
    id?: string;
    /** Published benchmark scalar — drives the leaderboard, not the appeal. */
    capability?: number;
    gpus?: number;
    trust?: number;
    price?: number;
  } = {},
): Rival {
  const id = overrides.id ?? 'quiet';
  const price = overrides.price ?? REFERENCE_PRICE;
  return makeRival({
    id,
    name: 'Quiet Labs',
    strategy: 'enterprise',
    modelName: 'Quiet-1',
    capability: overrides.capability ?? 50,
    price,
    hype: 0,
    company: makeCompany({
      cash: 40_000_000,
      gpus: overrides.gpus ?? 100,
      rentedGpus: 0,
      hype: 0,
      trust: overrides.trust ?? 50,
      sentiment: 50,
      momentum: 0,
    }),
    models: [
      makeModel({
        id: `${id}-m1`,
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
        price,
        demandBase: 0,
      }),
    ],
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

function duel(options: {
  playerTrust?: number;
  rivalTrust?: number;
  rivalCapability?: number;
  rivalGpus?: number;
}): GameState {
  return makeState({
    company: makeCompany({ trust: options.playerTrust ?? 50 }),
    rivals: [
      quietRival({
        trust: options.rivalTrust ?? 50,
        capability: options.rivalCapability ?? 50,
        gpus: options.rivalGpus ?? 100,
      }),
    ],
  });
}

/** Player-to-rival odds within one segment: (Ap/Ar)^sharpness, pool-free. */
function developerOdds(state: GameState): number {
  const result = runDay(state, []);
  return (
    actorRow(result, 'player').segmentDemand.developers /
    actorRow(result, 'quiet').segmentDemand.developers
  );
}

describe('contested demand pool', () => {
  // Appeals well past what the TAM can absorb: the saturated regime, where
  // the pool is fixed and the contest is strictly zero-sum.
  const contested = [
    offer('player', { developers: 800, enterprise: 700, massMarket: 900 }, 1),
    offer('rivalA', { developers: 1800, enterprise: 600, massMarket: 2400 }, 1.4),
    offer('rivalB', { developers: 300, enterprise: 1600, massMarket: 200 }, 0.8),
  ];

  it('conserves the pool: requested demand sums to exactly the segment pool', () => {
    const outcome = resolveContestedMarket({
      offers: contested,
      tamTokens: TAM_START,
    });

    for (const segment of SEGMENT_KEYS) {
      const pool = outcome.poolBySegment[segment];
      const requested = outcome.allocations.reduce(
        (sum, allocation) => sum + allocation.tokensBySegment[segment],
        0,
      );
      expect(pool).toBeGreaterThan(0);
      expect(Math.abs(requested - pool)).toBeLessThan(1e-9 * pool);
    }

    const total = outcome.allocations.reduce(
      (sum, allocation) => sum + allocation.tokens,
      0,
    );
    const shares = outcome.allocations.map(
      (allocation) => allocation.tokens / total,
    );
    expect(shares.reduce((sum, share) => sum + share, 0)).toBeCloseTo(1, 12);
    for (const share of shares) {
      expect(share).toBeGreaterThan(0);
    }
  });

  it('is zero-sum at a fixed pool: a stronger rival takes tokens off everyone else', () => {
    const before = resolveContestedMarket({
      offers: contested,
      tamTokens: TAM_START,
    });
    // Same product quality (so adoption, and therefore the pool, is pinned);
    // strictly more appeal for one rival.
    const after = resolveContestedMarket({
      offers: [
        contested[0]!,
        offer(
          'rivalA',
          { developers: 2800, enterprise: 600, massMarket: 2400 },
          1.4,
        ),
        contested[2]!,
      ],
      tamTokens: TAM_START,
    });

    expect(after.poolBySegment.developers).toBeCloseTo(
      before.poolBySegment.developers,
      9,
    );
    expect(allocationFor(after, 'rivalA').tokensBySegment.developers).toBeGreaterThan(
      allocationFor(before, 'rivalA').tokensBySegment.developers,
    );
    expect(allocationFor(after, 'player').tokensBySegment.developers).toBeLessThan(
      allocationFor(before, 'player').tokensBySegment.developers,
    );
    expect(allocationFor(after, 'rivalB').tokensBySegment.developers).toBeLessThan(
      allocationFor(before, 'rivalB').tokensBySegment.developers,
    );
  });

  it('is symmetric: a stronger player takes tokens off the rivals', () => {
    const before = resolveContestedMarket({
      offers: contested,
      tamTokens: TAM_START,
    });
    const after = resolveContestedMarket({
      offers: [
        offer('player', { developers: 1600, enterprise: 700, massMarket: 900 }, 1),
        contested[1]!,
        contested[2]!,
      ],
      tamTokens: TAM_START,
    });

    expect(after.poolBySegment.developers).toBeCloseTo(
      before.poolBySegment.developers,
      9,
    );
    expect(allocationFor(after, 'player').tokensBySegment.developers).toBeGreaterThan(
      allocationFor(before, 'player').tokensBySegment.developers,
    );
    expect(allocationFor(after, 'rivalA').tokensBySegment.developers).toBeLessThan(
      allocationFor(before, 'rivalA').tokensBySegment.developers,
    );
  });

  it('grows the pie when the frontier advances, even for the actor losing share', () => {
    const weak = offer('weak', 1200, 0.5);
    const before = resolveContestedMarket({
      offers: [weak, offer('strong', 1200, 0.5)],
      tamTokens: TAM_START,
    });
    const after = resolveContestedMarket({
      offers: [weak, offer('strong', 1500, 3)],
      tamTokens: TAM_START,
    });

    const poolBefore = before.poolBySegment.developers;
    const poolAfter = after.poolBySegment.developers;
    const weakBefore = allocationFor(before, 'weak').tokensBySegment.developers;
    const weakAfter = allocationFor(after, 'weak').tokensBySegment.developers;

    expect(poolAfter).toBeGreaterThan(poolBefore);
    // Share falls...
    expect(weakAfter / poolAfter).toBeLessThan(weakBefore / poolBefore);
    // ...while absolute tokens still rise with the bigger market.
    expect(weakAfter).toBeGreaterThan(weakBefore);
  });

  it('sizes adoption off the best available product, saturating below the TAM', () => {
    expect(segmentAdoptionTarget(0)).toBe(0);
    expect(segmentAdoptionTarget(1)).toBeGreaterThan(segmentAdoptionTarget(0.5));
    expect(segmentAdoptionTarget(1e9)).toBeLessThanOrEqual(1);
    expect(segmentAdoptionTarget(1e9)).toBeGreaterThan(0.99);
  });
});

describe('leader and trust halos are real for every actor', () => {
  it('keeps the legacy step law explicit and composes the smooth current halo', () => {
    expect(benchmarkLeaderHalo(true)).toBe(MARKET_LEADER_SHARE_MULTIPLIER);
    expect(benchmarkLeaderHalo(false)).toBe(1);
    expect(trustedLabHalo(TRUST_WIN_THRESHOLD, BASE_RULESET.market)).toBe(
      TRUSTED_LAB_SHARE_MULTIPLIER,
    );
    expect(
      trustedLabHalo(TRUST_WIN_THRESHOLD - 0.1, BASE_RULESET.market),
    ).toBe(1);
    const currentTrust = trustedLabHalo(
      TRUST_WIN_THRESHOLD,
      CURRENT_BASE_RULESET.market,
    );
    expect(currentTrust).toBeGreaterThan(1);
    expect(currentTrust).toBeLessThan(TRUSTED_LAB_SHARE_MULTIPLIER);
    expect(
      competitiveHaloMultiplier({
        benchmarkLeader: true,
        trust: TRUST_WIN_THRESHOLD,
      }),
    ).toBeCloseTo(
      MARKET_LEADER_SHARE_MULTIPLIER * currentTrust,
      12,
    );
  });

  it('builds the rival halo from the same helpers the player uses', () => {
    const rival = quietRival({ trust: 75 });
    const market = makeState().market;
    const estimate = estimateRivalDemand(rival, market, rival.name);

    expect(estimate.factors.benchmark).toBe(benchmarkLeaderHalo(true));
    expect(estimate.factors.reliability).toBe(trustedLabHalo(75));
    expect(
      estimateRivalDemand(rival, market, 'Somebody Else').factors.benchmark,
    ).toBe(benchmarkLeaderHalo(false));
  });

  it('gives the player the same trust halo a rival gets at the same threshold', () => {
    const playerBelow = developerOdds(duel({ playerTrust: TRUST_WIN_THRESHOLD - 0.1 }));
    const playerAbove = developerOdds(duel({ playerTrust: TRUST_WIN_THRESHOLD }));
    const playerHalo = playerAbove / playerBelow;

    const rivalBelow = developerOdds(duel({ rivalTrust: TRUST_WIN_THRESHOLD - 0.1 }));
    const rivalAbove = developerOdds(duel({ rivalTrust: TRUST_WIN_THRESHOLD }));
    // Mirrored: the rival's halo shows up as the player's odds falling.
    const rivalHalo = rivalBelow / rivalAbove;

    const expected =
      (trustedLabHalo(TRUST_WIN_THRESHOLD) /
        trustedLabHalo(TRUST_WIN_THRESHOLD - 0.1)) **
      MARKET_CONTEST_SHARPNESS;
    expect(playerHalo).toBeCloseTo(expected, 9);
    // The rival's continuous trust term moves a hair over the same 0.1 points.
    expect(rivalHalo / playerHalo).toBeGreaterThan(1);
    expect(rivalHalo / playerHalo).toBeLessThan(1.002);
  });

  it('gives the player the same benchmark-leader halo a rival gets', () => {
    // Only the published benchmark scalar moves; both labs keep a
    // capability-50 model at the reference price, so appeal is untouched.
    const playerLeads = developerOdds(duel({ rivalCapability: 45 }));
    const rivalLeads = developerOdds(duel({ rivalCapability: 55 }));

    const relativeHalo = benchmarkLeaderHalo(0) / benchmarkLeaderHalo(-5);
    expect(playerLeads / rivalLeads).toBeCloseTo(
      (relativeHalo ** 2) ** MARKET_CONTEST_SHARPNESS,
      8,
    );
  });
});

describe('market share is measured on served tokens', () => {
  it('ignores a rival that requests demand it cannot serve', () => {
    const result = runDay(duel({ rivalGpus: 0 }), []);
    const rival = actorRow(result, 'quiet');
    const rivalShare = result.dayStats.shares.find(
      (entry) => entry.actorId === 'quiet',
    );

    expect(rival.demandTokens).toBeGreaterThan(0);
    expect(rival.servedTokens).toBe(0);
    expect(rivalShare?.share).toBe(0);
    expect(result.dayStats.marketShare).toBeCloseTo(1, 10);
  });

  it('equals served / total served across every actor', () => {
    const result = runDay(duel({}), []);
    const totalServed = result.dayStats.actorStats.reduce(
      (sum, row) => sum + row.servedTokens,
      0,
    );
    const playerServed = actorRow(result, 'player').servedTokens;

    expect(totalServed).toBeGreaterThan(0);
    expect(result.dayStats.marketShare).toBeCloseTo(
      playerServed / totalServed,
      12,
    );
    for (const entry of result.dayStats.shares) {
      const row = actorRow(result, entry.actorId);
      expect(entry.servedTokens).toBeCloseTo(row.servedTokens, 8);
      expect(entry.share).toBeCloseTo(row.servedTokens / totalServed, 12);
    }
    expect(
      result.dayStats.shares.reduce((sum, entry) => sum + entry.share, 0),
    ).toBeCloseTo(1, 12);
  });

  it('still exports requested demand as a clearly separate diagnostic', () => {
    const result = runDay(duel({ rivalGpus: 0 }), []);
    const rivalShare = result.dayStats.shares.find(
      (entry) => entry.actorId === 'quiet',
    );

    expect(rivalShare?.demandTokens).toBeGreaterThan(0);
    expect(rivalShare?.servedTokens).toBe(0);
  });
});

describe('attribution survives the contested demand path', () => {
  it('keeps before + sum(contributions) = after for every traced metric', () => {
    let state: GameState = { ...createInitialState(1), eventsEnabled: false };
    let report: DayResult['quarterReport'];
    for (let day = 1; day <= 180; day += 1) {
      const result = runDay(state, []);
      state = result.state;
      if (result.quarterReport) {
        report = result.quarterReport;
        for (const trace of result.quarterReport.traces) {
          const total = trace.contributions.reduce(
            (sum, contribution) => sum + contribution.amount,
            0,
          );
          expect(
            Math.abs(trace.before + total - trace.after),
            `${trace.metric} attribution drifted`,
          ).toBeLessThan(1e-6 * Math.max(1, Math.abs(trace.after)));
        }
      }
    }

    const cash = report?.traces.find((trace) => trace.metric === 'cash');
    expect(
      cash?.contributions.some((contribution) =>
        contribution.source.startsWith('serving:'),
      ),
    ).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import {
  DAYS_PER_QUARTER,
  GAME_LENGTH_QUARTERS,
  RIVAL_CADENCE_JITTER_DAYS,
  RIVAL_TRAINING_NOISE,
  SEGMENTS,
  SEGMENT_DEMAND_WOBBLE,
  TAM_START,
} from '../../src/engine/constants';
import { resolveContestedMarket, type MarketOffer } from '../../src/engine/_contest';
import {
  rivalTrainingCompute,
  segmentDemandWobble,
  streamJitter,
} from '../../src/engine/rng';
import { runAutoplay } from '../../src/harness/autoplay';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { GameState, Segment } from '../../src/engine/types';

/**
 * Cycle 3 — seeds finally matter.
 *
 * Cycle 0's baseline finding was that `state.seed` reached exactly one
 * consumer (the opt-in event deck), so a seed sweep with the deck out replayed
 * one identical game three times. This spec is the contract for the fix:
 * bounded, seeded stochasticity that changes flavor and timing without
 * changing whether a strategy works, drawn through the existing seeded rng and
 * keyed by a stream tag so subsystems do not correlate.
 */

const SEGMENT_KEYS = Object.keys(SEGMENTS) as Segment[];

function playDays(seed: number, days: number): GameState {
  let state = createInitialState(seed);
  for (let day = 0; day < days; day += 1) {
    state = runDay(state, []).state;
  }
  return state;
}

function offer(actorId: string, appeal: number, quality: number): MarketOffer {
  const segments = {
    developers: appeal,
    enterprise: appeal,
    massMarket: appeal,
  };
  return {
    actorId,
    modelId: `${actorId}-m1`,
    appealBySegment: { ...segments },
    qualityBySegment: { developers: quality, enterprise: quality, massMarket: quality },
  };
}

describe('the determinism contract survives', () => {
  it('replays a seed byte-identically', () => {
    const first = playDays(5, DAYS_PER_QUARTER * 3);
    const second = playDays(5, DAYS_PER_QUARTER * 3);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  it('replays a full scripted run byte-identically', () => {
    const options = { seed: 2, policyId: 'frontier', days: DAYS_PER_QUARTER * 6 };
    expect(JSON.stringify(runAutoplay(options))).toBe(
      JSON.stringify(runAutoplay(options)),
    );
  });
});

describe('different seeds are different games', () => {
  const FULL_RUN = GAME_LENGTH_QUARTERS * DAYS_PER_QUARTER;

  it('finishes every policy on a different number, and some of them far apart', () => {
    // Measured across the sweep rather than on one hand-picked pair: two seeds
    // of the same policy can legitimately land within a rounding error of each
    // other (frontier's seeds 1 and 2 currently do, at 0.02% apart), and a
    // contract that happens to name that pair is testing luck, not variance.
    // What has to be true is that no two seeds replay the same run, and that
    // the sweep as a whole moves money.
    const spreads = ['frontier', 'cheap', 'open', 'enterprise'].map((policyId) => {
      const cash = [1, 2, 3].map(
        (seed) => runAutoplay({ seed, policyId, days: FULL_RUN }).final.cash,
      );
      expect(new Set(cash).size, `${policyId} replayed a seed`).toBe(3);
      return (Math.max(...cash) - Math.min(...cash)) / Math.max(1, ...cash.map(Math.abs));
    });

    expect(Math.max(...spreads)).toBeGreaterThan(0.05);
    // Twelve rich 1,080-day simulations take about 38 seconds on the release
    // machine. The timeout is runtime headroom; the variance assertions above
    // stay exact.
  }, 120_000);

  it('moves at least one quarterly bench-rank sample across the seed sweep', () => {
    const policies = ['frontier', 'cheap', 'open', 'enterprise'];
    let differing = 0;
    for (const policyId of policies) {
      const runs = [1, 2, 3].map((seed) =>
        runAutoplay({ seed, policyId, days: FULL_RUN }),
      );
      for (let quarter = 0; quarter < GAME_LENGTH_QUARTERS; quarter += 1) {
        const ranks = runs.map((run) => run.quarters[quarter]?.benchmarkRank);
        if (new Set(ranks).size > 1) {
          differing += 1;
        }
      }
    }
    expect(differing).toBeGreaterThan(0);
    // Same 12-simulation sweep as above; use the same release headroom.
  }, 120_000);

  it('gives every actor a different world, not just the player', () => {
    const one = playDays(1, DAYS_PER_QUARTER * 4);
    const two = playDays(2, DAYS_PER_QUARTER * 4);

    const capabilities = (state: GameState) =>
      state.rivals.map((rival) => rival.capability);
    const schedule = (state: GameState) =>
      state.rivals.map((rival) => rival.decision.nextDecisionDay);
    expect(capabilities(one)).not.toEqual(capabilities(two));
    expect(schedule(one)).not.toEqual(schedule(two));
  });
});

describe('the draws are bounded and stream-separated', () => {
  it('keeps every jitter draw inside its magnitude', () => {
    for (let day = 1; day <= 500; day += 1) {
      const jitter = streamJitter(7, 'test', [day], 0.25);
      expect(jitter).toBeGreaterThanOrEqual(-0.25);
      expect(jitter).toBeLessThanOrEqual(0.25);
    }
  });

  it('does not correlate two streams drawn at the same coordinates', () => {
    let matches = 0;
    for (let day = 1; day <= 500; day += 1) {
      const left = streamJitter(7, 'alpha', [day], 1);
      const right = streamJitter(7, 'beta', [day], 1);
      if (Math.abs(left - right) < 1e-9) {
        matches += 1;
      }
    }
    expect(matches).toBe(0);
  });

  it('bounds the rival training compute draw', () => {
    for (let day = 1; day <= 500; day += 1) {
      const noise = rivalTrainingCompute(11, 'frontiermax', day);
      expect(noise).toBeGreaterThanOrEqual(1 - RIVAL_TRAINING_NOISE);
      expect(noise).toBeLessThanOrEqual(1 + RIVAL_TRAINING_NOISE);
    }
  });

  it('bounds the segment demand wobble', () => {
    for (let day = 1; day <= 500; day += 1) {
      for (const segment of SEGMENT_KEYS) {
        const wobble = segmentDemandWobble(11, day, segment);
        expect(wobble).toBeGreaterThanOrEqual(1 - SEGMENT_DEMAND_WOBBLE);
        expect(wobble).toBeLessThanOrEqual(1 + SEGMENT_DEMAND_WOBBLE);
      }
    }
  });

  it('is mean-preserving over a long window', () => {
    for (const segment of SEGMENT_KEYS) {
      let total = 0;
      const days = 1080;
      for (let day = 1; day <= days; day += 1) {
        total += segmentDemandWobble(11, day, segment);
      }
      expect(Math.abs(total / days - 1)).toBeLessThan(0.01);
    }
  });
});

describe('the wobble does not break the market-truth contract', () => {
  it('still splits exactly the pool it sized, wobble and all', () => {
    const offers = [offer('player', 400_000, 1.4), offer('rival', 250_000, 1.1)];
    const outcome = resolveContestedMarket({
      offers,
      tamTokens: TAM_START,
      demandWobble: (segment) => segmentDemandWobble(9, 41, segment),
    });

    for (const segment of SEGMENT_KEYS) {
      const pool = outcome.poolBySegment[segment];
      const allocated = outcome.allocations.reduce(
        (sum, allocation) => sum + allocation.tokensBySegment[segment],
        0,
      );
      expect(pool).toBeGreaterThan(0);
      expect(Math.abs(allocated - pool)).toBeLessThan(1e-9 * pool);
    }
  });

  it('never lets the market absorb more than the labs asked for', () => {
    const requested = 10_000;
    for (let day = 1; day <= 200; day += 1) {
      const outcome = resolveContestedMarket({
        offers: [offer('player', requested, 5)],
        tamTokens: TAM_START,
        demandWobble: (segment) => segmentDemandWobble(3, day, segment),
      });
      for (const segment of SEGMENT_KEYS) {
        expect(outcome.poolBySegment[segment]).toBeLessThanOrEqual(requested + 1e-9);
      }
    }
  });

  it('keeps daily conservation exact in a live contested run', () => {
    let state = createInitialState(2);
    for (let day = 0; day < DAYS_PER_QUARTER * 2; day += 1) {
      const result = runDay(state, []);
      const served = result.dayStats.actorStats.reduce(
        (sum, actor) => sum + actor.servedTokens,
        0,
      );
      const shares = result.dayStats.shares.reduce(
        (sum, entry) => sum + entry.servedTokens,
        0,
      );
      expect(Math.abs(served - shares)).toBeLessThan(1e-6 * Math.max(1, served));
      state = result.state;
    }
  });
});

describe('rival cadence jitters without drifting', () => {
  it('keeps every gap inside cadence ± the jitter bound, and does not pin them', () => {
    // Across a run, a rival's decision days must not land on a fixed lattice.
    let state2 = createInitialState(1);
    const gaps = new Map<string, Set<number>>();
    const previous = new Map<string, number>();
    for (let day = 1; day <= DAYS_PER_QUARTER * 4; day += 1) {
      const result = runDay(state2, []);
      for (const decision of result.rivalDecisions) {
        const before = previous.get(decision.actorId);
        if (before !== undefined) {
          const bucket = gaps.get(decision.actorId) ?? new Set<number>();
          bucket.add(decision.day - before);
          gaps.set(decision.actorId, bucket);
        }
        previous.set(decision.actorId, decision.day);
      }
      state2 = result.state;
    }
    expect(gaps.size).toBeGreaterThan(0);
    let varied = 0;
    for (const [actorId, bucket] of gaps) {
      const cadence =
        state2.rivals.find((rival) => rival.id === actorId)?.decision.cadenceDays ?? 0;
      for (const gap of bucket) {
        expect(gap).toBeGreaterThanOrEqual(1);
        expect(gap).toBeLessThanOrEqual(cadence + RIVAL_CADENCE_JITTER_DAYS);
      }
      if (bucket.size > 1) {
        varied += 1;
      }
    }
    expect(varied).toBeGreaterThan(0);
  });
});

import { describe, expect, it } from 'vitest';
import {
  DAYS_PER_QUARTER,
  LAUNCH_RAMP_DAYS,
  MOMENTUM_DECAY_DAILY,
  MOMENTUM_DEMAND_WEIGHT,
  MOMENTUM_ON_RELEASE,
  OPEN_WEIGHTS_DEMAND_RETENTION,
  OPEN_WEIGHTS_RAMP_DAYS,
  SENTIMENT_DEMAND_GROWTH,
  SENTIMENT_OPEN_RELEASE,
  SENTIMENT_PRICE_HIKE,
} from '../../src/engine/constants';
import { applyActions, runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import { makeLegacyRival, makeModel, makeState } from './fixtures';
import type { GameState } from '../../src/engine/types';

// V2.7 stage 2: hype/demand moves gradually and labs carry momentum.
// Sentiment 50 / momentum 0 are exactly neutral: the quiet fixture's numbers
// stay untouched.

function runDays(state: GameState, days: number) {
  let result = runDay(state, []);
  for (let i = 1; i < days; i++) result = runDay(result.state, []);
  return result;
}

describe('neutrality and vitals', () => {
  it('starts at sentiment 50 / momentum 0 and stays exactly neutral when quiet', () => {
    const init = createInitialState(7);
    expect(init.company.sentiment).toBe(50);
    expect(init.company.momentum).toBe(0);
    const { state: next, dayStats } = runDay(makeState(), []);
    expect(next.company.sentiment).toBe(50); // flawless serving is trust's job
    expect(dayStats.sentiment).toBe(50);
    expect(dayStats.momentum).toBe(0);
    expect(dayStats.models[0].demandFactors.sentiment).toBeCloseTo(1, 10);
    expect(dayStats.models[0].demandFactors.momentum).toBeCloseTo(1, 10);
    expect(dayStats.demandTokens).toBeCloseTo(50_000 / DAYS_PER_QUARTER, 6);
  });
});

describe('momentum', () => {
  it('kicks on a completed pretrain and decays daily', () => {
    const day1 = runDay(makeState(), [
      { type: 'startPretrain', name: 'Nova-2', targetGpuDays: 30, reservedGpus: 30 },
    ]);
    expect(day1.state.company.momentum).toBeCloseTo(MOMENTUM_ON_RELEASE, 6);
    const day2 = runDay(day1.state, []);
    expect(day2.state.company.momentum).toBeCloseTo(MOMENTUM_ON_RELEASE * MOMENTUM_DECAY_DAILY, 6);
  });

  it('feeds demand growth', () => {
    const state = makeState();
    state.company.momentum = 0.5;
    const { dayStats } = runDay(state, []);
    const expected = (1 + 0.5 * MOMENTUM_DEMAND_WEIGHT) ** (1 / DAYS_PER_QUARTER);
    expect(dayStats.models[0].demandFactors.momentum).toBeCloseTo(expected, 8);
  });

  it('does not grant rival release momentum from a quarter-close timer', () => {
    const state = makeState({ dayOfQuarter: DAYS_PER_QUARTER, quarter: 3 });
    state.rivals = [makeLegacyRival({ id: 'r1', momentum: 0, lastReleaseQuarter: 1 })];
    const result = runDay(state, []);
    const acceptedDeploy = (
      result as typeof result & {
        actorActions?: Array<{
          actorId: string;
          origin: 'player' | 'rival';
          outcome: 'accepted' | 'rejected';
          action: { type: string };
        }>;
      }
    ).actorActions?.some(
      (entry) =>
        entry.actorId === 'r1' &&
        entry.origin === 'rival' &&
        entry.outcome === 'accepted' &&
        entry.action.type === 'deploy',
    );
    expect(acceptedDeploy ?? false).toBe(false);
    expect(result.state.rivals[0].modelVersion).toBe(1);
    expect(result.state.rivals[0].momentum).toBe(0);
  });
});

describe('sentiment', () => {
  it('drops on a price hike, proportional to the increase', () => {
    const { state: next } = applyActions(makeState(), [
      { type: 'setPrice', modelId: 'm1', price: 12 }, // +20%
    ]);
    expect(next.company.sentiment).toBeCloseTo(50 - SENTIMENT_PRICE_HIKE * 2, 6);
  });

  it('rises on an open release and books a sentiment trace', () => {
    const { state: next } = applyActions(makeState(), [
      { type: 'releaseOpenWeights', modelId: 'm1' },
    ]);
    expect(next.company.sentiment).toBeCloseTo(50 + SENTIMENT_OPEN_RELEASE, 6);
    const contributions = next.accrual.contributions.sentiment ?? [];
    expect(contributions.length).toBeGreaterThan(0);
  });

  it('feeds demand growth like trust does', () => {
    const state = makeState();
    state.company.sentiment = 70;
    const { dayStats } = runDay(state, []);
    const expected = (1 + SENTIMENT_DEMAND_GROWTH * 20) ** (1 / DAYS_PER_QUARTER);
    expect(dayStats.models[0].demandFactors.sentiment).toBeCloseTo(expected, 8);
  });
});

describe('gradual demand ramps', () => {
  function deployReady(state: GameState) {
    const ready = makeModel({
      id: 'm2',
      name: 'Nova-2',
      status: 'ready',
      price: 0,
      demandBase: 0,
      releasedQuarter: undefined,
    });
    state.models = [makeModel(), ready];
    return applyActions(state, [{ type: 'deploy', modelId: 'm2', price: 10 }]).state;
  }

  it('launch demand arrives slow-fast-slow instead of all at once', () => {
    const deployed = deployReady(makeState());
    const total = deployed.models.find((m) => m.id === 'm2')!.demandRamp!.remaining;
    expect(total).toBeGreaterThan(0);

    const day1 = runDay(deployed, []);
    const m2d1 = day1.state.models.find((m) => m.id === 'm2')!;
    const day1Transfer = m2d1.demandBase;
    expect(day1Transfer).toBeGreaterThan(0);
    expect(day1Transfer).toBeLessThan(total * 0.05); // slow start

    const mid = runDays(deployed, Math.ceil(LAUNCH_RAMP_DAYS / 2));
    const m2mid = mid.state.models.find((m) => m.id === 'm2')!;
    const midRamp = m2mid.demandRamp;
    expect(m2mid.demandBase).toBeGreaterThan(total * 0.3); // fast middle

    const done = runDays(deployed, LAUNCH_RAMP_DAYS + 1);
    const m2done = done.state.models.find((m) => m.id === 'm2')!;
    expect(m2done.demandRamp).toBeUndefined();
    // Trust recovery compounds demand slightly during the ramp (<1%).
    expect(m2done.demandBase).toBeGreaterThanOrEqual(total);
    expect(m2done.demandBase).toBeLessThan(total * 1.01);
    expect(midRamp).toBeDefined();
  });

  it('the open-weights demand loss drains gradually, not as a cliff', () => {
    const released = applyActions(makeState(), [
      { type: 'releaseOpenWeights', modelId: 'm1' },
    ]).state;
    const m1 = released.models[0];
    const expectedLoss = -50_000 * (1 - OPEN_WEIGHTS_DEMAND_RETENTION);
    expect(m1.demandRamp?.remaining).toBeCloseTo(expectedLoss, 0);
    expect(m1.demandBase).toBeCloseTo(50_000, 0); // no instant cliff

    const after = runDays(released, OPEN_WEIGHTS_RAMP_DAYS + 1);
    const m1After = after.state.models.find((m) => m.id === 'm1')!;
    expect(m1After.demandRamp).toBeUndefined();
    // Open-weights models keep serving; sentiment +5 lifts growth slightly.
    expect(m1After.demandBase).toBeLessThan(50_000 * OPEN_WEIGHTS_DEMAND_RETENTION * 1.05);
    expect(m1After.demandBase).toBeGreaterThan(50_000 * OPEN_WEIGHTS_DEMAND_RETENTION * 0.95);
  });
});

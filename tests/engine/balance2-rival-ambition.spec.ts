import { describe, expect, it } from 'vitest';
import {
  REFERENCE_PARAMS_B,
  RIVAL_BENCH_PRESSURE_BONUS,
  RIVAL_IDLE_TRAINING_GPUS,
  SCALING_K,
} from '../../src/engine/constants';
import { capabilityFromCompute } from '../../src/engine/_scaling';
import {
  RIVAL_TRAINING_PROFILES,
  planRivalDecision,
  rivalTrainingParamsB,
  type RivalObservation,
} from '../../src/engine/ai/RivalPolicy';
import type { PlayerAction, RivalStrategy } from '../../src/engine/types';
import { makeCompany, makeRival } from './fixtures';

// Balance pass 2, front B — rival training ambition and parameter variety.
//
// Jordan's playtest: "CheapMind retrains the same 10B model forever and caps
// around 62; FrontierMax sits on cash and idle GPUs and under-invests in
// training; only 10B rival models are ever trained." All of it is the same two
// omissions: `TrainingProfile` had no parameter dimension, and every doctrine
// aimed at a fixed offset BELOW the player's best.

const BIG_FLEET = 400;
const DOCTRINES: readonly RivalStrategy[] = ['frontier', 'cheap', 'open', 'enterprise'];

function observation(
  overrides: Partial<RivalObservation> = {},
  strategy: RivalStrategy = 'frontier',
): RivalObservation {
  const rival = makeRival({
    strategy,
    capability: 60,
    company: makeCompany({ cash: 80_000_000, gpus: BIG_FLEET, hype: 50 }),
  });
  return {
    day: 30,
    quarter: 2,
    playerBestCapability: 78,
    benchmarkCeiling: 100,
    rival: {
      ...rival,
      // The open lab opens any model it is still serving before it thinks
      // about training. Start from a portfolio it has already given away, so
      // every doctrine in this file is answering the same question.
      models: rival.models.map((model) => ({ ...model, status: 'openWeights' as const })),
    },
    servingForecastGpus: 10,
    ...overrides,
  };
}

function pretrainOf(
  seen: RivalObservation,
): Extract<PlayerAction, { type: 'startPretrain' }> | undefined {
  return planRivalDecision(seen).actions.find(
    (action): action is Extract<PlayerAction, { type: 'startPretrain' }> =>
      action.type === 'startPretrain',
  );
}

/** The capability the doctrine is aiming at — the engine's own rule, mirrored
 * so a fixture can assert the compute it asks for actually gets there. */
function desiredCapability(seen: RivalObservation): number {
  const profile = RIVAL_TRAINING_PROFILES[seen.rival.strategy];
  const pressure =
    seen.playerBestCapability > seen.rival.capability ? RIVAL_BENCH_PRESSURE_BONUS : 0;
  return Math.min(
    profile.maximumBaseCapability,
    Math.max(
      seen.rival.capability + profile.capabilityStep,
      seen.playerBestCapability + profile.playerLead + pressure,
    ),
  );
}

function landedCapability(
  action: Extract<PlayerAction, { type: 'startPretrain' }>,
): number {
  // No research multipliers on the fixture, so the only thing between GPU-days
  // and capability is the parameter count.
  return capabilityFromCompute(
    action.targetGpuDays,
    1,
    1,
    action.paramsB ?? REFERENCE_PARAMS_B,
  );
}

describe('rival training profiles carry a parameter size', () => {
  it('gives every doctrine a distinct model size, small for cheap and large for frontier', () => {
    const sizes = (['cheap', 'enterprise', 'open', 'frontier'] as const).map(
      (strategy) => rivalTrainingParamsB(strategy, 200),
    );
    expect(new Set(sizes).size).toBe(sizes.length);
    expect(sizes).toEqual([...sizes].sort((left, right) => left - right));
    expect(rivalTrainingParamsB('cheap', 200)).toBeLessThan(REFERENCE_PARAMS_B);
    expect(rivalTrainingParamsB('frontier', 200)).toBeGreaterThan(REFERENCE_PARAMS_B);
  });

  it('sizes the frontier lab at 40B+ once its opening fleet is behind it', () => {
    // FrontierMax opens with 220 racks and $80M. Spending them is the point.
    expect(rivalTrainingParamsB('frontier', 220)).toBeGreaterThanOrEqual(40);
  });

  it('keeps the cheap lab in small-model territory at every fleet size', () => {
    expect(rivalTrainingParamsB('cheap', 110)).toBeGreaterThanOrEqual(2);
    expect(rivalTrainingParamsB('cheap', 110)).toBeLessThanOrEqual(6);
    expect(rivalTrainingParamsB('cheap', 2_000)).toBeLessThan(REFERENCE_PARAMS_B);
  });

  it('puts that size on the pretrain command it actually issues', () => {
    for (const strategy of DOCTRINES) {
      const action = pretrainOf(observation({}, strategy));
      expect(action?.paramsB).toBeCloseTo(rivalTrainingParamsB(strategy, BIG_FLEET), 6);
    }
  });
});

describe('trainingTarget respects the params factor', () => {
  it('sizes every doctrine’s run so the scaling law lands on the capability it wants', () => {
    for (const strategy of DOCTRINES) {
      const seen = observation({}, strategy);
      const action = pretrainOf(seen)!;
      const landed = landedCapability(action);
      expect(landed).toBeGreaterThanOrEqual(desiredCapability(seen));
      expect(landed).toBeLessThan(desiredCapability(seen) + 0.5);
    }
  });

  it('asks for less compute at a larger parameter count than the reference size needs', () => {
    const action = pretrainOf(observation())!;
    expect(action.paramsB!).toBeGreaterThan(REFERENCE_PARAMS_B);
    expect(action.targetGpuDays).toBeLessThan(10 ** (landedCapability(action) / SCALING_K));
  });

  it('asks for more compute at a smaller parameter count — the cheap lab pays for its size', () => {
    const action = pretrainOf(observation({}, 'cheap'))!;
    expect(action.paramsB!).toBeLessThan(REFERENCE_PARAMS_B);
    expect(action.targetGpuDays).toBeGreaterThan(10 ** (landedCapability(action) / SCALING_K));
  });
});

describe('ambition: the frontier lab aims at or above the player', () => {
  it('no longer parks its target below the player best', () => {
    expect(RIVAL_TRAINING_PROFILES.frontier.playerLead).toBeGreaterThanOrEqual(0);
  });

  it('starts a run sized to reach the player, not to sit two points under it', () => {
    const seen = observation({ playerBestCapability: 78 });
    expect(landedCapability(pretrainOf(seen)!)).toBeGreaterThanOrEqual(78);
  });

  it('escalates every doctrine when the player is ahead of it on the bench', () => {
    for (const strategy of DOCTRINES) {
      const behind = pretrainOf(observation({ playerBestCapability: 78 }, strategy))!;
      const ahead = pretrainOf(observation({ playerBestCapability: 40 }, strategy))!;
      expect(behind.targetGpuDays).toBeGreaterThan(ahead.targetGpuDays);
    }
  });
});

describe('idle fleet pressure', () => {
  function idleObservation(overrides: Partial<RivalObservation> = {}): RivalObservation {
    const base = observation({ quarter: 3, playerBestCapability: 40, ...overrides });
    return {
      ...base,
      rival: {
        ...base.rival,
        // Shipped last quarter and comfortably ahead of the player: neither the
        // scheduled-upgrade rule (two quarters) nor the capability-threat rule
        // wants another run yet. Idle racks are the only argument left.
        lastReleaseQuarter: base.quarter - 1,
        capability: 70,
        decision: { ...base.rival.decision, modelCounter: 4 },
      },
    };
  }

  it('starts a run when racks sit idle, cash is healthy and no run is live', () => {
    expect(BIG_FLEET - 10).toBeGreaterThanOrEqual(RIVAL_IDLE_TRAINING_GPUS);
    expect(pretrainOf(idleObservation({ servingForecastGpus: 10 }))).toBeDefined();
  });

  it('does not start one when the fleet is already committed to the book', () => {
    expect(pretrainOf(idleObservation({ servingForecastGpus: BIG_FLEET }))).toBeUndefined();
  });

  it('does not start one on an empty bank account', () => {
    const base = idleObservation({ servingForecastGpus: 10 });
    const seen: RivalObservation = {
      ...base,
      rival: { ...base.rival, company: { ...base.rival.company, cash: 100_000 } },
    };
    expect(pretrainOf(seen)).toBeUndefined();
  });

  it('does not start one in the same quarter the lab already shipped', () => {
    const base = idleObservation({ servingForecastGpus: 10 });
    const seen: RivalObservation = {
      ...base,
      rival: { ...base.rival, lastReleaseQuarter: base.quarter },
    };
    expect(pretrainOf(seen)).toBeUndefined();
  });

  it('holds when the doctrine has no capability headroom left to buy', () => {
    const base = idleObservation({ servingForecastGpus: 10 });
    const seen: RivalObservation = {
      ...base,
      rival: {
        ...base.rival,
        capability: RIVAL_TRAINING_PROFILES.frontier.maximumBaseCapability,
      },
    };
    expect(pretrainOf(seen)).toBeUndefined();
  });
});

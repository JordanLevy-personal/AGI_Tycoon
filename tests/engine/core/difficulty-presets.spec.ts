import { describe, expect, it } from 'vitest';
import { GPU_PRODUCTION_BASE_PER_QUARTER } from '../../../src/engine/constants';
import { planRivalDecision } from '../../../src/engine/ai/RivalPolicy';
import {
  CURRENT_RULESET_ID,
  DIFFICULTY_PRESETS,
  LEGACY_V031_RULESET_ID,
  resolveRuleset,
  type DifficultyId,
  type Ruleset,
} from '../../../src/engine/core/rules';
import { createInitialState } from '../../../src/engine/state';
import type {
  GameState,
  PlayerAction,
  RivalStrategy,
} from '../../../src/engine/types';

type RulesIdentity = Readonly<{
  rulesetId: string;
  difficultyId: DifficultyId;
}>;

const DIFFICULTIES = [
  'founder',
  'challenger',
  'frontier',
] as const satisfies readonly DifficultyId[];

function identifiedState(
  difficultyId: DifficultyId = 'challenger',
): GameState & RulesIdentity {
  return createInitialState(17, { difficultyId }) as GameState & RulesIdentity;
}

function rulesFor(difficultyId: DifficultyId): Ruleset {
  return resolveRuleset({ rulesetId: CURRENT_RULESET_ID, difficultyId });
}

function totalHyperscalerFleet(state: GameState): number {
  return state.hyperscalers.reduce((sum, host) => sum + host.fleet, 0);
}

function cadenceByStrategy(state: GameState): Record<RivalStrategy, number> {
  return Object.fromEntries(
    state.rivals.map((rival) => [rival.strategy, rival.decision.cadenceDays]),
  ) as Record<RivalStrategy, number>;
}

function pretrainAction(
  state: GameState,
  rules: Ruleset,
): Extract<PlayerAction, { type: 'startPretrain' }> {
  const rival = state.rivals.find((candidate) => candidate.strategy === 'frontier');
  expect(rival).toBeDefined();
  if (!rival) throw new Error('FrontierMax fixture is required');

  const action = planRivalDecision(
    {
      day: 1,
      quarter: 1,
      playerBestCapability: 70,
      benchmarkCeiling: state.market.benchmarkCeiling,
      rival,
      servingForecastGpus: 10,
    },
    rules.rivals,
  ).actions.find(
    (candidate): candidate is Extract<PlayerAction, { type: 'startPretrain' }> =>
      candidate.type === 'startPretrain',
  );

  expect(action).toBeDefined();
  if (!action) throw new Error('A canonical startPretrain action is required');
  return action;
}

describe('v0.4 rules identity', () => {
  it('puts the current Challenger identifiers on every default new state', () => {
    const state = identifiedState();

    expect(CURRENT_RULESET_ID).toEqual(expect.any(String));
    expect(CURRENT_RULESET_ID).not.toBe('');
    expect(state.rulesetId).toBe(CURRENT_RULESET_ID);
    expect(state.difficultyId).toBe('challenger');
  });

  it('keeps the v0.3.1 economic laws available under a distinct legacy identity', () => {
    const legacy = resolveRuleset({
      rulesetId: LEGACY_V031_RULESET_ID,
      difficultyId: 'challenger',
    });
    const current = rulesFor('challenger');

    expect(LEGACY_V031_RULESET_ID).toEqual(expect.any(String));
    expect(LEGACY_V031_RULESET_ID).not.toBe(CURRENT_RULESET_ID);
    expect(legacy).toMatchObject({
      id: LEGACY_V031_RULESET_ID,
      difficulty: 'challenger',
      training: { paramsCapabilityExponent: 0.5 },
    });
    expect(current.training.paramsCapabilityExponent).toBe(0.9);
  });
});

describe('Founder, Challenger, and Frontier presets', () => {
  it('reuses one immutable resolved rules object for the same stored identity', () => {
    const first = rulesFor('challenger');
    const replay = resolveRuleset({
      rulesetId: CURRENT_RULESET_ID,
      difficultyId: 'challenger',
    });

    expect(replay).toBe(first);
    expect(rulesFor('founder')).not.toBe(first);
    expect(rulesFor('frontier')).not.toBe(first);
  });

  it('publishes every player-visible rule axis in each chooser summary', () => {
    const expected = {
      founder: ['$32M', '140 GPUs', 'supply 1.25x', 'cloud 1.20x', 'rival target -3', 'interval 1.25x', 'contest 1.05'],
      challenger: ['$25M', '100 GPUs', 'supply 1.00x', 'cloud 1.00x', 'rival target +0', 'interval 1.00x', 'contest 1.15'],
      frontier: ['$20M', '70 GPUs', 'supply 0.80x', 'cloud 0.85x', 'rival target +3', 'interval 0.80x', 'contest 1.25'],
    } as const;

    for (const difficultyId of DIFFICULTIES) {
      const summary = DIFFICULTY_PRESETS[difficultyId].summary;
      for (const fact of expected[difficultyId]) {
        expect(summary).toContain(fact);
      }
    }
  });

  it('resolves the measured immutable overlays without mutating another preset', () => {
    const founder = rulesFor('founder');
    const challenger = rulesFor('challenger');
    const frontier = rulesFor('frontier');

    expect(founder).toMatchObject({
      id: CURRENT_RULESET_ID,
      difficulty: 'founder',
      finance: { openingCash: 32_000_000 },
      compute: {
        openingOwnedGpus: 140,
        producerCapacityMultiplier: 1.25,
        hyperscalerFleetMultiplier: 1.2,
      },
      rivals: { ambitionOffset: -3, decisionCadenceMultiplier: 1.25 },
      market: { contestSharpness: 1.05 },
    });
    expect(challenger).toMatchObject({
      id: CURRENT_RULESET_ID,
      difficulty: 'challenger',
      finance: { openingCash: 25_000_000 },
      compute: {
        openingOwnedGpus: 100,
        producerCapacityMultiplier: 1,
        hyperscalerFleetMultiplier: 1,
      },
      rivals: { ambitionOffset: 0, decisionCadenceMultiplier: 1 },
      market: { contestSharpness: 1.15 },
    });
    expect(frontier).toMatchObject({
      id: CURRENT_RULESET_ID,
      difficulty: 'frontier',
      finance: { openingCash: 20_000_000 },
      compute: {
        openingOwnedGpus: 70,
        producerCapacityMultiplier: 0.8,
        hyperscalerFleetMultiplier: 0.85,
      },
      rivals: { ambitionOffset: 3, decisionCadenceMultiplier: 0.8 },
      market: { contestSharpness: 1.25 },
    });

    for (const rules of [founder, challenger, frontier]) {
      expect(Object.isFrozen(rules)).toBe(true);
      expect(Object.isFrozen(rules.finance)).toBe(true);
      expect(Object.isFrozen(rules.compute)).toBe(true);
      expect(Object.isFrozen(rules.market)).toBe(true);
      expect(Object.isFrozen(rules.rivals)).toBe(true);
      expect(Object.isFrozen(rules.training)).toBe(true);
    }
    expect(new Set([founder, challenger, frontier]).size).toBe(3);
  });

  it('applies the opening cash, compute supply, and rival cadence ordering to real states', () => {
    const [founder, challenger, frontier] = DIFFICULTIES.map(identifiedState);

    expect([founder.company.cash, challenger.company.cash, frontier.company.cash]).toEqual([
      32_000_000,
      25_000_000,
      20_000_000,
    ]);
    expect([founder.company.gpus, challenger.company.gpus, frontier.company.gpus]).toEqual([
      140,
      100,
      70,
    ]);
    expect([
      founder.gpuMarket.producer.productionPerQuarter,
      challenger.gpuMarket.producer.productionPerQuarter,
      frontier.gpuMarket.producer.productionPerQuarter,
    ]).toEqual([
      GPU_PRODUCTION_BASE_PER_QUARTER * 1.25,
      GPU_PRODUCTION_BASE_PER_QUARTER,
      GPU_PRODUCTION_BASE_PER_QUARTER * 0.8,
    ]);
    expect([
      totalHyperscalerFleet(founder),
      totalHyperscalerFleet(challenger),
      totalHyperscalerFleet(frontier),
    ]).toEqual([384, 320, 273]);

    const founderCadence = cadenceByStrategy(founder);
    const challengerCadence = cadenceByStrategy(challenger);
    const frontierCadence = cadenceByStrategy(frontier);
    for (const strategy of Object.keys(challengerCadence) as RivalStrategy[]) {
      expect(founderCadence[strategy]).toBeGreaterThan(challengerCadence[strategy]);
      expect(frontierCadence[strategy]).toBeLessThan(challengerCadence[strategy]);
    }
  });

  it('injects ambition into the canonical rival training plan', () => {
    const actions = DIFFICULTIES.map((difficultyId) =>
      pretrainAction(identifiedState(difficultyId), rulesFor(difficultyId)),
    );

    expect(actions.map((action) => action.type)).toEqual([
      'startPretrain',
      'startPretrain',
      'startPretrain',
    ]);
    expect(actions[0].targetGpuDays).toBeLessThan(actions[1].targetGpuDays);
    expect(actions[1].targetGpuDays).toBeLessThan(actions[2].targetGpuDays);
  });
});

import { describe, expect, it } from 'vitest';
import {
  CURRENT_RULESET_ID,
  resolveRuleset,
} from '../../../src/engine/core/rules';
import {
  initializeUserEconomy,
  prepareUserEconomy,
  type UserMarketActorSnapshot,
} from '../../../src/engine/users/UserEconomySystem';

function actorWithModels(modelCount: number): UserMarketActorSnapshot {
  return {
    actorId: 'player',
    awareness: 50,
    trust: 50,
    models: Array.from({ length: modelCount }, (_, index) => ({
      modelId: `model-${String(index + 1).padStart(3, '0')}`,
      pricePerMillionTokens: 10,
      qualityBySegment: {
        developers: 1,
        enterprise: 1,
        massMarket: 1,
      },
    })),
  };
}

describe('v0.6 bounded automatic commercial state', () => {
  it('adds only complete three-segment plan sets within the injected actor cap', () => {
    const rules = resolveRuleset(CURRENT_RULESET_ID).users;
    const actors = [actorWithModels(3)];
    const source = structuredClone(actors);

    const initial = initializeUserEconomy({
      seed: 606_130,
      day: 1,
      actors,
      rules,
      commercialLimits: { maximumSubscriptionPlans: 5 },
    });
    const actor = initial.dataEconomy.actors[0]!;

    expect(actor.subscriptionPlans).toHaveLength(3);
    expect(new Set(actor.subscriptionPlans.map((plan) => plan.modelId))).toEqual(
      new Set(['model-001']),
    );
    expect(actor.nextSubscriptionPlanSequence).toBe(4);
    expect(Object.isFrozen(initial)).toBe(true);
    expect(Object.isFrozen(actor.subscriptionPlans)).toBe(true);
    expect(actors).toEqual(source);

    const prepared = prepareUserEconomy({
      seed: 606_130,
      day: 2,
      market: initial.userMarket,
      dataEconomy: initial.dataEconomy,
      actors,
      rules,
      commercialLimits: { maximumSubscriptionPlans: 5 },
    });
    expect(prepared.dataEconomy.actors[0]!.subscriptionPlans).toHaveLength(3);
    expect(prepared.dataEconomy.actors[0]!.nextSubscriptionPlanSequence).toBe(4);
  });

  it('keeps the current rules cap under a large but valid model catalogue', () => {
    const ruleset = resolveRuleset(CURRENT_RULESET_ID);
    const maximum = ruleset.dataEconomy.limits.maximumSubscriptionPlans;
    const actors = [actorWithModels(Math.ceil(maximum / 3) + 1)];

    const initial = initializeUserEconomy({
      seed: 606_131,
      day: 1,
      actors,
      rules: ruleset.users,
      commercialLimits: { maximumSubscriptionPlans: maximum },
    });
    const plans = initial.dataEconomy.actors[0]!.subscriptionPlans;
    const counts = new Map<string, number>();
    for (const plan of plans) {
      counts.set(plan.modelId, (counts.get(plan.modelId) ?? 0) + 1);
    }

    expect(plans).toHaveLength(Math.floor(maximum / 3) * 3);
    expect(plans.length).toBeLessThanOrEqual(maximum);
    expect([...counts.values()].every((count) => count === 3)).toBe(true);
  });
});

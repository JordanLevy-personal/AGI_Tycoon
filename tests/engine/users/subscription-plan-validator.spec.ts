import { describe, expect, it } from 'vitest';
import {
  createSubscriptionPlanValidator,
  createSubscriptionPriceChangeFact,
  type SubscriptionPlan,
  type SubscriptionPlanValidationContext,
} from '../../../src/engine/users/SubscriptionPlanValidator';
import { deepFreeze, expectDeepFrozen } from '../training/fixtures';

const DATA_POLICIES = [
  'zero-retention',
  'opt-in-retention',
  'standard-retention',
] as const;

function context(actorId = 'player'): SubscriptionPlanValidationContext {
  return {
    actorId,
    servingModelIds: [`${actorId}-model`],
    availableDataPolicyIds: DATA_POLICIES,
  };
}

function plan(
  overrides: Partial<SubscriptionPlan> = {},
): SubscriptionPlan {
  return {
    id: 'player-developers-api-v1',
    actorId: 'player',
    modelId: 'player-model',
    segmentId: 'developers',
    kind: 'paid-api',
    pricePerMonth: 20,
    includedTokens: 300,
    overagePrice: 2,
    startsDay: 31,
    durationDays: 90,
    expiresDay: 120,
    dataPolicyId: 'opt-in-retention',
    ...overrides,
  };
}

describe('v0.6 SubscriptionPlanValidator contract', () => {
  it('accepts immutable free-tier, paid-api, and fixed enterprise plans', () => {
    const validator = createSubscriptionPlanValidator();
    const plans = deepFreeze([
      plan({
        id: 'player-mass-free-v1',
        segmentId: 'massMarket',
        kind: 'free-tier',
        pricePerMonth: 0,
        includedTokens: 30,
        overagePrice: 0,
        dataPolicyId: 'standard-retention',
      }),
      plan(),
      plan({
        id: 'player-enterprise-contract-v1',
        segmentId: 'enterprise',
        kind: 'enterprise-contract',
        pricePerMonth: 90_000,
        includedTokens: 50_000,
        overagePrice: 1.5,
        durationDays: 365,
        expiresDay: 395,
        dataPolicyId: 'zero-retention',
      }),
    ]);
    const validationContext = deepFreeze(context());
    const before = structuredClone({ plans, validationContext });

    for (const candidate of plans) {
      const result = validator.validate(candidate, validationContext);
      expect(result).toEqual({ valid: true, issues: [] });
      expectDeepFrozen(result);
    }

    expect({ plans, validationContext }).toEqual(before);
    expect(Object.isFrozen(validator)).toBe(true);
  });

  it('uses the same offer law for the player and every rival actor', () => {
    const validator = createSubscriptionPlanValidator();
    const player = validator.validate(plan(), context('player'));
    const rival = validator.validate(
      plan({
        id: 'frontiermax-developers-api-v1',
        actorId: 'frontiermax',
        modelId: 'frontiermax-model',
      }),
      context('frontiermax'),
    );

    expect(rival).toEqual(player);
  });

  it('rejects every negative, non-finite, unknown, or inconsistent field with stable issue codes', () => {
    const invalid = {
      ...plan(),
      id: ' ',
      actorId: 'another-actor',
      modelId: '',
      segmentId: 'unknown-segment',
      kind: 'trial',
      pricePerMonth: -1,
      includedTokens: Number.POSITIVE_INFINITY,
      overagePrice: Number.NaN,
      startsDay: 1.5,
      durationDays: 0,
      expiresDay: 99,
      dataPolicyId: 'secret-retention',
    } as unknown as SubscriptionPlan;

    const result = createSubscriptionPlanValidator().validate(
      invalid,
      context(),
    );

    expect(result.valid).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toEqual([
      'invalid-plan-id',
      'actor-mismatch',
      'unknown-model',
      'invalid-segment',
      'invalid-plan-kind',
      'invalid-monthly-price',
      'invalid-included-tokens',
      'invalid-overage-price',
      'invalid-start-day',
      'invalid-duration',
      'invalid-expiry',
      'unknown-data-policy',
    ]);
    expect(new Set(result.issues.map((issue) => issue.code)).size).toBe(
      result.issues.length,
    );
    for (const issue of result.issues) {
      expect(issue.path.trim()).not.toBe('');
      expect(issue.message.trim()).not.toBe('');
    }
    expectDeepFrozen(result);
  });

  it('rejects kind-specific contradictions without changing the general numeric law', () => {
    const validator = createSubscriptionPlanValidator();
    const contradictory = [
      plan({
        id: 'free-that-charges',
        kind: 'free-tier',
        pricePerMonth: 1,
        overagePrice: 0.5,
      }),
      plan({
        id: 'paid-that-is-free',
        kind: 'paid-api',
        pricePerMonth: 0,
        overagePrice: 0,
      }),
      plan({
        id: 'enterprise-without-a-term',
        kind: 'enterprise-contract',
        durationDays: 29,
        expiresDay: 59,
      }),
    ];

    expect(
      contradictory.map((candidate) =>
        validator.validate(candidate, context()).issues.map((issue) =>
          issue.code,
        ),
      ),
    ).toEqual([
      ['inconsistent-free-tier'],
      ['inconsistent-paid-api'],
      ['inconsistent-enterprise-contract'],
    ]);
  });

  it('publishes one explicit canonical price-change fact between immutable plan IDs', () => {
    const previousPlan = deepFreeze(plan());
    const currentPlan = deepFreeze(
      plan({
        id: 'player-developers-api-v2',
        pricePerMonth: 26,
        overagePrice: 2.5,
        startsDay: 121,
        expiresDay: 210,
      }),
    );
    const before = structuredClone({ previousPlan, currentPlan });

    const fact = createSubscriptionPriceChangeFact({
      previousPlan,
      currentPlan,
      effectiveDay: currentPlan.startsDay,
    });

    expect(fact).toEqual({
      actorId: 'player',
      modelId: 'player-model',
      segmentId: 'developers',
      previousSubscriptionPlanId: 'player-developers-api-v1',
      currentSubscriptionPlanId: 'player-developers-api-v2',
      effectiveDay: 121,
      previousPricePerMonth: 20,
      currentPricePerMonth: 26,
      absolutePriceChange: 6,
      fractionalPriceChange: 0.3,
      previousOveragePrice: 2,
      currentOveragePrice: 2.5,
    });
    expect({ previousPlan, currentPlan }).toEqual(before);
    expectDeepFrozen(fact);
  });
});

import { describe, expect, it } from 'vitest';
import {
  createLoyaltyModel,
  type LoyaltyInput,
  type LoyaltyRules,
  type RelationshipState,
} from '../../../src/engine/users/LoyaltyModel';
import { deepFreeze, expectDeepFrozen } from '../training/fixtures';

const METRICS = [
  'loyalty',
  'satisfaction',
  'switchingFriction',
] as const satisfies readonly (keyof RelationshipState)[];

const RULES = {
  bounds: {
    minimum: 0,
    maximum: 1,
    maximumAbsoluteChangePerDay: 0.12,
  },
  reliability: {
    targetServiceRate: 0.98,
    deltaPerSignal: {
      loyalty: 0.04,
      satisfaction: 0.08,
      switchingFriction: 0.02,
    },
  },
  value: {
    neutralOfferValue: 1,
    maximumAbsoluteSignal: 1,
    deltaPerSignal: {
      loyalty: 0.04,
      satisfaction: 0.08,
      switchingFriction: 0.02,
    },
  },
  trust: {
    neutralTrust: 0.5,
    maximumAbsoluteSignal: 0.5,
    deltaPerSignal: {
      loyalty: 0.08,
      satisfaction: 0.04,
      switchingFriction: 0.04,
    },
  },
  identity: {
    neutralFit: 0.5,
    maximumAbsoluteSignal: 0.5,
    deltaPerSignal: {
      loyalty: 0.08,
      satisfaction: 0.04,
      switchingFriction: 0.05,
    },
  },
  incidents: {
    maximumSeverityPerIncident: 1,
    deltaPerSeverity: {
      loyalty: -0.12,
      satisfaction: -0.2,
      switchingFriction: -0.08,
    },
  },
  abruptPriceIncrease: {
    thresholdFraction: 0.1,
    deltaPerExcessFraction: {
      loyalty: -0.15,
      satisfaction: -0.2,
      switchingFriction: -0.1,
    },
  },
  harmfulDataPolicy: {
    deltaPerSeverity: {
      loyalty: -0.1,
      satisfaction: -0.08,
      switchingFriction: -0.08,
    },
  },
  switching: {
    minimumMovableFraction: 0.02,
    maximumDecisionDays: 30,
    offerAdvantageForMaximumRate: 0.5,
  },
} as const satisfies LoyaltyRules;

const START = {
  loyalty: 0.5,
  satisfaction: 0.5,
  switchingFriction: 0.5,
} as const satisfies RelationshipState;

function input(actorId = 'player'): LoyaltyInput {
  return {
    subject: {
      actorId,
      modelId: 'model-1',
      cohortId: 'enterprise-1',
    },
    day: 120,
    users: 1_000,
    relationship: START,
    evidence: {
      reliability: { requestedTokens: 10_000, servedTokens: 9_950 },
      offerValue: 1.2,
      trust: 0.8,
      identityFit: 0.75,
      incidents: [],
      priceChange: {
        previousPrice: 10,
        currentPrice: 10,
      },
      dataPolicy: {
        policyId: 'zero-retention',
        harmSeverity: 0,
      },
      bestAlternative: {
        offerId: 'alternative-enterprise',
        valueAdvantage: 0.25,
      },
    },
  };
}

describe('v0.6 LoyaltyModel contract', () => {
  it('books every relationship change through named applied contributions', () => {
    const outcome = createLoyaltyModel(RULES).update(input());

    expect(outcome.contributions.map((entry) => entry.sourceKind)).toEqual([
      'reliability',
      'value',
      'trust',
      'identity',
      'incidents',
      'price-change',
      'data-policy',
    ]);
    for (const contribution of outcome.contributions) {
      expect(contribution.sourceId.trim()).not.toBe('');
      expect(contribution.message.trim()).not.toBe('');
      expect(Number.isFinite(contribution.signal)).toBe(true);
      for (const metric of METRICS) {
        expect(Number.isFinite(contribution.requestedDelta[metric])).toBe(
          true,
        );
        expect(Number.isFinite(contribution.appliedDelta[metric])).toBe(true);
      }
    }
    for (const metric of METRICS) {
      const reconciled = outcome.contributions.reduce(
        (value, contribution) => value + contribution.appliedDelta[metric],
        outcome.before[metric],
      );
      expect(outcome.after[metric]).toBeCloseTo(reconciled, 12);
      expect(outcome.after[metric]).toBeGreaterThanOrEqual(
        RULES.bounds.minimum,
      );
      expect(outcome.after[metric]).toBeLessThanOrEqual(RULES.bounds.maximum);
      expect(
        Math.abs(outcome.after[metric] - outcome.before[metric]),
      ).toBeLessThanOrEqual(
        RULES.bounds.maximumAbsoluteChangePerDay + 1e-12,
      );
    }
  });

  it('rewards reliable service, fair value, trust, and identity fit while incidents, abrupt prices, and harmful policy spend the relationship', () => {
    const model = createLoyaltyModel(RULES);
    const healthy = model.update(input());
    const harmed = model.update({
      ...input(),
      evidence: {
        reliability: { requestedTokens: 10_000, servedTokens: 1_000 },
        offerValue: 0.35,
        trust: 0.1,
        identityFit: 0.15,
        incidents: [{ incidentId: 'outage-1', severity: 0.9 }],
        priceChange: {
          previousPrice: 10,
          currentPrice: 16,
        },
        dataPolicy: {
          policyId: 'standard-retention',
          harmSeverity: 0.8,
        },
        bestAlternative: {
          offerId: 'privacy-first-rival',
          valueAdvantage: 0.5,
        },
      },
    });

    for (const metric of METRICS) {
      expect(healthy.after[metric]).toBeGreaterThan(START[metric]);
      expect(harmed.after[metric]).toBeLessThan(START[metric]);
    }
  });

  it('keeps a movable floor at maximum loyalty and lets a strictly better offer win users within a bounded time', () => {
    const outcome = createLoyaltyModel(RULES).update({
      ...input(),
      relationship: {
        loyalty: 1,
        satisfaction: 1,
        switchingFriction: 1,
      },
      evidence: {
        ...input().evidence,
        bestAlternative: {
          offerId: 'strictly-better-offer',
          valueAdvantage: 0.01,
        },
      },
    });

    expect(outcome.switching.minimumMovableUsers).toBe(
      Math.ceil(input().users * RULES.switching.minimumMovableFraction),
    );
    expect(outcome.switching.movableUsers).toBeGreaterThanOrEqual(
      outcome.switching.minimumMovableUsers,
    );
    expect(outcome.switching.projectedSwitchers).toBeGreaterThan(0);
    expect(outcome.switching.projectedSwitchers).toBeLessThanOrEqual(
      outcome.switching.movableUsers,
    );
    expect(outcome.switching.decisionDays).toBeGreaterThan(0);
    expect(outcome.switching.decisionDays).toBeLessThanOrEqual(
      RULES.switching.maximumDecisionDays,
    );
  });

  it('is deterministic, canonical, deeply immutable, and actor-neutral', () => {
    const rules = deepFreeze(structuredClone(RULES));
    const original = input();
    const playerInput = deepFreeze({
      ...structuredClone(original),
      evidence: {
        ...structuredClone(original.evidence),
        incidents: [
          { incidentId: 'z-outage', severity: 0.2 },
          { incidentId: 'a-policy', severity: 0.1 },
        ],
      },
    });
    const rivalInput = deepFreeze({
      ...structuredClone(playerInput),
      subject: {
        ...structuredClone(playerInput.subject),
        actorId: 'rival-enterprise',
      },
      evidence: {
        ...structuredClone(playerInput.evidence),
        incidents: [...playerInput.evidence.incidents].reverse(),
      },
    });
    const before = structuredClone({ rules, playerInput, rivalInput });
    const model = createLoyaltyModel(rules);

    const player = model.update(playerInput);
    const replay = model.update(structuredClone(playerInput));
    const rival = model.update(rivalInput);

    expect(replay).toEqual(player);
    expect({ ...rival, subject: player.subject }).toEqual(player);
    expect({ rules, playerInput, rivalInput }).toEqual(before);
    expect(player.before).not.toBe(playerInput.relationship);
    expectDeepFrozen(player);
    expectDeepFrozen(rival);
  });
});

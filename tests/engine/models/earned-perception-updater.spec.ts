import { describe, expect, it } from 'vitest';
import {
  createEarnedPerceptionUpdater,
  type EarnedPerceptionRules,
  type SettledModelPerceptionEvidence,
} from '../../../src/engine/models/EarnedPerceptionUpdater';
import type {
  ModelPerceptionId,
  PerceptionVector,
} from '../../../src/engine/models/contracts';
import { deepFreeze, expectDeepFrozen } from '../training/fixtures';

const PERCEPTIONS = [
  'reliability',
  'steerability',
  'priceFairness',
] as const satisfies readonly ModelPerceptionId[];

const RULES = {
  bounds: {
    minimum: -1,
    maximum: 1,
    maximumAbsoluteChangePerUpdate: 0.08,
  },
  reliability: {
    targetServiceRate: 0.98,
    deltaPerSignal: {
      reliability: 1,
      steerability: 0.1,
      priceFairness: 0,
    },
  },
  usage: {
    referenceActiveUsers: 1_000,
    maximumSignal: 1,
    deltaPerSignal: {
      reliability: 0.04,
      steerability: 0.06,
      priceFairness: 0.02,
    },
  },
  value: {
    neutralValuePerPrice: 10,
    maximumAbsoluteSignal: 1,
    deltaPerSignal: {
      reliability: 0,
      steerability: 0.05,
      priceFairness: 0.4,
    },
  },
  incidents: {
    maximumSeverityPerIncident: 1,
    deltaPerSeverity: {
      reliability: -0.8,
      steerability: -0.2,
      priceFairness: -0.05,
    },
  },
} as const satisfies EarnedPerceptionRules;

const NEUTRAL_PERCEPTIONS = {
  reliability: 0,
  steerability: 0,
  priceFairness: 0,
} as const satisfies PerceptionVector;

function evidence(
  actorId = 'player',
): SettledModelPerceptionEvidence {
  return {
    subject: { actorId, modelId: 'model-1' },
    day: 120,
    reliability: { requestedTokens: 1_000, servedTokens: 995 },
    usage: { activeUsers: 500 },
    pricingValue: { pricePerMillionTokens: 4, realizedValue: 48 },
    incidents: [
      { incidentId: 'outage-b', severity: 0.02 },
      { incidentId: 'safety-a', severity: 0.01 },
    ],
  };
}

describe('v0.5 EarnedPerceptionUpdater contract', () => {
  it('uses public settled evidence in one canonical explained order', () => {
    const updater = createEarnedPerceptionUpdater(RULES);
    const input = evidence();

    const first = updater.update(NEUTRAL_PERCEPTIONS, input);
    const replay = updater.update(
      structuredClone(NEUTRAL_PERCEPTIONS),
      structuredClone(input),
    );

    expect(replay).toEqual(first);
    expect(first.subject).toEqual(input.subject);
    expect(first.day).toBe(input.day);
    expect(first.contributions.map((entry) => entry.sourceKind)).toEqual([
      'reliability',
      'usage',
      'value',
      'incidents',
    ]);
    expect(first.contributions.map((entry) => entry.sourceId)).toEqual([
      'service-rate',
      'active-users',
      'realized-value-per-price',
      'outage-b+safety-a',
    ]);

    for (const contribution of first.contributions) {
      expect(contribution.message.trim()).not.toBe('');
      expect(Number.isFinite(contribution.signal)).toBe(true);
      for (const perception of PERCEPTIONS) {
        expect(Number.isFinite(contribution.requestedDelta[perception])).toBe(
          true,
        );
        expect(Number.isFinite(contribution.appliedDelta[perception])).toBe(
          true,
        );
      }
    }
    for (const perception of PERCEPTIONS) {
      const reconciled = first.contributions.reduce(
        (value, contribution) =>
          value + contribution.appliedDelta[perception],
        first.before[perception],
      );
      expect(first.after[perception]).toBeCloseTo(reconciled, 12);
    }
  });

  it('applies configured daily and lifetime bounds without hidden deltas', () => {
    const updater = createEarnedPerceptionUpdater(RULES);
    const strongEvidence: SettledModelPerceptionEvidence = {
      ...evidence(),
      reliability: { requestedTokens: 1_000, servedTokens: 0 },
      usage: { activeUsers: 1_000_000 },
      pricingValue: {
        pricePerMillionTokens: 0.01,
        realizedValue: 10_000,
      },
      incidents: [{ incidentId: 'severe', severity: 10 }],
    };
    let current: PerceptionVector = {
      reliability: 0,
      steerability: 0,
      priceFairness: 0,
    };

    for (let update = 0; update < 40; update += 1) {
      const result = updater.update(current, {
        ...strongEvidence,
        day: strongEvidence.day + update,
      });
      for (const perception of PERCEPTIONS) {
        expect(result.after[perception]).toBeGreaterThanOrEqual(
          RULES.bounds.minimum,
        );
        expect(result.after[perception]).toBeLessThanOrEqual(
          RULES.bounds.maximum,
        );
        expect(
          Math.abs(result.after[perception] - current[perception]),
        ).toBeLessThanOrEqual(
          RULES.bounds.maximumAbsoluteChangePerUpdate + 1e-12,
        );
        const explainedDelta = result.contributions.reduce(
          (sum, contribution) =>
            sum + contribution.appliedDelta[perception],
          0,
        );
        expect(result.after[perception] - current[perception]).toBeCloseTo(
          explainedDelta,
          12,
        );
      }
      current = result.after;
    }
  });

  it('is substitutable for player and rival evidence', () => {
    const updater = createEarnedPerceptionUpdater(RULES);
    const player = updater.update(NEUTRAL_PERCEPTIONS, evidence('player'));
    const rival = updater.update(
      NEUTRAL_PERCEPTIONS,
      evidence('rival-cheapmind'),
    );

    expect(player.subject.actorId).toBe('player');
    expect(rival.subject.actorId).toBe('rival-cheapmind');
    expect(rival.after).toEqual(player.after);
    expect(rival.contributions).toEqual(player.contributions);
  });

  it('does not mutate inputs and canonicalizes incident order', () => {
    const rules = deepFreeze(structuredClone(RULES));
    const current = deepFreeze(structuredClone(NEUTRAL_PERCEPTIONS));
    const input = deepFreeze(evidence());
    const before = structuredClone({ rules, current, input });
    const updater = createEarnedPerceptionUpdater(rules);

    const result = updater.update(current, input);
    const reversed = updater.update(current, {
      ...structuredClone(input),
      incidents: [...input.incidents].reverse(),
    });

    expect({ rules, current, input }).toEqual(before);
    expect(reversed).toEqual(result);
    expect(result.subject).not.toBe(input.subject);
    expectDeepFrozen(result);
  });
});

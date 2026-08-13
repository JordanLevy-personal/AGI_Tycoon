import { describe, expect, it } from 'vitest';
import {
  createRetentionModel,
  type RetentionInput,
  type RetentionRules,
} from '../../../src/engine/users/RetentionModel';
import { deepFreeze, expectDeepFrozen } from '../training/fixtures';

const RULES = {
  activity: {
    weeklyWindowDays: 7,
    monthlyWindowDays: 30,
    maximumBuckets: 30,
    baseDailyRate: 0.1,
    reliabilityWeight: 0.08,
    satisfactionWeight: 0.05,
    offerValueWeight: 0.04,
    trustWeight: 0.03,
    incidentSeverityWeight: 0.12,
  },
  churn: {
    baseDailyRate: 0.004,
    reliabilityWeight: 0.04,
    satisfactionWeight: 0.03,
    offerValueWeight: 0.02,
    trustWeight: 0.02,
    incidentSeverityWeight: 0.06,
    maximumDailyRate: 0.2,
  },
} as const satisfies RetentionRules;

function priorBuckets() {
  return Array.from({ length: 30 }, (_, index) => ({
    day: index + 1,
    activeUsers: 10,
  }));
}

function input(actorId = 'player'): RetentionInput {
  return {
    subject: {
      actorId,
      modelId: 'model-1',
      cohortId: 'developers-1',
    },
    day: 31,
    users: 1_000,
    priorActivity: priorBuckets(),
    evidence: {
      reliability: { requestedTokens: 10_000, servedTokens: 9_900 },
      satisfaction: 0.7,
      offerValue: 1.1,
      trust: 0.8,
      incidents: [],
    },
  };
}

describe('v0.6 RetentionModel contract', () => {
  it('expires the daily activity schedule at 30 days and reconciles DAU, WAU, and MAU', () => {
    const outcome = createRetentionModel(RULES).settle(input());

    expect(outcome.activity.buckets).toHaveLength(30);
    expect(outcome.activity.buckets.map((bucket) => bucket.day)).toEqual(
      Array.from({ length: 30 }, (_, index) => index + 2),
    );
    expect(outcome.activity.buckets.at(-1)).toEqual({
      day: 31,
      activeUsers: outcome.activity.activeToday,
    });
    expect(outcome.activity.activeToday).toBeGreaterThanOrEqual(0);
    expect(outcome.activity.activeToday).toBeLessThanOrEqual(
      outcome.usersAfter,
    );
    expect(outcome.activity.active7d).toBeGreaterThanOrEqual(
      outcome.activity.activeToday,
    );
    expect(outcome.activity.active30d).toBeGreaterThanOrEqual(
      outcome.activity.active7d,
    );
    expect(outcome.activity.active30d).toBeLessThanOrEqual(
      outcome.usersAfter,
    );
    expect(outcome.usersBefore - outcome.churnedUsers).toBe(
      outcome.usersAfter,
    );
  });

  it('uses only settled public evidence: reliable service and value retain more users than harm', () => {
    const model = createRetentionModel(RULES);
    const healthy = model.settle(input());
    const harmed = model.settle({
      ...input(),
      evidence: {
        reliability: { requestedTokens: 10_000, servedTokens: 2_000 },
        satisfaction: 0.2,
        offerValue: 0.4,
        trust: 0.15,
        incidents: [
          { incidentId: 'outage-z', severity: 0.8 },
          { incidentId: 'data-policy-a', severity: 0.5 },
        ],
      },
    });

    expect(healthy.churnedUsers).toBeLessThan(harmed.churnedUsers);
    expect(healthy.usersAfter).toBeGreaterThan(harmed.usersAfter);
    expect(healthy.activity.activeToday).toBeGreaterThan(
      harmed.activity.activeToday,
    );
    expect(harmed.reasons.map((reason) => reason.sourceKind)).toEqual([
      'reliability',
      'satisfaction',
      'offer-value',
      'trust',
      'incidents',
    ]);
    expect(harmed.reasons.every((reason) => reason.message.trim() !== '')).toBe(
      true,
    );
  });

  it('replays deterministically, canonicalizes buckets and incidents, and deeply freezes detached output', () => {
    const rules = deepFreeze(structuredClone(RULES));
    const original = input();
    const shuffled = deepFreeze({
      ...structuredClone(original),
      priorActivity: [...original.priorActivity].reverse(),
      evidence: {
        ...structuredClone(original.evidence),
        incidents: [
          { incidentId: 'z-outage', severity: 0.2 },
          { incidentId: 'a-policy', severity: 0.1 },
        ],
      },
    });
    const canonical = deepFreeze({
      ...structuredClone(original),
      evidence: {
        ...structuredClone(original.evidence),
        incidents: [...shuffled.evidence.incidents].reverse(),
      },
    });
    const before = structuredClone({ rules, shuffled, canonical });
    const model = createRetentionModel(rules);

    const first = model.settle(shuffled);
    const replay = model.settle(canonical);

    expect(replay).toEqual(first);
    expect({ rules, shuffled, canonical }).toEqual(before);
    expect(first.activity.buckets).not.toBe(shuffled.priorActivity);
    expect(first.subject).not.toBe(shuffled.subject);
    expectDeepFrozen(first);
  });

  it('gives player and rival subjects identical retention results for identical evidence', () => {
    const model = createRetentionModel(RULES);
    const player = model.settle(input('player'));
    const rival = model.settle(input('rival-frontier'));

    expect(player.subject.actorId).toBe('player');
    expect(rival.subject.actorId).toBe('rival-frontier');
    expect({ ...rival, subject: player.subject }).toEqual(player);
  });
});

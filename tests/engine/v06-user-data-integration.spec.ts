import { describe, expect, it } from 'vitest';
import { modelSegmentProductQuality } from '../../src/engine/_demand';
import {
  LEGACY_V05_RULESET_ID,
  LEGACY_V06_RULESET_ID,
  resolveRuleset,
} from '../../src/engine/core/rules';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { Company, ModelEntity, Segment } from '../../src/engine/types';
import { initializeUserEconomy } from '../../src/engine/users/UserEconomySystem';

interface CohortDayRow {
  cohortId: string;
  segmentId: Segment;
  actorId: string;
  modelId: string;
  subscriptionPlanId: string;
  usersBefore: number;
  acquiredUsers: number;
  switchedInUsers: number;
  switchedOutUsers: number;
  churnedUsers: number;
  usersAfter: number;
  activeToday: number;
  active7d: number;
  active30d: number;
  requestedTokens: number;
  servedTokens: number;
}

interface UserEconomyDay {
  cohorts: CohortDayRow[];
  flows: Array<{
    switchedInUsers: number;
    switchedOutUsers: number;
  }>;
  actorSummaries: Array<{
    actorId: string;
    users: number;
    activeToday: number;
    active7d: number;
    active30d: number;
    requestedTokens: number;
    servedTokens: number;
  }>;
  offerScores: Array<{
    offerId: string;
    segmentId: Segment;
    score: number;
  }>;
}

function userEconomy(result: ReturnType<typeof runDay>): UserEconomyDay {
  return (result as unknown as { userEconomy: UserEconomyDay }).userEconomy;
}

const SEGMENTS = [
  'developers',
  'enterprise',
  'massMarket',
] as const satisfies readonly Segment[];

function openingActor(
  actorId: string,
  company: Company,
  models: readonly ModelEntity[],
) {
  return {
    actorId,
    awareness: company.hype,
    trust: company.trust,
    models: models
      .filter(
        (model) =>
          model.status === 'serving' || model.status === 'openWeights',
      )
      .map((model) => ({
        modelId: model.id,
        releasedDay: model.releasedDay,
        pricePerMillionTokens: model.price,
        qualityBySegment: Object.fromEntries(
          SEGMENTS.map((segment) => [
            segment,
            modelSegmentProductQuality(model, segment),
          ]),
        ) as Record<Segment, number>,
      })),
  };
}

describe('v0.6 live user economy integration', () => {
  it('initializes a finite global cohort ledger for the player and every rival', () => {
    const state = createInitialState(60_601, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const market = (state as unknown as {
      userMarket: {
        cohorts: Array<{ labId: string; subscriptionPlanId: string }>;
        maximumCohorts: number;
        nextCohortSequence: number;
      };
      dataEconomy: { actors: Array<{ actorId: string }> };
    }).userMarket;
    const data = (state as unknown as {
      dataEconomy: { actors: Array<{ actorId: string }> };
    }).dataEconomy;

    expect(state.rulesetId).toBe('v0.6.0');
    expect(market.cohorts.length).toBeGreaterThan(0);
    expect(market.cohorts.length).toBeLessThanOrEqual(market.maximumCohorts);
    expect(market.nextCohortSequence).toBeGreaterThan(market.cohorts.length);
    expect(
      new Set(market.cohorts.map((cohort) => cohort.labId)),
    ).toEqual(new Set(['player', ...state.rivals.map((rival) => rival.id)]));
    expect(
      market.cohorts.every((cohort) => cohort.subscriptionPlanId.length > 0),
    ).toBe(true);
    expect(new Set(data.actors.map((actor) => actor.actorId))).toEqual(
      new Set(['player', ...state.rivals.map((rival) => rival.id)]),
    );
  });

  it('uses one public product-quality law for initial player and rival allocation', () => {
    const state = createInitialState(60_605, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const rules = resolveRuleset(state);
    const expected = initializeUserEconomy({
      seed: state.seed,
      day: 1,
      rules: rules.users,
      commercialLimits: {
        maximumSubscriptionPlans:
          rules.dataEconomy.limits.maximumSubscriptionPlans,
      },
      actors: [
        openingActor('player', state.company, state.models),
        ...state.rivals.map((rival) =>
          openingActor(rival.id, rival.company, rival.models),
        ),
      ],
    });

    expect(state.userMarket).toEqual(expected.userMarket);
    expect(state.dataEconomy).toEqual(expected.dataEconomy);
  });

  it('allocates users once and reconciles cohort demand directly to serving', () => {
    const result = runDay(
      createInitialState(60_602, {
        rulesetId: LEGACY_V06_RULESET_ID,
      }),
      [],
    );
    const day = userEconomy(result);

    expect(day.cohorts.length).toBeGreaterThan(0);
    for (const row of day.cohorts) {
      expect(
        row.usersBefore +
          row.acquiredUsers +
          row.switchedInUsers -
          row.switchedOutUsers -
          row.churnedUsers,
      ).toBe(row.usersAfter);
      expect(row.activeToday).toBeLessThanOrEqual(row.active7d);
      expect(row.active7d).toBeLessThanOrEqual(row.active30d);
      expect(row.active30d).toBeLessThanOrEqual(row.usersAfter);
      expect(row.servedTokens).toBeLessThanOrEqual(
        row.requestedTokens + 1e-9,
      );
    }

    expect(
      day.flows.reduce((sum, flow) => sum + flow.switchedInUsers, 0),
    ).toBe(
      day.flows.reduce((sum, flow) => sum + flow.switchedOutUsers, 0),
    );

    const requested = day.cohorts.reduce(
      (sum, row) => sum + row.requestedTokens,
      0,
    );
    const served = day.cohorts.reduce(
      (sum, row) => sum + row.servedTokens,
      0,
    );
    expect(requested).toBeCloseTo(result.dayStats.actorStats.reduce(
      (sum, actor) => sum + actor.demandTokens,
      0,
    ), 6);
    expect(served).toBeCloseTo(result.dayStats.actorStats.reduce(
      (sum, actor) => sum + actor.servedTokens,
      0,
    ), 6);

    for (const actor of day.actorSummaries) {
      const cohorts = day.cohorts.filter((row) => row.actorId === actor.actorId);
      expect(actor.users).toBe(
        cohorts.reduce((sum, row) => sum + row.usersAfter, 0),
      );
      expect(actor.requestedTokens).toBeCloseTo(
        cohorts.reduce((sum, row) => sum + row.requestedTokens, 0),
        6,
      );
      expect(actor.servedTokens).toBeCloseTo(
        cohorts.reduce((sum, row) => sum + row.servedTokens, 0),
        6,
      );
    }

    for (const population of result.state.userMarket.segmentPopulations) {
      const allocated = result.state.userMarket.cohorts
        .filter((cohort) => cohort.segmentId === population.segmentId)
        .reduce((sum, cohort) => sum + cohort.users, 0);
      expect(
        allocated + population.unallocatedUsers,
        `${population.segmentId} users must remain in the finite population after churn`,
      ).toBe(population.totalUsers);
    }
  });

  it('keeps the v0.5 ruleset on the legacy model-demand path', () => {
    const state = createInitialState(60_603, {
      rulesetId: LEGACY_V05_RULESET_ID,
    });
    const result = runDay(state, []);

    expect(state.rulesetId).toBe('v0.5.0');
    expect((state as unknown as { userMarket: { cohorts: unknown[] } }).userMarket.cohorts).toEqual([]);
    expect((result as unknown as { userEconomy?: unknown }).userEconomy).toBeUndefined();
    expect(result.dayStats.demandTokens).toBeGreaterThan(0);
    expect(result.dayStats.actorStats.some((row) => row.demandTokens > 0)).toBe(
      true,
    );
  });

  it('keeps public model utility on its normalized scale when users compare offers', () => {
    const state = createInitialState(60_604, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    state.company.hype = 50;
    state.company.trust = 50;
    Object.assign(state.models[0].stats, {
      capability: 100,
      knowledge: 100,
      alignment: 100,
    });
    state.models[0].price = 10;
    const weakRival = state.rivals[0];
    weakRival.company.hype = 50;
    weakRival.company.trust = 50;
    Object.assign(weakRival.models[0].stats, {
      capability: 30,
      knowledge: 30,
      alignment: 30,
    });
    weakRival.models[0].price = 10;

    const day = userEconomy(runDay(state, []));
    const score = (actorId: string) =>
      day.offerScores.find(
        (row) =>
          row.offerId.startsWith(`${actorId}-`) &&
          row.segmentId === 'developers',
      )?.score ?? 0;

    expect(score('player') - score(weakRival.id)).toBeGreaterThan(0.2);
  });
});

import { describe, expect, it } from 'vitest';
import {
  LEGACY_V05_RULESET_ID,
  LEGACY_V06_RULESET_ID,
  resolveRuleset,
} from '../../src/engine/core/rules';
import {
  applyActions,
  applyRivalActions,
  runDay,
} from '../../src/engine/simulation';
import { createInitialState, currentDay } from '../../src/engine/state';
import type {
  ActorDataEconomyState,
  DayResult,
  GameState,
  ModelEntity,
  PlayerAction,
  Segment,
} from '../../src/engine/types';
import type { LoyaltyContribution } from '../../src/engine/users/LoyaltyModel';
import type { SubscriptionPlan } from '../../src/engine/users/SubscriptionPlanValidator';
import type { UserCohort } from '../../src/engine/users/contracts';
import {
  canonicalStateHash,
  createSaveEnvelope,
  migrateSave,
} from '../../src/persistence/saveEnvelope';

const SEGMENT: Segment = 'developers';
const USERS = 1_000;
const CREATED_AT = '2026-08-12T16:00:00.000Z';

interface SubjectFixture {
  readonly state: GameState;
  readonly actorId: string;
  readonly modelId: string;
  readonly cohortId: string;
  readonly oldPlan: SubscriptionPlan;
}

interface RepricedFixture extends SubjectFixture {
  readonly successorPlan: SubscriptionPlan;
}

function actorData(state: GameState, actorId: string): ActorDataEconomyState {
  const actor = state.dataEconomy.actors.find(
    (candidate) => candidate.actorId === actorId,
  );
  if (!actor) throw new Error(`Missing data-economy actor ${actorId}.`);
  return actor;
}

function actorModel(state: GameState, actorId: string): ModelEntity {
  if (actorId === 'player') {
    const model = state.models[0];
    if (!model) throw new Error('Missing player model.');
    return model;
  }
  const model = state.rivals.find((rival) => rival.id === actorId)?.models[0];
  if (!model) throw new Error(`Missing rival model for ${actorId}.`);
  return model;
}

function actorCompany(state: GameState, actorId: string) {
  if (actorId === 'player') return state.company;
  const company = state.rivals.find((rival) => rival.id === actorId)?.company;
  if (!company) throw new Error(`Missing rival company for ${actorId}.`);
  return company;
}

function disableAutonomousDecisions(state: GameState): void {
  for (const rival of state.rivals) {
    rival.decision.nextDecisionDay = Number.MAX_SAFE_INTEGER;
  }
}

function setOnlyServingActor(state: GameState, actorId?: string): void {
  for (const model of state.models) model.status = 'ready';
  for (const rival of state.rivals) {
    for (const model of rival.models) model.status = 'ready';
  }
  if (actorId) actorModel(state, actorId).status = 'serving';
}

function isolateSubject(
  actorId: string,
  options: {
    readonly seed?: number;
    readonly expiresDay?: number;
    readonly monthlyPrice?: number;
    readonly kind?: SubscriptionPlan['kind'];
  } = {},
): SubjectFixture {
  const state = createInitialState(options.seed ?? 606_801, {
    rulesetId: LEGACY_V06_RULESET_ID,
  });
  disableAutonomousDecisions(state);
  setOnlyServingActor(state, actorId);

  const model = actorModel(state, actorId);
  Object.assign(model.stats, {
    capability: 50,
    knowledge: 50,
    alignment: 50,
    efficiency: 50,
    safety: 50,
  });
  model.price = 10;
  const company = actorCompany(state, actorId);
  company.gpus = 100;
  company.rentedGpus = 0;
  company.rentals = {};
  company.hype = 50;
  company.trust = 50;
  company.sentiment = 50;
  company.momentum = 0;

  const seededCohort = state.userMarket.cohorts.find(
    (cohort) =>
      cohort.labId === actorId &&
      cohort.modelId === model.id &&
      cohort.segmentId === SEGMENT,
  );
  if (!seededCohort) throw new Error(`Missing ${actorId} ${SEGMENT} cohort.`);

  const cohort: UserCohort = {
    ...structuredClone(seededCohort),
    id: `${actorId}-expiry-cohort`,
    users: USERS,
    active7d: 700,
    active30d: 900,
    loyalty: 0.5,
    satisfaction: 0.5,
    awareness: 0.5,
    switchingFriction: 0.5,
    activityBuckets: [{ day: 0, users: 700 }],
  };
  const data = actorData(state, actorId);
  const seededPlan = data.subscriptionPlans.find(
    (plan) => plan.id === cohort.subscriptionPlanId,
  );
  if (!seededPlan) throw new Error(`Missing plan ${cohort.subscriptionPlanId}.`);
  const expiresDay = options.expiresDay ?? 1;
  const oldPlan: SubscriptionPlan = {
    ...seededPlan,
    kind: options.kind ?? seededPlan.kind,
    pricePerMonth: options.monthlyPrice ?? 100,
    includedTokens: 0,
    overagePrice: 1,
    startsDay: 1,
    durationDays: expiresDay,
    expiresDay,
  };
  data.subscriptionPlans = [oldPlan];
  data.subscriptionPriceChanges = [];

  for (const other of state.dataEconomy.actors) {
    if (other.actorId === actorId) continue;
    other.subscriptionPlans = [];
    other.subscriptionPriceChanges = [];
  }

  state.userMarket = {
    segmentPopulations: state.userMarket.segmentPopulations.map(
      (population) => ({
        ...structuredClone(population),
        totalUsers: population.segmentId === SEGMENT ? USERS : 0,
        unallocatedUsers: 0,
      }),
    ),
    cohorts: [cohort],
    nextCohortSequence: state.userMarket.nextCohortSequence,
    maximumCohorts: state.userMarket.maximumCohorts,
  };
  state.dayOfQuarter = 1;
  return { state, actorId, modelId: model.id, cohortId: cohort.id, oldPlan };
}

function reprice(
  fixture: SubjectFixture,
  pricePerMonth: number,
  durationDays = 30,
): RepricedFixture {
  const action: PlayerAction = {
    type: 'repriceSubscriptionOffer',
    subscriptionPlanId: fixture.oldPlan.id,
    pricePerMonth,
    includedTokens: fixture.oldPlan.includedTokens,
    overagePrice: fixture.oldPlan.overagePrice,
    durationDays,
  };
  const result =
    fixture.actorId === 'player'
      ? applyActions(fixture.state, [action])
      : applyRivalActions(fixture.state, fixture.actorId, [action]);
  expect(result.warnings).toEqual([]);
  expect(result.actorActions).toMatchObject([
    {
      actorId: fixture.actorId,
      action,
      outcome: 'accepted',
    },
  ]);
  const state = result.state;
  const data = actorData(state, fixture.actorId);
  const fact = data.subscriptionPriceChanges.find(
    (candidate) =>
      candidate.previousSubscriptionPlanId === fixture.oldPlan.id,
  );
  if (!fact) throw new Error('Missing canonical subscription price fact.');
  const successorPlan = data.subscriptionPlans.find(
    (plan) => plan.id === fact.currentSubscriptionPlanId,
  );
  if (!successorPlan) throw new Error('Missing repriced successor plan.');
  return { ...fixture, state, successorPlan };
}

function loaded(state: GameState): GameState {
  const serialized = JSON.stringify(
    createSaveEnvelope(state, { activeTab: 'users-data' }, CREATED_AT),
  );
  return migrateSave(JSON.parse(serialized)).state;
}

function persisted(state: GameState): GameState {
  return createSaveEnvelope(
    state,
    { activeTab: 'users-data' },
    CREATED_AT,
  ).state;
}

function priceContribution(
  result: DayResult,
  cohortId: string,
): LoyaltyContribution {
  const row = result.userEconomy?.cohorts.find(
    (candidate) => candidate.cohortId === cohortId,
  );
  const contribution = row?.loyaltyContributions.find(
    (candidate) => candidate.sourceKind === 'price-change',
  );
  if (!contribution) {
    throw new Error(`Missing effective-day price contribution for ${cohortId}.`);
  }
  return contribution;
}

function expectOnlyActiveAssignments(result: DayResult): void {
  const day = result.dayStats.day;
  const plans = new Map(
    result.state.dataEconomy.actors.flatMap((actor) =>
      actor.subscriptionPlans.map((plan) => [plan.id, plan] as const),
    ),
  );
  for (const cohort of result.state.userMarket.cohorts) {
    const plan = plans.get(cohort.subscriptionPlanId);
    expect(plan, `missing plan ${cohort.subscriptionPlanId}`).toBeDefined();
    expect(day).toBeGreaterThanOrEqual(plan?.startsDay ?? Number.MAX_VALUE);
    expect(day).toBeLessThanOrEqual(plan?.expiresDay ?? -1);
  }
}

function expectFinitePopulation(result: DayResult): void {
  for (const population of result.state.userMarket.segmentPopulations) {
    const assigned = result.state.userMarket.cohorts
      .filter((cohort) => cohort.segmentId === population.segmentId)
      .reduce((total, cohort) => total + cohort.users, 0);
    expect(assigned + population.unallocatedUsers).toBe(population.totalUsers);
  }
}

function boundaryResult(fixture: SubjectFixture): DayResult {
  const state = structuredClone(fixture.state);
  state.dayOfQuarter = fixture.oldPlan.expiresDay + 1;
  return runDay(state, []);
}

function makeOnlySuperiorAlternative(fixture: SubjectFixture): string {
  const alternativeId = fixture.actorId === 'player' ? 'frontiermax' : 'player';
  setOnlyServingActor(fixture.state, alternativeId);
  const company = actorCompany(fixture.state, alternativeId);
  company.hype = 100;
  company.trust = 100;
  Object.assign(actorModel(fixture.state, alternativeId).stats, {
    capability: 100,
    knowledge: 100,
    alignment: 100,
    efficiency: 100,
    safety: 100,
  });
  actorModel(fixture.state, alternativeId).price = 1;
  return alternativeId;
}

describe('v0.6 subscription expiry and repricing lifecycle', () => {
  it('keeps active enterprise cohorts on immutable accepted terms while retention churn still applies', () => {
    for (const actorId of ['player', 'frontiermax']) {
      const fixture = reprice(
        isolateSubject(actorId, {
          seed: 606_806,
          expiresDay: 30,
          monthlyPrice: 100,
          kind: 'enterprise-contract',
        }),
        100,
        30,
      );
      const alternativeId = makeOnlySuperiorAlternative(fixture);
      const before = structuredClone(fixture.state);

      const durable = persisted(fixture.state);
      const direct = runDay(durable, []);
      const resumed = runDay(loaded(durable), []);

      expect(fixture.state).toEqual(before);
      expect(canonicalStateHash(resumed.state)).toBe(
        canonicalStateHash(direct.state),
      );
      expect(resumed.userEconomy).toEqual(direct.userEconomy);
      const source = direct.userEconomy?.cohorts.find(
        (cohort) => cohort.cohortId === fixture.cohortId,
      );
      expect(source).toMatchObject({
        actorId,
        subscriptionPlanId: fixture.oldPlan.id,
        switchedOutUsers: 0,
      });
      expect(source?.churnedUsers ?? 0).toBeGreaterThan(0);
      expect(source?.usersAfter ?? USERS).toBeLessThan(source?.usersBefore ?? 0);
      expect(
        direct.state.userMarket.cohorts.some(
          (cohort) =>
            cohort.labId === actorId &&
            cohort.subscriptionPlanId === fixture.oldPlan.id &&
            cohort.users > 0,
        ),
      ).toBe(true);
      expect(
        direct.userEconomy?.flows
          .filter((flow) => flow.labId === alternativeId)
          .reduce((total, flow) => total + flow.switchedInUsers, 0) ?? 0,
      ).toBe(0);
    }
  });

  it('renews an expired cohort onto active successor terms without billing the expired offer', () => {
    const fixture = reprice(
      isolateSubject('player', { monthlyPrice: 1_000_000_000_000 }),
      0,
    );

    const result = boundaryResult(fixture);

    expectOnlyActiveAssignments(result);
    expectFinitePopulation(result);
    expect(
      result.state.userMarket.cohorts.some(
        (cohort) =>
          cohort.labId === fixture.actorId &&
          cohort.subscriptionPlanId === fixture.successorPlan.id &&
          cohort.users > 0,
      ),
    ).toBe(true);
    expect(
      result.state.userMarket.cohorts.some(
        (cohort) => cohort.subscriptionPlanId === fixture.oldPlan.id,
      ),
    ).toBe(false);
    const actor = result.dayStats.actorStats.find(
      (candidate) => candidate.actorId === fixture.actorId,
    );
    expect(actor?.revenueToday ?? 0).toBeLessThan(
      fixture.oldPlan.pricePerMonth / 30,
    );
  });

  it('switches at an expiry boundary when another active offer wins', () => {
    const fixture = isolateSubject('player', {
      expiresDay: 30,
      kind: 'enterprise-contract',
    });
    setOnlyServingActor(fixture.state, 'frontiermax');
    actorCompany(fixture.state, 'frontiermax').hype = 100;
    actorCompany(fixture.state, 'frontiermax').trust = 100;
    Object.assign(actorModel(fixture.state, 'frontiermax').stats, {
      capability: 100,
      knowledge: 100,
      alignment: 100,
      efficiency: 100,
    });

    const result = boundaryResult(fixture);

    expectOnlyActiveAssignments(result);
    expectFinitePopulation(result);
    expect(
      result.state.userMarket.cohorts.some(
        (cohort) => cohort.labId === 'frontiermax' && cohort.users > 0,
      ),
    ).toBe(true);
    const source = result.userEconomy?.flows.find(
      (flow) => flow.cohortId === fixture.cohortId,
    );
    expect(source?.switchedOutUsers ?? 0).toBeGreaterThan(0);
    expect(
      result.state.userMarket.cohorts.some(
        (cohort) => cohort.subscriptionPlanId === fixture.oldPlan.id,
      ),
    ).toBe(false);
  });

  it('returns an expired cohort to the finite unallocated population when no offer remains', () => {
    const fixture = isolateSubject('player');
    setOnlyServingActor(fixture.state);

    const first = boundaryResult(fixture);
    const replay = boundaryResult(fixture);

    expect(first.userEconomy).toEqual(replay.userEconomy);
    expect(first.state.userMarket).toEqual(replay.state.userMarket);
    expectOnlyActiveAssignments(first);
    expectFinitePopulation(first);
    expect(first.state.userMarket.cohorts).toEqual([]);
    const population = first.state.userMarket.segmentPopulations.find(
      (candidate) => candidate.segmentId === SEGMENT,
    );
    expect(population?.unallocatedUsers).toBe(population?.totalUsers);
    const source = first.userEconomy?.flows.find(
      (flow) => flow.cohortId === fixture.cohortId,
    );
    expect(source).toMatchObject({
      usersBefore: USERS,
      switchedOutUsers: 0,
      churnedUsers: USERS,
      usersAfter: 0,
    });
  });

  it('churns deterministically when cohort sequence exhaustion prevents a safe successor ID', () => {
    const fixture = isolateSubject('player', { seed: 606_805 });
    setOnlyServingActor(fixture.state, 'frontiermax');
    fixture.state.userMarket.nextCohortSequence = Number.MAX_SAFE_INTEGER;
    const boundary = structuredClone(fixture.state);
    boundary.dayOfQuarter = fixture.oldPlan.expiresDay + 1;

    const durable = persisted(boundary);
    const direct = runDay(durable, []);
    const resumed = runDay(loaded(durable), []);

    expect(resumed.userEconomy).toEqual(direct.userEconomy);
    expect(canonicalStateHash(resumed.state)).toBe(
      canonicalStateHash(direct.state),
    );
    expectOnlyActiveAssignments(direct);
    expectFinitePopulation(direct);
    expect(direct.state.userMarket.nextCohortSequence).toBe(
      Number.MAX_SAFE_INTEGER,
    );
    expect(Number.isSafeInteger(
      direct.state.userMarket.nextCohortSequence,
    )).toBe(true);
    expect(new Set(
      direct.state.userMarket.cohorts.map((cohort) => cohort.id),
    ).size).toBe(direct.state.userMarket.cohorts.length);
    expect(direct.state.userMarket.cohorts).toEqual([]);
    const population = direct.state.userMarket.segmentPopulations.find(
      (candidate) => candidate.segmentId === SEGMENT,
    );
    expect(population?.unallocatedUsers).toBe(population?.totalUsers);
    expect(
      direct.userEconomy?.flows.find(
        (flow) => flow.cohortId === fixture.cohortId,
      ),
    ).toMatchObject({
      usersBefore: USERS,
      switchedOutUsers: 0,
      churnedUsers: USERS,
      usersAfter: 0,
    });

    const roundTrip = loaded(direct.state);
    expect(canonicalStateHash(roundTrip)).toBe(
      canonicalStateHash(direct.state),
    );
  });

  it('is stable across save/reload and resolves the same boundary for player and rival actors', () => {
    const player = reprice(isolateSubject('player', { seed: 606_802 }), 100);
    const rival = reprice(
      isolateSubject('frontiermax', { seed: 606_802 }),
      100,
    );
    const playerBoundary = structuredClone(player.state);
    playerBoundary.dayOfQuarter = player.oldPlan.expiresDay + 1;

    const durable = persisted(playerBoundary);
    const uninterrupted = runDay(durable, []);
    const resumed = runDay(loaded(durable), []);
    const rivalResult = boundaryResult(rival);

    expect(canonicalStateHash(resumed.state)).toBe(
      canonicalStateHash(uninterrupted.state),
    );
    expect(resumed.userEconomy).toEqual(uninterrupted.userEconomy);
    expectOnlyActiveAssignments(uninterrupted);
    expectOnlyActiveAssignments(rivalResult);

    const resolution = (result: DayResult, fixture: RepricedFixture) => {
      const source = result.userEconomy?.flows.find(
        (flow) => flow.cohortId === fixture.cohortId,
      );
      const successorUsers = result.state.userMarket.cohorts
        .filter(
          (cohort) =>
            cohort.labId === fixture.actorId &&
            cohort.subscriptionPlanId === fixture.successorPlan.id,
        )
        .reduce((total, cohort) => total + cohort.users, 0);
      return {
        usersBefore: source?.usersBefore,
        switchedOutUsers: source?.switchedOutUsers,
        churnedUsers: source?.churnedUsers,
        usersAfter: source?.usersAfter,
        successorUsers,
      };
    };
    expect(resolution(rivalResult, rival)).toEqual(
      resolution(uninterrupted, player),
    );
  });

  it('keeps accepted cohort terms immutable and distinguishes a 5% change from a 50% effective-day loyalty hit', () => {
    const scenario = (actorId: string, increase: number) => {
      const source = isolateSubject(actorId, {
        seed: 606_803,
        expiresDay: 30,
        monthlyPrice: 100,
      });
      const cohortBefore = structuredClone(source.state.userMarket.cohorts[0]);
      const repriced = reprice(source, 100 * (1 + increase), 30);
      const oldAfter = actorData(repriced.state, actorId).subscriptionPlans.find(
        (plan) => plan.id === source.oldPlan.id,
      );
      expect(oldAfter).toEqual(source.oldPlan);
      expect(
        repriced.state.userMarket.cohorts.find(
          (cohort) => cohort.id === source.cohortId,
        ),
      ).toEqual(cohortBefore);
      expect(repriced.successorPlan).not.toBe(oldAfter);

      const durable = persisted(repriced.state);
      const direct = runDay(durable, []);
      const resumed = runDay(loaded(durable), []);
      expect(canonicalStateHash(resumed.state)).toBe(
        canonicalStateHash(direct.state),
      );
      const directContribution = priceContribution(direct, source.cohortId);
      expect(priceContribution(resumed, source.cohortId)).toEqual(
        directContribution,
      );
      expect(direct.userEconomy?.day).toBe(currentDay(repriced.state));
      expect(
        actorData(repriced.state, actorId).subscriptionPriceChanges[0]
          ?.effectiveDay,
      ).toBe(direct.userEconomy?.day);
      return { direct, contribution: directContribution, source };
    };

    const small = scenario('player', 0.05);
    const large = scenario('player', 0.5);
    const rivalLarge = scenario('frontiermax', 0.5);
    const dailyCap = resolveRuleset(large.direct.state).users.loyalty.bounds
      .maximumAbsoluteChangePerDay;

    expect(small.contribution.signal).toBeCloseTo(0, 12);
    expect(small.contribution.appliedDelta.loyalty).toBeCloseTo(0, 12);
    expect(large.contribution.signal).toBeCloseTo(0.4, 12);
    expect(large.contribution.appliedDelta.loyalty).toBeLessThan(
      small.contribution.appliedDelta.loyalty,
    );
    expect(Math.abs(large.contribution.appliedDelta.loyalty)).toBeLessThanOrEqual(
      dailyCap + 1e-12,
    );
    expect(rivalLarge.contribution).toMatchObject({
      signal: large.contribution.signal,
      requestedDelta: large.contribution.requestedDelta,
      appliedDelta: large.contribution.appliedDelta,
    });

    const following = runDay(large.direct.state, []);
    expect(
      priceContribution(following, large.source.cohortId).signal,
    ).toBeCloseTo(0, 12);
  });

  it('keeps the v0.5 replay path exactly inert across save and reload', () => {
    const source = createInitialState(606_804, {
      rulesetId: LEGACY_V05_RULESET_ID,
    });
    const durable = persisted(source);
    const direct = runDay(durable, []);
    const resumed = runDay(loaded(durable), []);

    expect(direct.userEconomy).toBeUndefined();
    expect(direct.state.userMarket).toEqual({
      segmentPopulations: [],
      cohorts: [],
      nextCohortSequence: 1,
      maximumCohorts: 256,
    });
    expect(direct.state.dataEconomy).toEqual({ actors: [] });
    expect(canonicalStateHash(resumed.state)).toBe(
      canonicalStateHash(direct.state),
    );
  });
});

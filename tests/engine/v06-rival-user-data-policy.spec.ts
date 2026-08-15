import { describe, expect, it } from 'vitest';
import {
  planRivalDecision,
  type RivalObservation,
} from '../../src/engine/ai/RivalPolicy';
import {
  LEGACY_V06_RULESET_ID,
  resolveRuleset,
} from '../../src/engine/core/rules';
import { applyRivalActions, runDay } from '../../src/engine/simulation';
import { createInitialState, currentDay } from '../../src/engine/state';
import { MINIMUM_ENTERPRISE_TERM_DAYS } from '../../src/engine/users/SubscriptionPlanValidator';
import type {
  ActorDataEconomyState,
  ActorActionOutcome,
  GameState,
  PlayerAction,
  Segment,
} from '../../src/engine/types';

const USER_DATA_ACTION_TYPES = new Set<PlayerAction['type']>([
  'publishSubscriptionOffer',
  'repriceSubscriptionOffer',
  'setDataPolicy',
  'startSyntheticDataProgram',
  'adjustSyntheticDataProgram',
  'stopSyntheticDataProgram',
  'setCorpusSelection',
]);

type UserDataAction = Extract<
  PlayerAction,
  {
    type:
      | 'publishSubscriptionOffer'
      | 'repriceSubscriptionOffer'
      | 'setDataPolicy'
      | 'startSyntheticDataProgram'
      | 'adjustSyntheticDataProgram'
      | 'stopSyntheticDataProgram'
      | 'setCorpusSelection';
  }
>;

/**
 * The bounded public and actor-owned evidence needed by a v0.6 rival policy.
 *
 * Absence is the legacy contract. The policy does not receive GameState, so it
 * cannot inspect another lab's private corpus or mutate the simulation.
 */
interface RivalUserDataObservation {
  readonly actorData: ActorDataEconomyState;
  readonly assignedUsersBySegment: Readonly<Record<Segment, number>>;
  readonly unallocatedUsersBySegment: Readonly<Record<Segment, number>>;
  readonly idleComputeGpus: number;
}

type V06RivalObservation = RivalObservation & {
  readonly userData: RivalUserDataObservation;
};

function actorData(
  state: GameState,
  actorId: string,
): ActorDataEconomyState {
  const actor = state.dataEconomy.actors.find(
    (candidate) => candidate.actorId === actorId,
  );
  if (!actor) throw new Error(`Missing data-economy actor ${actorId}`);
  return actor;
}

function segmentRecord(value = 0): Record<Segment, number> {
  return {
    developers: value,
    enterprise: value,
    massMarket: value,
  };
}

function userDataEvidence(
  state: GameState,
  actorId: string,
  idleComputeGpus: number,
): RivalUserDataObservation {
  const assignedUsersBySegment = segmentRecord();
  for (const cohort of state.userMarket.cohorts) {
    if (cohort.labId === actorId) {
      assignedUsersBySegment[cohort.segmentId] += cohort.users;
    }
  }
  const unallocatedUsersBySegment = segmentRecord();
  for (const population of state.userMarket.segmentPopulations) {
    unallocatedUsersBySegment[population.segmentId] =
      population.unallocatedUsers;
  }
  return {
    actorData: structuredClone(actorData(state, actorId)),
    assignedUsersBySegment,
    unallocatedUsersBySegment,
    idleComputeGpus,
  };
}

function observation(
  state: GameState,
  actorId: string,
  idleComputeGpus = 48,
): V06RivalObservation {
  const rival = state.rivals.find((candidate) => candidate.id === actorId);
  if (!rival) throw new Error(`Missing rival ${actorId}`);
  const rules = resolveRuleset(state);
  return {
    day: currentDay(state),
    quarter: state.quarter,
    playerBestCapability: Math.max(
      0,
      ...state.models.map((model) => model.stats.capability),
    ),
    benchmarkCeiling: state.market.benchmarkCeiling,
    rival,
    servingForecastGpus: 0,
    trainingRules: rules.training,
    modelLabRules: rules.modelLab,
    rivalRules: rules.rivals,
    userData: userDataEvidence(state, actorId, idleComputeGpus),
  };
}

function commercialPriceReviewObservation(
  rulesetId: 'v0.6.0' | 'v0.7.0',
): V06RivalObservation {
  const state = createInitialState(606_708, { rulesetId });
  state.dayOfQuarter = 2;
  const input = observation(state, 'frontiermax');
  const rules = resolveRuleset(state);
  const model = input.rival.models.find(
    (candidate) => candidate.status === 'serving',
  );
  if (!model) throw new Error('Missing FrontierMax serving model');
  input.rival.lastDayStats = {
    day: input.day - 1,
    actorId: input.rival.id,
    actorKind: 'rival',
    labName: input.rival.name,
    strategyId: input.rival.strategy,
    cash: input.rival.company.cash,
    demandTokens: 1,
    servedTokens: 1,
    segmentDemand: segmentRecord(),
    segmentServed: segmentRecord(),
    revenueToday: 1,
    costToday: 0,
    netToday: 1,
    models: [{ modelId: model.id, revenue: 1, cost: 0 }],
    degradation: 0,
    ownedGpus: input.rival.company.gpus,
    rentedGpus: input.rival.company.rentedGpus,
    reservedGpus: 0,
    freeGpus: input.rival.company.gpus,
    gpusServing: 0,
    trust: input.rival.company.trust,
    trustDelta: 0,
    sentiment: input.rival.company.sentiment,
    momentum: input.rival.company.momentum,
  };
  input.marketOffers = [
    {
      actorId: input.rival.id,
      capability: model.stats.capability,
      price: model.price,
    },
    {
      actorId: 'player',
      capability: model.stats.capability + 1,
      price: model.price / 2,
    },
  ];
  input.resourceRules = {
    research: rules.research,
    talent: rules.talent,
    finance: rules.finance,
  };
  input.commercialLimits = rules.dataEconomy.limits;
  return input;
}

function setEnterpriseTermRemaining(
  input: V06RivalObservation,
  remainingDays: number,
): void {
  const model = input.rival.models.find(
    (candidate) => candidate.status === 'serving',
  );
  if (!model) throw new Error('Missing FrontierMax serving model');
  const planIndex = input.userData.actorData.subscriptionPlans.findIndex(
    (plan) =>
      plan.modelId === model.id && plan.segmentId === 'enterprise',
  );
  if (planIndex < 0) throw new Error('Missing enterprise subscription slot');
  const previous = input.userData.actorData.subscriptionPlans[planIndex]!;
  const expiresDay = input.day + remainingDays - 1;
  input.userData.actorData.subscriptionPlans[planIndex] = {
    ...previous,
    kind: 'enterprise-contract',
    startsDay: 1,
    durationDays: expiresDay,
    expiresDay,
  };
}

function setPriceActions(actions: readonly PlayerAction[]): PlayerAction[] {
  return actions.filter((action) => action.type === 'setPrice');
}

function userDataActions(actions: readonly PlayerAction[]): UserDataAction[] {
  return actions.filter(
    (action): action is UserDataAction =>
      USER_DATA_ACTION_TYPES.has(action.type),
  );
}

function userDataOutcomes(
  outcomes: readonly ActorActionOutcome[],
): ActorActionOutcome[] {
  return outcomes.filter((outcome) =>
    USER_DATA_ACTION_TYPES.has(outcome.action.type),
  );
}

function planWithoutMutation(
  state: GameState,
  actorId: string,
  idleComputeGpus = 48,
): UserDataAction[] {
  const stateBefore = structuredClone(state);
  const policyInput = observation(state, actorId, idleComputeGpus);
  const inputBefore = structuredClone(policyInput);

  const actions = userDataActions(planRivalDecision(policyInput).actions);

  expect(state).toEqual(stateBefore);
  expect(policyInput).toEqual(inputBefore);
  return actions;
}

function applyAccepted(
  state: GameState,
  actorId: string,
  actions: UserDataAction[],
): ReturnType<typeof applyRivalActions> {
  const stateBefore = structuredClone(state);
  const playerDataBefore = structuredClone(actorData(state, 'player'));
  const result = applyRivalActions(state, actorId, actions);

  expect(state).toEqual(stateBefore);
  expect(result.warnings).toEqual([]);
  expect(result.actorActions).toHaveLength(actions.length);
  expect(result.actorActions.every((outcome) => outcome.outcome === 'accepted'))
    .toBe(true);
  expect(result.actorActions.every((outcome) => outcome.actorId === actorId))
    .toBe(true);
  expect(result.actorActions.every((outcome) => outcome.origin === 'rival'))
    .toBe(true);
  expect(actorData(result.state, 'player')).toEqual(playerDataBefore);
  return result;
}

describe('v0.6 rival user and data policy parity', () => {
  it('uses canonical opening offers and data policies only under v0.6', () => {
    let v06 = createInitialState(606_701, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    let legacy = createInitialState(606_701, { rulesetId: 'v0.5.0' });
    const v06Outcomes: ActorActionOutcome[] = [];
    const legacyOutcomes: ActorActionOutcome[] = [];

    // The v0.6 opening schedule gives every doctrine one decision without
    // pinning a new v0.6 policy to an exact day or repeated cadence.
    for (let elapsedDays = 0; elapsedDays < 12; elapsedDays += 1) {
      const v06DayResult = runDay(v06, []);
      const legacyDayResult = runDay(legacy, []);
      v06Outcomes.push(...userDataOutcomes(v06DayResult.actorActions));
      legacyOutcomes.push(...userDataOutcomes(legacyDayResult.actorActions));
      v06 = v06DayResult.state;
      legacy = legacyDayResult.state;
    }

    expect(legacyOutcomes).toEqual([]);
    expect(v06Outcomes.length).toBeGreaterThan(0);
    expect(v06Outcomes.every((outcome) => outcome.outcome === 'accepted'))
      .toBe(true);

    const enterprisePolicy = v06Outcomes.find(
      (outcome) =>
        outcome.actorId === 'enterpriseai' &&
        outcome.action.type === 'setDataPolicy',
    );
    const enterpriseOffer = v06Outcomes.find(
      (outcome) =>
        outcome.actorId === 'enterpriseai' &&
        outcome.action.type === 'publishSubscriptionOffer' &&
        outcome.action.segmentId === 'enterprise' &&
        outcome.action.kind === 'enterprise-contract',
    );

    expect(enterprisePolicy?.action).toEqual({
      type: 'setDataPolicy',
      retention: 'zero-retention',
    });
    expect(enterpriseOffer).toBeDefined();
    if (enterpriseOffer?.action.type !== 'publishSubscriptionOffer') return;
    expect(enterpriseOffer.action.modelId).toMatch(/^enterpriseai-model-/);
    expect(enterpriseOffer.action.durationDays).toBeGreaterThanOrEqual(30);
    expect(enterpriseOffer.action.pricePerMonth).toBeGreaterThanOrEqual(0);
    expect(enterpriseOffer.action.includedTokens).toBeGreaterThanOrEqual(0);
    expect(enterpriseOffer.action.overagePrice).toBeGreaterThanOrEqual(0);
    expect(enterpriseOffer.action.dataPolicyId).toBe(
      'enterpriseai-zero-retention',
    );
  });

  it('reprices a plainly uncompetitive mass-market offer through the shared executor', () => {
    const state = createInitialState(606_702, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const actorId = 'cheapmind';
    const actor = actorData(state, actorId);
    const existingIndex = actor.subscriptionPlans.findIndex(
      (plan) => plan.segmentId === 'massMarket',
    );
    expect(existingIndex).toBeGreaterThanOrEqual(0);
    const existing = actor.subscriptionPlans[existingIndex]!;
    const overpriced = {
      ...existing,
      kind: 'paid-api' as const,
      pricePerMonth: 900,
      includedTokens: 1_000_000,
      overagePrice: 400,
    };
    actor.subscriptionPlans[existingIndex] = overpriced;

    const actions = planWithoutMutation(state, actorId);
    const reprice = actions.find(
      (action): action is Extract<
        UserDataAction,
        { type: 'repriceSubscriptionOffer' }
      > =>
        action.type === 'repriceSubscriptionOffer' &&
        action.subscriptionPlanId === overpriced.id,
    );

    expect(reprice).toBeDefined();
    if (!reprice) return;
    expect(
      reprice.pricePerMonth < overpriced.pricePerMonth ||
        reprice.overagePrice < overpriced.overagePrice,
    ).toBe(true);
    expect(reprice.durationDays).toBeGreaterThan(0);

    const result = applyAccepted(state, actorId, [reprice]);
    const after = actorData(result.state, actorId);
    expect(after.subscriptionPlans).toContainEqual(overpriced);
    expect(after.subscriptionPriceChanges).toContainEqual(
      expect.objectContaining({
        previousSubscriptionPlanId: overpriced.id,
        currentPricePerMonth: reprice.pricePerMonth,
        currentOveragePrice: reprice.overagePrice,
      }),
    );
  });

  it('selects an owned corpus when useful sources are available but unselected', () => {
    const state = createInitialState(606_703, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const actorId = 'openforge';
    const actor = actorData(state, actorId);
    actor.corpus = {
      ...actor.corpus,
      slices: [
        {
          sourceId: 'open-public-corpus',
          provenance: 'public',
          domain: 'general',
          tokensB: 120,
          quality: 0.8,
          freshness: 0.7,
          consentQuality: 1,
        },
        {
          sourceId: 'consented-interactions',
          provenance: 'user',
          domain: 'interaction',
          tokensB: 20,
          quality: 0.9,
          freshness: 1,
          consentQuality: 0.95,
        },
      ],
    };
    actor.corpusSelection = { selectedSourceIds: [], curationStrength: 0 };

    const actions = planWithoutMutation(state, actorId);
    const selection = actions.find(
      (action): action is Extract<
        UserDataAction,
        { type: 'setCorpusSelection' }
      > => action.type === 'setCorpusSelection',
    );

    expect(selection).toBeDefined();
    if (!selection) return;
    const ownedIds = new Set(actor.corpus.slices.map((slice) => slice.sourceId));
    expect(selection.selectedSourceIds.length).toBeGreaterThan(0);
    expect(new Set(selection.selectedSourceIds).size).toBe(
      selection.selectedSourceIds.length,
    );
    expect(
      selection.selectedSourceIds.every((sourceId) => ownedIds.has(sourceId)),
    ).toBe(true);
    expect(selection.curationStrength).toBeGreaterThan(0);
    expect(selection.curationStrength).toBeLessThanOrEqual(1);

    const result = applyAccepted(state, actorId, [selection]);
    expect(actorData(result.state, actorId).corpusSelection).toEqual({
      selectedSourceIds: [...selection.selectedSourceIds].sort(),
      curationStrength: selection.curationStrength,
    });
  });

  it('starts a bounded synthetic program when cash, a generator, and idle compute are visible', () => {
    const state = createInitialState(606_704, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const actorId = 'frontiermax';
    const rival = state.rivals.find((candidate) => candidate.id === actorId)!;
    const idleComputeGpus = 40;

    const actions = planWithoutMutation(state, actorId, idleComputeGpus);
    const start = actions.find(
      (action): action is Extract<
        UserDataAction,
        { type: 'startSyntheticDataProgram' }
      > => action.type === 'startSyntheticDataProgram',
    );

    expect(start).toBeDefined();
    if (!start) return;
    expect(rival.models.map((model) => model.id)).toContain(
      start.generatorModelId,
    );
    expect(start.computePerDay).toBeGreaterThan(0);
    expect(start.computePerDay).toBeLessThanOrEqual(idleComputeGpus);
    expect(start.cashPerDay).toBeGreaterThanOrEqual(0);
    expect(start.cashPerDay).toBeLessThan(rival.company.cash);

    const beforePrograms = actorData(state, actorId).syntheticPrograms.length;
    const result = applyAccepted(state, actorId, [start]);
    expect(actorData(result.state, actorId).syntheticPrograms).toHaveLength(
      beforePrograms + 1,
    );
  });

  it('adjusts an undersized viable synthetic program instead of starting a duplicate', () => {
    const state = createInitialState(606_705, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const actorId = 'frontiermax';
    const rival = state.rivals.find((candidate) => candidate.id === actorId)!;
    const generatorModelId = rival.models[0]!.id;
    const actor = actorData(state, actorId);
    const program = {
      id: `${actorId}-synthetic-000001`,
      generatorModelId,
      computePerDay: 1,
      cashPerDay: 400,
      curationProgramId: 'basic-review',
    };
    actor.syntheticPrograms = [program];
    actor.nextSyntheticProgramSequence = 2;

    const actions = planWithoutMutation(state, actorId, 48);
    const adjust = actions.find(
      (action): action is Extract<
        UserDataAction,
        { type: 'adjustSyntheticDataProgram' }
      > =>
        action.type === 'adjustSyntheticDataProgram' &&
        action.programId === program.id,
    );

    expect(adjust).toBeDefined();
    if (!adjust) return;
    expect(adjust.generatorModelId).toBe(generatorModelId);
    expect(
      adjust.computePerDay !== program.computePerDay ||
        adjust.cashPerDay !== program.cashPerDay ||
        adjust.curationProgramId !== program.curationProgramId,
    ).toBe(true);
    expect(
      actions.some((action) => action.type === 'startSyntheticDataProgram'),
    ).toBe(false);

    const result = applyAccepted(state, actorId, [adjust]);
    expect(actorData(result.state, actorId).syntheticPrograms).toEqual([
      {
        id: program.id,
        generatorModelId: adjust.generatorModelId,
        computePerDay: adjust.computePerDay,
        cashPerDay: adjust.cashPerDay,
        curationProgramId: adjust.curationProgramId,
      },
    ]);
  });

  it('stops a synthetic program whose generator is no longer available', () => {
    const state = createInitialState(606_706, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const actorId = 'frontiermax';
    const actor = actorData(state, actorId);
    const programId = `${actorId}-synthetic-000001`;
    actor.syntheticPrograms = [
      {
        id: programId,
        generatorModelId: 'retired-generator',
        computePerDay: 12,
        cashPerDay: 4_800,
        curationProgramId: 'basic-review',
      },
    ];
    actor.nextSyntheticProgramSequence = 2;

    const actions = planWithoutMutation(state, actorId, 40);
    const stop = actions.find(
      (action): action is Extract<
        UserDataAction,
        { type: 'stopSyntheticDataProgram' }
      > =>
        action.type === 'stopSyntheticDataProgram' &&
        action.programId === programId,
    );

    expect(stop).toBeDefined();
    if (!stop) return;
    const result = applyAccepted(state, actorId, [stop]);
    expect(actorData(result.state, actorId).syntheticPrograms).toEqual([]);
  });

  it('keeps autonomous prices inside exact commercial plan and fact headroom', () => {
    const firstDay = runDay(
      createInitialState(606_707, {
        rulesetId: LEGACY_V06_RULESET_ID,
      }),
      [],
    );
    const state = firstDay.state;
    const actorId = 'frontiermax';
    const input = observation(state, actorId);
    const model = input.rival.models.find(
      (candidate) => candidate.status === 'serving',
    );
    if (!model) throw new Error(`Missing serving model for ${actorId}`);
    input.marketOffers = [
      {
        actorId,
        capability: model.stats.capability,
        price: model.price,
      },
      {
        actorId: 'player',
        capability: model.stats.capability + 1,
        price: model.price / 2,
      },
    ];
    input.userData.actorData.corpus = {
      ...input.userData.actorData.corpus,
      policy: {
        ...input.userData.actorData.corpus.policy,
        retention: 'standard-retention',
      },
    };
    const inputBefore = structuredClone(input);
    const baseline = planRivalDecision(input).actions;
    const baselinePrices = baseline.filter(
      (action) => action.type === 'setPrice',
    );
    const baselineOtherActions = baseline.filter(
      (action) => action.type !== 'setPrice',
    );
    const supersededPlanIds = new Set(
      input.userData.actorData.subscriptionPriceChanges.map(
        (fact) => fact.previousSubscriptionPlanId,
      ),
    );
    const priceFactFanout = input.userData.actorData.subscriptionPlans.filter(
      (plan) =>
        plan.modelId === model.id &&
        plan.kind !== 'free-tier' &&
        plan.startsDay <= input.day &&
        plan.expiresDay >= input.day &&
        !supersededPlanIds.has(plan.id),
    ).length;
    const currentPlanCount = input.userData.actorData.subscriptionPlans.length;
    const currentFactCount =
      input.userData.actorData.subscriptionPriceChanges.length;

    expect(baselinePrices).toHaveLength(1);
    expect(baselineOtherActions).toContainEqual({
      type: 'setDataPolicy',
      retention: 'opt-in-retention',
    });
    expect(priceFactFanout).toBe(3);

    for (const commercialLimits of [
      {
        maximumSubscriptionPlans: currentPlanCount + priceFactFanout,
        maximumSubscriptionPriceChanges:
          currentFactCount + priceFactFanout - 1,
      },
      {
        maximumSubscriptionPlans:
          currentPlanCount + priceFactFanout - 1,
        maximumSubscriptionPriceChanges: currentFactCount + priceFactFanout,
      },
    ]) {
      const constrained = planRivalDecision({
        ...input,
        commercialLimits,
      }).actions;

      expect(constrained.filter((action) => action.type === 'setPrice')).toEqual(
        [],
      );
      expect(
        constrained.filter((action) => action.type !== 'setPrice'),
      ).toEqual(baselineOtherActions);
    }

    const exact = planRivalDecision({
      ...input,
      commercialLimits: {
        maximumSubscriptionPlans: currentPlanCount + priceFactFanout,
        maximumSubscriptionPriceChanges: currentFactCount + priceFactFanout,
      },
    }).actions;
    const exactPrices = exact.filter((action) => action.type === 'setPrice');

    expect(exactPrices).toEqual(baselinePrices);
    expect(exact.filter((action) => action.type !== 'setPrice')).toEqual(
      baselineOtherActions,
    );
    expect(input).toEqual(inputBefore);

    const applied = applyRivalActions(state, actorId, exactPrices);
    expect(applied.actorActions).toEqual([
      expect.objectContaining({
        actorId,
        origin: 'rival',
        outcome: 'accepted',
        action: baselinePrices[0],
      }),
    ]);
    expect(applied.warnings).toEqual([]);
  });
});

describe('v0.7 autonomous enterprise-contract price guard', () => {
  it('drops a list-price change when any live contract has too little term left', () => {
    const input = commercialPriceReviewObservation('v0.7.0');
    setEnterpriseTermRemaining(
      input,
      MINIMUM_ENTERPRISE_TERM_DAYS - 1,
    );
    const superseded = new Set(
      input.userData.actorData.subscriptionPriceChanges.map(
        (fact) => fact.previousSubscriptionPlanId,
      ),
    );
    const active = input.userData.actorData.subscriptionPlans.filter(
      (plan) =>
        plan.modelId === input.rival.models[0]!.id &&
        plan.startsDay <= input.day &&
        plan.expiresDay >= input.day &&
        !superseded.has(plan.id),
    );

    expect(active).toHaveLength(3);
    expect(active.filter((plan) => plan.kind === 'enterprise-contract'))
      .toHaveLength(1);
    expect(
      active.find((plan) => plan.kind === 'enterprise-contract')!.expiresDay -
        input.day +
        1,
    ).toBe(MINIMUM_ENTERPRISE_TERM_DAYS - 1);
    expect(setPriceActions(planRivalDecision(input).actions)).toEqual([]);
  });

  it('retains the same price change at the exact minimum remaining term', () => {
    const input = commercialPriceReviewObservation('v0.7.0');
    setEnterpriseTermRemaining(input, MINIMUM_ENTERPRISE_TERM_DAYS);

    expect(setPriceActions(planRivalDecision(input).actions)).toHaveLength(1);
  });

  it('keeps the frozen v0.6 action array exact', () => {
    const baseline = commercialPriceReviewObservation('v0.6.0');
    const lateContract = commercialPriceReviewObservation('v0.6.0');
    setEnterpriseTermRemaining(
      lateContract,
      MINIMUM_ENTERPRISE_TERM_DAYS - 1,
    );
    const baselineActions = planRivalDecision(baseline).actions;
    const lateContractActions = planRivalDecision(lateContract).actions;

    expect(lateContractActions).toEqual(baselineActions);
    expect(setPriceActions(lateContractActions)).toHaveLength(1);
  });
});

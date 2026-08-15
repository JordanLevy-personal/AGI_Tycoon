import { describe, expect, it } from 'vitest';
import {
  LEGACY_V06_RULESET_ID,
  resolveRuleset,
} from '../../src/engine/core/rules';
import {
  applyActions,
  applyRivalActions,
} from '../../src/engine/simulation';
import { createInitialState, currentDay } from '../../src/engine/state';
import type {
  ActorDataEconomyState,
  GameState,
  PlayerAction,
  Segment,
} from '../../src/engine/types';
import {
  prepareUserEconomy,
  type PreparedUserEconomy,
  type UserMarketActorSnapshot,
} from '../../src/engine/users/UserEconomySystem';
import type { SubscriptionPlan } from '../../src/engine/users/SubscriptionPlanValidator';

const DUPLICATE_SLOT_WARNING =
  'publishSubscriptionOffer rejected: an active offer already occupies this actor, model, segment, and kind slot';
const REPEATED_REPRICE_WARNING =
  'repriceSubscriptionOffer rejected: the subscription plan is already superseded';

function actorData(
  state: GameState,
  actorId: string,
): ActorDataEconomyState {
  const actor = state.dataEconomy.actors.find(
    (candidate) => candidate.actorId === actorId,
  );
  if (!actor) throw new Error(`Missing data-economy actor ${actorId}.`);
  return actor;
}

function marketActors(state: GameState): UserMarketActorSnapshot[] {
  const snapshot = (
    actorId: string,
    awareness: number,
    trust: number,
    models: GameState['models'],
  ): UserMarketActorSnapshot => ({
    actorId,
    awareness,
    trust,
    models: models
      .filter(
        (model) =>
          model.status === 'serving' || model.status === 'openWeights',
      )
      .map((model) => ({
        modelId: model.id,
        releasedDay: model.releasedDay,
        pricePerMillionTokens: model.price,
        qualityBySegment: {
          developers: (model.stats.capability + model.stats.knowledge) / 2,
          enterprise: (model.stats.capability + model.stats.alignment) / 2,
          massMarket: (model.stats.capability + model.stats.efficiency) / 2,
        },
      })),
  });

  return [
    snapshot(
      'player',
      state.company.hype,
      state.company.trust,
      state.models,
    ),
    ...state.rivals.map((rival) =>
      snapshot(
        rival.id,
        rival.company.hype,
        rival.company.trust,
        rival.models,
      ),
    ),
  ];
}

function acquisition(
  prepared: PreparedUserEconomy,
  actorId: string,
  segmentId: Segment,
): number {
  return prepared.allocationFlows
    .filter(
      (flow) => flow.labId === actorId && flow.segmentId === segmentId,
    )
    .reduce((total, flow) => total + flow.acquiredUsers, 0);
}

function prepare(state: GameState): PreparedUserEconomy {
  const rules = resolveRuleset(state);
  return prepareUserEconomy({
    seed: state.seed,
    day: currentDay(state),
    market: state.userMarket,
    dataEconomy: state.dataEconomy,
    actors: marketActors(state),
    rules: rules.users,
    commercialLimits: {
      maximumSubscriptionPlans:
        rules.dataEconomy.limits.maximumSubscriptionPlans,
    },
  });
}

function activePlan(
  state: GameState,
  actorId: string,
  segmentId: Segment = 'developers',
): SubscriptionPlan {
  const day = currentDay(state);
  const plan = actorData(state, actorId).subscriptionPlans.find(
    (candidate) =>
      candidate.segmentId === segmentId &&
      candidate.kind === 'paid-api' &&
      candidate.startsDay <= day &&
      candidate.expiresDay >= day,
  );
  if (!plan) throw new Error(`Missing active ${actorId}/${segmentId} plan.`);
  return plan;
}

function runActorAction(
  state: GameState,
  actorId: string,
  action: PlayerAction,
) {
  return actorId === 'player'
    ? applyActions(state, [action])
    : applyRivalActions(state, actorId, [action]);
}

describe('v0.6 duplicate subscription-offer guard', () => {
  it('gives one and many economically identical offers the same actor acquisition for player and rival', () => {
    const source = createInitialState(606_901, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const rivalId = source.rivals[0]!.id;

    for (const actorId of ['player', rivalId]) {
      const baseline = structuredClone(source);
      const duplicated = structuredClone(source);
      const duplicatedActor = actorData(duplicated, actorId);
      const plan = activePlan(duplicated, actorId);
      duplicatedActor.subscriptionPlans.push(
        ...[1, 2, 3, 4].map((copy) => ({
          ...plan,
          id: `${plan.id}-duplicate-${copy}`,
        })),
      );
      const duplicatedSnapshot = structuredClone(duplicated);

      const oneOffer = prepare(baseline);
      const manyOffers = prepare(duplicated);

      expect(duplicated).toEqual(duplicatedSnapshot);
      expect(
        acquisition(manyOffers, actorId, 'developers'),
      ).toBe(acquisition(oneOffer, actorId, 'developers'));
      expect(
        manyOffers.offers.filter(
          (offer) =>
            offer.labId === actorId &&
            offer.modelId === plan.modelId &&
            offer.segmentId === plan.segmentId,
        ),
      ).toHaveLength(1);
      expect(
        manyOffers.offerScores.filter(
          (offer) =>
            offer.modelId === plan.modelId &&
            offer.segmentId === plan.segmentId,
        ),
      ).toHaveLength(1);
    }
  });

  it('does not multiply one lab acquisition when it publishes the same product through another model ID', () => {
    const source = createInitialState(606_904, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const baseline = prepare(source);
    const duplicated = structuredClone(source);
    const model = duplicated.models.find((candidate) => candidate.id === 'nova-1');
    if (!model) throw new Error('Missing Nova fixture model.');
    duplicated.models.push({
      ...structuredClone(model),
      id: 'nova-identical-second-product',
      name: 'Nova Identical',
    });
    const actor = actorData(duplicated, 'player');
    const plan = activePlan(duplicated, 'player');
    actor.subscriptionPlans.push({
      ...plan,
      id: 'player-identical-second-product',
      modelId: 'nova-identical-second-product',
    });
    const snapshot = structuredClone(duplicated);

    const manyModels = prepare(duplicated);

    expect(duplicated).toEqual(snapshot);
    expect(acquisition(manyModels, 'player', 'developers')).toBe(
      acquisition(baseline, 'player', 'developers'),
    );
    expect(
      manyModels.offers.filter(
        (offer) =>
          offer.labId === 'player' && offer.segmentId === 'developers',
      ),
    ).toHaveLength(2);
    expect(
      manyModels.allocationFlows.filter(
        (flow) =>
          flow.labId === 'player' &&
          flow.segmentId === 'developers' &&
          flow.acquiredUsers > 0,
      ),
    ).toHaveLength(1);
  });

  it('rejects a second active actor-model-segment-kind publication with immutable player/rival parity', () => {
    const source = createInitialState(606_902, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const snapshot = structuredClone(source);
    const rivalId = source.rivals[0]!.id;
    const results = ['player', rivalId].map((actorId) => {
      const plan = activePlan(source, actorId);
      const action: PlayerAction = {
        type: 'publishSubscriptionOffer',
        modelId: plan.modelId,
        segmentId: plan.segmentId,
        kind: plan.kind,
        pricePerMonth: plan.pricePerMonth,
        includedTokens: plan.includedTokens,
        overagePrice: Math.max(1, plan.overagePrice),
        durationDays: 30,
        dataPolicyId: plan.dataPolicyId,
      };
      const before = structuredClone(actorData(source, actorId));
      const result = runActorAction(source, actorId, action);

      expect(actorData(result.state, actorId)).toEqual(before);
      expect(result.actorActions).toEqual([
        {
          actorId,
          origin: actorId === 'player' ? 'player' : 'rival',
          action,
          outcome: 'rejected',
          warnings: [DUPLICATE_SLOT_WARNING],
          reason: DUPLICATE_SLOT_WARNING,
        },
      ]);
      return result.warnings;
    });

    expect(source).toEqual(snapshot);
    expect(results).toEqual([
      [DUPLICATE_SLOT_WARNING],
      [DUPLICATE_SLOT_WARNING],
    ]);
  });

  it('rejects a second reprice of one immutable predecessor with player/rival parity', () => {
    const source = createInitialState(606_903, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const snapshot = structuredClone(source);
    const rivalId = source.rivals[0]!.id;
    const warnings = ['player', rivalId].map((actorId) => {
      const plan = activePlan(source, actorId);
      const firstAction: PlayerAction = {
        type: 'repriceSubscriptionOffer',
        subscriptionPlanId: plan.id,
        pricePerMonth: plan.pricePerMonth,
        includedTokens: plan.includedTokens,
        overagePrice: Math.max(1, plan.overagePrice + 1),
        durationDays: 30,
      };
      const first = runActorAction(source, actorId, firstAction);
      expect(first.warnings).toEqual([]);
      expect(first.actorActions[0]?.outcome).toBe('accepted');

      const firstStateSnapshot = structuredClone(first.state);
      const beforeSecond = structuredClone(actorData(first.state, actorId));
      const secondAction: PlayerAction = {
        ...firstAction,
        overagePrice: firstAction.overagePrice + 1,
      };
      const second = runActorAction(first.state, actorId, secondAction);

      expect(first.state).toEqual(firstStateSnapshot);
      expect(actorData(second.state, actorId)).toEqual(beforeSecond);
      expect(second.actorActions).toEqual([
        {
          actorId,
          origin: actorId === 'player' ? 'player' : 'rival',
          action: secondAction,
          outcome: 'rejected',
          warnings: [REPEATED_REPRICE_WARNING],
          reason: REPEATED_REPRICE_WARNING,
        },
      ]);
      return second.warnings;
    });

    expect(source).toEqual(snapshot);
    expect(warnings).toEqual([
      [REPEATED_REPRICE_WARNING],
      [REPEATED_REPRICE_WARNING],
    ]);
  });
});

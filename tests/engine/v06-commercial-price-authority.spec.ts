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
  GameState,
  ModelEntity,
} from '../../src/engine/types';
import {
  prepareUserEconomy,
  type UserMarketActorSnapshot,
} from '../../src/engine/users/UserEconomySystem';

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

function modelForActor(state: GameState, actorId: string): ModelEntity {
  const models =
    actorId === 'player'
      ? state.models
      : state.rivals.find((rival) => rival.id === actorId)?.models;
  const model = models?.find(
    (candidate) =>
      candidate.status === 'serving' || candidate.status === 'openWeights',
  );
  if (!model) throw new Error(`Missing serving model for ${actorId}.`);
  return model;
}

function snapshots(
  state: GameState,
  playerListPrice: number,
): UserMarketActorSnapshot[] {
  const snapshot = (
    actorId: string,
    awareness: number,
    trust: number,
    models: readonly ModelEntity[],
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
        pricePerMillionTokens:
          actorId === 'player' ? playerListPrice : model.price,
        qualityBySegment: {
          developers: 1.25,
          enterprise: 1.25,
          massMarket: 1.25,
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

function currentPlans(
  state: GameState,
  actorId: string,
  modelId: string,
) {
  const actor = actorData(state, actorId);
  const day = currentDay(state);
  const superseded = new Set(
    actor.subscriptionPriceChanges.map(
      (fact) => fact.previousSubscriptionPlanId,
    ),
  );
  return actor.subscriptionPlans.filter(
    (plan) =>
      plan.modelId === modelId &&
      plan.startsDay <= day &&
      plan.expiresDay >= day &&
      !superseded.has(plan.id),
  );
}

describe('v0.6 commercial price authority', () => {
  it('uses immutable subscription terms as the only user-market price input', () => {
    const source = createInitialState(606_951, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const sourceSnapshot = structuredClone(source);
    const rules = resolveRuleset(source);
    const prepare = (playerListPrice: number) =>
      prepareUserEconomy({
        seed: source.seed,
        day: currentDay(source),
        market: source.userMarket,
        dataEconomy: source.dataEconomy,
        actors: snapshots(source, playerListPrice),
        rules: rules.users,
        commercialLimits: {
          maximumSubscriptionPlans:
            rules.dataEconomy.limits.maximumSubscriptionPlans,
        },
      });

    const lowListPrice = prepare(2);
    const highListPrice = prepare(200);
    const playerDeveloperOffer = (prepared: typeof lowListPrice) =>
      prepared.offers.find(
        (offer) =>
          offer.labId === 'player' && offer.segmentId === 'developers',
      );

    expect(playerDeveloperOffer(lowListPrice)).toEqual(
      playerDeveloperOffer(highListPrice),
    );
    expect(lowListPrice.offerScores).toEqual(highListPrice.offerScores);
    expect(lowListPrice.allocationFlows).toEqual(
      highListPrice.allocationFlows,
    );
    expect(source).toEqual(sourceSnapshot);
  });

  it('publishes grandfathered successor terms when either actor changes a model list price', () => {
    const source = createInitialState(606_952, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const sourceSnapshot = structuredClone(source);
    const rivalId = source.rivals[0]!.id;

    for (const actorId of ['player', rivalId]) {
      const beforeModel = modelForActor(source, actorId);
      const beforePlans = currentPlans(source, actorId, beforeModel.id);
      const beforeCohorts = structuredClone(
        source.userMarket.cohorts.filter(
          (cohort) => cohort.labId === actorId,
        ),
      );
      const beforeActor = actorData(source, actorId);
      const beforeSequence = beforeActor.nextSubscriptionPlanSequence;
      const result =
        actorId === 'player'
          ? applyActions(source, [
              { type: 'setPrice', modelId: beforeModel.id, price: 19 },
            ])
          : applyRivalActions(source, actorId, [
              { type: 'setPrice', modelId: beforeModel.id, price: 19 },
            ]);
      const afterActor = actorData(result.state, actorId);
      const afterModel = modelForActor(result.state, actorId);

      expect(afterModel.price).toBe(19);
      expect(
        result.state.userMarket.cohorts.filter(
          (cohort) => cohort.labId === actorId,
        ),
      ).toEqual(beforeCohorts);
      expect(afterActor.nextSubscriptionPlanSequence).toBe(
        beforeSequence + beforePlans.length,
      );
      expect(afterActor.subscriptionPlans).toEqual(
        expect.arrayContaining(beforePlans),
      );

      for (const previous of beforePlans) {
        const fact = afterActor.subscriptionPriceChanges.find(
          (candidate) =>
            candidate.previousSubscriptionPlanId === previous.id,
        );
        const successor = afterActor.subscriptionPlans.find(
          (candidate) =>
            candidate.id === fact?.currentSubscriptionPlanId,
        );
        expect(fact?.effectiveDay).toBe(currentDay(source));
        expect(successor).toMatchObject({
          actorId,
          modelId: previous.modelId,
          segmentId: previous.segmentId,
          kind: previous.kind,
          pricePerMonth: previous.pricePerMonth,
          includedTokens: previous.includedTokens,
          overagePrice: 19,
          dataPolicyId: previous.dataPolicyId,
          startsDay: currentDay(source),
          expiresDay: previous.expiresDay,
        });
      }

      expect(result.actorActions).toEqual([
        expect.objectContaining({
          actorId,
          outcome: 'accepted',
          action: { type: 'setPrice', modelId: beforeModel.id, price: 19 },
        }),
      ]);
    }

    expect(source).toEqual(sourceSnapshot);
  });

  it('keeps the v0.5 setPrice path exact and leaves its inert data ledger alone', () => {
    const source = createInitialState(606_953, {
      rulesetId: LEGACY_V05_RULESET_ID,
    });
    const beforeDataEconomy = structuredClone(source.dataEconomy);
    const model = modelForActor(source, 'player');

    const result = applyActions(source, [
      { type: 'setPrice', modelId: model.id, price: 13 },
    ]);

    expect(modelForActor(result.state, 'player').price).toBe(13);
    expect(result.state.dataEconomy).toEqual(beforeDataEconomy);
    expect(result.warnings).toEqual([]);
  });

  it('uses a model list-price increase as effective-day loyalty evidence for grandfathered cohorts', () => {
    const source = createInitialState(606_954, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    for (const rival of source.rivals) {
      rival.decision.nextDecisionDay = Number.MAX_SAFE_INTEGER;
    }
    const model = modelForActor(source, 'player');
    const oldPlanIds = new Set(
      currentPlans(source, 'player', model.id).map((plan) => plan.id),
    );

    const result = runDay(source, [
      { type: 'setPrice', modelId: model.id, price: model.price * 2 },
    ]);
    const rows =
      result.userEconomy?.cohorts.filter(
        (cohort) =>
          cohort.actorId === 'player' &&
          cohort.modelId === model.id &&
          oldPlanIds.has(cohort.subscriptionPlanId),
      ) ?? [];
    const priceChanges = rows.flatMap((row) =>
      row.loyaltyContributions.filter(
        (contribution) => contribution.sourceKind === 'price-change',
      ),
    );

    expect(rows.length).toBeGreaterThan(0);
    expect(priceChanges.length).toBeGreaterThan(0);
    expect(priceChanges.some((change) => change.signal > 0)).toBe(true);
    expect(
      priceChanges.some((change) => change.appliedDelta.loyalty < 0),
    ).toBe(true);
  });
});

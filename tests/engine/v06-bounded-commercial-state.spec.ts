import { describe, expect, it } from 'vitest';
import {
  LEGACY_V06_RULESET_ID,
  resolveRuleset,
} from '../../src/engine/core/rules';
import { applyActions, applyRivalActions } from '../../src/engine/simulation';
import { createInitialState, currentDay } from '../../src/engine/state';
import type { ActorDataEconomyState, GameState, PlayerAction } from '../../src/engine/types';

const SAME_DAY_REPRICE_WARNING =
  'repriceSubscriptionOffer rejected: this commercial slot already changed today';
const SYNTHETIC_LIMIT_WARNING =
  'startSyntheticDataProgram rejected: the active synthetic-program limit is reached';
const COMMERCIAL_SEQUENCE_WARNING =
  'publishSubscriptionOffer rejected: the bounded commercial sequence is exhausted';
const REPRICE_SEQUENCE_WARNING =
  'repriceSubscriptionOffer rejected: the bounded commercial sequence is exhausted';
const SET_PRICE_SEQUENCE_WARNING =
  'setPrice rejected: the bounded commercial sequence is exhausted';
const SYNTHETIC_SEQUENCE_WARNING =
  'startSyntheticDataProgram rejected: the bounded synthetic-program sequence is exhausted';

function actorData(state: GameState, actorId: string): ActorDataEconomyState {
  const actor = state.dataEconomy.actors.find(
    (candidate) => candidate.actorId === actorId,
  );
  if (!actor) throw new Error(`Missing data-economy actor ${actorId}.`);
  return actor;
}

function runAction(state: GameState, actorId: string, action: PlayerAction) {
  return actorId === 'player'
    ? applyActions(state, [action])
    : applyRivalActions(state, actorId, [action]);
}

function currentPaidPlan(
  state: GameState,
  actorId: string,
  segmentId?: string,
) {
  const actor = actorData(state, actorId);
  const day = currentDay(state);
  const superseded = new Set(
    actor.subscriptionPriceChanges.map(
      (fact) => fact.previousSubscriptionPlanId,
    ),
  );
  const plan = actor.subscriptionPlans.find(
    (candidate) =>
      candidate.kind === 'paid-api' &&
      (segmentId === undefined || candidate.segmentId === segmentId) &&
      candidate.startsDay <= day &&
      candidate.expiresDay >= day &&
      !superseded.has(candidate.id),
  );
  if (!plan) throw new Error(`Missing active paid plan for ${actorId}.`);
  return plan;
}

describe('v0.6 bounded commercial and synthetic state', () => {
  it('rejects a second same-day slot reprice with player/rival parity', () => {
    const source = createInitialState(606_991, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const sourceSnapshot = structuredClone(source);
    const rivalId = source.rivals[0]!.id;

    for (const actorId of ['player', rivalId]) {
      const plan = currentPaidPlan(source, actorId);
      const firstAction: PlayerAction = {
        type: 'repriceSubscriptionOffer',
        subscriptionPlanId: plan.id,
        pricePerMonth: plan.pricePerMonth,
        includedTokens: plan.includedTokens,
        overagePrice: plan.overagePrice + 1,
        durationDays: 90,
      };
      const first = runAction(source, actorId, firstAction);
      expect(first.warnings).toEqual([]);
      const successor = currentPaidPlan(first.state, actorId, plan.segmentId);
      const beforeSecond = structuredClone(actorData(first.state, actorId));
      const secondAction: PlayerAction = {
        ...firstAction,
        subscriptionPlanId: successor.id,
        overagePrice: successor.overagePrice + 1,
      };

      const second = runAction(first.state, actorId, secondAction);

      expect(actorData(second.state, actorId)).toEqual(beforeSecond);
      expect(second.warnings).toEqual([SAME_DAY_REPRICE_WARNING]);
      expect(second.actorActions).toEqual([
        expect.objectContaining({
          actorId,
          action: secondAction,
          outcome: 'rejected',
          reason: SAME_DAY_REPRICE_WARNING,
        }),
      ]);
    }

    expect(source).toEqual(sourceSnapshot);
  });

  it('caps active synthetic programs under the resolved rules for both actors', () => {
    const source = createInitialState(606_992, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const rivalId = source.rivals[0]!.id;
    const limit = resolveRuleset(source).dataEconomy.limits
      .maximumActiveSyntheticPrograms;

    for (const actorId of ['player', rivalId]) {
      let state = structuredClone(source);
      const modelId =
        actorId === 'player'
          ? state.models[0]!.id
          : state.rivals.find((rival) => rival.id === actorId)!.models[0]!.id;
      for (let index = 0; index < limit; index += 1) {
        const result = runAction(state, actorId, {
          type: 'startSyntheticDataProgram',
          generatorModelId: modelId,
          computePerDay: index + 1,
          cashPerDay: 0,
          curationProgramId: `curation-${index}`,
        });
        expect(result.warnings).toEqual([]);
        state = result.state;
      }
      const beforeRejected = structuredClone(actorData(state, actorId));
      const rejected = runAction(state, actorId, {
        type: 'startSyntheticDataProgram',
        generatorModelId: modelId,
        computePerDay: 99,
        cashPerDay: 0,
      });

      expect(actorData(rejected.state, actorId)).toEqual(beforeRejected);
      expect(rejected.warnings).toEqual([SYNTHETIC_LIMIT_WARNING]);
      expect(actorData(rejected.state, actorId).syntheticPrograms).toHaveLength(
        limit,
      );
    }
  });

  it('rejects exhausted commercial sequences atomically for player and rival', () => {
    const source = createInitialState(606_993, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const rivalId = source.rivals[0]!.id;

    for (const actorId of ['player', rivalId]) {
      for (const operation of ['publish', 'reprice', 'setPrice'] as const) {
        const state = structuredClone(source);
        const actor = actorData(state, actorId);
        actor.nextSubscriptionPlanSequence = Number.MAX_SAFE_INTEGER;
        const before = structuredClone(actor);
        const modelId =
          actorId === 'player'
            ? state.models[0]!.id
            : state.rivals.find((rival) => rival.id === actorId)!.models[0]!.id;
        const plan = currentPaidPlan(state, actorId);
        const action: PlayerAction =
          operation === 'publish'
            ? {
                type: 'publishSubscriptionOffer',
                modelId,
                segmentId: plan.segmentId,
                kind: 'free-tier',
                pricePerMonth: 0,
                includedTokens: 1_000_000,
                overagePrice: 0,
                durationDays: 90,
                dataPolicyId: plan.dataPolicyId,
              }
            : operation === 'reprice'
              ? {
                  type: 'repriceSubscriptionOffer',
                  subscriptionPlanId: plan.id,
                  pricePerMonth: plan.pricePerMonth,
                  includedTokens: plan.includedTokens,
                  overagePrice: plan.overagePrice + 1,
                  durationDays: 90,
                }
              : { type: 'setPrice', modelId, price: 11 };
        const result = runAction(state, actorId, action);

        expect(actorData(result.state, actorId)).toEqual(before);
        expect(result.warnings).toEqual([
          operation === 'publish'
            ? COMMERCIAL_SEQUENCE_WARNING
            : operation === 'reprice'
              ? REPRICE_SEQUENCE_WARNING
              : SET_PRICE_SEQUENCE_WARNING,
        ]);
      }
    }
  });

  it('rejects an exhausted synthetic-program sequence atomically for both actors', () => {
    const source = createInitialState(606_994, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const rivalId = source.rivals[0]!.id;

    for (const actorId of ['player', rivalId]) {
      const state = structuredClone(source);
      const actor = actorData(state, actorId);
      actor.nextSyntheticProgramSequence = Number.MAX_SAFE_INTEGER;
      const before = structuredClone(actor);
      const modelId =
        actorId === 'player'
          ? state.models[0]!.id
          : state.rivals.find((rival) => rival.id === actorId)!.models[0]!.id;
      const result = runAction(state, actorId, {
        type: 'startSyntheticDataProgram',
        generatorModelId: modelId,
        computePerDay: 1,
        cashPerDay: 0,
      });

      expect(actorData(result.state, actorId)).toEqual(before);
      expect(result.warnings).toEqual([SYNTHETIC_SEQUENCE_WARNING]);
    }
  });
});

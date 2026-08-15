import { describe, expect, it } from 'vitest';
import { LEGACY_V06_RULESET_ID } from '../../src/engine/core/rules';
import { buildActionReceipt } from '../../src/engine/guidance/actionReceipt';
import {
  applyActions,
  applyRivalActions,
  runDay,
} from '../../src/engine/simulation';
import { createInitialState, currentDay } from '../../src/engine/state';
import type {
  ActorDataEconomyState,
  GameState,
  PlayerAction,
  Segment,
} from '../../src/engine/types';

type PlanKind = 'free-tier' | 'paid-api' | 'enterprise-contract';
type Retention =
  | 'zero-retention'
  | 'opt-in-retention'
  | 'standard-retention';

type V06UserDataAction =
  | {
      type: 'publishSubscriptionOffer';
      modelId: string;
      segmentId: Segment;
      kind: PlanKind;
      pricePerMonth: number;
      includedTokens: number;
      overagePrice: number;
      durationDays: number;
      dataPolicyId: string;
    }
  | {
      type: 'repriceSubscriptionOffer';
      subscriptionPlanId: string;
      pricePerMonth: number;
      includedTokens: number;
      overagePrice: number;
      durationDays: number;
    }
  | { type: 'setDataPolicy'; retention: Retention }
  | {
      type: 'startSyntheticDataProgram';
      generatorModelId: string;
      computePerDay: number;
      cashPerDay: number;
      curationProgramId?: string;
    }
  | {
      type: 'adjustSyntheticDataProgram';
      programId: string;
      generatorModelId: string;
      computePerDay: number;
      cashPerDay: number;
      curationProgramId?: string;
    }
  | { type: 'stopSyntheticDataProgram'; programId: string }
  | {
      type: 'setCorpusSelection';
      selectedSourceIds: string[];
      curationStrength: number;
    };

interface CorpusSelectionState {
  readonly selectedSourceIds: readonly string[];
  readonly curationStrength: number;
}

type V06ActorData = ActorDataEconomyState & {
  corpusSelection: CorpusSelectionState;
};

function canonical(action: V06UserDataAction): PlayerAction {
  // This is the Red contract. Production must add these variants to the
  // canonical PlayerAction union; the cast lets Vitest reach the missing
  // executor cases before that type wiring exists.
  return action as unknown as PlayerAction;
}

function actorData(state: GameState, actorId: string): V06ActorData {
  const actor = state.dataEconomy.actors.find(
    (candidate) => candidate.actorId === actorId,
  );
  if (!actor) throw new Error(`Missing data-economy actor ${actorId}`);
  return actor as V06ActorData;
}

function pad(sequence: number): string {
  return String(sequence).padStart(6, '0');
}

function v06State(): GameState {
  const state = createInitialState(60_621, {
    rulesetId: LEGACY_V06_RULESET_ID,
  });
  for (const actor of state.dataEconomy.actors) {
    actor.corpus = {
      ...actor.corpus,
      slices: [
        {
          sourceId: 'licensed-code',
          provenance: 'licensed',
          domain: 'code',
          tokensB: 120,
          quality: 0.9,
          freshness: 0.85,
          consentQuality: 1,
        },
        {
          sourceId: 'fresh-user-feedback',
          provenance: 'user',
          domain: 'interaction',
          tokensB: 30,
          quality: 0.75,
          freshness: 1,
          consentQuality: 0.9,
        },
      ],
    };
  }
  return state;
}

interface ActorActionFixture {
  readonly actions: readonly PlayerAction[];
  readonly offerId: string;
  readonly repricedOfferId: string;
  readonly programId: string;
  readonly policyId: string;
}

function actorActions(
  actorId: string,
  modelId: string,
  planSequence: number,
  programSequence: number,
): ActorActionFixture {
  const policyId = `${actorId}-standard-retention`;
  const offerId = `${actorId}-subscription-${pad(planSequence)}`;
  const repricedOfferId = `${actorId}-subscription-${pad(planSequence + 1)}`;
  const programId = `${actorId}-synthetic-${pad(programSequence)}`;
  return {
    policyId,
    offerId,
    repricedOfferId,
    programId,
    actions: [
      canonical({ type: 'setDataPolicy', retention: 'standard-retention' }),
      canonical({
        type: 'publishSubscriptionOffer',
        modelId,
        segmentId: 'enterprise',
        kind: 'enterprise-contract',
        pricePerMonth: 999,
        includedTokens: 5_000_000,
        overagePrice: 8,
        durationDays: 90,
        dataPolicyId: policyId,
      }),
      canonical({
        type: 'repriceSubscriptionOffer',
        subscriptionPlanId: offerId,
        pricePerMonth: 1_199,
        includedTokens: 6_000_000,
        overagePrice: 7,
        durationDays: 90,
      }),
      canonical({
        type: 'startSyntheticDataProgram',
        generatorModelId: modelId,
        computePerDay: 12,
        cashPerDay: 24_000,
        curationProgramId: 'human-review',
      }),
      canonical({
        type: 'adjustSyntheticDataProgram',
        programId,
        generatorModelId: modelId,
        computePerDay: 18,
        cashPerDay: 30_000,
        curationProgramId: 'expert-review',
      }),
      canonical({
        type: 'setCorpusSelection',
        selectedSourceIds: ['fresh-user-feedback', 'licensed-code'],
        curationStrength: 0.8,
      }),
    ],
  };
}

function expectActorTransition(
  before: V06ActorData,
  after: V06ActorData,
  fixture: ActorActionFixture,
  actorId: string,
  modelId: string,
  day: number,
): void {
  expect(after.corpus.policy).toEqual({
    id: fixture.policyId,
    retention: 'standard-retention',
  });
  expect(after.corpusSelection).toEqual({
    selectedSourceIds: ['fresh-user-feedback', 'licensed-code'],
    curationStrength: 0.8,
  });

  expect(after.subscriptionPlans).toHaveLength(
    before.subscriptionPlans.length + 2,
  );
  const published = after.subscriptionPlans.find(
    (plan) => plan.id === fixture.offerId,
  );
  const repriced = after.subscriptionPlans.find(
    (plan) => plan.id === fixture.repricedOfferId,
  );
  if (!published || !repriced) {
    throw new Error('The canonical executor did not append both offer records.');
  }
  expect(published).toEqual({
    id: fixture.offerId,
    actorId,
    modelId,
    segmentId: 'enterprise',
    kind: 'enterprise-contract',
    pricePerMonth: 999,
    includedTokens: 5_000_000,
    overagePrice: 8,
    startsDay: day,
    durationDays: 90,
    expiresDay: day + 89,
    dataPolicyId: fixture.policyId,
  });
  expect(repriced).toEqual({
    ...published,
    id: fixture.repricedOfferId,
    pricePerMonth: 1_199,
    includedTokens: 6_000_000,
    overagePrice: 7,
  });
  expect(published).not.toBe(repriced);
  expect(after.nextSubscriptionPlanSequence).toBe(
    before.nextSubscriptionPlanSequence + 2,
  );
  expect(after.subscriptionPriceChanges).toEqual([
    ...before.subscriptionPriceChanges,
    {
      actorId,
      modelId,
      segmentId: 'enterprise',
      previousSubscriptionPlanId: fixture.offerId,
      currentSubscriptionPlanId: fixture.repricedOfferId,
      effectiveDay: day,
      previousPricePerMonth: 999,
      currentPricePerMonth: 1_199,
      absolutePriceChange: 200,
      fractionalPriceChange: 200 / 999,
      previousOveragePrice: 8,
      currentOveragePrice: 7,
    },
  ]);

  expect(after.syntheticPrograms).toEqual([
    ...before.syntheticPrograms,
    {
      id: fixture.programId,
      generatorModelId: modelId,
      computePerDay: 18,
      cashPerDay: 30_000,
      curationProgramId: 'expert-review',
    },
  ]);
  expect(after.nextSyntheticProgramSequence).toBe(
    before.nextSyntheticProgramSequence + 1,
  );
}

describe('v0.6 canonical user and data actions', () => {
  it('publishes immutable terms and applies policy, synthetic, and corpus controls with player/rival parity', () => {
    const source = v06State();
    const snapshot = structuredClone(source);
    const rival = source.rivals[0];
    const playerBefore = structuredClone(actorData(source, 'player'));
    const rivalBefore = structuredClone(actorData(source, rival.id));
    const playerFixture = actorActions(
      'player',
      source.models[0].id,
      playerBefore.nextSubscriptionPlanSequence,
      playerBefore.nextSyntheticProgramSequence,
    );
    const rivalFixture = actorActions(
      rival.id,
      rival.models[0].id,
      rivalBefore.nextSubscriptionPlanSequence,
      rivalBefore.nextSyntheticProgramSequence,
    );

    const player = applyActions(source, [...playerFixture.actions]);
    const rivalResult = applyRivalActions(
      source,
      rival.id,
      [...rivalFixture.actions],
    );

    expect(source).toEqual(snapshot);
    expect(player.warnings).toEqual([]);
    expect(rivalResult.warnings).toEqual([]);
    expect(player.actorActions).toHaveLength(playerFixture.actions.length);
    expect(rivalResult.actorActions).toHaveLength(rivalFixture.actions.length);
    expect(player.actorActions).toEqual(
      playerFixture.actions.map((action) => ({
        actorId: 'player',
        origin: 'player',
        action,
        outcome: 'accepted',
        warnings: [],
      })),
    );
    expect(rivalResult.actorActions).toEqual(
      rivalFixture.actions.map((action) => ({
        actorId: rival.id,
        origin: 'rival',
        action,
        outcome: 'accepted',
        warnings: [],
      })),
    );

    expectActorTransition(
      playerBefore,
      actorData(player.state, 'player'),
      playerFixture,
      'player',
      source.models[0].id,
      currentDay(source),
    );
    expectActorTransition(
      rivalBefore,
      actorData(rivalResult.state, rival.id),
      rivalFixture,
      rival.id,
      rival.models[0].id,
      currentDay(source),
    );

    const receiptTitles = player.actorActions.map((outcome) =>
      buildActionReceipt({
        before: source,
        after: player.state,
        outcome,
      })?.title,
    );
    expect(receiptTitles).toEqual([
      'Data policy updated',
      'Offer published',
      'Offer repriced',
      'Synthetic data started',
      'Synthetic data updated',
      'Corpus selection updated',
    ]);

    // A repriced plan remains in the immutable ledger for cohorts that already
    // accepted it, but it is no longer advertised to new users.
    const nextDay = runDay(player.state, []);
    const publicOfferIds = nextDay.userEconomy?.offerScores.map(
      (score) => score.offerId,
    );
    expect(publicOfferIds).toContain(playerFixture.repricedOfferId);
    expect(publicOfferIds).not.toContain(playerFixture.offerId);
  });

  it('stops equivalent player and rival programs without reusing either sequence', () => {
    const source = v06State();
    const rival = source.rivals[0];
    const playerBefore = actorData(source, 'player');
    const rivalBefore = actorData(source, rival.id);
    const playerFixture = actorActions(
      'player',
      source.models[0].id,
      playerBefore.nextSubscriptionPlanSequence,
      playerBefore.nextSyntheticProgramSequence,
    );
    const rivalFixture = actorActions(
      rival.id,
      rival.models[0].id,
      rivalBefore.nextSubscriptionPlanSequence,
      rivalBefore.nextSyntheticProgramSequence,
    );
    const playerStarted = applyActions(source, [...playerFixture.actions]);
    const rivalStarted = applyRivalActions(
      source,
      rival.id,
      [...rivalFixture.actions],
    );
    const playerBeforeStop = structuredClone(
      actorData(playerStarted.state, 'player'),
    );
    const rivalBeforeStop = structuredClone(
      actorData(rivalStarted.state, rival.id),
    );
    const playerAction = canonical({
      type: 'stopSyntheticDataProgram',
      programId: playerFixture.programId,
    });
    const rivalAction = canonical({
      type: 'stopSyntheticDataProgram',
      programId: rivalFixture.programId,
    });

    const playerStopped = applyActions(playerStarted.state, [playerAction]);
    const rivalStopped = applyRivalActions(
      rivalStarted.state,
      rival.id,
      [rivalAction],
    );
    const playerAfterStop = actorData(playerStopped.state, 'player');
    const rivalAfterStop = actorData(rivalStopped.state, rival.id);

    expect(playerStopped.actorActions[0]).toEqual({
      actorId: 'player',
      origin: 'player',
      action: playerAction,
      outcome: 'accepted',
      warnings: [],
    });
    expect(rivalStopped.actorActions[0]).toEqual({
      actorId: rival.id,
      origin: 'rival',
      action: rivalAction,
      outcome: 'accepted',
      warnings: [],
    });
    expect(playerAfterStop.syntheticPrograms).toEqual([]);
    expect(rivalAfterStop.syntheticPrograms).toEqual([]);
    expect(playerAfterStop.nextSyntheticProgramSequence).toBe(
      playerBeforeStop.nextSyntheticProgramSequence,
    );
    expect(rivalAfterStop.nextSyntheticProgramSequence).toBe(
      rivalBeforeStop.nextSyntheticProgramSequence,
    );
    expect(actorData(playerStarted.state, 'player')).toEqual(playerBeforeStop);
    expect(actorData(rivalStarted.state, rival.id)).toEqual(rivalBeforeStop);
    expect(
      buildActionReceipt({
        before: playerStarted.state,
        after: playerStopped.state,
        outcome: playerStopped.actorActions[0],
      }),
    ).toMatchObject({
      tone: 'success',
      actionType: 'stopSyntheticDataProgram',
      title: 'Synthetic data stopped',
    });
  });
});

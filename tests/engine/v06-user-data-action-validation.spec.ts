import { describe, expect, it } from 'vitest';
import {
  LEGACY_V05_RULESET_ID,
  LEGACY_V06_RULESET_ID,
} from '../../src/engine/core/rules';
import { buildActionReceipt } from '../../src/engine/guidance/actionReceipt';
import {
  applyActions,
  applyRivalActions,
} from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { GameState, PlayerAction } from '../../src/engine/types';

function canonical(action: object): PlayerAction {
  return action as unknown as PlayerAction;
}

function withCorpus(): GameState {
  const state = createInitialState(60_622, {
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
          tokensB: 100,
          quality: 0.9,
          freshness: 0.9,
          consentQuality: 1,
        },
      ],
    };
  }
  return state;
}

function expectSharedRejection(
  source: GameState,
  playerAction: PlayerAction,
  rivalAction: PlayerAction,
  warningPattern: RegExp,
): void {
  const snapshot = structuredClone(source);
  const rival = source.rivals[0];
  const player = applyActions(source, [playerAction]);
  const rivalResult = applyRivalActions(source, rival.id, [rivalAction]);

  expect(source).toEqual(snapshot);
  expect(player.warnings).toEqual(rivalResult.warnings);
  expect(player.warnings.join('\n')).toMatch(warningPattern);
  expect(player.state.dataEconomy).toEqual(source.dataEconomy);
  expect(rivalResult.state.dataEconomy).toEqual(source.dataEconomy);
  expect(player.actorActions[0]).toMatchObject({
    actorId: 'player',
    origin: 'player',
    outcome: 'rejected',
    action: playerAction,
  });
  expect(rivalResult.actorActions[0]).toMatchObject({
    actorId: rival.id,
    origin: 'rival',
    outcome: 'rejected',
    action: rivalAction,
  });
  expect(player.actorActions[0].warnings).toEqual(
    rivalResult.actorActions[0].warnings,
  );
  expect(player.actorActions[0].reason).toMatch(warningPattern);
  expect(rivalResult.actorActions[0].reason).toMatch(warningPattern);
  expect(
    buildActionReceipt({
      before: source,
      after: player.state,
      outcome: player.actorActions[0],
    }),
  ).toBeUndefined();
}

describe('v0.6 shared user and data action validation', () => {
  it.each(['', '   '])(
    'rejects blank optional curation program IDs for start and adjust with actor parity: %j',
    (curationProgramId) => {
      const source = withCorpus();
      const rival = source.rivals[0];

      expectSharedRejection(
        source,
        canonical({
          type: 'startSyntheticDataProgram',
          generatorModelId: source.models[0].id,
          computePerDay: 10,
          cashPerDay: 10_000,
          curationProgramId,
        }),
        canonical({
          type: 'startSyntheticDataProgram',
          generatorModelId: rival.models[0].id,
          computePerDay: 10,
          cashPerDay: 10_000,
          curationProgramId,
        }),
        /startSyntheticDataProgram rejected.*curationProgramId/i,
      );

      expectSharedRejection(
        source,
        canonical({
          type: 'adjustSyntheticDataProgram',
          programId: 'player-synthetic-000001',
          generatorModelId: source.models[0].id,
          computePerDay: 10,
          cashPerDay: 10_000,
          curationProgramId,
        }),
        canonical({
          type: 'adjustSyntheticDataProgram',
          programId: `${rival.id}-synthetic-000001`,
          generatorModelId: rival.models[0].id,
          computePerDay: 10,
          cashPerDay: 10_000,
          curationProgramId,
        }),
        /adjustSyntheticDataProgram rejected.*curationProgramId/i,
      );
    },
  );

  it('uses actor-neutral validation for offers, policies, programs, and corpus controls', () => {
    const source = withCorpus();
    const rival = source.rivals[0];

    expectSharedRejection(
      source,
      canonical({
        type: 'publishSubscriptionOffer',
        modelId: source.models[0].id,
        segmentId: 'developers',
        kind: 'paid-api',
        pricePerMonth: -1,
        includedTokens: 0,
        overagePrice: 5,
        durationDays: 30,
        dataPolicyId: 'player-opt-in-retention',
      }),
      canonical({
        type: 'publishSubscriptionOffer',
        modelId: rival.models[0].id,
        segmentId: 'developers',
        kind: 'paid-api',
        pricePerMonth: -1,
        includedTokens: 0,
        overagePrice: 5,
        durationDays: 30,
        dataPolicyId: `${rival.id}-opt-in-retention`,
      }),
      /publishSubscriptionOffer rejected.*invalid-monthly-price/i,
    );

    expectSharedRejection(
      source,
      canonical({ type: 'setDataPolicy', retention: 'sell-everything' }),
      canonical({ type: 'setDataPolicy', retention: 'sell-everything' }),
      /setDataPolicy rejected.*retention/i,
    );

    expectSharedRejection(
      source,
      canonical({
        type: 'startSyntheticDataProgram',
        generatorModelId: source.models[0].id,
        computePerDay: -1,
        cashPerDay: 10_000,
      }),
      canonical({
        type: 'startSyntheticDataProgram',
        generatorModelId: rival.models[0].id,
        computePerDay: -1,
        cashPerDay: 10_000,
      }),
      /startSyntheticDataProgram rejected.*computePerDay/i,
    );

    expectSharedRejection(
      source,
      canonical({
        type: 'setCorpusSelection',
        selectedSourceIds: ['not-owned'],
        curationStrength: 2,
      }),
      canonical({
        type: 'setCorpusSelection',
        selectedSourceIds: ['not-owned'],
        curationStrength: 2,
      }),
      /setCorpusSelection rejected.*(selectedSourceIds|curationStrength)/i,
    );
  });

  it('rejects every v0.6-only action under the exact v0.5 compatibility ruleset', () => {
    const legacy = createInitialState(60_623, {
      rulesetId: LEGACY_V05_RULESET_ID,
    });
    const modelId = legacy.models[0].id;
    const actions = [
      canonical({
        type: 'publishSubscriptionOffer',
        modelId,
        segmentId: 'developers',
        kind: 'paid-api',
        pricePerMonth: 0,
        includedTokens: 0,
        overagePrice: 10,
        durationDays: 30,
        dataPolicyId: 'player-opt-in-retention',
      }),
      canonical({
        type: 'repriceSubscriptionOffer',
        subscriptionPlanId: 'player-subscription-000001',
        pricePerMonth: 0,
        includedTokens: 0,
        overagePrice: 8,
        durationDays: 30,
      }),
      canonical({ type: 'setDataPolicy', retention: 'zero-retention' }),
      canonical({
        type: 'startSyntheticDataProgram',
        generatorModelId: modelId,
        computePerDay: 10,
        cashPerDay: 20_000,
      }),
      canonical({
        type: 'adjustSyntheticDataProgram',
        programId: 'player-synthetic-000001',
        generatorModelId: modelId,
        computePerDay: 12,
        cashPerDay: 25_000,
      }),
      canonical({
        type: 'stopSyntheticDataProgram',
        programId: 'player-synthetic-000001',
      }),
      canonical({
        type: 'setCorpusSelection',
        selectedSourceIds: [],
        curationStrength: 0,
      }),
    ];

    for (const action of actions) {
      const result = applyActions(legacy, [action]);
      const warning = `${action.type} rejected: user and data actions require an enabled user and data economy`;
      expect(result.warnings).toEqual([warning]);
      expect(result.actorActions[0]).toEqual({
        actorId: 'player',
        origin: 'player',
        action,
        outcome: 'rejected',
        warnings: [warning],
        reason: warning,
      });
      expect(result.state.dataEconomy).toEqual(legacy.dataEconomy);
    }
  });
});

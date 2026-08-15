import { describe, expect, it, vi } from 'vitest';
import {
  LEGACY_V06_RULESET_ID,
  resolveRuleset,
} from '../../src/engine/core/rules';
import {
  cloneActorDataEconomyState,
  cloneDataEconomyState,
} from '../../src/engine/data/DataEconomyStateClone';
import { settleDataEconomy } from '../../src/engine/data/DataEconomySystem';
import {
  applyActions,
  applyRivalActions,
  runDay,
} from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { ActorDataEconomyState, GameState } from '../../src/engine/types';

function isUserMarket(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    Array.isArray(candidate.segmentPopulations) &&
    Array.isArray(candidate.cohorts) &&
    typeof candidate.nextCohortSequence === 'number' &&
    typeof candidate.maximumCohorts === 'number'
  );
}

function isDataEconomy(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    Array.isArray(candidate.actors) &&
    candidate.actors.every(
      (actor) =>
        actor !== null &&
        typeof actor === 'object' &&
        typeof (actor as Record<string, unknown>).actorId === 'string' &&
        'corpus' in (actor as Record<string, unknown>),
    )
  );
}

function isActorDataEconomy(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.actorId === 'string' &&
    candidate.corpus !== null &&
    typeof candidate.corpus === 'object' &&
    Array.isArray(candidate.subscriptionPlans) &&
    Array.isArray(candidate.syntheticPrograms)
  );
}

function isMarkedTrainingRun(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === 'object' &&
    (value as Record<string, unknown>).id === 'perf-normalize-once'
  );
}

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

function completeActorDataState(): ActorDataEconomyState {
  return {
    actorId: 'player',
    subscriptionPlans: [
      {
        id: 'player-subscription-000001',
        actorId: 'player',
        modelId: 'player-model',
        segmentId: 'developers',
        kind: 'paid-api',
        pricePerMonth: 12,
        includedTokens: 5_000_000,
        overagePrice: 0.02,
        startsDay: 1,
        durationDays: 30,
        expiresDay: 30,
        dataPolicyId: 'player-opt-in-retention',
      },
    ],
    subscriptionPriceChanges: [
      {
        actorId: 'player',
        modelId: 'player-model',
        segmentId: 'developers',
        previousSubscriptionPlanId: 'player-subscription-000000',
        currentSubscriptionPlanId: 'player-subscription-000001',
        effectiveDay: 1,
        previousPricePerMonth: 10,
        currentPricePerMonth: 12,
        absolutePriceChange: 2,
        fractionalPriceChange: 0.2,
        previousOveragePrice: 0.01,
        currentOveragePrice: 0.02,
      },
    ],
    corpus: {
      labId: 'player',
      slices: [
        {
          sourceId: 'licensed-code',
          provenance: 'licensed',
          domain: 'code',
          tokensB: 2,
          quality: 0.9,
          freshness: 0.8,
          consentQuality: 1,
        },
      ],
      policy: {
        id: 'player-opt-in-retention',
        retention: 'opt-in-retention',
      },
    },
    corpusSelection: {
      selectedSourceIds: ['licensed-code'],
      curationStrength: 0.4,
    },
    syntheticPrograms: [
      {
        id: 'player-synthetic-000001',
        generatorModelId: 'player-model',
        computePerDay: 2,
        cashPerDay: 100,
        curationProgramId: 'architecture-recipes',
      },
    ],
    nextSubscriptionPlanSequence: 2,
    nextSyntheticProgramSequence: 2,
    latestCorpusQuality: {
      labId: 'player',
      selectedSourceIds: ['licensed-code'],
      totalTokensB: 2,
      realTokensB: 2,
      syntheticTokensB: 0,
      usableTokensB: 1.8,
      baseQuality: 0.9,
      usableQuality: 0.9,
      freshness: 0.8,
      consentQuality: 1,
      collapseRisk: 0,
      reasons: [
        {
          code: 'freshness',
          message: 'Fresh data retained its value.',
          appliedFactor: 1,
        },
      ],
    },
  };
}

function objectGraph(value: unknown): Set<object> {
  const found = new Set<object>();
  const visit = (candidate: unknown): void => {
    if (candidate === null || typeof candidate !== 'object') return;
    if (found.has(candidate)) return;
    found.add(candidate);
    for (const child of Object.values(candidate)) visit(child);
  };
  visit(value);
  return found;
}

function expectFullyDetached(source: unknown, clone: unknown): void {
  const sourceObjects = objectGraph(source);
  for (const clonedObject of objectGraph(clone)) {
    expect(sourceObjects.has(clonedObject)).toBe(false);
  }
}

describe('v0.6 user/data hot-path cloning', () => {
  it('normalizes each rival once at the day boundary before building its isolated shell', () => {
    const source = createInitialState(606_970, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const rival = source.rivals[0];
    const model = rival?.models[0];
    if (!rival || !model) throw new Error('Missing rival model fixture');
    rival.trainingRuns = [
      {
        id: 'perf-normalize-once',
        kind: 'pretrain',
        modelId: model.id,
        reservedGpus: 0,
        targetGpuDays: 1_000_000,
        investedGpuDays: 0,
      },
    ];
    const sourceSnapshot = structuredClone(source);
    const nativeStructuredClone = globalThis.structuredClone;
    let markedRunClones = 0;
    const cloneSpy = vi
      .spyOn(globalThis, 'structuredClone')
      .mockImplementation(((value: unknown, options?: StructuredSerializeOptions) => {
        if (isMarkedTrainingRun(value)) markedRunClones += 1;
        return nativeStructuredClone(value, options);
      }) as typeof structuredClone);

    try {
      const result = runDay(source, []);

      expect(markedRunClones).toBe(1);
      expect(result.state.rivals[0]?.trainingRuns[0]).not.toBe(
        source.rivals[0]?.trainingRuns[0],
      );
      expect(source).toEqual(sourceSnapshot);
    } finally {
      cloneSpy.mockRestore();
    }
  });

  it('shares the input user ledger read-only until the detached final settlement', () => {
    const source = createInitialState(606_971, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const sourceSnapshot = structuredClone(source);
    const nativeStructuredClone = globalThis.structuredClone;
    let userMarketClones = 0;
    const cloneSpy = vi
      .spyOn(globalThis, 'structuredClone')
      .mockImplementation(((value: unknown, options?: StructuredSerializeOptions) => {
        if (isUserMarket(value)) userMarketClones += 1;
        return nativeStructuredClone(value, options);
      }) as typeof structuredClone);

    try {
      const result = runDay(source, []);

      expect(userMarketClones).toBe(0);
      expect(result.state.userMarket).not.toBe(source.userMarket);
      expect(source).toEqual(sourceSnapshot);
    } finally {
      cloneSpy.mockRestore();
    }
  });

  it('copies the global data registry without whole-registry serialization', () => {
    const source = createInitialState(606_972, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const sourceSnapshot = structuredClone(source);
    const nativeStructuredClone = globalThis.structuredClone;
    let dataEconomyClones = 0;
    const cloneSpy = vi
      .spyOn(globalThis, 'structuredClone')
      .mockImplementation(((value: unknown, options?: StructuredSerializeOptions) => {
        if (isDataEconomy(value)) dataEconomyClones += 1;
        return nativeStructuredClone(value, options);
      }) as typeof structuredClone);

    try {
      const result = runDay(source, []);

      expect(dataEconomyClones).toBe(0);
      expect(result.state.dataEconomy).not.toBe(source.dataEconomy);
      expect(result.state.dataEconomy.actors).not.toBe(
        source.dataEconomy.actors,
      );
      expect(source).toEqual(sourceSnapshot);
    } finally {
      cloneSpy.mockRestore();
    }
  });

  it('keeps canonical data-policy actions actor-neutral and every output actor detached', () => {
    const source = createInitialState(606_973, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const sourceSnapshot = structuredClone(source);
    const rivalId = source.rivals[0]?.id;
    if (!rivalId) throw new Error('Missing rival fixture');
    const action = {
      type: 'setDataPolicy' as const,
      retention: 'zero-retention' as const,
    };

    const playerResult = applyActions(source, [action]);
    const rivalResult = applyRivalActions(source, rivalId, [action]);

    expect(playerResult.actorActions[0]).toMatchObject({
      actorId: 'player',
      origin: 'player',
      action,
      outcome: 'accepted',
      warnings: [],
    });
    expect(rivalResult.actorActions[0]).toMatchObject({
      actorId: rivalId,
      origin: 'rival',
      action,
      outcome: 'accepted',
      warnings: [],
    });
    expect(actorData(playerResult.state, 'player').corpus.policy.retention).toBe(
      action.retention,
    );
    expect(actorData(rivalResult.state, rivalId).corpus.policy.retention).toBe(
      action.retention,
    );
    for (const output of [playerResult.state, rivalResult.state]) {
      for (const actor of output.dataEconomy.actors) {
        const sourceActor = actorData(source, actor.actorId);
        expect(actor).not.toBe(sourceActor);
        expect(actor.corpus).not.toBe(sourceActor.corpus);
      }
    }
    expect(source).toEqual(sourceSnapshot);
  });

  it('copies every mutable data-economy record without aliases or structuredClone', () => {
    const sourceActor = completeActorDataState();
    const sourceRegistry = { actors: [sourceActor] };
    const actorSnapshot = structuredClone(sourceActor);
    const registrySnapshot = structuredClone(sourceRegistry);
    let structuredCloneCalls = 0;
    const cloneSpy = vi
      .spyOn(globalThis, 'structuredClone')
      .mockImplementation((() => {
        structuredCloneCalls += 1;
        throw new Error('Explicit data-economy clones must not use structuredClone.');
      }) as typeof structuredClone);

    try {
      const actorClone = cloneActorDataEconomyState(sourceActor);
      const registryClone = cloneDataEconomyState(sourceRegistry);

      expect(actorClone).toEqual(sourceActor);
      expect(registryClone).toEqual(sourceRegistry);
      expectFullyDetached(sourceActor, actorClone);
      expectFullyDetached(sourceRegistry, registryClone);
      expect(structuredCloneCalls).toBe(0);
      expect(sourceActor).toEqual(actorSnapshot);
      expect(sourceRegistry).toEqual(registrySnapshot);
    } finally {
      cloneSpy.mockRestore();
    }
  });

  it('settles a detached data registry without structuredClone on its actor hot path', () => {
    const source = { actors: [completeActorDataState()] };
    const sourceSnapshot = structuredClone(source);
    let structuredCloneCalls = 0;
    const nativeStructuredClone = globalThis.structuredClone;
    const cloneSpy = vi
      .spyOn(globalThis, 'structuredClone')
      .mockImplementation(((value: unknown, options?: StructuredSerializeOptions) => {
        structuredCloneCalls += 1;
        return nativeStructuredClone(value, options);
      }) as typeof structuredClone);

    try {
      const result = settleDataEconomy({
        day: 2,
        dataEconomy: source,
        serving: [],
        resources: [
          {
            actorId: 'player',
            actorKind: 'player',
            idleCompute: 0,
            availableCash: 0,
            generators: [],
          },
        ],
        rules: resolveRuleset(LEGACY_V06_RULESET_ID).dataEconomy,
      });

      expect(structuredCloneCalls).toBe(0);
      expect(result.dataEconomy).not.toBe(source);
      expectFullyDetached(source, result.dataEconomy);
      expect(source).toEqual(sourceSnapshot);
    } finally {
      cloneSpy.mockRestore();
    }
  });

  it('transfers a detached rival actor without cloning it again and keeps canonical actor order', () => {
    const source = createInitialState(606_974, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    source.dataEconomy.actors.reverse();
    const sourceSnapshot = structuredClone(source);
    const rivalId = source.rivals[0]?.id;
    if (!rivalId) throw new Error('Missing rival fixture');
    const nativeStructuredClone = globalThis.structuredClone;
    let actorRecordClones = 0;
    const cloneSpy = vi
      .spyOn(globalThis, 'structuredClone')
      .mockImplementation(((value: unknown, options?: StructuredSerializeOptions) => {
        if (isActorDataEconomy(value)) actorRecordClones += 1;
        return nativeStructuredClone(value, options);
      }) as typeof structuredClone);

    try {
      const result = applyRivalActions(source, rivalId, [
        { type: 'setDataPolicy', retention: 'zero-retention' },
      ]);

      expect(actorRecordClones).toBe(0);
      expect(result.state.dataEconomy.actors.map((actor) => actor.actorId)).toEqual(
        [...source.dataEconomy.actors]
          .map((actor) => actor.actorId)
          .sort((left, right) => left.localeCompare(right)),
      );
      for (const actor of result.state.dataEconomy.actors) {
        expect(actor).not.toBe(actorData(source, actor.actorId));
      }
      expect(source).toEqual(sourceSnapshot);
    } finally {
      cloneSpy.mockRestore();
    }
  });

  it('keeps one isolated actor observation on a decision day without shell or copyback clones', () => {
    const source = createInitialState(606_973, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const sourceSnapshot = structuredClone(source);
    expect(
      source.rivals.filter((rival) => rival.decision.nextDecisionDay === 1)
        .map((rival) => rival.id),
    ).toEqual(['frontiermax']);
    const nativeStructuredClone = globalThis.structuredClone;
    const actorRecordCloneIds: string[] = [];
    const cloneSpy = vi
      .spyOn(globalThis, 'structuredClone')
      .mockImplementation(((value: unknown, options?: StructuredSerializeOptions) => {
        if (isActorDataEconomy(value)) {
          actorRecordCloneIds.push(
            (value as ActorDataEconomyState).actorId,
          );
        }
        return nativeStructuredClone(value, options);
      }) as typeof structuredClone);

    try {
      const result = runDay(source, []);

      expect(actorRecordCloneIds).toEqual(['frontiermax']);
      for (const actor of result.state.dataEconomy.actors) {
        expect(actor).not.toBe(actorData(source, actor.actorId));
      }
      expect(source).toEqual(sourceSnapshot);
    } finally {
      cloneSpy.mockRestore();
    }
  });
});

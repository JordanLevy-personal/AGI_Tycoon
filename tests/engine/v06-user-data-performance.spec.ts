import { describe, expect, it, vi } from 'vitest';
import { LEGACY_V06_RULESET_ID } from '../../src/engine/core/rules';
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

      expect(userMarketClones).toBe(1);
      expect(result.state.userMarket).not.toBe(source.userMarket);
      expect(source).toEqual(sourceSnapshot);
    } finally {
      cloneSpy.mockRestore();
    }
  });

  it('clones the global data registry only at the day boundary and final settlement', () => {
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

      expect(dataEconomyClones).toBe(2);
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

      expect(actorRecordCloneIds.sort((left, right) => left.localeCompare(right)))
        .toEqual([
          'cheapmind',
          'enterpriseai',
          'frontiermax',
          'frontiermax',
          'openforge',
          'player',
        ]);
      for (const actor of result.state.dataEconomy.actors) {
        expect(actor).not.toBe(actorData(source, actor.actorId));
      }
      expect(source).toEqual(sourceSnapshot);
    } finally {
      cloneSpy.mockRestore();
    }
  });
});

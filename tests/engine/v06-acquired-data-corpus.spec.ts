import { describe, expect, it } from 'vitest';
import {
  LEGACY_V05_RULESET_ID,
  LEGACY_V06_RULESET_ID,
  resolveRuleset,
} from '../../src/engine/core/rules';
import {
  reconcileAcquiredDataSourceCorpus,
} from '../../src/engine/data/AcquiredDataSourceCorpus';
import { findDataSource } from '../../src/engine/data/dataSources';
import {
  applyActions,
  applyRivalActions,
  runDay,
} from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type {
  ActorDataEconomyState,
  GameState,
  PlayerAction,
} from '../../src/engine/types';
import {
  createSaveEnvelope,
  migrateSave,
} from '../../src/persistence/saveEnvelope';

const SOURCE_PROFILES = [
  ['refinedCrawl', 'public', 'general'],
  ['codeArchive', 'licensed', 'code'],
  ['publisherDeal', 'licensed', 'general'],
  ['scientificCorpus', 'licensed', 'reasoning'],
  ['interactionLogs', 'user', 'interaction'],
] as const;

const EXPECTED_PROFILE_RULES = {
  refinedCrawl: {
    provenance: 'public',
    domain: 'general',
    tokensB: 20_000,
    freshness: 0.75,
    consentQuality: 0.55,
  },
  codeArchive: {
    provenance: 'licensed',
    domain: 'code',
    tokensB: 8_000,
    freshness: 0.8,
    consentQuality: 1,
  },
  publisherDeal: {
    provenance: 'licensed',
    domain: 'general',
    tokensB: 8_000,
    freshness: 0.9,
    consentQuality: 1,
  },
  scientificCorpus: {
    provenance: 'licensed',
    domain: 'reasoning',
    tokensB: 6_000,
    freshness: 0.8,
    consentQuality: 1,
  },
  interactionLogs: {
    provenance: 'user',
    domain: 'interaction',
    tokensB: 12_000,
    freshness: 0.9,
    consentQuality: 1,
  },
} as const;

function actorData(
  state: Readonly<GameState>,
  actorId: string,
): ActorDataEconomyState {
  const actor = state.dataEconomy.actors.find(
    (candidate) => candidate.actorId === actorId,
  );
  if (!actor) throw new Error(`Missing data-economy actor ${actorId}`);
  return actor;
}

function acquiredSlice(
  state: Readonly<GameState>,
  actorId: string,
  sourceId: string,
) {
  return actorData(state, actorId).corpus.slices.filter(
    (slice) => slice.sourceId === sourceId,
  );
}

function richPlan(sourceId: string): PlayerAction {
  return {
    type: 'startPretrain',
    name: 'Acquired Corpus Model',
    plan: {
      id: `acquired-${sourceId}`,
      architectureId: 'balanced-dense',
      parameterCountB: 10,
      tokenBudgetB: 100,
      computeBudgetGpuDays: 1_000,
      dataset: {
        slices: [{ corpusId: sourceId, tokensB: 100 }],
        totalTokensB: 100,
        syntheticShare: 0,
      },
      objectiveWeights: {
        knowledge: 0.25,
        reasoning: 0.25,
        coding: 0.25,
        alignment: 0.25,
      },
      allocationPolicyId: 'weighted-idle',
    },
    allocationSharePercent: 100,
  } as PlayerAction;
}

describe('v0.6 acquired data sources become provenance-aware corpus assets', () => {
  it('injects the five deeply frozen v0.6 source profiles into the pure adapter', () => {
    const rules = resolveRuleset(LEGACY_V06_RULESET_ID);
    const profiles = rules.dataEconomy.acquiredSourceProfiles;

    expect(profiles).toEqual(EXPECTED_PROFILE_RULES);
    expect(Object.isFrozen(profiles)).toBe(true);
    for (const profile of Object.values(profiles)) {
      expect(Object.isFrozen(profile)).toBe(true);
    }

    const injectedProfiles = {
      ...profiles,
      codeArchive: {
        provenance: 'user' as const,
        domain: 'interaction' as const,
        tokensB: 321,
        freshness: 0.42,
        consentQuality: 0.73,
      },
    };
    const state = createInitialState(606_900, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const result = reconcileAcquiredDataSourceCorpus(
      actorData(state, 'player').corpus,
      ['codeArchive'],
      injectedProfiles,
    );

    expect(result.slices).toEqual([
      {
        sourceId: 'codeArchive',
        ...injectedProfiles.codeArchive,
        quality: findDataSource('codeArchive')?.dataQualityFactor,
      },
    ]);
  });

  it('purely maps every durable legacy source ID to one canonical domain slice', () => {
    const state = createInitialState(606_901, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const source = {
      ...structuredClone(actorData(state, 'player').corpus),
      slices: [
        {
          sourceId: 'existing-user-data',
          provenance: 'user' as const,
          domain: 'interaction' as const,
          tokensB: 3,
          quality: 0.9,
          freshness: 1,
          consentQuality: 0.95,
        },
        {
          sourceId: 'codeArchive',
          provenance: 'public' as const,
          domain: 'general' as const,
          tokensB: 1,
          quality: 0.1,
          freshness: 0.1,
          consentQuality: 0.1,
        },
        {
          sourceId: 'codeArchive',
          provenance: 'public' as const,
          domain: 'general' as const,
          tokensB: 2,
          quality: 0.2,
          freshness: 0.2,
          consentQuality: 0.2,
        },
      ],
    };
    const before = structuredClone(source);

    const result = reconcileAcquiredDataSourceCorpus(
      source,
      SOURCE_PROFILES.map(([sourceId]) => sourceId).reverse(),
      resolveRuleset(LEGACY_V06_RULESET_ID).dataEconomy.acquiredSourceProfiles,
    );

    expect(source).toEqual(before);
    expect(result).not.toBe(source);
    expect(result.slices.filter((slice) =>
      slice.sourceId === 'existing-user-data')).toEqual([
      source.slices[0],
    ]);
    expect(result.slices.filter((slice) =>
      SOURCE_PROFILES.some(([sourceId]) => sourceId === slice.sourceId),
    )).toHaveLength(SOURCE_PROFILES.length);

    for (const [sourceId, provenance, domain] of SOURCE_PROFILES) {
      const slices = result.slices.filter((slice) => slice.sourceId === sourceId);
      expect(slices).toHaveLength(1);
      expect(slices[0]).toMatchObject({
        sourceId,
        provenance,
        domain,
        quality: findDataSource(sourceId)?.dataQualityFactor,
      });
      expect(slices[0]?.tokensB).toBeGreaterThan(0);
      expect(slices[0]?.freshness).toBeGreaterThan(0);
      expect(slices[0]?.consentQuality).toBeGreaterThan(0);
    }
  });

  it('hydrates pre-owned sources without charging or applying acquisition effects twice', () => {
    const state = createInitialState(606_902, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    state.dataSources = ['codeArchive'];
    const snapshot = structuredClone(state);
    const before = {
      cash: state.company.cash,
      trust: state.company.trust,
      dataQuality: state.research.multipliers.dataQuality,
    };

    const hydrated = applyActions(state, []);

    expect(state).toEqual(snapshot);
    expect(acquiredSlice(hydrated.state, 'player', 'codeArchive')).toHaveLength(1);
    expect({
      cash: hydrated.state.company.cash,
      trust: hydrated.state.company.trust,
      dataQuality: hydrated.state.research.multipliers.dataQuality,
    }).toEqual(before);
    expect(hydrated.state.accrual.contributions.cash).toBeUndefined();

    const duplicate = applyActions(hydrated.state, [
      { type: 'acquireDataSource', sourceId: 'codeArchive' },
    ]);
    expect(acquiredSlice(duplicate.state, 'player', 'codeArchive')).toHaveLength(1);
    expect(duplicate.warnings).toEqual([
      'acquireDataSource rejected: already acquired codeArchive',
    ]);
    expect(duplicate.state.company.cash).toBe(before.cash);
    expect(duplicate.state.research.multipliers.dataQuality).toBe(
      before.dataQuality,
    );
  });

  it('uses one canonical acquisition path for player and rival, then survives save and reload', () => {
    const state = createInitialState(606_903, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const snapshot = structuredClone(state);
    const rival = state.rivals[0]!;
    const action: PlayerAction = {
      type: 'acquireDataSource',
      sourceId: 'publisherDeal',
    };

    const player = applyActions(state, [action]);
    const competitor = applyRivalActions(state, rival.id, [action]);

    expect(state).toEqual(snapshot);
    expect(player.actorActions[0]).toMatchObject({
      actorId: 'player',
      origin: 'player',
      outcome: 'accepted',
    });
    expect(competitor.actorActions[0]).toMatchObject({
      actorId: rival.id,
      origin: 'rival',
      outcome: 'accepted',
    });
    expect(acquiredSlice(player.state, 'player', 'publisherDeal')).toEqual(
      acquiredSlice(competitor.state, rival.id, 'publisherDeal'),
    );
    expect(competitor.state.rivals[0]?.dataSources).toContain('publisherDeal');

    const serialized = JSON.stringify(
      createSaveEnvelope(
        player.state,
        { reports: [] },
        '2026-08-12T20:00:00.000Z',
      ),
    );
    const loaded = migrateSave(JSON.parse(serialized));
    expect(acquiredSlice(loaded.state, 'player', 'publisherDeal')).toEqual(
      acquiredSlice(player.state, 'player', 'publisherDeal'),
    );
    expect(loaded.state.dataSources).toEqual(['publisherDeal']);
  });

  it('lets the selected acquired source change the next v0.6 training run', () => {
    const state = createInitialState(606_904, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const acquired = runDay(state, [
      { type: 'acquireDataSource', sourceId: 'codeArchive' },
      {
        type: 'setCorpusSelection',
        selectedSourceIds: ['codeArchive'],
        curationStrength: 0.8,
      },
    ]);
    const actor = actorData(acquired.state, 'player');

    expect(actor.latestCorpusQuality).toMatchObject({
      labId: 'player',
      selectedSourceIds: ['codeArchive'],
    });
    const started = applyActions(acquired.state, [richPlan('codeArchive')]);

    expect(started.warnings).toEqual([]);
    expect(started.actorActions[0]).toMatchObject({ outcome: 'accepted' });
    expect(started.state.trainingRuns[0]?.datasetEvidence).toMatchObject({
      selection: {
        slices: [{ corpusId: 'codeArchive', tokensB: 100 }],
      },
    });
    expect(
      started.state.trainingRuns[0]?.datasetEvidence?.dataQualityFactor,
    ).toBeGreaterThan(1);
    expect(started.state.models.at(-1)?.dataQuality).toBe(
      started.state.trainingRuns[0]?.datasetEvidence?.dataQualityFactor,
    );
  });

  it('keeps the exact v0.5 acquisition path free of v0.6 corpus effects', () => {
    const state = createInitialState(606_905, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    state.rulesetId = LEGACY_V05_RULESET_ID;
    const beforeActor = structuredClone(actorData(state, 'player'));
    const source = findDataSource('codeArchive');
    if (!source) throw new Error('Missing codeArchive fixture');

    const result = applyActions(state, [
      { type: 'acquireDataSource', sourceId: 'codeArchive' },
    ]);

    expect(actorData(result.state, 'player')).toEqual(beforeActor);
    expect(result.state.dataSources).toEqual(['codeArchive']);
    expect(result.state.company.cash).toBe(state.company.cash - source.cost);
    expect(result.state.research.multipliers.dataQuality).toBe(
      state.research.multipliers.dataQuality * source.dataQualityFactor,
    );
  });
});

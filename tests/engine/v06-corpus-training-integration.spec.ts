import { describe, expect, it } from 'vitest';
import { capabilityFromCompute } from '../../src/engine/_scaling';
import { createRivalModelLabStartAction } from '../../src/engine/ai/RivalModelLabPlanner';
import {
  LEGACY_V05_RULESET_ID,
  LEGACY_V06_RULESET_ID,
  resolveRuleset,
} from '../../src/engine/core/rules';
import {
  completeModelLabRun,
  prepareModelLabRun,
  recordModelLabProgress,
  type PrepareModelLabRunInput,
  type PrepareModelLabRunResult,
} from '../../src/engine/modelLab/ModelLaboratory';
import * as modelLabCatalogs from '../../src/engine/modelLab/catalogs';
import {
  applyActions,
  applyRivalActions,
} from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { CorpusDescriptor } from '../../src/engine/training/DatasetSelectionResolver';
import type { TrainingPlan } from '../../src/engine/training/contracts';
import type {
  ActorDataEconomyState,
  GameState,
  PlayerAction,
} from '../../src/engine/types';

type AcquiredSourceIdentityRules = Readonly<
  Record<(typeof ACQUIRED_SOURCE_IDENTITY_CASES)[number]['sourceId'], string>
>;

type ActorCorpusAdapter = (
  actor: ActorDataEconomyState,
  acquiredSourceIdentities?: AcquiredSourceIdentityRules,
) => readonly CorpusDescriptor[];

type V06PrepareInput = PrepareModelLabRunInput & {
  readonly actorData?: ActorDataEconomyState;
};

type ActorOwnedCorpusCapabilityIsRequired =
  {} extends Pick<PrepareModelLabRunInput, 'actorOwnedCorpusEnabled'>
    ? false
    : true;

const ACTOR_OWNED_CORPUS_CAPABILITY_IS_REQUIRED: ActorOwnedCorpusCapabilityIsRequired =
  true;

type V06RivalPlannerInput = Parameters<
  typeof createRivalModelLabStartAction
>[0] & {
  readonly actorData?: ActorDataEconomyState;
};

const V06_RULES = resolveRuleset({
  rulesetId: LEGACY_V06_RULESET_ID,
  difficultyId: 'challenger',
});
const LEGACY_RULES = resolveRuleset({
  rulesetId: LEGACY_V05_RULESET_ID,
  difficultyId: 'challenger',
});

const ACQUIRED_SOURCE_IDENTITY_CASES = [
  { sourceId: 'refinedCrawl', canonicalCorpusId: 'refined-web' },
  { sourceId: 'codeArchive', canonicalCorpusId: 'licensed-code' },
  { sourceId: 'publisherDeal', canonicalCorpusId: 'publisher-text' },
  {
    sourceId: 'scientificCorpus',
    canonicalCorpusId: 'scientific-literature',
  },
  { sourceId: 'interactionLogs', canonicalCorpusId: 'conversation-mix' },
] as const;

function actorCorpusAdapter(): ActorCorpusAdapter {
  const adapter = (
    modelLabCatalogs as typeof modelLabCatalogs & {
      resolveActorModelLabCorpusDescriptors?: ActorCorpusAdapter;
    }
  ).resolveActorModelLabCorpusDescriptors;
  if (!adapter) {
    throw new Error(
      'Expected a pure resolveActorModelLabCorpusDescriptors adapter.',
    );
  }
  return adapter;
}

function actorData(
  actorId = 'player',
  overrides: Partial<ActorDataEconomyState> = {},
): ActorDataEconomyState {
  return {
    actorId,
    subscriptionPlans: [],
    subscriptionPriceChanges: [],
    corpus: {
      labId: actorId,
      policy: {
        id: `${actorId}-opt-in-retention`,
        retention: 'opt-in-retention',
      },
      slices: [
        {
          sourceId: 'fresh-user-feedback',
          provenance: 'user',
          domain: 'interaction',
          tokensB: 40,
          quality: 1.2,
          freshness: 1,
          consentQuality: 0.95,
        },
        {
          sourceId: 'synthetic:reasoning-loop',
          provenance: 'synthetic',
          domain: 'reasoning',
          tokensB: 60,
          quality: 0.8,
          freshness: 0.9,
          consentQuality: 1,
        },
        {
          sourceId: 'unselected-private-archive',
          provenance: 'licensed',
          domain: 'general',
          tokensB: 100,
          quality: 1.8,
          freshness: 0.8,
          consentQuality: 1,
        },
      ],
    },
    corpusSelection: {
      selectedSourceIds: [
        'synthetic:reasoning-loop',
        'fresh-user-feedback',
      ],
      curationStrength: 0.5,
    },
    syntheticPrograms: [],
    nextSubscriptionPlanSequence: 1,
    nextSyntheticProgramSequence: 1,
    latestCorpusQuality: {
      labId: actorId,
      selectedSourceIds: [
        'fresh-user-feedback',
        'synthetic:reasoning-loop',
      ],
      totalTokensB: 100,
      realTokensB: 40,
      syntheticTokensB: 60,
      usableTokensB: 80,
      baseQuality: 0.96,
      usableQuality: 0.72,
      freshness: 0.94,
      consentQuality: 0.98,
      collapseRisk: 0.4,
      reasons: [],
    },
    ...overrides,
  };
}

function dynamicPlan(
  corpusId = 'fresh-user-feedback',
  tokensB = 20,
): TrainingPlan {
  return {
    id: `plan-${corpusId}`,
    architectureId: 'balanced-dense',
    parameterCountB: 10,
    tokenBudgetB: tokensB,
    computeBudgetGpuDays: 1_000,
    dataset: {
      slices: [{ corpusId, tokensB }],
      totalTokensB: tokensB,
      syntheticShare: corpusId.startsWith('synthetic:') ? 1 : 0,
    },
    objectiveWeights: {
      knowledge: 0.25,
      reasoning: 0.25,
      coding: 0.25,
      alignment: 0.25,
    },
    allocationPolicyId: 'weighted-idle',
  };
}

function staticPlan(): TrainingPlan {
  return dynamicPlan('public-web', 200);
}

function compatibilityScalingLaw(
  rules = V06_RULES,
): PrepareModelLabRunInput['compatibilityScalingLaw'] {
  return {
    estimate(input) {
      return capabilityFromCompute(
        input.computeBudgetGpuDays,
        input.algorithmicEfficiency,
        input.dataQuality,
        input.parameterCountB,
        rules.training,
      );
    },
  };
}

function prepare(
  input: V06PrepareInput,
): PrepareModelLabRunResult {
  return prepareModelLabRun(input as PrepareModelLabRunInput);
}

function preparation(
  plan: TrainingPlan,
  data: ActorDataEconomyState | undefined,
  overrides: Partial<V06PrepareInput> = {},
): PrepareModelLabRunResult {
  return prepare({
    actorId: data?.actorId ?? 'player',
    runSequence: 1,
    plan,
    acquiredCorpusIds: [],
    actorOwnedCorpusEnabled:
      V06_RULES.users.enabled && V06_RULES.dataEconomy.enabled,
    algorithmicEfficiency: 1,
    rulesetId: LEGACY_V06_RULESET_ID,
    seed: 606_801,
    rules: V06_RULES.modelLab,
    acquiredSourceModelLabCorpusIds:
      V06_RULES.dataEconomy.acquiredSourceModelLabCorpusIds,
    compatibilityScalingLaw: compatibilityScalingLaw(),
    actorData: data,
    ...overrides,
  });
}

function preparedOrThrow(result: PrepareModelLabRunResult) {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.messages.join(' '));
  return result;
}

function richStart(plan: TrainingPlan): PlayerAction {
  return {
    type: 'startPretrain',
    name: 'Dynamic Corpus Model',
    plan,
    allocationSharePercent: 100,
  } as PlayerAction;
}

function replaceActorData(
  state: GameState,
  replacement: ActorDataEconomyState,
): void {
  const index = state.dataEconomy.actors.findIndex(
    (candidate) => candidate.actorId === replacement.actorId,
  );
  if (index < 0) throw new Error(`Missing actor ${replacement.actorId}`);
  state.dataEconomy.actors[index] = structuredClone(replacement);
}

function expectDeepFrozen(value: unknown): void {
  if (value === null || typeof value !== 'object') return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value as Record<string, unknown>)) {
    expectDeepFrozen(child);
  }
}

describe('v0.6 selected corpora in the model laboratory', () => {
  it('requires every direct preparation caller to state actor-corpus authority', () => {
    expect(ACTOR_OWNED_CORPUS_CAPABILITY_IS_REQUIRED).toBe(true);
  });

  it('uses exact selected acquired-source authority in v0.6 without exposing its legacy alias twice', () => {
    const acquired = actorData('player', {
      corpus: {
        labId: 'player',
        policy: {
          id: 'player-opt-in-retention',
          retention: 'opt-in-retention',
        },
        slices: [
          {
            sourceId: 'codeArchive',
            provenance: 'licensed',
            domain: 'code',
            tokensB: 8_000,
            quality: 1.15,
            freshness: 0.8,
            consentQuality: 1,
          },
        ],
      },
      corpusSelection: {
        selectedSourceIds: [],
        curationStrength: 0.5,
      },
      latestCorpusQuality: undefined,
    });

    const unselected = modelLabCatalogs.resolveModelLabCorpusAccess(
      ['codeArchive'],
      acquired,
    );
    expect(unselected.ownedCorpusIds).toEqual(['public-web']);
    expect(unselected.ownedCorpusIds).not.toContain('licensed-code');
    expect(unselected.ownedCorpusIds).not.toContain('codeArchive');

    acquired.corpusSelection = {
      selectedSourceIds: ['codeArchive'],
      curationStrength: 0.5,
    };
    acquired.latestCorpusQuality = {
      labId: 'player',
      selectedSourceIds: ['codeArchive'],
      totalTokensB: 8_000,
      realTokensB: 8_000,
      syntheticTokensB: 0,
      usableTokensB: 7_200,
      baseQuality: 1.15,
      usableQuality: 1.035,
      freshness: 0.8,
      consentQuality: 1,
      collapseRisk: 0,
      reasons: [],
    };
    const selected = modelLabCatalogs.resolveModelLabCorpusAccess(
      ['codeArchive'],
      acquired,
    );
    expect(selected.ownedCorpusIds).toEqual(['public-web', 'codeArchive']);
    expect(selected.ownedCorpusIds).not.toContain('licensed-code');

    const legacy = modelLabCatalogs.resolveModelLabCorpusAccess([
      'codeArchive',
    ]);
    expect(legacy.ownedCorpusIds).toEqual(['public-web', 'licensed-code']);
  });

  it('preserves source-domain benchmark and segment identity after settled quality is applied', () => {
    const selectedActor = (
      sourceId: string,
      domain: 'code' | 'general',
    ): ActorDataEconomyState =>
      actorData('player', {
        corpus: {
          labId: 'player',
          policy: {
            id: 'player-opt-in-retention',
            retention: 'opt-in-retention',
          },
          slices: [
            {
              sourceId,
              provenance: 'licensed',
              domain,
              tokensB: 100,
              quality: 1,
              freshness: 1,
              consentQuality: 1,
            },
          ],
        },
        corpusSelection: {
          selectedSourceIds: [sourceId],
          curationStrength: 0.5,
        },
        latestCorpusQuality: {
          labId: 'player',
          selectedSourceIds: [sourceId],
          totalTokensB: 100,
          realTokensB: 100,
          syntheticTokensB: 0,
          usableTokensB: 100,
          baseQuality: 1,
          usableQuality: 1,
          freshness: 1,
          consentQuality: 1,
          collapseRisk: 0,
          reasons: [],
        },
      });
    const code = selectedActor('codeArchive', 'code');
    const general = selectedActor('neutral-general', 'general');
    const codeDescriptor = actorCorpusAdapter()(code)[0]!;
    const generalDescriptor = actorCorpusAdapter()(general)[0]!;

    expect(codeDescriptor.benchmarkBias?.coding).toBe(1.15);
    expect(codeDescriptor.segmentBias?.developers).toBe(1.25);
    expect(generalDescriptor.benchmarkBias?.coding ?? 1).toBe(1);
    expect(generalDescriptor.segmentBias?.developers ?? 1).toBe(1);

    const codePrepared = preparedOrThrow(
      preparation(dynamicPlan('codeArchive', 20), code),
    );
    const generalPrepared = preparedOrThrow(
      preparation(dynamicPlan('neutral-general', 20), general),
    );
    expect(codePrepared.datasetEvidence.benchmarkBias.coding).toBeGreaterThan(
      generalPrepared.datasetEvidence.benchmarkBias.coding,
    );
    expect(codePrepared.datasetEvidence.segmentBias.developers).toBeGreaterThan(
      generalPrepared.datasetEvidence.segmentBias.developers,
    );
  });

  it.each(ACQUIRED_SOURCE_IDENTITY_CASES)(
    'preserves $sourceId exact benchmark and segment identity from its versioned profile',
    ({ sourceId, canonicalCorpusId }) => {
      const profile =
        V06_RULES.dataEconomy.acquiredSourceProfiles[sourceId];
      const identityRules =
        V06_RULES.dataEconomy.acquiredSourceModelLabCorpusIds;
      const source = actorData('player', {
        corpus: {
          labId: 'player',
          policy: {
            id: 'player-opt-in-retention',
            retention: 'opt-in-retention',
          },
          slices: [
            {
              sourceId,
              provenance: profile.provenance,
              domain: profile.domain,
              tokensB: 100,
              quality: 1,
              freshness: 1,
              consentQuality: 1,
            },
          ],
        },
        corpusSelection: {
          selectedSourceIds: [sourceId],
          curationStrength: 0.5,
        },
        latestCorpusQuality: {
          labId: 'player',
          selectedSourceIds: [sourceId],
          totalTokensB: 100,
          realTokensB: 100,
          syntheticTokensB: 0,
          usableTokensB: 100,
          baseQuality: 1,
          usableQuality: 1,
          freshness: 1,
          consentQuality: 1,
          collapseRisk: 0,
          reasons: [],
        },
      });
      const canonical = modelLabCatalogs.MODEL_LAB_CORPUS_CATALOG.find(
        (descriptor) => descriptor.id === canonicalCorpusId,
      );

      expect(canonical).toBeDefined();
      expect(identityRules?.[sourceId]).toBe(canonicalCorpusId);
      expect(Object.isFrozen(identityRules)).toBe(true);
      expect(actorCorpusAdapter()(source, identityRules)[0]).toMatchObject({
        id: sourceId,
        benchmarkBias: canonical?.benchmarkBias,
        segmentBias: canonical?.segmentBias,
      });
    },
  );

  it('maps only selected actor sources to detached exact-ID descriptors', () => {
    const source = structuredClone(actorData());
    const before = structuredClone(source);

    const descriptors = actorCorpusAdapter()(source);

    expect(source).toEqual(before);
    expect(descriptors.map((descriptor) => descriptor.id)).toEqual([
      'fresh-user-feedback',
      'synthetic:reasoning-loop',
    ]);
    expect(descriptors.map((descriptor) => descriptor.id)).not.toContain(
      'unselected-private-archive',
    );
    expect(descriptors).toEqual([
      expect.objectContaining({
        id: 'fresh-user-feedback',
        availableTokensB: 32,
        dataQualityFactor: 0.9,
      }),
      expect.objectContaining({
        id: 'synthetic:reasoning-loop',
        availableTokensB: 48,
        dataQualityFactor: 0.6,
      }),
    ]);
    expectDeepFrozen(descriptors);
  });

  it('lets each run allocate a selected source and snapshots only that exact provenance', () => {
    const data = actorData();
    const plan = dynamicPlan('fresh-user-feedback', 20);
    const prepared = preparedOrThrow(preparation(plan, data));

    expect(prepared.datasetEvidence).toMatchObject({
      selection: plan.dataset,
      dataQualityFactor: 0.9,
    });
    expect(prepared.datasetEvidence.selection.slices).toEqual([
      { corpusId: 'fresh-user-feedback', tokensB: 20 },
    ]);

    const record = recordModelLabProgress(
      prepared.checkpointRecord,
      plan.computeBudgetGpuDays,
      V06_RULES.modelLab,
    );
    const identity = completeModelLabRun({
      record,
      seed: 606_802,
      plan: prepared.plan,
      datasetEvidence: prepared.datasetEvidence,
      rulesetId: LEGACY_V06_RULESET_ID,
      rules: V06_RULES.modelLab,
    }).identity;
    expect(identity.provenance.dataset.slices).toEqual([
      { corpusId: 'fresh-user-feedback', tokensB: 20 },
    ]);

    const unselected = preparation(
      dynamicPlan('unselected-private-archive', 20),
      data,
    );
    expect(unselected.ok).toBe(false);
    if (!unselected.ok) {
      expect(unselected.messages.join(' ')).toMatch(/own|catalog|available/i);
    }
  });

  it('applies usable quality with collapse already included exactly once', () => {
    const source = actorData('player', {
      corpus: {
        labId: 'player',
        policy: {
          id: 'player-opt-in-retention',
          retention: 'opt-in-retention',
        },
        slices: [
          {
            sourceId: 'collapse-tested',
            provenance: 'synthetic',
            domain: 'reasoning',
            tokensB: 100,
            quality: 1,
            freshness: 0.8,
            consentQuality: 1,
          },
        ],
      },
      corpusSelection: {
        selectedSourceIds: ['collapse-tested'],
        curationStrength: 0.4,
      },
      latestCorpusQuality: {
        labId: 'player',
        selectedSourceIds: ['collapse-tested'],
        totalTokensB: 100,
        realTokensB: 0,
        syntheticTokensB: 100,
        usableTokensB: 80,
        baseQuality: 1,
        usableQuality: 0.6,
        freshness: 0.8,
        consentQuality: 1,
        collapseRisk: 0.4,
        reasons: [],
      },
    });
    const healthy = structuredClone(source);
    healthy.latestCorpusQuality = {
      ...healthy.latestCorpusQuality!,
      usableTokensB: 100,
      usableQuality: 1,
      collapseRisk: 0,
    };
    const collapsed = preparedOrThrow(
      preparation(dynamicPlan('collapse-tested', 20), source),
    );
    const baseline = preparedOrThrow(
      preparation(dynamicPlan('collapse-tested', 20), healthy),
    );

    // usableQuality already contains the collapse reason factor. Applying
    // collapse again would produce 0.36 instead of this exact 0.6.
    expect(collapsed.datasetEvidence.dataQualityFactor).toBe(0.6);
    expect(collapsed.datasetEvidence.dataQualityFactor).not.toBeCloseTo(0.36);
    expect(collapsed.projection.p50.knowledge).toBeLessThan(
      baseline.projection.p50.knowledge,
    );
  });

  it('gives zero or stale-unselected actor data no training effect', () => {
    const zero = actorData('player', {
      corpusSelection: {
        selectedSourceIds: ['fresh-user-feedback'],
        curationStrength: 0.5,
      },
      latestCorpusQuality: {
        labId: 'player',
        selectedSourceIds: ['fresh-user-feedback'],
        totalTokensB: 40,
        realTokensB: 40,
        syntheticTokensB: 0,
        usableTokensB: 0,
        baseQuality: 1.2,
        usableQuality: 0,
        freshness: 1,
        consentQuality: 0.95,
        collapseRisk: 1,
        reasons: [],
      },
    });
    const stale = actorData('player', {
      corpusSelection: {
        selectedSourceIds: ['fresh-user-feedback'],
        curationStrength: 0.5,
      },
      latestCorpusQuality: {
        ...actorData().latestCorpusQuality!,
        selectedSourceIds: ['synthetic:reasoning-loop'],
      },
    });

    expect(actorCorpusAdapter()(zero)).toEqual([]);
    expect(actorCorpusAdapter()(stale)).toEqual([]);
    expect(preparation(dynamicPlan('fresh-user-feedback', 20), zero).ok).toBe(
      false,
    );

    const staticWithoutActor = preparedOrThrow(preparation(staticPlan(), undefined));
    const staticWithZero = preparedOrThrow(preparation(staticPlan(), zero));
    expect(staticWithZero.datasetEvidence).toEqual(
      staticWithoutActor.datasetEvidence,
    );
    expect(staticWithZero.projection).toEqual(staticWithoutActor.projection);
  });

  it('uses one substitutable law for player and rival without mutating either input', () => {
    const state = createInitialState(606_803, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const rival = state.rivals[0]!;
    state.company = structuredClone(rival.company);
    state.models = structuredClone(rival.models);
    state.trainingRuns = [];
    state.research = structuredClone(rival.research);
    state.nextTrainingRunSequence = 1;
    rival.trainingRuns = [];
    rival.nextTrainingRunSequence = 1;
    const playerData = actorData('player');
    const rivalData = actorData(rival.id);
    replaceActorData(state, playerData);
    replaceActorData(state, rivalData);
    const snapshot = structuredClone(state);
    const action = richStart(dynamicPlan());

    const playerResult = applyActions(state, [action]);
    const rivalResult = applyRivalActions(state, rival.id, [action]);

    expect(state).toEqual(snapshot);
    expect(playerResult.actorActions[0]).toMatchObject({
      actorId: 'player',
      origin: 'player',
      outcome: 'accepted',
    });
    expect(rivalResult.actorActions[0]).toMatchObject({
      actorId: rival.id,
      origin: 'rival',
      outcome: 'accepted',
    });
    const playerRun = playerResult.state.trainingRuns[0]!;
    const rivalRun = rivalResult.state.rivals[0]!.trainingRuns[0]!;
    expect(playerRun.datasetEvidence).toEqual(rivalRun.datasetEvidence);
    expect(playerRun.projection).toEqual(rivalRun.projection);
    expect(playerRun.datasetEvidence?.selection.slices[0]?.corpusId).toBe(
      'fresh-user-feedback',
    );
  });

  it('lets the autonomous rich-plan adapter choose selected actor corpus evidence', () => {
    const state = createInitialState(606_804, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const rival = state.rivals[0]!;
    const rules = resolveRuleset(state);
    const data = actorData(rival.id);
    const input: V06RivalPlannerInput = {
      actorId: rival.id,
      strategy: 'frontier',
      runSequence: 1,
      name: 'FM-Dynamic',
      doctrineParameterCountB: 40,
      doctrineComputeBudgetGpuDays: 2_000,
      algorithmicEfficiency: 1,
      doctrineDataQuality: 1,
      maximumRequestedGpus: 100,
      minimumTrainingDays: 45,
      fleetGpus: 220,
      acquiredDataSourceIds: [],
      trainingRules: rules.training,
      rules: rules.modelLab,
      actorData: data,
      acquiredSourceModelLabCorpusIds:
        rules.dataEconomy.acquiredSourceModelLabCorpusIds,
    };

    const action = createRivalModelLabStartAction(input);

    expect(action).toBeDefined();
    expect(action?.plan.dataset.slices[0]?.corpusId).toBe(
      'fresh-user-feedback',
    );
    expect(action?.plan.dataset.slices[0]?.corpusId).not.toBe('public-web');
  });

  it('keeps v0.5 static catalog preparation byte-for-byte exact', () => {
    const input: V06PrepareInput = {
      actorId: 'player',
      runSequence: 1,
      plan: staticPlan(),
      acquiredCorpusIds: [],
      actorOwnedCorpusEnabled: false,
      algorithmicEfficiency: 1,
      rulesetId: LEGACY_V05_RULESET_ID,
      seed: 606_805,
      rules: LEGACY_RULES.modelLab,
      compatibilityScalingLaw: compatibilityScalingLaw(LEGACY_RULES),
    };
    const withoutActor = preparedOrThrow(prepare(input));
    const withActor = preparedOrThrow(
      prepare({ ...input, actorData: actorData() }),
    );

    expect(withActor).toEqual(withoutActor);
    expect(withActor.datasetEvidence).toMatchObject({
      selection: staticPlan().dataset,
      dataQualityFactor: 1,
      benchmarkBias: {
        knowledge: 1,
        reasoning: 1,
        coding: 1,
        alignment: 1,
      },
      segmentBias: {
        developers: 1,
        enterprise: 1,
        massMarket: 1,
      },
    });
    expect(modelLabCatalogs.MODEL_LAB_CORPUS_CATALOG.map(({ id }) => id)).toEqual([
      'public-web',
      'refined-web',
      'licensed-code',
      'publisher-text',
      'scientific-literature',
      'conversation-mix',
    ]);
  });
});

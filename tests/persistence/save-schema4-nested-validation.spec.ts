import { describe, expect, it } from 'vitest';
import {
  applyActions,
  runDay,
} from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { GameState, PlayerAction } from '../../src/engine/types';
import {
  canonicalStateHash,
  createSaveEnvelope,
  migrateSave,
  SaveMigrationError,
} from '../../src/persistence/saveEnvelope';

type MutableRecord = Record<string, unknown>;

interface MutableEnvelope {
  schemaVersion: number;
  gameVersion: string;
  createdAtIso: string;
  state: MutableRecord;
  presentation: MutableRecord;
}

interface CorruptionCase {
  readonly name: string;
  readonly path: string;
  readonly hint: RegExp;
  corrupt(envelope: MutableEnvelope): void;
}

const CREATED_AT = '2026-08-12T18:00:00.000Z';

function record(value: unknown, path: string): MutableRecord {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Expected ${path} to be a record.`);
  }
  return value as MutableRecord;
}

function records(value: unknown, path: string): MutableRecord[] {
  if (!Array.isArray(value)) throw new Error(`Expected ${path} to be an array.`);
  value.forEach((entry, index) => record(entry, `${path}[${index}]`));
  return value as MutableRecord[];
}

function userMarket(envelope: MutableEnvelope): MutableRecord {
  return record(envelope.state.userMarket, 'state.userMarket');
}

function cohorts(envelope: MutableEnvelope): MutableRecord[] {
  return records(userMarket(envelope).cohorts, 'state.userMarket.cohorts');
}

function populations(envelope: MutableEnvelope): MutableRecord[] {
  return records(
    userMarket(envelope).segmentPopulations,
    'state.userMarket.segmentPopulations',
  );
}

function dataActors(envelope: MutableEnvelope): MutableRecord[] {
  const economy = record(envelope.state.dataEconomy, 'state.dataEconomy');
  return records(economy.actors, 'state.dataEconomy.actors');
}

function dataActor(
  envelope: MutableEnvelope,
  actorId = 'player',
): MutableRecord {
  const actor = dataActors(envelope).find(
    (candidate) => candidate.actorId === actorId,
  );
  if (!actor) throw new Error(`Missing data actor ${actorId}.`);
  return actor;
}

function subscriptionPlans(actor: MutableRecord): MutableRecord[] {
  return records(actor.subscriptionPlans, 'actor.subscriptionPlans');
}

function corpusSlices(actor: MutableRecord): MutableRecord[] {
  const corpus = record(actor.corpus, 'actor.corpus');
  return records(corpus.slices, 'actor.corpus.slices');
}

function syntheticPrograms(actor: MutableRecord): MutableRecord[] {
  return records(actor.syntheticPrograms, 'actor.syntheticPrograms');
}

function lifecycleState(): GameState {
  const source = createInitialState(64_004);
  source.company.gpus = 1_000;
  for (const rival of source.rivals) {
    rival.decision.nextDecisionDay = Number.MAX_SAFE_INTEGER;
  }

  const startProgram: PlayerAction = {
    type: 'startSyntheticDataProgram',
    generatorModelId: source.models[0]!.id,
    computePerDay: 12,
    cashPerDay: 24_000,
    curationProgramId: 'human-review',
  };
  const started = applyActions(source, [startProgram]);
  if (started.warnings.length > 0) {
    throw new Error(started.warnings.join(' '));
  }
  const firstDay = runDay(started.state, []);
  const actor = firstDay.state.dataEconomy.actors.find(
    (candidate) => candidate.actorId === 'player',
  );
  if (!actor || actor.corpus.slices.length < 2) {
    throw new Error('Expected settled user and synthetic corpus slices.');
  }

  const selectCorpus: PlayerAction = {
    type: 'setCorpusSelection',
    selectedSourceIds: actor.corpus.slices.map((slice) => slice.sourceId),
    curationStrength: 0.75,
  };
  const selected = applyActions(firstDay.state, [selectCorpus]);
  if (selected.warnings.length > 0) {
    throw new Error(selected.warnings.join(' '));
  }
  return runDay(selected.state, []).state;
}

const VALID_LIFECYCLE_STATE = lifecycleState();

function validEnvelope(): MutableEnvelope {
  return structuredClone(
    createSaveEnvelope(
      VALID_LIFECYCLE_STATE,
      { activeTab: 'users-data' },
      CREATED_AT,
    ),
  ) as unknown as MutableEnvelope;
}

const CORRUPTIONS: readonly CorruptionCase[] = [
  {
    name: 'negative cohort users',
    path: 'state.userMarket.cohorts[0].users',
    hint: /non-negative|users/i,
    corrupt(envelope) {
      cohorts(envelope)[0]!.users = -1;
    },
  },
  {
    name: 'NaN cohort users',
    path: 'state.userMarket.cohorts[0].users',
    hint: /finite|whole|users/i,
    corrupt(envelope) {
      cohorts(envelope)[0]!.users = Number.NaN;
    },
  },
  {
    name: 'weekly activity above monthly activity',
    path: 'state.userMarket.cohorts[0].active7d',
    hint: /active7d|active30d|weekly/i,
    corrupt(envelope) {
      const cohort = cohorts(envelope)[0]!;
      cohort.active7d = Number(cohort.active30d) + 1;
    },
  },
  {
    name: 'monthly activity above cohort users',
    path: 'state.userMarket.cohorts[0].active30d',
    hint: /active30d|users|monthly/i,
    corrupt(envelope) {
      const cohort = cohorts(envelope)[0]!;
      cohort.active30d = Number(cohort.users) + 1;
    },
  },
  {
    name: 'non-array activity buckets',
    path: 'state.userMarket.cohorts[0].activityBuckets',
    hint: /array|activity/i,
    corrupt(envelope) {
      cohorts(envelope)[0]!.activityBuckets = {};
    },
  },
  {
    name: 'negative activity bucket day',
    path: 'state.userMarket.cohorts[0].activityBuckets[0].day',
    hint: /day|whole|non-negative/i,
    corrupt(envelope) {
      const buckets = records(
        cohorts(envelope)[0]!.activityBuckets,
        'activityBuckets',
      );
      buckets[0]!.day = -1;
    },
  },
  {
    name: 'activity bucket users above cohort users',
    path: 'state.userMarket.cohorts[0].activityBuckets[0].users',
    hint: /bucket|users|cohort/i,
    corrupt(envelope) {
      const cohort = cohorts(envelope)[0]!;
      const buckets = records(cohort.activityBuckets, 'activityBuckets');
      buckets[0]!.users = Number(cohort.users) + 1;
    },
  },
  {
    name: 'duplicate cohort ID',
    path: 'state.userMarket.cohorts[1].id',
    hint: /duplicate|unique/i,
    corrupt(envelope) {
      const values = cohorts(envelope);
      values[1]!.id = values[0]!.id;
    },
  },
  {
    name: 'duplicate actor ID',
    path: 'state.dataEconomy.actors[1].actorId',
    hint: /duplicate|unique/i,
    corrupt(envelope) {
      const values = dataActors(envelope);
      values[1]!.actorId = values[0]!.actorId;
    },
  },
  {
    name: 'duplicate subscription plan ID',
    path: 'state.dataEconomy.actors[4].subscriptionPlans[1].id',
    hint: /duplicate|plan.*id|unique/i,
    corrupt(envelope) {
      const plans = subscriptionPlans(dataActor(envelope));
      plans[1]!.id = plans[0]!.id;
    },
  },
  {
    name: 'unknown cohort actor reference',
    path: 'state.userMarket.cohorts[0].labId',
    hint: /actor|lab|reference/i,
    corrupt(envelope) {
      cohorts(envelope)[0]!.labId = 'missing-lab';
    },
  },
  {
    name: 'unknown cohort model reference',
    path: 'state.userMarket.cohorts[0].modelId',
    hint: /model|reference/i,
    corrupt(envelope) {
      cohorts(envelope)[0]!.modelId = 'missing-model';
    },
  },
  {
    name: 'unknown cohort plan reference',
    path: 'state.userMarket.cohorts[0].subscriptionPlanId',
    hint: /plan|reference/i,
    corrupt(envelope) {
      cohorts(envelope)[0]!.subscriptionPlanId = 'missing-plan';
    },
  },
  {
    name: 'population conservation mismatch',
    path: 'state.userMarket.segmentPopulations[0]',
    hint: /conservation|assigned|unallocated|total/i,
    corrupt(envelope) {
      const population = populations(envelope)[0]!;
      population.unallocatedUsers = Number(population.unallocatedUsers) + 1;
    },
  },
  {
    name: 'stale cohort sequence',
    path: 'state.userMarket.nextCohortSequence',
    hint: /stale|sequence|cohort/i,
    corrupt(envelope) {
      userMarket(envelope).nextCohortSequence = 1;
    },
  },
  {
    name: 'stale subscription sequence',
    path: 'state.dataEconomy.actors[4].nextSubscriptionPlanSequence',
    hint: /stale|sequence|subscription/i,
    corrupt(envelope) {
      dataActor(envelope).nextSubscriptionPlanSequence = 3;
    },
  },
  {
    name: 'NaN corpus tokens',
    path: 'state.dataEconomy.actors[4].corpus.slices[0].tokensB',
    hint: /finite|positive|tokens/i,
    corrupt(envelope) {
      corpusSlices(dataActor(envelope))[0]!.tokensB = Number.NaN;
    },
  },
  {
    name: 'negative corpus quality',
    path: 'state.dataEconomy.actors[4].corpus.slices[0].quality',
    hint: /quality|positive|finite/i,
    corrupt(envelope) {
      corpusSlices(dataActor(envelope))[0]!.quality = -0.1;
    },
  },
  {
    name: 'corpus freshness above one',
    path: 'state.dataEconomy.actors[4].corpus.slices[0].freshness',
    hint: /freshness|between|one/i,
    corrupt(envelope) {
      corpusSlices(dataActor(envelope))[0]!.freshness = 1.1;
    },
  },
  {
    name: 'duplicate corpus source ID',
    path: 'state.dataEconomy.actors[4].corpus.slices[1].sourceId',
    hint: /duplicate|source.*id|unique/i,
    corrupt(envelope) {
      const slices = corpusSlices(dataActor(envelope));
      slices[1]!.sourceId = slices[0]!.sourceId;
    },
  },
  {
    name: 'unknown selected corpus source',
    path: 'state.dataEconomy.actors[4].corpusSelection.selectedSourceIds[0]',
    hint: /owned|source|selection/i,
    corrupt(envelope) {
      const selection = record(
        dataActor(envelope).corpusSelection,
        'corpusSelection',
      );
      selection.selectedSourceIds = ['missing-source'];
    },
  },
  {
    name: 'NaN corpus curation strength',
    path: 'state.dataEconomy.actors[4].corpusSelection.curationStrength',
    hint: /curation|finite|between/i,
    corrupt(envelope) {
      const selection = record(
        dataActor(envelope).corpusSelection,
        'corpusSelection',
      );
      selection.curationStrength = Number.NaN;
    },
  },
  {
    name: 'corpus actor mismatch',
    path: 'state.dataEconomy.actors[4].corpus.labId',
    hint: /actor|lab|match/i,
    corrupt(envelope) {
      record(dataActor(envelope).corpus, 'corpus').labId = 'another-lab';
    },
  },
  {
    name: 'usable corpus tokens above total tokens',
    path: 'state.dataEconomy.actors[4].latestCorpusQuality.usableTokensB',
    hint: /usable|total|tokens/i,
    corrupt(envelope) {
      const quality = record(
        dataActor(envelope).latestCorpusQuality,
        'latestCorpusQuality',
      );
      quality.usableTokensB = Number(quality.totalTokensB) + 1;
    },
  },
  {
    name: 'invalid synthetic compute budget',
    path: 'state.dataEconomy.actors[4].syntheticPrograms[0].computePerDay',
    hint: /compute|positive|finite/i,
    corrupt(envelope) {
      syntheticPrograms(dataActor(envelope))[0]!.computePerDay = 0;
    },
  },
  {
    name: 'unknown synthetic generator model',
    path: 'state.dataEconomy.actors[4].syntheticPrograms[0].generatorModelId',
    hint: /generator|model|reference/i,
    corrupt(envelope) {
      syntheticPrograms(dataActor(envelope))[0]!.generatorModelId =
        'missing-generator';
    },
  },
  {
    name: 'duplicate synthetic program ID',
    path: 'state.dataEconomy.actors[4].syntheticPrograms[1].id',
    hint: /duplicate|program.*id|unique/i,
    corrupt(envelope) {
      const programs = syntheticPrograms(dataActor(envelope));
      programs.push(structuredClone(programs[0]!));
    },
  },
  {
    name: 'stale synthetic program sequence',
    path: 'state.dataEconomy.actors[4].nextSyntheticProgramSequence',
    hint: /stale|sequence|synthetic/i,
    corrupt(envelope) {
      dataActor(envelope).nextSyntheticProgramSequence = 1;
    },
  },
];

describe('schema-4 nested user and data save validation', () => {
  it.each(CORRUPTIONS)('rejects $name with a useful path', (testCase) => {
    const source = validEnvelope();
    testCase.corrupt(source);
    const before = structuredClone(source);
    let failure: unknown;

    try {
      migrateSave(source);
    } catch (error) {
      failure = error;
    }

    expect(source).toEqual(before);
    expect(failure).toBeInstanceOf(SaveMigrationError);
    expect((failure as Error).message).toContain(testCase.path);
    expect((failure as Error).message).toMatch(testCase.hint);
  });

  it('round-trips a valid lifecycle save and replays the next day exactly', () => {
    const source = structuredClone(VALID_LIFECYCLE_STATE);
    const sourceBefore = structuredClone(source);
    const envelope = createSaveEnvelope(
      source,
      { activeTab: 'users-data' },
      CREATED_AT,
    );
    const serialized = JSON.parse(JSON.stringify(envelope)) as unknown;
    const serializedBefore = structuredClone(serialized);

    const restored = migrateSave(serialized);
    const persisted = envelope.state;

    expect(source).toEqual(sourceBefore);
    expect(serialized).toEqual(serializedBefore);
    expect(restored.state).toEqual(persisted);
    expect(restored.state).not.toBe(source);

    const direct = runDay(persisted, []);
    const resumed = runDay(restored.state, []);
    expect(canonicalStateHash(resumed.state)).toBe(
      canonicalStateHash(direct.state),
    );
    expect(resumed.userEconomy).toEqual(direct.userEconomy);
    expect(resumed.dataEconomy).toEqual(direct.dataEconomy);
  });
});

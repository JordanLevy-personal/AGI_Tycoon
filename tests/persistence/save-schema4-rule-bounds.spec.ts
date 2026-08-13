import { describe, expect, it } from 'vitest';
import { resolveRuleset } from '../../src/engine/core/rules';
import { applyActions, runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import {
  createSaveEnvelope,
  migrateSave,
  SaveMigrationError,
} from '../../src/persistence/saveEnvelope';

type MutableRecord = Record<string, unknown>;

const CREATED_AT = '2026-08-12T19:00:00.000Z';

function record(value: unknown, path: string): MutableRecord {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Expected ${path} to be a record.`);
  }
  return value as MutableRecord;
}

function records(value: unknown, path: string): MutableRecord[] {
  if (!Array.isArray(value)) throw new Error(`Expected ${path} to be an array.`);
  return value.map((entry, index) => record(entry, `${path}[${index}]`));
}

function validEnvelope(): MutableRecord {
  const source = createInitialState(606_981);
  for (const rival of source.rivals) {
    rival.decision.nextDecisionDay = Number.MAX_SAFE_INTEGER;
  }
  const repriced = applyActions(source, [
    { type: 'setPrice', modelId: source.models[0]!.id, price: 17 },
  ]);
  if (repriced.warnings.length > 0) {
    throw new Error(repriced.warnings.join(' '));
  }
  const settled = runDay(repriced.state, []).state;
  return structuredClone(
    createSaveEnvelope(settled, {}, CREATED_AT),
  ) as unknown as MutableRecord;
}

function state(envelope: MutableRecord): MutableRecord {
  return record(envelope.state, 'state');
}

function userMarket(envelope: MutableRecord): MutableRecord {
  return record(state(envelope).userMarket, 'state.userMarket');
}

function playerData(envelope: MutableRecord): MutableRecord {
  const economy = record(state(envelope).dataEconomy, 'state.dataEconomy');
  const actor = records(economy.actors, 'state.dataEconomy.actors').find(
    (candidate) => candidate.actorId === 'player',
  );
  if (!actor) throw new Error('Missing player data economy.');
  return actor;
}

interface RuleCorruption {
  readonly name: string;
  readonly path: string;
  readonly hint: RegExp;
  corrupt(envelope: MutableRecord): void;
}

const RULE_CORRUPTIONS: readonly RuleCorruption[] = [
  {
    name: 'cohort capacity above the resolved ruleset cap',
    path: 'state.userMarket.maximumCohorts',
    hint: /maximum|cohort|rules/i,
    corrupt(envelope) {
      userMarket(envelope).maximumCohorts =
        resolveRuleset(state(envelope) as never).users.population.maximumCohorts + 1;
    },
  },
  {
    name: 'extra data actor outside the current game actor registry',
    path: 'state.dataEconomy.actors[5].actorId',
    hint: /actor|registry|unknown/i,
    corrupt(envelope) {
      const economy = record(state(envelope).dataEconomy, 'state.dataEconomy');
      const actors = records(economy.actors, 'state.dataEconomy.actors');
      const extra = structuredClone(actors[0]!);
      extra.actorId = 'invented-lab';
      const corpus = record(extra.corpus, 'extra.corpus');
      corpus.labId = 'invented-lab';
      const policy = record(corpus.policy, 'extra.corpus.policy');
      policy.id = 'invented-lab-opt-in-retention';
      extra.subscriptionPlans = records(
        extra.subscriptionPlans,
        'extra.subscriptionPlans',
      ).map((plan, index) => ({
        ...plan,
        id: `invented-lab-subscription-${String(index + 1).padStart(6, '0')}`,
        actorId: 'invented-lab',
        dataPolicyId: 'invented-lab-opt-in-retention',
      }));
      extra.subscriptionPriceChanges = [];
      economy.actors = [...actors, extra];
    },
  },
  {
    name: 'coordinated ghost actor, cohort, plan, and corpus identities',
    path: 'state.dataEconomy.actors',
    hint: /actor|registry|current/i,
    corrupt(envelope) {
      const gameState = state(envelope);
      const market = userMarket(envelope);
      const economy = record(gameState.dataEconomy, 'state.dataEconomy');
      const actors = records(economy.actors, 'state.dataEconomy.actors');
      const actor = actors.find((candidate) => candidate.actorId === 'cheapmind');
      if (!actor) throw new Error('Missing CheapMind data actor.');

      actor.actorId = 'ghostlab';
      const corpus = record(actor.corpus, 'ghost actor corpus');
      corpus.labId = 'ghostlab';
      const policy = record(corpus.policy, 'ghost actor corpus policy');
      policy.id = `ghostlab-${String(policy.retention)}`;
      const latest = record(actor.latestCorpusQuality, 'ghost latest quality');
      latest.labId = 'ghostlab';
      for (const plan of records(actor.subscriptionPlans, 'ghost plans')) {
        plan.actorId = 'ghostlab';
        plan.dataPolicyId = `ghostlab-${String(policy.retention)}`;
      }
      for (const fact of records(
        actor.subscriptionPriceChanges,
        'ghost price changes',
      )) {
        fact.actorId = 'ghostlab';
      }
      for (const program of records(actor.syntheticPrograms, 'ghost programs')) {
        program.actorId = 'ghostlab';
      }
      for (const cohort of records(market.cohorts, 'state.userMarket.cohorts')) {
        if (cohort.labId === 'cheapmind') cohort.labId = 'ghostlab';
      }
    },
  },
  {
    name: 'segment population above the resolved segment cap',
    path: 'state.userMarket.segmentPopulations[0].totalUsers',
    hint: /population|maximum|rules/i,
    corrupt(envelope) {
      const market = userMarket(envelope);
      const population = records(
        market.segmentPopulations,
        'segmentPopulations',
      )[0]!;
      const segmentRules = resolveRuleset(state(envelope) as never).users.population
        .segments.find((candidate) => candidate.segmentId === population.segmentId);
      if (!segmentRules) throw new Error('Missing segment rules.');
      const delta = segmentRules.maximumUsers + 1 - Number(population.totalUsers);
      population.totalUsers = segmentRules.maximumUsers + 1;
      population.unallocatedUsers = Number(population.unallocatedUsers) + delta;
    },
  },
  {
    name: 'more activity buckets than the retention rule permits',
    path: 'state.userMarket.cohorts[0].activityBuckets',
    hint: /activity|bucket|maximum/i,
    corrupt(envelope) {
      const cohort = records(userMarket(envelope).cohorts, 'cohorts')[0]!;
      const maximum = resolveRuleset(state(envelope) as never).users.retention
        .activity.maximumBuckets;
      cohort.activityBuckets = Array.from({ length: maximum + 1 }, (_, day) => ({
        day,
        users: 0,
      }));
    },
  },
  {
    name: 'usage tail above the demand-law cap',
    path: 'state.userMarket.cohorts[0].usage.tailShape',
    hint: /tail|maximum|rules/i,
    corrupt(envelope) {
      const cohort = records(userMarket(envelope).cohorts, 'cohorts')[0]!;
      const usage = record(cohort.usage, 'cohort.usage');
      usage.tailShape =
        resolveRuleset(state(envelope) as never).users.demand.maximumTailShape + 1;
    },
  },
  {
    name: 'usage maximum that disagrees with the segment rules',
    path: 'state.userMarket.cohorts[0].usage.maximumTokensPerUser',
    hint: /usage|segment|rules/i,
    corrupt(envelope) {
      const cohort = records(userMarket(envelope).cohorts, 'cohorts')[0]!;
      const usage = record(cohort.usage, 'cohort.usage');
      usage.maximumTokensPerUser = 1_000_000_000_000;
    },
  },
  {
    name: 'corpus slice quality above the versioned law',
    path: 'state.dataEconomy.actors[4].corpus.slices[0].quality',
    hint: /quality|maximum|rules/i,
    corrupt(envelope) {
      const actor = playerData(envelope);
      const corpus = record(actor.corpus, 'corpus');
      const slice = records(corpus.slices, 'corpus.slices')[0]!;
      slice.quality =
        resolveRuleset(state(envelope) as never).dataEconomy.corpusQuality
          .maximumQuality + 1;
    },
  },
  {
    name: 'corpus inventory above the resolved durable slice cap',
    path: 'state.dataEconomy.actors[4].corpus.slices',
    hint: /corpus|slice|maximum/i,
    corrupt(envelope) {
      const actor = playerData(envelope);
      const corpus = record(actor.corpus, 'corpus');
      const slices = records(corpus.slices, 'corpus.slices');
      const template = slices[0]!;
      const maximum = resolveRuleset(state(envelope) as never).dataEconomy.limits
        .maximumCorpusSlices;
      corpus.slices = Array.from({ length: maximum + 1 }, (_, index) => ({
        ...structuredClone(template),
        sourceId: `bounded-source-${index}`,
      }));
      actor.corpusSelection = {
        selectedSourceIds: [],
        curationStrength: 0,
      };
      delete actor.latestCorpusQuality;
    },
  },
  {
    name: 'latest corpus quality above the versioned law',
    path: 'state.dataEconomy.actors[4].latestCorpusQuality.baseQuality',
    hint: /quality|maximum|rules/i,
    corrupt(envelope) {
      const actor = playerData(envelope);
      const quality = record(actor.latestCorpusQuality, 'latestCorpusQuality');
      const invalid =
        resolveRuleset(state(envelope) as never).dataEconomy.corpusQuality
          .maximumQuality + 1;
      quality.baseQuality = invalid;
      quality.usableQuality = invalid;
    },
  },
  {
    name: 'duplicate selected corpus source',
    path: 'state.dataEconomy.actors[4].corpusSelection.selectedSourceIds[1]',
    hint: /selection|duplicate|unique/i,
    corrupt(envelope) {
      const actor = playerData(envelope);
      const corpus = record(actor.corpus, 'corpus');
      const sourceId = String(records(corpus.slices, 'corpus.slices')[0]!.sourceId);
      const selection = record(actor.corpusSelection, 'corpusSelection');
      selection.selectedSourceIds = [sourceId, sourceId];
    },
  },
  {
    name: 'paid free-tier terms',
    path: 'state.dataEconomy.actors[4].subscriptionPlans[0].kind',
    hint: /free-tier|price|terms/i,
    corrupt(envelope) {
      const actor = playerData(envelope);
      const plan = records(actor.subscriptionPlans, 'subscriptionPlans')[0]!;
      plan.kind = 'free-tier';
      plan.pricePerMonth = 0;
      plan.overagePrice = 10;
    },
  },
  {
    name: 'arbitrary non-canonical plan policy identity',
    path: 'state.dataEconomy.actors[4].subscriptionPlans[0].dataPolicyId',
    hint: /policy|actor|retention/i,
    corrupt(envelope) {
      const plan = records(
        playerData(envelope).subscriptionPlans,
        'subscriptionPlans',
      )[0]!;
      plan.dataPolicyId = 'invented-policy';
    },
  },
  {
    name: 'too many active synthetic programs for the resolved rules',
    path: 'state.dataEconomy.actors[4].syntheticPrograms',
    hint: /synthetic|program|maximum/i,
    corrupt(envelope) {
      const actor = playerData(envelope);
      const programs = records(actor.syntheticPrograms, 'syntheticPrograms');
      const limit = resolveRuleset(state(envelope) as never).dataEconomy.limits
        .maximumActiveSyntheticPrograms;
      const template = programs[0]!;
      actor.syntheticPrograms = Array.from({ length: limit + 1 }, (_, index) => ({
        ...structuredClone(template),
        id: `player-synthetic-${String(index + 1).padStart(6, '0')}`,
      }));
      actor.nextSyntheticProgramSequence = limit + 2;
    },
  },
  {
    name: 'price fact effective day that does not match the successor',
    path: 'state.dataEconomy.actors[4].subscriptionPriceChanges[0].effectiveDay',
    hint: /effective|successor|start/i,
    corrupt(envelope) {
      const actor = playerData(envelope);
      const fact = records(
        actor.subscriptionPriceChanges,
        'subscriptionPriceChanges',
      )[0]!;
      fact.effectiveDay = Number(fact.effectiveDay) + 1;
    },
  },
  {
    name: 'non-finite price fact delta',
    path: 'state.dataEconomy.actors[4].subscriptionPriceChanges[0].fractionalPriceChange',
    hint: /fractional|finite|price/i,
    corrupt(envelope) {
      const actor = playerData(envelope);
      const fact = records(
        actor.subscriptionPriceChanges,
        'subscriptionPriceChanges',
      )[0]!;
      fact.fractionalPriceChange = Number.NaN;
    },
  },
  {
    name: 'price fact that disagrees with referenced plan terms',
    path: 'state.dataEconomy.actors[4].subscriptionPriceChanges[0].currentOveragePrice',
    hint: /overage|plan|match/i,
    corrupt(envelope) {
      const actor = playerData(envelope);
      const fact = records(
        actor.subscriptionPriceChanges,
        'subscriptionPriceChanges',
      )[0]!;
      fact.currentOveragePrice = Number(fact.currentOveragePrice) + 1;
    },
  },
];

describe('schema-4 versioned rule bounds', () => {
  it.each(RULE_CORRUPTIONS)('rejects $name', (testCase) => {
    const envelope = validEnvelope();
    testCase.corrupt(envelope);
    const before = structuredClone(envelope);
    let failure: unknown;

    try {
      migrateSave(envelope);
    } catch (error) {
      failure = error;
    }

    expect(envelope).toEqual(before);
    expect(failure).toBeInstanceOf(SaveMigrationError);
    expect((failure as Error).message).toContain(testCase.path);
    expect((failure as Error).message).toMatch(testCase.hint);
  });

  it('keeps an accepted corpus selection saveable before the next day tick', () => {
    const source = createInitialState(606_982);
    source.company.gpus = 1_000;
    for (const rival of source.rivals) {
      rival.decision.nextDecisionDay = Number.MAX_SAFE_INTEGER;
    }
    const started = applyActions(source, [
      {
        type: 'startSyntheticDataProgram',
        generatorModelId: source.models[0]!.id,
        computePerDay: 4,
        cashPerDay: 1_600,
      },
    ]);
    const settled = runDay(started.state, []).state;
    const actor = settled.dataEconomy.actors.find(
      (candidate) => candidate.actorId === 'player',
    );
    if (!actor || actor.corpus.slices.length < 2) {
      throw new Error('Expected user and synthetic corpus slices.');
    }
    const selectedSourceIds = [actor.corpus.slices[1]!.sourceId];

    const selected = applyActions(settled, [
      {
        type: 'setCorpusSelection',
        selectedSourceIds,
        curationStrength: 0.35,
      },
    ]);

    expect(selected.warnings).toEqual([]);
    expect(
      selected.state.dataEconomy.actors.find(
        (candidate) => candidate.actorId === 'player',
      )?.latestCorpusQuality?.selectedSourceIds,
    ).toEqual(selectedSourceIds);
    expect(() =>
      createSaveEnvelope(selected.state, {}, CREATED_AT),
    ).not.toThrow();
  });
});

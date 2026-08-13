import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ownershipBreakdown } from '../../src/engine/company/capTable';
import { V07_RULESET_ID } from '../../src/engine/core/rules';
import { createInitialState } from '../../src/engine/state';
import { TALENT_DOMAINS } from '../../src/engine/talent/contracts';
import type {
  Company,
  GameState,
  ResearchState,
} from '../../src/engine/types';
import {
  canonicalStateHash,
  createSaveEnvelope,
  migrateSave,
  SaveMigrationError,
} from '../../src/persistence/saveEnvelope';
import { SAVE_SCHEMA_VERSION } from '../../src/version';

type MutableRecord = Record<string, unknown>;

interface MutableEnvelope {
  schemaVersion: number;
  gameVersion: string;
  createdAtIso: string;
  state: MutableRecord;
  presentation: MutableRecord;
}

interface MutableActor {
  readonly id: string;
  readonly path: string;
  readonly company: MutableRecord;
  readonly research: MutableRecord;
}

interface CorruptionCase {
  readonly name: string;
  readonly path: string;
  readonly hint: RegExp;
  corrupt(envelope: MutableEnvelope): void;
}

const FIXTURE_URL = new URL(
  '../fixtures/saves/v0.6.0-alpha.1.json',
  import.meta.url,
);
const CREATED_AT = '2026-08-13T00:30:00.000Z';
const PROJECTED_TOTAL_COMMON_SHARES = 10_000_000;

const EMPTY_PORTFOLIO = {
  programs: [],
  effectFacts: [],
  nextProgramSequence: 1,
} as const;

const INERT_TALENT = {
  providerId: 'aggregate-v1',
  domains: TALENT_DOMAINS.map((domain) => ({
    domain,
    headcount: 0,
    quality: 1,
    capacityPerHead: 1,
    salaryPerHeadPerDay: 0,
  })),
  pendingHires: [],
  nextHireSequence: 1,
} as const;

function fixture(): unknown {
  return JSON.parse(readFileSync(FIXTURE_URL, 'utf8')) as unknown;
}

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

function mutableActors(envelope: MutableEnvelope): MutableActor[] {
  const player: MutableActor = {
    id: 'player',
    path: 'state',
    company: record(envelope.state.company, 'state.company'),
    research: record(envelope.state.research, 'state.research'),
  };
  const rivals = records(envelope.state.rivals, 'state.rivals').map(
    (rival, index): MutableActor => ({
      id: String(rival.id),
      path: `state.rivals[${index}]`,
      company: record(rival.company, `state.rivals[${index}].company`),
      research: record(rival.research, `state.rivals[${index}].research`),
    }),
  );
  return [player, ...rivals];
}

function mutableActor(
  envelope: MutableEnvelope,
  actorId = 'player',
): MutableActor {
  const actor = mutableActors(envelope).find(({ id }) => id === actorId);
  if (!actor) throw new Error(`Missing actor ${actorId}.`);
  return actor;
}

function nestedRecord(
  source: MutableRecord,
  key: string,
  path: string,
): MutableRecord {
  return record(source[key], `${path}.${key}`);
}

function portfolio(actor: MutableActor): MutableRecord {
  return nestedRecord(actor.research, 'portfolio', `${actor.path}.research`);
}

function talent(actor: MutableActor): MutableRecord {
  return nestedRecord(actor.company, 'talent', `${actor.path}.company`);
}

function capital(actor: MutableActor): MutableRecord {
  return nestedRecord(actor.company, 'capital', `${actor.path}.company`);
}

function capTable(actor: MutableActor): MutableRecord {
  return nestedRecord(capital(actor), 'capTable', `${actor.path}.company.capital`);
}

function validProgram(overrides: MutableRecord = {}): MutableRecord {
  return {
    id: 'player-research-000001',
    definitionId: 'architecture-recipes',
    definitionVersion: 1,
    createdDay: 1,
    cashBudgetPerDay: 0,
    computeBudgetPerDay: 0,
    requestedTalentCapacity: 0,
    progress: 0,
    active: false,
    status: 'planned',
    ...overrides,
  };
}

function installProgram(
  envelope: MutableEnvelope,
  overrides: MutableRecord = {},
): MutableRecord {
  const actorPortfolio = portfolio(mutableActor(envelope));
  const program = validProgram(overrides);
  actorPortfolio.programs = [program];
  actorPortfolio.nextProgramSequence = 2;
  return program;
}

function nativeV07Envelope(): MutableEnvelope {
  return structuredClone(
    createSaveEnvelope(
      createInitialState(75_005, { rulesetId: V07_RULESET_ID }),
      { activeTab: 'research' },
      CREATED_AT,
    ),
  ) as unknown as MutableEnvelope;
}

function stateActors(state: GameState): Array<{
  readonly id: string;
  readonly company: Company;
  readonly research: ResearchState;
}> {
  return [
    { id: 'player', company: state.company, research: state.research },
    ...state.rivals.map((rival) => ({
      id: rival.id,
      company: rival.company,
      research: rival.research,
    })),
  ];
}

function legacyProjection(state: GameState): unknown {
  const projected = structuredClone(state) as unknown as MutableRecord;
  const envelope = {
    schemaVersion: SAVE_SCHEMA_VERSION,
    gameVersion: '',
    createdAtIso: '',
    state: projected,
    presentation: {},
  } satisfies MutableEnvelope;
  for (const actor of mutableActors(envelope)) {
    delete actor.research.portfolio;
    delete actor.company.talent;
    delete actor.company.capital;
  }
  return projected;
}

function expectedCapital(ownershipFraction: number): unknown {
  const founderShares =
    PROJECTED_TOTAL_COMMON_SHARES * ownershipFraction;
  const legacyInvestorShares =
    PROJECTED_TOTAL_COMMON_SHARES - founderShares;
  return {
    stage: 'founder',
    capTable: {
      securityClasses: [{ id: 'common', kind: 'common' }],
      holdings: [
        {
          holderId: 'founder',
          securityClassId: 'common',
          shares: founderShares,
        },
        ...(legacyInvestorShares > 0
          ? [
              {
                holderId: 'legacy-investor',
                securityClassId: 'common',
                shares: legacyInvestorShares,
              },
            ]
          : []),
      ],
    },
    governance: {
      founderSeats: 1,
      investorSeats: 0,
      independentSeats: 0,
      protectedDecisions: [],
    },
    rounds: [],
    acceptedAgreements: [],
    nextRoundSequence: 1,
  };
}

const CORRUPTIONS: readonly CorruptionCase[] = [
  {
    name: 'one missing talent domain',
    path: 'state.company.talent.domains',
    hint: /talent|domain|complete|missing/i,
    corrupt(envelope) {
      const domains = records(
        talent(mutableActor(envelope)).domains,
        'state.company.talent.domains',
      );
      domains.pop();
    },
  },
  {
    name: 'a duplicate rival talent domain',
    path: 'state.rivals[0].company.talent.domains[1].domain',
    hint: /talent|domain|duplicate|unique/i,
    corrupt(envelope) {
      const rival = mutableActor(envelope, 'frontiermax');
      const domains = records(
        talent(rival).domains,
        'state.rivals[0].company.talent.domains',
      );
      domains[1]!.domain = domains[0]!.domain;
    },
  },
  {
    name: 'an unknown research definition reference',
    path: 'state.research.portfolio.programs[0].definitionId',
    hint: /research|definition|reference|unknown/i,
    corrupt(envelope) {
      installProgram(envelope, { definitionId: 'missing-definition' });
    },
  },
  {
    name: 'an orphan research effect fact',
    path: 'state.research.portfolio.effectFacts[0].sourceProgramId',
    hint: /effect|program|reference|unknown/i,
    corrupt(envelope) {
      portfolio(mutableActor(envelope)).effectFacts = [
        {
          sourceProgramId: 'missing-program',
          completedDay: 1,
          effect: {
            id: 'models.architecture-quality',
            operation: 'multiply',
            value: 1.1,
          },
        },
      ];
    },
  },
  {
    name: 'a stale research sequence',
    path: 'state.research.portfolio.nextProgramSequence',
    hint: /research|program|sequence|stale/i,
    corrupt(envelope) {
      installProgram(envelope);
      portfolio(mutableActor(envelope)).nextProgramSequence = 1;
    },
  },
  {
    name: 'a research cash budget above the rules bound',
    path: 'state.research.portfolio.programs[0].cashBudgetPerDay',
    hint: /research|cash|budget|maximum|bound/i,
    corrupt(envelope) {
      installProgram(envelope, { cashBudgetPerDay: 500_001 });
    },
  },
  {
    name: 'research progress above its definition bound',
    path: 'state.research.portfolio.programs[0].progress',
    hint: /research|progress|required|work|maximum|bound/i,
    corrupt(envelope) {
      installProgram(envelope, { progress: 101 });
    },
  },
  {
    name: 'a broken rival cap-table class reference',
    path: 'state.rivals[0].company.capital.capTable.holdings[0].securityClassId',
    hint: /capital|cap.?table|class|reference|unknown/i,
    corrupt(envelope) {
      const rival = mutableActor(envelope, 'frontiermax');
      records(
        capTable(rival).holdings,
        'state.rivals[0].company.capital.capTable.holdings',
      )[0]!.securityClassId = 'missing-class';
    },
  },
  {
    name: 'a non-positive capital share count',
    path: 'state.company.capital.capTable.holdings[0].shares',
    hint: /capital|cap.?table|shares|positive/i,
    corrupt(envelope) {
      records(
        capTable(mutableActor(envelope)).holdings,
        'state.company.capital.capTable.holdings',
      )[0]!.shares = 0;
    },
  },
  {
    name: 'a stale legacy ownership projection',
    path: 'state.company.ownershipFraction',
    hint: /ownership|projection|founder|cap.?table/i,
    corrupt(envelope) {
      mutableActor(envelope).company.ownershipFraction = 0.5;
    },
  },
];

describe('save schema 5 research, talent, and capital state', () => {
  it('immutably and idempotently projects every schema-4 actor without changing legacy mechanics', () => {
    expect(SAVE_SCHEMA_VERSION).toBe(5);
    const source = fixture();
    const before = structuredClone(source);
    const sourceState = record(record(source, 'source').state, 'source.state');

    const migrated = migrateSave(source);

    expect(source).toEqual(before);
    expect(migrated.schemaVersion).toBe(5);
    expect(migrated.state.rulesetId).toBe('v0.6.0');
    expect(legacyProjection(migrated.state)).toEqual(sourceState);

    const actors = stateActors(migrated.state);
    expect(actors.map(({ id }) => id)).toEqual([
      'player',
      'frontiermax',
      'cheapmind',
      'openforge',
      'enterpriseai',
    ]);
    for (const actor of actors) {
      expect(actor.research.portfolio).toEqual(EMPTY_PORTFOLIO);
      expect(actor.company.talent).toEqual(INERT_TALENT);
      expect(actor.company.capital).toEqual(
        expectedCapital(actor.company.ownershipFraction),
      );
      if (!actor.company.capital) {
        throw new Error(`${actor.id} is missing projected capital.`);
      }
      const founder = ownershipBreakdown(
        actor.company.capital.capTable,
      ).positions.find(({ holderId }) => holderId === 'founder');
      expect(founder?.ownershipFraction).toBeCloseTo(
        actor.company.ownershipFraction,
        12,
      );
    }

    const migratedAgain = migrateSave(migrated);
    expect(migratedAgain).toEqual(migrated);
    expect(migratedAgain).not.toBe(migrated);
    expect(migratedAgain.state).not.toBe(migrated.state);
  });

  it('round-trips a native v0.7 state without changing its deterministic state hash', () => {
    const state = createInitialState(75_006, { rulesetId: V07_RULESET_ID });
    const before = structuredClone(state);
    const envelope = createSaveEnvelope(
      state,
      { activeTab: 'research' },
      CREATED_AT,
    );
    const serialized = JSON.parse(JSON.stringify(envelope)) as unknown;
    const serializedBefore = structuredClone(serialized);

    const restored = migrateSave(serialized);

    expect(envelope.schemaVersion).toBe(5);
    expect(state).toEqual(before);
    expect(serialized).toEqual(serializedBefore);
    expect(restored.state).toEqual(state);
    expect(restored.state).not.toBe(state);
    expect(canonicalStateHash(restored.state)).toBe(canonicalStateHash(state));
  });

  it.each(CORRUPTIONS)('rejects $name with a useful path', (testCase) => {
    const source = nativeV07Envelope();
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
});

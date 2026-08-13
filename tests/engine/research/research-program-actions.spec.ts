import { describe, expect, it } from 'vitest';
import {
  setResearchProgramActive,
  setResearchProgramCashBudget,
  setResearchProgramComputeBudget,
  setResearchProgramRequestedTalent,
  startResearchProgram,
} from '../../../src/engine/research/ResearchProgramActions';
import type {
  ResearchEffectFact,
  ResearchPortfolioState,
  ResearchProgram,
  ResearchProgramDefinition,
  ResearchProgramRules,
} from '../../../src/engine/research/contracts';

const RULES: ResearchProgramRules = {
  baseDailyWork: 10,
  minimumTalentQualityFactor: 0.5,
  maximumTalentQualityFactor: 1.5,
  maximumPrograms: 4,
  maximumEffectFacts: 8,
  maximumProgramSequence: 5,
};

function definition(
  overrides: Partial<ResearchProgramDefinition> = {},
): ResearchProgramDefinition {
  return {
    id: 'architecture-recipes',
    version: 1,
    name: 'Architecture recipes',
    domain: 'architectures',
    prerequisiteDefinitionIds: [],
    requiredWork: 20,
    minimumCashPerDay: 10,
    usefulCashPerDay: 40,
    minimumComputePerDay: 2,
    usefulComputePerDay: 8,
    talent: {
      domain: 'architectures',
      minimumCapacity: 1,
      usefulCapacity: 4,
    },
    effects: [
      {
        id: 'models.architecture-quality',
        operation: 'multiply',
        value: 1.1,
      },
    ],
    ...overrides,
  };
}

const DEFINITIONS: readonly ResearchProgramDefinition[] = [
  definition({
    id: 'automation-research',
    name: 'Automation research',
    domain: 'automation',
    prerequisiteDefinitionIds: ['architecture-recipes'],
    talent: {
      domain: 'automation',
      minimumCapacity: 1,
      usefulCapacity: 4,
    },
    effects: [
      {
        id: 'automation.research-efficiency',
        operation: 'multiply',
        value: 1.2,
      },
    ],
  }),
  definition({
    id: 'data-pipeline',
    name: 'Data pipeline',
    domain: 'data',
    talent: { domain: 'data', minimumCapacity: 1, usefulCapacity: 4 },
    effects: [
      {
        id: 'data.corpus-quality',
        operation: 'multiply',
        value: 1.1,
      },
    ],
  }),
  definition(),
];

function program(overrides: Partial<ResearchProgram> = {}): ResearchProgram {
  return {
    id: 'player-research-000001',
    definitionId: 'architecture-recipes',
    definitionVersion: 1,
    createdDay: 2,
    cashBudgetPerDay: 40,
    computeBudgetPerDay: 8,
    requestedTalentCapacity: 4,
    progress: 3,
    active: true,
    status: 'active',
    ...overrides,
  };
}

function effectFact(
  overrides: Partial<ResearchEffectFact> = {},
): ResearchEffectFact {
  return {
    sourceProgramId: 'prior-program',
    completedDay: 4,
    effect: {
      id: 'data.corpus-quality',
      operation: 'multiply',
      value: 1.1,
    },
    ...overrides,
  };
}

function portfolio(
  overrides: Partial<ResearchPortfolioState> = {},
): ResearchPortfolioState {
  return {
    programs: [],
    effectFacts: [],
    nextProgramSequence: 1,
    ...overrides,
  };
}

function context(
  source: Readonly<ResearchPortfolioState>,
  overrides: Record<string, unknown> = {},
) {
  return {
    portfolio: source,
    definitions: DEFINITIONS,
    completedDefinitionIds: [] as readonly string[],
    day: 10,
    rules: RULES,
    ...overrides,
  };
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) {
    return value;
  }
  for (const child of Object.values(value as Record<string, unknown>)) {
    deepFreeze(child);
  }
  return Object.freeze(value);
}

function expectDeepFrozen(value: unknown): void {
  if (typeof value !== 'object' || value === null) return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value)) expectDeepFrozen(child);
}

describe('v0.7 ResearchProgramActions contract', () => {
  it('starts a detached planned program with one canonical actor sequence ID', () => {
    const prior = program({
      id: 'z-complete',
      definitionId: 'data-pipeline',
      progress: 20,
      active: false,
      status: 'complete',
      completedDay: 5,
    });
    const fact = effectFact({ sourceProgramId: prior.id });
    const source = deepFreeze(
      portfolio({
        programs: [prior],
        effectFacts: [fact],
        nextProgramSequence: 2,
      }),
    );
    const before = structuredClone(source);

    const result = startResearchProgram({
      ...context(source, { completedDefinitionIds: ['data-pipeline'] }),
      actorId: 'player',
      definitionId: 'architecture-recipes',
      definitionVersion: 1,
    });

    expect(result.nextProgramSequence).toBe(3);
    expect(result.programs.map(({ id }) => id)).toEqual([
      'player-research-000002',
      'z-complete',
    ]);
    expect(result.programs[0]).toEqual({
      id: 'player-research-000002',
      definitionId: 'architecture-recipes',
      definitionVersion: 1,
      createdDay: 10,
      cashBudgetPerDay: 0,
      computeBudgetPerDay: 0,
      requestedTalentCapacity: 0,
      progress: 0,
      active: false,
      status: 'planned',
    });
    expect(result.effectFacts).toEqual([fact]);
    expect(result).not.toBe(source);
    expect(result.programs[1]).not.toBe(source.programs[0]);
    expect(result.effectFacts[0]).not.toBe(source.effectFacts[0]);
    expect(result.effectFacts[0]!.effect).not.toBe(source.effectFacts[0]!.effect);
    expectDeepFrozen(result);
    expect(source).toEqual(before);
  });

  it('uses the same transition for player and rival actors without unsafe ID text', () => {
    const source = portfolio();
    const player = startResearchProgram({
      ...context(source),
      actorId: 'player',
      definitionId: 'architecture-recipes',
      definitionVersion: 1,
    });
    const rival = startResearchProgram({
      ...context(source),
      actorId: 'rival-frontier-max',
      definitionId: 'architecture-recipes',
      definitionVersion: 1,
    });

    expect(player.programs[0]!.id).toBe('player-research-000001');
    expect(rival.programs[0]!.id).toBe(
      'rival-frontier-max-research-000001',
    );
    expect({ ...rival.programs[0], id: player.programs[0]!.id }).toEqual(
      player.programs[0],
    );

    for (const actorId of [
      '',
      'Player',
      'player space',
      'player/research',
      `actor-${'x'.repeat(64)}`,
    ]) {
      expect(() =>
        startResearchProgram({
          ...context(source),
          actorId,
          definitionId: 'architecture-recipes',
          definitionVersion: 1,
        }),
      ).toThrow(/actor ID.*canonical.*bounded/i);
    }
  });

  it('distinguishes unknown definitions from exact-version mismatches', () => {
    const source = deepFreeze(portfolio());
    const before = structuredClone(source);

    expect(() =>
      startResearchProgram({
        ...context(source),
        actorId: 'player',
        definitionId: 'missing-program',
        definitionVersion: 1,
      }),
    ).toThrow(/unknown research definition/i);
    expect(() =>
      startResearchProgram({
        ...context(source),
        actorId: 'player',
        definitionId: 'architecture-recipes',
        definitionVersion: 2,
      }),
    ).toThrow(/version mismatch/i);
    expect(source).toEqual(before);
  });

  it('requires completed prerequisite evidence when starting and activating', () => {
    const source = portfolio();
    expect(() =>
      startResearchProgram({
        ...context(source),
        actorId: 'player',
        definitionId: 'automation-research',
        definitionVersion: 1,
      }),
    ).toThrow(/unmet prerequisite.*architecture-recipes/i);

    const started = startResearchProgram({
      ...context(source, {
        completedDefinitionIds: ['architecture-recipes'],
      }),
      actorId: 'player',
      definitionId: 'automation-research',
      definitionVersion: 1,
    });
    expect(started.programs[0]!.active).toBe(false);

    expect(() =>
      setResearchProgramActive({
        ...context(started),
        programId: started.programs[0]!.id,
        active: true,
      }),
    ).toThrow(/unmet prerequisite.*architecture-recipes/i);
    const active = setResearchProgramActive({
      ...context(started, {
        completedDefinitionIds: ['architecture-recipes'],
      }),
      programId: started.programs[0]!.id,
      active: true,
    });
    expect(active.programs[0]).toMatchObject({
      active: true,
      status: 'active',
    });
  });

  it('accepts a completed portfolio program as prerequisite evidence', () => {
    const completed = program({
      id: 'completed-architecture',
      progress: 20,
      active: false,
      status: 'complete',
      completedDay: 8,
    });
    const source = portfolio({
      programs: [completed],
      nextProgramSequence: 2,
    });

    const result = startResearchProgram({
      ...context(source),
      actorId: 'rival-open-lab',
      definitionId: 'automation-research',
      definitionVersion: 1,
    });

    expect(result.programs.map(({ definitionId }) => definitionId)).toEqual([
      'architecture-recipes',
      'automation-research',
    ]);
  });

  it('rejects duplicate planned, active, and completed definitions', () => {
    const cases = [
      portfolio({ programs: [program({ active: false, status: 'planned' })] }),
      portfolio({ programs: [program()] }),
      portfolio({
        programs: [
          program({
            progress: 20,
            active: false,
            status: 'complete',
            completedDay: 8,
          }),
        ],
      }),
    ];

    for (const source of cases) {
      const before = structuredClone(source);
      expect(() =>
        startResearchProgram({
          ...context(source),
          actorId: 'player',
          definitionId: 'architecture-recipes',
          definitionVersion: 1,
        }),
      ).toThrow(/already (has|completed)/i);
      expect(source).toEqual(before);
    }

    expect(() =>
      startResearchProgram({
        ...context(portfolio(), {
          completedDefinitionIds: ['architecture-recipes'],
        }),
        actorId: 'player',
        definitionId: 'architecture-recipes',
        definitionVersion: 1,
      }),
    ).toThrow(/already completed/i);
  });

  it('enforces the program limit and the exclusive safe sequence bound', () => {
    const full = portfolio({
      programs: Array.from({ length: RULES.maximumPrograms }, (_, index) =>
        program({
          id: `existing-${index}`,
          definitionId: 'data-pipeline',
        }),
      ),
      nextProgramSequence: 2,
    });
    expect(() =>
      startResearchProgram({
        ...context(full),
        actorId: 'player',
        definitionId: 'architecture-recipes',
        definitionVersion: 1,
      }),
    ).toThrow(/program limit/i);

    const lastAvailable = portfolio({ nextProgramSequence: 4 });
    const last = startResearchProgram({
      ...context(lastAvailable),
      actorId: 'player',
      definitionId: 'architecture-recipes',
      definitionVersion: 1,
    });
    expect(last.programs[0]!.id).toBe('player-research-000004');
    expect(last.nextProgramSequence).toBe(RULES.maximumProgramSequence);

    const exhausted = portfolio({
      programs: [program()],
      nextProgramSequence: RULES.maximumProgramSequence,
    });
    expect(
      setResearchProgramCashBudget({
        ...context(exhausted),
        programId: 'player-research-000001',
        cashBudgetPerDay: 41,
      }).nextProgramSequence,
    ).toBe(RULES.maximumProgramSequence);
    expect(() =>
      startResearchProgram({
        ...context(exhausted),
        actorId: 'player',
        definitionId: 'data-pipeline',
        definitionVersion: 1,
      }),
    ).toThrow(/sequence.*exhausted/i);

    for (const nextProgramSequence of [
      RULES.maximumProgramSequence + 1,
      Number.MAX_SAFE_INTEGER + 1,
      0,
      1.5,
    ]) {
      expect(() =>
        setResearchProgramCashBudget({
          ...context(
            portfolio({
              programs: [program()],
              nextProgramSequence,
            }),
          ),
          programId: 'player-research-000001',
          cashBudgetPerDay: 41,
        }),
      ).toThrow(/sequence/i);
    }
  });

  it('sets each mutable configuration independently and controls active state', () => {
    const fact = effectFact();
    const source = deepFreeze(
      portfolio({
        programs: [program({ status: 'funding-limited' })],
        effectFacts: [fact],
        nextProgramSequence: 2,
      }),
    );
    const before = structuredClone(source);
    const cash = setResearchProgramCashBudget({
      ...context(source),
      programId: 'player-research-000001',
      cashBudgetPerDay: 125,
    });
    const compute = setResearchProgramComputeBudget({
      ...context(cash),
      programId: 'player-research-000001',
      computeBudgetPerDay: 17,
    });
    const talent = setResearchProgramRequestedTalent({
      ...context(compute),
      programId: 'player-research-000001',
      requestedTalentCapacity: 9,
    });
    const paused = setResearchProgramActive({
      ...context(talent),
      programId: 'player-research-000001',
      active: false,
    });
    const active = setResearchProgramActive({
      ...context(paused),
      programId: 'player-research-000001',
      active: true,
    });

    expect(cash.programs[0]).toMatchObject({
      cashBudgetPerDay: 125,
      computeBudgetPerDay: 8,
      requestedTalentCapacity: 4,
      status: 'funding-limited',
    });
    expect(compute.programs[0]).toMatchObject({
      cashBudgetPerDay: 125,
      computeBudgetPerDay: 17,
      requestedTalentCapacity: 4,
    });
    expect(talent.programs[0]).toMatchObject({
      cashBudgetPerDay: 125,
      computeBudgetPerDay: 17,
      requestedTalentCapacity: 9,
    });
    expect(paused.programs[0]).toMatchObject({
      active: false,
      status: 'planned',
    });
    expect(active.programs[0]).toMatchObject({
      active: true,
      status: 'active',
    });
    expect(active.effectFacts).toEqual([fact]);
    expectDeepFrozen(active);
    expect(source).toEqual(before);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1])(
    'rejects invalid mutable resource value %s atomically',
    (value) => {
      const source = deepFreeze(
        portfolio({ programs: [program()], nextProgramSequence: 2 }),
      );
      const before = structuredClone(source);
      const common = {
        ...context(source),
        programId: 'player-research-000001',
      };

      expect(() =>
        setResearchProgramCashBudget({
          ...common,
          cashBudgetPerDay: value,
        }),
      ).toThrow(/finite non-negative/i);
      expect(() =>
        setResearchProgramComputeBudget({
          ...common,
          computeBudgetPerDay: value,
        }),
      ).toThrow(/finite non-negative/i);
      expect(() =>
        setResearchProgramRequestedTalent({
          ...common,
          requestedTalentCapacity: value,
        }),
      ).toThrow(/finite non-negative/i);
      expect(source).toEqual(before);
    },
  );

  it('rejects unknown and complete program updates', () => {
    const completed = program({
      progress: 20,
      active: false,
      status: 'complete',
      completedDay: 8,
    });
    const source = portfolio({ programs: [completed], nextProgramSequence: 2 });

    expect(() =>
      setResearchProgramCashBudget({
        ...context(source),
        programId: 'missing-program',
        cashBudgetPerDay: 40,
      }),
    ).toThrow(/unknown research program/i);

    const updates = [
      () =>
        setResearchProgramCashBudget({
          ...context(source),
          programId: completed.id,
          cashBudgetPerDay: 40,
        }),
      () =>
        setResearchProgramComputeBudget({
          ...context(source),
          programId: completed.id,
          computeBudgetPerDay: 8,
        }),
      () =>
        setResearchProgramRequestedTalent({
          ...context(source),
          programId: completed.id,
          requestedTalentCapacity: 4,
        }),
      () =>
        setResearchProgramActive({
          ...context(source),
          programId: completed.id,
          active: true,
        }),
    ];
    for (const update of updates) expect(update).toThrow(/complete program/i);
  });

  it('uses stable code-point order for programs and effect facts', () => {
    const source = portfolio({
      programs: [
        program({ id: 'research-a' }),
        program({
          id: 'research-Z',
          definitionId: 'data-pipeline',
        }),
      ],
      effectFacts: [
        effectFact({ sourceProgramId: 'source-a' }),
        effectFact({
          sourceProgramId: 'source-Z',
          completedDay: 3,
          effect: {
            id: 'alignment.control-confidence',
            operation: 'add',
            value: 0.1,
          },
        }),
      ],
      nextProgramSequence: 3,
    });

    const result = setResearchProgramCashBudget({
      ...context(source),
      programId: 'research-a',
      cashBudgetPerDay: 50,
    });

    expect(result.programs.map(({ id }) => id)).toEqual([
      'research-Z',
      'research-a',
    ]);
    expect(result.effectFacts.map(({ sourceProgramId }) => sourceProgramId)).toEqual([
      'source-Z',
      'source-a',
    ]);
  });

  it('rejects malformed definitions, evidence, days, and rules without mutation', () => {
    const source = deepFreeze(
      portfolio({ programs: [program()], nextProgramSequence: 2 }),
    );
    const before = structuredClone(source);
    const cases = [
      context(source, {
        definitions: [definition({ prerequisiteDefinitionIds: ['', ''] })],
      }),
      context(source, {
        completedDefinitionIds: ['architecture-recipes', 'architecture-recipes'],
      }),
      context(source, { completedDefinitionIds: ['unknown-evidence'] }),
      context(source, { day: -1 }),
      context(source, {
        rules: { ...RULES, maximumPrograms: Number.NaN },
      }),
    ];

    for (const malformed of cases) {
      expect(() =>
        setResearchProgramCashBudget({
          ...malformed,
          programId: 'player-research-000001',
          cashBudgetPerDay: 50,
        }),
      ).toThrow();
      expect(source).toEqual(before);
    }
  });
});

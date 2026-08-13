import { describe, expect, it } from 'vitest';
import {
  ComputeProtectedResearchCashAllocator,
  type ResearchCashAllocator,
} from '../../../src/engine/research/ResearchCashAllocator';
import { createResearchProgramSystem } from '../../../src/engine/research/ResearchProgramSystem';
import type {
  ResearchEffect,
  ResearchProgram,
  ResearchProgramDayInput,
  ResearchProgramDefinition,
  ResearchProgramRules,
} from '../../../src/engine/research/contracts';
import { deepFreeze, expectDeepFrozen } from '../training/fixtures';

const RULES: ResearchProgramRules = {
  baseDailyWork: 10,
  minimumTalentQualityFactor: 0.5,
  maximumTalentQualityFactor: 1.5,
  maximumPrograms: 4,
  maximumEffectFacts: 8,
  maximumProgramSequence: 1_000,
};

const EFFECTS: readonly ResearchEffect[] = [
  {
    id: 'training.algorithmic-efficiency',
    operation: 'multiply',
    value: 1.1,
  },
  { id: 'feature.distillation', operation: 'unlock', value: true },
];

function definition(
  overrides: Partial<ResearchProgramDefinition> = {},
): ResearchProgramDefinition {
  return {
    id: 'algorithmic-efficiency',
    version: 1,
    name: 'Algorithmic efficiency',
    domain: 'efficiency',
    prerequisiteDefinitionIds: [],
    requiredWork: 20,
    minimumCashPerDay: 40,
    usefulCashPerDay: 100,
    minimumComputePerDay: 20,
    usefulComputePerDay: 50,
    talent: {
      domain: 'efficiency',
      minimumCapacity: 2,
      usefulCapacity: 10,
    },
    effects: EFFECTS,
    ...overrides,
  };
}

function program(overrides: Partial<ResearchProgram> = {}): ResearchProgram {
  return {
    id: 'player-research-000001',
    definitionId: 'algorithmic-efficiency',
    definitionVersion: 1,
    createdDay: 1,
    cashBudgetPerDay: 100,
    computeBudgetPerDay: 50,
    requestedTalentCapacity: 10,
    progress: 0,
    active: true,
    status: 'active',
    ...overrides,
  };
}

function input(
  overrides: Partial<ResearchProgramDayInput> = {},
): ResearchProgramDayInput {
  return {
    day: 20,
    portfolio: {
      programs: [program()],
      effectFacts: [],
      nextProgramSequence: 2,
    },
    definitions: [definition()],
    availableCash: 100,
    resourceGrants: [
      {
        programId: 'player-research-000001',
        deliveredCompute: 50,
        assignedTalentCapacity: 10,
        talentQuality: 1,
      },
    ],
    rules: RULES,
    ...overrides,
  };
}

function settlement(
  overrides: Partial<ResearchProgramDayInput> = {},
) {
  const result = createResearchProgramSystem().settleDay(input(overrides));
  return { result, settlement: result.settlements[0]! };
}

describe('v0.7 ResearchProgramSystem contract', () => {
  it('spends configured cash when talent blocks progress and traces cash exactly', () => {
    const { result, settlement: row } = settlement({
      resourceGrants: [
        {
          programId: 'player-research-000001',
          deliveredCompute: 50,
          assignedTalentCapacity: 0,
          talentQuality: 1,
        },
      ],
    });

    expect(row.cash.consumed).toBe(100);
    expect(row.compute.consumed).toBe(50);
    expect(row.talent.consumed).toBe(0);
    expect(row.throughputRatio).toBe(0);
    expect(row.progressTrace).toEqual({
      before: 0,
      contributions: [
        {
          source: 'research:player-research-000001',
          label: 'Algorithmic efficiency daily work',
          amount: 0,
        },
      ],
      after: 0,
    });
    expect(row.status).toBe('talent-limited');
    expect(row.limiting).toEqual(['talent']);
    expect(result.cashTrace.before).toBe(100);
    expect(result.cashTrace.contributions).toEqual([
      {
        source: 'research:player-research-000001',
        label: 'Algorithmic efficiency research budget',
        amount: -100,
      },
    ]);
    expect(
      result.cashTrace.before +
        result.cashTrace.contributions.reduce(
          (sum, contribution) => sum + contribution.amount,
          0,
        ),
    ).toBe(result.cashTrace.after);
  });

  it('makes the minimum normalized resource ratio the progress bottleneck', () => {
    const { settlement: row } = settlement({ availableCash: 50 });

    expect(row.cash.ratio).toBe(0.5);
    expect(row.compute.ratio).toBe(1);
    expect(row.talent.ratio).toBe(1);
    expect(row.throughputRatio).toBe(0.5);
    expect(row.dailyWork).toBe(5);
    expect(row.progressTrace.before).toBe(0);
    expect(row.progressTrace.contributions[0]!.amount).toBe(5);
    expect(row.progressTrace.after).toBe(5);
    expect(row.status).toBe('funding-limited');
    expect(row.limiting).toEqual(['funding']);

    const belowMinimum = settlement({ availableCash: 39 }).settlement;
    expect(belowMinimum.cash.ratio).toBe(0);
    expect(belowMinimum.dailyWork).toBe(0);

    const noCompute = settlement({
      resourceGrants: [
        {
          programId: 'player-research-000001',
          deliveredCompute: 0,
          assignedTalentCapacity: 10,
          talentQuality: 1,
        },
      ],
    }).settlement;
    expect(noCompute.cash.consumed).toBe(100);
    expect(noCompute.cash.allocationReason).toBeUndefined();
    expect(noCompute.compute.consumed).toBe(0);
    expect(noCompute.dailyWork).toBe(0);
    expect(noCompute.status).toBe('compute-limited');
  });

  it('protects cash against the compute that the program can actually use', () => {
    const result = createResearchProgramSystem(
      new ComputeProtectedResearchCashAllocator(),
    ).settleDay(
      input({
        portfolio: {
          programs: [program({ computeBudgetPerDay: 10 })],
          effectFacts: [],
          nextProgramSequence: 2,
        },
        resourceGrants: [
          {
            programId: 'player-research-000001',
            deliveredCompute: 50,
            assignedTalentCapacity: 10,
            talentQuality: 1,
          },
        ],
      }),
    );
    const row = result.settlements[0]!;

    expect(row.compute).toMatchObject({
      requested: 10,
      available: 50,
      consumed: 10,
      minimum: 20,
      ratio: 0,
    });
    expect(row.cash).toMatchObject({
      requested: 100,
      available: 0,
      consumed: 0,
      allocationReason: 'compute-below-minimum',
    });
    expect(result.cashTrace).toEqual({
      before: 100,
      contributions: [],
      after: 100,
    });
  });

  it('uses a stable funding, compute, talent tie order for the headline status', () => {
    const { settlement: row } = settlement({
      availableCash: 0,
      resourceGrants: [
        {
          programId: 'player-research-000001',
          deliveredCompute: 0,
          assignedTalentCapacity: 0,
          talentQuality: 0,
        },
      ],
    });

    expect(row.limiting).toEqual(['funding', 'compute', 'talent']);
    expect(row.status).toBe('funding-limited');
  });

  it('makes a paused program spend and progress zero', () => {
    const paused = program({
      active: false,
      status: 'compute-limited',
      progress: 7,
    });
    const { result, settlement: row } = settlement({
      portfolio: {
        programs: [paused],
        effectFacts: [],
        nextProgramSequence: 2,
      },
    });

    expect(row.status).toBe('planned');
    expect(row.cash.consumed).toBe(0);
    expect(row.compute.consumed).toBe(0);
    expect(row.talent.consumed).toBe(0);
    expect(row.dailyWork).toBe(0);
    expect(row.progressTrace).toEqual({
      before: 7,
      contributions: [],
      after: 7,
    });
    expect(result.cashTrace).toEqual({
      before: 100,
      contributions: [],
      after: 100,
    });
  });

  it('clamps completion and emits each typed effect exactly once', () => {
    const first = createResearchProgramSystem().settleDay(
      input({
        day: 21,
        portfolio: {
          programs: [program({ progress: 15 })],
          effectFacts: [],
          nextProgramSequence: 2,
        },
      }),
    );
    const completed = first.portfolio.programs[0]!;

    expect(first.settlements[0]!.progressTrace).toEqual({
      before: 15,
      contributions: [
        {
          source: 'research:player-research-000001',
          label: 'Algorithmic efficiency daily work',
          amount: 5,
        },
      ],
      after: 20,
    });
    expect(completed).toMatchObject({
      progress: 20,
      active: false,
      status: 'complete',
      completedDay: 21,
    });
    expect(first.emittedEffectFacts).toEqual([
      {
        sourceProgramId: 'player-research-000001',
        completedDay: 21,
        effect: EFFECTS[0],
      },
      {
        sourceProgramId: 'player-research-000001',
        completedDay: 21,
        effect: EFFECTS[1],
      },
    ]);

    const second = createResearchProgramSystem().settleDay({
      ...input({ day: 22 }),
      portfolio: first.portfolio,
    });

    expect(second.emittedEffectFacts).toEqual([]);
    expect(second.portfolio.effectFacts).toEqual(first.portfolio.effectFacts);
    expect(second.portfolio.programs[0]).toEqual(completed);
    expect(second.settlements[0]!.cash.consumed).toBe(0);
  });

  it('is independent of program, definition, and grant input order', () => {
    const definitions = [
      definition({ id: 'program-a', name: 'Program A', effects: [] }),
      definition({
        id: 'program-b',
        name: 'Program B',
        domain: 'data',
        talent: {
          domain: 'data',
          minimumCapacity: 2,
          usefulCapacity: 10,
        },
        effects: [],
      }),
    ];
    const programs = [
      program({
        id: 'research-b',
        definitionId: 'program-b',
        cashBudgetPerDay: 100,
      }),
      program({
        id: 'research-a',
        definitionId: 'program-a',
        cashBudgetPerDay: 100,
      }),
    ];
    const grants = [
      {
        programId: 'research-b',
        deliveredCompute: 50,
        assignedTalentCapacity: 10,
        talentQuality: 1,
      },
      {
        programId: 'research-a',
        deliveredCompute: 50,
        assignedTalentCapacity: 10,
        talentQuality: 1,
      },
    ];
    const canonical = input({
      portfolio: {
        programs,
        effectFacts: [],
        nextProgramSequence: 3,
      },
      definitions,
      resourceGrants: grants,
      availableCash: 100,
    });
    const reversed = input({
      ...canonical,
      portfolio: {
        ...canonical.portfolio,
        programs: [...programs].reverse(),
      },
      definitions: [...definitions].reverse(),
      resourceGrants: [...grants].reverse(),
    });
    const system = createResearchProgramSystem();

    expect(system.settleDay(reversed)).toEqual(system.settleDay(canonical));
    expect(
      system.settleDay(canonical).settlements.map((row) => row.programId),
    ).toEqual(['research-a', 'research-b']);
  });

  it('rejects non-finite or negative resources without changing the input', () => {
    const malformedInputs: readonly ResearchProgramDayInput[] = [
      input({ availableCash: Number.NaN }),
      input({
        portfolio: {
          programs: [program({ cashBudgetPerDay: -1 })],
          effectFacts: [],
          nextProgramSequence: 2,
        },
      }),
      input({
        definitions: [definition({ requiredWork: Number.POSITIVE_INFINITY })],
      }),
      input({
        resourceGrants: [
          {
            programId: 'player-research-000001',
            deliveredCompute: Number.POSITIVE_INFINITY,
            assignedTalentCapacity: 10,
            talentQuality: 1,
          },
        ],
      }),
    ];

    for (const malformed of malformedInputs) {
      const frozen = deepFreeze(malformed);
      const before = structuredClone(frozen);
      expect(() => createResearchProgramSystem().settleDay(frozen)).toThrow(
        /finite non-negative/i,
      );
      expect(frozen).toEqual(before);
    }
  });

  it('rejects malformed injected cash allocations atomically', () => {
    const secondProgram = program({
      id: 'player-research-000002',
      definitionId: 'program-b',
    });
    const source = input({
      portfolio: {
        programs: [program(), secondProgram],
        effectFacts: [],
        nextProgramSequence: 3,
      },
      definitions: [
        definition(),
        definition({ id: 'program-b', name: 'Program B', effects: [] }),
      ],
      resourceGrants: [
        {
          programId: 'player-research-000001',
          deliveredCompute: 50,
          assignedTalentCapacity: 10,
          talentQuality: 1,
        },
        {
          programId: 'player-research-000002',
          deliveredCompute: 50,
          assignedTalentCapacity: 10,
          talentQuality: 1,
        },
      ],
      availableCash: 100,
    });
    const validRows = [
      {
        programId: 'player-research-000001',
        requestedCash: 100,
        allocatedCash: 50,
      },
      {
        programId: 'player-research-000002',
        requestedCash: 100,
        allocatedCash: 50,
      },
    ] as const;
    const allocator = (
      allocations: readonly {
        readonly programId: string;
        readonly requestedCash: number;
        readonly allocatedCash: number;
      }[],
      overrides: Partial<{
        requestedCash: number;
        availableCash: number;
        allocatedCash: number;
      }> = {},
    ): ResearchCashAllocator => ({
      allocate: () => ({
        requestedCash: 200,
        availableCash: 100,
        allocatedCash: allocations.reduce(
          (sum, allocation) => sum + allocation.allocatedCash,
          0,
        ),
        allocations,
        ...overrides,
      }),
    });
    const malformed: readonly ResearchCashAllocator[] = [
      allocator([
        { ...validRows[0], allocatedCash: 100 },
        { ...validRows[1], allocatedCash: 100 },
      ]),
      allocator([validRows[0]]),
      allocator([validRows[0], validRows[0]]),
      allocator([
        validRows[0],
        {
          programId: 'unknown-research-program',
          requestedCash: 100,
          allocatedCash: 50,
        },
      ]),
      allocator([
        { ...validRows[0], requestedCash: 99 },
        validRows[1],
      ]),
      allocator([
        { ...validRows[0], allocatedCash: 101 },
        { ...validRows[1], allocatedCash: 0 },
      ]),
      allocator([
        { ...validRows[0], allocatedCash: Number.NaN },
        validRows[1],
      ]),
      allocator(validRows, { requestedCash: 199 }),
      allocator(validRows, { availableCash: 99 }),
      allocator(validRows, { allocatedCash: 99 }),
    ];

    for (const candidate of malformed) {
      const frozen = deepFreeze(source);
      const before = structuredClone(frozen);
      expect(() =>
        createResearchProgramSystem(candidate).settleDay(frozen),
      ).toThrow(/research cash allocation/i);
      expect(frozen).toEqual(before);
    }
  });

  it('allows an exhausted creation sequence to tick but rejects unsafe sequence state atomically', () => {
    const tooManyPrograms = input({
      portfolio: {
        programs: Array.from({ length: RULES.maximumPrograms + 1 }, (_, index) =>
          program({ id: `research-${index}` }),
        ),
        effectFacts: [],
        nextProgramSequence: 2,
      },
    });
    const exhaustedSequence = input({
      portfolio: {
        programs: [program()],
        effectFacts: [],
        nextProgramSequence: RULES.maximumProgramSequence,
      },
    });
    const beyondSequenceBound = input({
      portfolio: {
        programs: [program()],
        effectFacts: [],
        nextProgramSequence: RULES.maximumProgramSequence + 1,
      },
    });
    const unsafeSequence = input({
      portfolio: {
        programs: [program()],
        effectFacts: [],
        nextProgramSequence: Number.MAX_SAFE_INTEGER + 1,
      },
    });
    const effectOverflow = input({
      portfolio: {
        programs: [program({ progress: 15 })],
        effectFacts: [],
        nextProgramSequence: 2,
      },
      rules: { ...RULES, maximumEffectFacts: 1 },
    });

    expect(
      createResearchProgramSystem().settleDay(exhaustedSequence).portfolio
        .nextProgramSequence,
    ).toBe(RULES.maximumProgramSequence);

    for (const [malformed, message] of [
      [tooManyPrograms, /program limit/i],
      [beyondSequenceBound, /sequence exceeds/i],
      [unsafeSequence, /safe integer/i],
      [effectOverflow, /effect-fact limit/i],
    ] as const) {
      const frozen = deepFreeze(malformed);
      const before = structuredClone(frozen);
      expect(() => createResearchProgramSystem().settleDay(frozen)).toThrow(
        message,
      );
      expect(frozen).toEqual(before);
    }
  });

  it('uses stable code-point order instead of locale-sensitive ordering', () => {
    const definitions = [
      definition({ id: 'program-Z', name: 'Program Z', effects: [] }),
      definition({ id: 'program-a', name: 'Program a', effects: [] }),
    ];
    const programs = [
      program({ id: 'research-a', definitionId: 'program-a' }),
      program({ id: 'research-Z', definitionId: 'program-Z' }),
    ];
    const result = createResearchProgramSystem().settleDay(
      input({
        portfolio: {
          programs,
          effectFacts: [],
          nextProgramSequence: 3,
        },
        definitions,
        resourceGrants: programs.map((row) => ({
          programId: row.id,
          deliveredCompute: 50,
          assignedTalentCapacity: 10,
          talentQuality: 1,
        })),
        availableCash: 200,
      }),
    );

    expect(result.settlements.map((row) => row.programId)).toEqual([
      'research-Z',
      'research-a',
    ]);
  });

  it('returns detached, deeply frozen evidence and a frozen system', () => {
    const frozen = deepFreeze(input());
    const before = structuredClone(frozen);
    const system = createResearchProgramSystem();
    const result = system.settleDay(frozen);

    expect(frozen).toEqual(before);
    expect(result.portfolio).not.toBe(frozen.portfolio);
    expect(result.portfolio.programs[0]).not.toBe(frozen.portfolio.programs[0]);
    expect(result.settlements[0]!.progressTrace.contributions).not.toBe(
      frozen.portfolio.programs,
    );
    expectDeepFrozen(result);
    expect(Object.isFrozen(system)).toBe(true);
  });
});

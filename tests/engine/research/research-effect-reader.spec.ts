import { describe, expect, it } from 'vitest';
import {
  boundResearchEffectTrace,
  LegacyResearchEffectReader,
  ProgramResearchEffectReader,
} from '../../../src/engine/research/ResearchEffectReader';
import type {
  LegacyResearchEffectBindings,
  LegacyResearchStateSnapshot,
  ResearchEffect,
  ResearchEffectFact,
  ResearchEffectReader,
  ResearchPortfolioState,
  ResearchProgram,
} from '../../../src/engine/research/contracts';
import { deepFreeze, expectDeepFrozen } from '../training/fixtures';

function completeProgram(
  id: string,
  completedDay: number,
  overrides: Partial<ResearchProgram> = {},
): ResearchProgram {
  return {
    id,
    definitionId: `${id}-definition`,
    definitionVersion: 1,
    createdDay: 1,
    cashBudgetPerDay: 100,
    computeBudgetPerDay: 50,
    requestedTalentCapacity: 10,
    progress: 20,
    active: false,
    status: 'complete',
    completedDay,
    ...overrides,
  };
}

function fact(
  sourceProgramId: string,
  completedDay: number,
  effect: ResearchEffect,
): ResearchEffectFact {
  return { sourceProgramId, completedDay, effect };
}

function numericPortfolio(): ResearchPortfolioState {
  const effectId = 'training.algorithmic-efficiency';
  return {
    programs: [
      completeProgram('program-b', 4),
      completeProgram('program-a', 3),
      completeProgram('program-Z', 3),
    ],
    effectFacts: [
      fact('program-b', 4, { id: effectId, operation: 'multiply', value: 1.5 }),
      fact('program-a', 3, { id: effectId, operation: 'multiply', value: 2 }),
      fact('program-Z', 3, { id: effectId, operation: 'add', value: 0.25 }),
    ],
    nextProgramSequence: 4,
  };
}

function legacySnapshot(): LegacyResearchStateSnapshot {
  return {
    unlocked: ['distillation', 'quantization'],
    multipliers: {
      algoEfficiency: 1.4375,
      inferenceThroughput: 1.62,
      dataQuality: 1.4,
      postTrainHeadroom: 0.25,
    },
  };
}

function legacyBindings(): LegacyResearchEffectBindings {
  return {
    numeric: [
      {
        effectId: 'training.algorithmic-efficiency',
        multiplierKey: 'algoEfficiency',
        operation: 'multiply',
        baseline: 1,
        label: 'Legacy algorithmic efficiency',
      },
      {
        effectId: 'inference.throughput',
        multiplierKey: 'inferenceThroughput',
        operation: 'multiply',
        baseline: 1,
        label: 'Legacy inference throughput',
      },
      {
        effectId: 'data.corpus-quality',
        multiplierKey: 'dataQuality',
        operation: 'multiply',
        baseline: 1,
        label: 'Legacy data quality',
      },
      {
        effectId: 'alignment.control-confidence',
        multiplierKey: 'postTrainHeadroom',
        operation: 'add',
        baseline: 0.15,
        label: 'Legacy post-train headroom',
      },
    ],
    unlocks: [
      {
        effectId: 'feature.distillation',
        nodeId: 'distillation',
      },
    ],
  };
}

function expectExactTrace(
  trace: ReturnType<ResearchEffectReader['read']>,
): void {
  let current = trace.before;
  for (const contribution of trace.contributions) {
    expect(contribution.before).toBe(current);
    expect(contribution.before + contribution.amount).toBe(
      contribution.after,
    );
    current = contribution.after;
  }
  expect(current).toBe(trace.after);
}

describe('v0.7 ResearchEffectReader contract', () => {
  it('reconciles a consumer bound without hiding the configured effect source', () => {
    const trace = new ProgramResearchEffectReader(numericPortfolio()).read(
      'training.algorithmic-efficiency',
      2,
    );
    const bounded = boundResearchEffectTrace(trace, 0, 5);

    expect(bounded.after).toBe(5);
    expect(bounded.contributions.map((row) => row.source)).toEqual(
      trace.contributions.map((row) => row.source),
    );
    expect(bounded.contributions.at(-1)).toMatchObject({
      before: 4.5,
      configuredValue: 1.5,
      amount: 0.5,
      after: 5,
    });
    expectExactTrace(bounded);
    expectDeepFrozen(bounded);
  });

  it('canonically folds mixed numeric program effects with exact explanation rows', () => {
    const reader: ResearchEffectReader = new ProgramResearchEffectReader(
      numericPortfolio(),
    );
    const trace = reader.read('training.algorithmic-efficiency', 2);

    expect(trace.after).toBe(6.75);
    expect(trace.contributions.map((row) => row.source)).toEqual([
      'research:program-Z',
      'research:program-a',
      'research:program-b',
    ]);
    expect(trace.contributions.map((row) => row.operation)).toEqual([
      'add',
      'multiply',
      'multiply',
    ]);
    expect(trace.contributions).toEqual([
      {
        source: 'research:program-Z',
        label: 'training.algorithmic-efficiency from program-Z',
        operation: 'add',
        configuredValue: 0.25,
        before: 2,
        amount: 0.25,
        after: 2.25,
      },
      {
        source: 'research:program-a',
        label: 'training.algorithmic-efficiency from program-a',
        operation: 'multiply',
        configuredValue: 2,
        before: 2.25,
        amount: 2.25,
        after: 4.5,
      },
      {
        source: 'research:program-b',
        label: 'training.algorithmic-efficiency from program-b',
        operation: 'multiply',
        configuredValue: 1.5,
        before: 4.5,
        amount: 2.25,
        after: 6.75,
      },
    ]);
    expectExactTrace(trace);
  });

  it('is independent of program and fact input order and uses code-point ties', () => {
    const forward = numericPortfolio();
    const reverse: ResearchPortfolioState = {
      ...forward,
      programs: [...forward.programs].reverse(),
      effectFacts: [...forward.effectFacts].reverse(),
    };

    expect(new ProgramResearchEffectReader(reverse).read(
      'training.algorithmic-efficiency',
      2,
    )).toEqual(
      new ProgramResearchEffectReader(forward).read(
        'training.algorithmic-efficiency',
        2,
      ),
    );
  });

  it('reads unlock effects only from completed program facts', () => {
    const portfolio: ResearchPortfolioState = {
      programs: [completeProgram('distillation-program', 12)],
      effectFacts: [
        fact('distillation-program', 12, {
          id: 'feature.distillation',
          operation: 'unlock',
          value: true,
        }),
      ],
      nextProgramSequence: 2,
    };
    const reader = new ProgramResearchEffectReader(portfolio);

    expect(reader.isUnlocked('feature.distillation')).toBe(true);
    expect(reader.readUnlock('feature.distillation')).toEqual({
      effectId: 'feature.distillation',
      unlocked: true,
      contributions: [
        {
          source: 'research:distillation-program',
          label: 'feature.distillation from distillation-program',
          completedDay: 12,
        },
      ],
    });
    expect(reader.isUnlocked('training.algorithmic-efficiency')).toBe(false);
    expect(reader.read('feature.distillation', 7)).toEqual({
      effectId: 'feature.distillation',
      before: 7,
      contributions: [],
      after: 7,
    });

    const incomplete = structuredClone(portfolio);
    incomplete.programs[0] = {
      ...incomplete.programs[0]!,
      active: true,
      status: 'active',
      completedDay: undefined,
    };
    expect(() => new ProgramResearchEffectReader(incomplete)).toThrow(
      /complete program/i,
    );
  });

  it('rejects orphan, mismatched, or duplicate program facts', () => {
    const source = numericPortfolio();
    const orphan = structuredClone(source);
    orphan.effectFacts[0]!.sourceProgramId = 'missing-program';
    const mismatch = structuredClone(source);
    mismatch.effectFacts[0]!.completedDay = 99;
    const duplicate = structuredClone(source);
    duplicate.effectFacts.push(structuredClone(duplicate.effectFacts[0]!));

    expect(() => new ProgramResearchEffectReader(orphan)).toThrow(
      /complete program/i,
    );
    expect(() => new ProgramResearchEffectReader(mismatch)).toThrow(
      /completion day/i,
    );
    expect(() => new ProgramResearchEffectReader(duplicate)).toThrow(
      /duplicate.*source.*effect/i,
    );
  });

  it('rejects invalid numeric facts and bases without mutating input', () => {
    const invalidEffect = numericPortfolio();
    invalidEffect.effectFacts[0] = fact('program-b', 4, {
      id: 'training.algorithmic-efficiency',
      operation: 'multiply',
      value: Number.NaN,
    });
    const frozen = deepFreeze(invalidEffect);
    const before = structuredClone(frozen);

    expect(() => new ProgramResearchEffectReader(frozen)).toThrow(
      /finite non-negative/i,
    );
    expect(frozen).toEqual(before);
    expect(() =>
      new ProgramResearchEffectReader(numericPortfolio()).read(
        'training.algorithmic-efficiency',
        Number.POSITIVE_INFINITY,
      ),
    ).toThrow(/finite non-negative/i);
  });

  it('adapts current legacy multipliers and unlocks without program facts', () => {
    const reader: ResearchEffectReader = new LegacyResearchEffectReader(
      legacySnapshot(),
      legacyBindings(),
    );

    expect(reader.read('training.algorithmic-efficiency', 1)).toEqual({
      effectId: 'training.algorithmic-efficiency',
      before: 1,
      contributions: [
        {
          source: 'legacy:algoEfficiency',
          label: 'Legacy algorithmic efficiency',
          operation: 'multiply',
          configuredValue: 1.4375,
          before: 1,
          amount: 0.4375,
          after: 1.4375,
        },
      ],
      after: 1.4375,
    });
    expect(reader.read('inference.throughput', 1).after).toBe(1.62);
    expect(reader.read('data.corpus-quality', 1).after).toBe(1.4);
    expect(reader.read('alignment.control-confidence', 0.15).after).toBe(
      0.25,
    );
    expect(reader.isUnlocked('feature.distillation')).toBe(true);
    expect(reader.readUnlock('feature.distillation')).toEqual({
      effectId: 'feature.distillation',
      unlocked: true,
      contributions: [
        {
          source: 'legacy:distillation',
          label: 'feature.distillation from distillation',
          completedDay: 0,
        },
      ],
    });
    expect(reader.read('automation.research-efficiency', 3)).toEqual({
      effectId: 'automation.research-efficiency',
      before: 3,
      contributions: [],
      after: 3,
    });
    expect(
      reader
        .read('training.algorithmic-efficiency', 1)
        .contributions.every((row) => row.source.startsWith('legacy:')),
    ).toBe(true);
  });

  it('returns deeply frozen, detached program and legacy evidence', () => {
    const programInput = deepFreeze(numericPortfolio());
    const legacyInput = deepFreeze(legacySnapshot());
    const bindings = deepFreeze(legacyBindings());
    const before = structuredClone({ programInput, legacyInput, bindings });
    const programReader = new ProgramResearchEffectReader(programInput);
    const legacyReader = new LegacyResearchEffectReader(legacyInput, bindings);
    const programTrace = programReader.read(
      'training.algorithmic-efficiency',
      2,
    );
    const legacyTrace = legacyReader.read(
      'training.algorithmic-efficiency',
      1,
    );

    expect({ programInput, legacyInput, bindings }).toEqual(before);
    expect(programTrace.contributions).not.toBe(programInput.effectFacts);
    expect(legacyTrace.contributions).not.toBe(bindings.numeric);
    expectDeepFrozen(programTrace);
    expectDeepFrozen(legacyTrace);
    expect(Object.isFrozen(programReader)).toBe(true);
    expect(Object.isFrozen(legacyReader)).toBe(true);
  });

  it('rejects malformed legacy values and duplicate bindings atomically', () => {
    const invalid = legacySnapshot();
    invalid.multipliers.algoEfficiency = Number.NaN;
    const sourceBindings = legacyBindings();
    const duplicate: LegacyResearchEffectBindings = {
      ...sourceBindings,
      numeric: [
        ...sourceBindings.numeric,
        { ...sourceBindings.numeric[0]! },
      ],
    };

    expect(
      () => new LegacyResearchEffectReader(invalid, legacyBindings()),
    ).toThrow(/finite non-negative/i);
    expect(
      () => new LegacyResearchEffectReader(legacySnapshot(), duplicate),
    ).toThrow(/duplicate.*effect binding/i);
  });
});

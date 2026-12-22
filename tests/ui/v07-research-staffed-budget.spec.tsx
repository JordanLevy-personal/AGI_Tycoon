import {
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { resolveRuleset, V07_RULESET_ID } from '../../src/engine/core/rules';
import { settleActorResearchTalentDay } from '../../src/engine/research/ActorResearchTalentDay';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../../src/engine/research/programCatalog';
import type {
  ResearchPortfolioState,
  ResearchProgram,
} from '../../src/engine/research/contracts';
import { createInitialState } from '../../src/engine/state';
import type {
  AggregateTalentState,
  TalentDomain,
} from '../../src/engine/talent/contracts';
import type { GameState, PlayerAction } from '../../src/engine/types';
import {
  buildResearchStaffedBudget,
  researchBudgetAdvice,
} from '../../src/ui/researchStaffedBudget';
import { ResearchTabContent } from '../../src/ui/tabs/ResearchTab';
import { ResearchBudgetAdviceNote } from '../../src/ui/components/ResearchBudgetAdviceNote';

const RULES = resolveRuleset(V07_RULESET_ID, 'challenger');

function definition(id: string) {
  const found = V07_RESEARCH_PROGRAM_DEFINITIONS.find(
    (candidate) => candidate.id === id,
  );
  if (!found) throw new Error(`Missing definition ${id}.`);
  return found;
}

const ARCHITECTURE = definition('architecture-recipes');
const AUTOMATION = definition('automation-research');
const DISTILLATION = definition('distillation-methods');
const EFFICIENCY = definition('efficiency-inference');

function talentWith(
  headcounts: Partial<Record<TalentDomain, number>> = {},
): AggregateTalentState {
  return {
    providerId: 'aggregate-v1',
    domains: RULES.talent.openingDomains.map((domain) => ({
      ...domain,
      headcount: headcounts[domain.domain] ?? domain.headcount,
    })),
    pendingHires: [],
    nextHireSequence: 1,
  };
}

function program(
  source: typeof ARCHITECTURE,
  overrides: Partial<ResearchProgram> = {},
): ResearchProgram {
  return {
    id: 'player-research-000001',
    definitionId: source.id,
    definitionVersion: source.version,
    createdDay: 1,
    cashBudgetPerDay: source.usefulCashPerDay,
    computeBudgetPerDay: source.usefulComputePerDay,
    requestedTalentCapacity: source.talent.usefulCapacity,
    progress: 0,
    active: true,
    status: 'active',
    ...overrides,
  };
}

function settleArchitectureDay(budget: {
  readonly cashPerDay: number;
  readonly computePerDay: number;
}) {
  const portfolio: ResearchPortfolioState = {
    programs: [
      program(ARCHITECTURE, {
        cashBudgetPerDay: budget.cashPerDay,
        computeBudgetPerDay: budget.computePerDay,
      }),
    ],
    effectFacts: [],
    nextProgramSequence: 2,
  };
  const settled = settleActorResearchTalentDay({
    actorId: 'player',
    day: 2,
    availableCash: 10_000_000,
    availableResearchGpus: 100,
    portfolio,
    talent: talentWith(),
    definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
    rules: {
      research: RULES.research.fundedPrograms.settlement,
      hiring: RULES.talent.hiring,
    },
  });
  return {
    progress: settled.portfolio.programs[0]!.progress,
    cash: settled.researchDay.settlements[0]!.cash.consumed,
  };
}

function inputValue(html: string, form: string, field: string): string {
  const start = html.indexOf(`aria-label="${form}"`);
  if (start < 0) throw new Error(`Missing form ${form}.`);
  const markup = html.slice(start, html.indexOf('</form>', start));
  const input = markup.match(new RegExp(`<input[^>]*name="${field}"[^>]*>`));
  return input?.[0].match(/value="([^"]*)"/)?.[1] ?? 'missing';
}

function findElement(
  node: ReactNode,
  predicate: (element: ReactElement<Record<string, unknown>>) => boolean,
): ReactElement<Record<string, unknown>> | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, predicate);
      if (found) return found;
    }
    return undefined;
  }
  if (!isValidElement(node)) return undefined;
  const element = node as ReactElement<Record<string, unknown>>;
  return predicate(element)
    ? element
    : findElement(element.props.children as ReactNode, predicate);
}

describe('v0.7 research budget matched to staff', () => {
  it('asks only for what the opening architecture staff can use', () => {
    expect(
      buildResearchStaffedBudget({
        definition: ARCHITECTURE,
        talent: talentWith(),
        programs: [],
      }),
    ).toEqual({
      staff: 3,
      minimumStaff: 2,
      canProgress: true,
      cashPerDay: 30_000,
      computePerDay: 5,
    });
  });

  it('makes exactly the progress the full budget makes, for less money', () => {
    const matched = settleArchitectureDay(
      buildResearchStaffedBudget({
        definition: ARCHITECTURE,
        talent: talentWith(),
        programs: [],
      }),
    );
    const full = settleArchitectureDay({
      cashPerDay: ARCHITECTURE.usefulCashPerDay,
      computePerDay: ARCHITECTURE.usefulComputePerDay,
    });

    expect(matched.progress).toBeGreaterThan(0);
    expect(matched.progress).toBeCloseTo(full.progress, 9);
    expect(full.cash - matched.cash).toBe(70_000);
  });

  it('never asks for more than the program can use', () => {
    expect(
      buildResearchStaffedBudget({
        definition: ARCHITECTURE,
        talent: talentWith({ architectures: 40 }),
        programs: [],
      }),
    ).toMatchObject({ staff: 10, cashPerDay: 100_000, computePerDay: 16 });
  });

  it('spends nothing while there are too few staff to make progress', () => {
    expect(
      buildResearchStaffedBudget({
        definition: EFFICIENCY,
        talent: talentWith({ efficiency: 1 }),
        programs: [],
      }),
    ).toEqual({
      staff: 1,
      minimumStaff: 2,
      canProgress: false,
      cashPerDay: 0,
      computePerDay: 0,
    });
  });

  it('counts only the staff left over from other active programs in the domain', () => {
    const shared = buildResearchStaffedBudget({
      definition: DISTILLATION,
      talent: talentWith({ automation: 13 }),
      programs: [program(AUTOMATION)],
    });
    const paused = buildResearchStaffedBudget({
      definition: DISTILLATION,
      talent: talentWith({ automation: 13 }),
      programs: [program(AUTOMATION, { active: false, status: 'planned' })],
    });

    // 13 staff split across requests of 12 and 14.
    expect(shared.staff).toBeCloseTo(7, 9);
    expect(shared.cashPerDay).toBe(80_000);
    expect(shared.computePerDay).toBe(15);
    expect(paused.staff).toBeCloseTo(13, 9);
  });

  it('uses the staff an existing program asked for', () => {
    const existing = program(ARCHITECTURE, { requestedTalentCapacity: 2 });

    expect(
      buildResearchStaffedBudget({
        definition: ARCHITECTURE,
        talent: talentWith(),
        programs: [existing],
      }),
    ).toMatchObject({ staff: 2, cashPerDay: 25_000, computePerDay: 4 });
  });
});

describe('v0.7 research budget advice', () => {
  const matched = buildResearchStaffedBudget({
    definition: ARCHITECTURE,
    talent: talentWith(),
    programs: [],
  });

  it('says how much of the budget buys nothing', () => {
    expect(
      researchBudgetAdvice({
        budget: matched,
        cashPerDay: 100_000,
        computePerDay: 16,
      }),
    ).toEqual({
      kind: 'overspending',
      message:
        'Your staff can use $30K and 5 GPUs a day. The extra $70K and 11 GPUs buy no progress.',
    });
  });

  it('leaves out a resource that is not overspent', () => {
    expect(
      researchBudgetAdvice({
        budget: matched,
        cashPerDay: 100_000,
        computePerDay: 5,
      })?.message,
    ).toBe(
      'Your staff can use $30K and 5 GPUs a day. The extra $70K buys no progress.',
    );
  });

  it('points out staff who could do more with a bigger budget', () => {
    expect(
      researchBudgetAdvice({
        budget: matched,
        cashPerDay: 25_000,
        computePerDay: 5,
      }),
    ).toEqual({
      kind: 'underused-staff',
      message: 'Your staff could go faster with $30K and 5 GPUs a day.',
    });
  });

  it('stays quiet when the budget fits the staff', () => {
    expect(
      researchBudgetAdvice({
        budget: matched,
        cashPerDay: 30_000,
        computePerDay: 5,
      }),
    ).toBeUndefined();
  });

  it('says to hire first when the staff cannot make progress', () => {
    const budget = buildResearchStaffedBudget({
      definition: EFFICIENCY,
      talent: talentWith(),
      programs: [],
    });

    expect(
      researchBudgetAdvice({ budget, cashPerDay: 90_000, computePerDay: 12 }),
    ).toEqual({
      kind: 'needs-staff',
      message:
        'Needs at least 2 staff to make progress and has 0. Hire first: money spent before then buys nothing.',
    });
  });
});

describe('v0.7 Research tab staffed budgets', () => {
  function state(programs: readonly ResearchProgram[] = []): GameState {
    const next = createInitialState(707_201, { rulesetId: V07_RULESET_ID });
    next.research.portfolio = {
      programs: [...programs],
      effectFacts: [],
      nextProgramSequence: programs.length + 1,
    };
    return next;
  }

  it('opens the start form at the staffed budget and still requests full talent', () => {
    const html = renderToStaticMarkup(
      <ResearchTabContent state={state()} act={() => []} />,
    );
    const form = 'Architecture Scaling Recipes start plan';

    expect(inputValue(html, form, 'cashBudgetPerDay')).toBe('30000');
    expect(inputValue(html, form, 'computeBudgetPerDay')).toBe('5');
    expect(inputValue(html, form, 'requestedTalentCapacity')).toBe('10');
  });

  it('warns beside a running program that spends more than its staff can use', () => {
    const html = renderToStaticMarkup(
      <ResearchTabContent
        state={state([program(ARCHITECTURE)])}
        act={() => []}
      />,
    );

    expect(html).toContain('The extra $70K and 11 GPUs buy no progress.');
    expect(html).toContain('MATCH BUDGET TO STAFF');
  });

  it('matches the budget to the staff in one click', () => {
    const actions: PlayerAction[] = [];
    const budget = buildResearchStaffedBudget({
      definition: ARCHITECTURE,
      talent: talentWith(),
      programs: [],
    });
    const note = ResearchBudgetAdviceNote({
      programId: 'player-research-000001',
      budget,
      cashPerDay: 100_000,
      computePerDay: 16,
      act: (action) => {
        actions.push(action);
        return [];
      },
    });
    const button = findElement(note, (element) => element.type === 'button');

    (button?.props.onClick as (() => void) | undefined)?.();

    expect(actions).toEqual([
      {
        type: 'setResearchProgramBudgets',
        programId: 'player-research-000001',
        cashBudgetPerDay: 30_000,
        computeBudgetPerDay: 5,
      },
    ]);
  });
});

describe('v0.7 understaffed research spending', () => {
  it('spends the whole cash budget without making progress', () => {
    const settled = settleActorResearchTalentDay({
      actorId: 'player',
      day: 2,
      availableCash: 1_000_000,
      availableResearchGpus: 50,
      portfolio: {
        programs: [
          program(ARCHITECTURE, {
            cashBudgetPerDay: 30_000,
            computeBudgetPerDay: 5,
          }),
        ],
        effectFacts: [],
        nextProgramSequence: 2,
      },
      talent: talentWith({ architectures: 1 }),
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      rules: {
        research: RULES.research.fundedPrograms.settlement,
        hiring: RULES.talent.hiring,
      },
    });

    expect(settled.researchDay.settlements[0]!.cash.consumed).toBe(30_000);
    expect(settled.portfolio.programs[0]!.progress).toBe(0);
  });
});

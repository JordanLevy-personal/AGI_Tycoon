import {
  isValidElement,
  type FormEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { resolveRuleset, V07_RULESET_ID } from '../../src/engine/core/rules';
import { settleActorResearchTalentDay } from '../../src/engine/research/ActorResearchTalentDay';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../../src/engine/research/programCatalog';
import type { ResearchPortfolioState } from '../../src/engine/research/contracts';
import { createInitialState } from '../../src/engine/state';
import type { AggregateTalentState } from '../../src/engine/talent/contracts';
import type {
  ActorResearchTalentFinanceDay,
  PlayerAction,
} from '../../src/engine/types';
import {
  FundedResearchProgramCard,
  ResearchTab,
  ResearchTabContent,
  ResearchTalentPanel,
  TalentHireForm,
} from '../../src/ui/tabs/ResearchTab';
import { useGame } from '../../src/ui/store';
import { buildResearchPortfolioView } from '../../src/ui/researchPortfolioView';

type ElementProps = Record<string, unknown> & {
  readonly children?: ReactNode;
};

function findElement(
  node: ReactNode,
  predicate: (element: ReactElement<ElementProps>) => boolean,
): ReactElement<ElementProps> | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, predicate);
      if (found) return found;
    }
    return undefined;
  }
  if (!isValidElement(node)) return undefined;
  const element = node as ReactElement<ElementProps>;
  return predicate(element)
    ? element
    : findElement(element.props.children, predicate);
}

function fakeSubmit(
  values: Readonly<Record<string, number | string>>,
): FormEvent<HTMLFormElement> {
  return {
    preventDefault: () => undefined,
    currentTarget: {
      elements: {
        namedItem: (name: string) =>
          name in values ? { value: String(values[name]) } : null,
      },
    },
  } as unknown as FormEvent<HTMLFormElement>;
}

const RULES = resolveRuleset(V07_RULESET_ID, 'challenger');
const ALIGNMENT = V07_RESEARCH_PROGRAM_DEFINITIONS.find(
  ({ id }) => id === 'alignment-control',
)!;

function settledResearchFixture(): {
  readonly state: ReturnType<typeof createInitialState>;
  readonly evidence: ActorResearchTalentFinanceDay;
} {
  const state = createInitialState(707_101, { rulesetId: V07_RULESET_ID });
  const portfolio: ResearchPortfolioState = {
    programs: [
      {
        id: 'player-research-000001',
        definitionId: ALIGNMENT.id,
        definitionVersion: ALIGNMENT.version,
        createdDay: 1,
        cashBudgetPerDay: ALIGNMENT.usefulCashPerDay,
        computeBudgetPerDay: ALIGNMENT.usefulComputePerDay,
        requestedTalentCapacity: ALIGNMENT.talent.usefulCapacity,
        progress: 10,
        active: true,
        status: 'active',
      },
    ],
    effectFacts: [],
    nextProgramSequence: 2,
  };
  const talent: AggregateTalentState = {
    providerId: 'aggregate-v1',
    domains: RULES.talent.openingDomains.map((domain) => ({
      ...domain,
      headcount: domain.domain === 'alignment' ? 2 : 0,
      capacityPerHead: 1,
      quality: 1,
      salaryPerHeadPerDay: domain.domain === 'alignment' ? 1_000 : 0,
    })),
    pendingHires: [
      {
        id: 'aggregate-hire-000001',
        domain: 'alignment',
        headcount: 3,
        arrivesDay: 50,
        recruitingCost: 750_000,
      },
    ],
    nextHireSequence: 2,
  };
  const research = settleActorResearchTalentDay({
    actorId: 'player',
    day: 42,
    availableCash: ALIGNMENT.minimumCashPerDay + 2_000,
    availableResearchGpus: ALIGNMENT.minimumComputePerDay,
    portfolio,
    talent,
    definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
    rules: {
      research: RULES.research.fundedPrograms.settlement,
      hiring: RULES.talent.hiring,
    },
  });
  state.research.portfolio = structuredClone(research.portfolio);
  state.company.talent = structuredClone(research.talent);
  state.dayOfQuarter = 43;
  return {
    state,
    evidence: {
      day: 42,
      actorId: 'player',
      actorKind: 'player',
      cash: state.company.cash,
      valuation: state.company.valuation,
      ownershipFraction: state.company.ownershipFraction,
      researchBefore: portfolio,
      research,
    },
  };
}

beforeEach(() => {
  useGame.setState({
    state: createInitialState(707_100),
    lastResearchTalentFinance: undefined,
  });
});

describe('v0.7 Research tab', () => {
  it('keeps the legacy v0.3-v0.6 research screen unchanged', () => {
    const html = renderToStaticMarkup(<ResearchTab />);

    expect(html).toContain('R&amp;D BUDGET');
    expect(html).toContain('QUEUE');
    expect(html).toContain('TECH TREE');
    expect(html).toContain('DATA SOURCES');
    expect(html).not.toContain('FUNDED RESEARCH PROGRAMS');
    expect(html).not.toContain('hire preview');
  });

  it('renders the funded catalog and durable aggregate talent before the first settled day', () => {
    const state = createInitialState(707_102, {
      rulesetId: V07_RULESET_ID,
    });

    const html = renderToStaticMarkup(
      <ResearchTabContent state={state} act={() => []} />,
    );

    expect(html).toContain('FUNDED RESEARCH PROGRAMS');
    expect(html).toContain('Alignment Control Science');
    expect(html).toContain('alignment.control-confidence +0.12');
    expect(html).toContain('evaluation.quality ×1.08');
    expect(html).toContain('Architecture Scaling Recipes');
    expect(html).toContain('Research Automation');
    expect(html).toContain('requires Architecture Scaling Recipes');
    expect(html).toContain('No settled resource day yet');
    expect(html).toContain('AGGREGATE TALENT');
    expect(html).toContain('alignment');
    expect(html).toContain('Pending hires');
    expect(html).toContain('Hire alignment talent');
    expect(html).toContain(
      '$250,000 recruiting now · arrives in 30 days on D31 · adds $1,100/day salary',
    );
    expect(html).toContain(
      '$250,000 recruiting now · arrives in 30 days on D31 · adds $1,400/day salary',
    );
    expect(html.match(/aria-label="[a-z]+ hire preview"/gu)).toHaveLength(6);
    expect(
      html.match(/\$250,000 recruiting now · arrives in 30 days on D31/gu),
    ).toHaveLength(6);
    expect(html).not.toContain('TECH TREE');
  });

  it('shows exact settled resources, every tied bottleneck, and pending arrivals', () => {
    const fixture = settledResearchFixture();

    const html = renderToStaticMarkup(
      <ResearchTabContent
        state={fixture.state}
        act={() => []}
        lastResearchTalentFinance={fixture.evidence}
      />,
    );

    expect(html).toContain('configured $80K/day');
    expect(html).toContain('useful $80K/day');
    expect(html).toContain('consumed $20K today');
    expect(html).toContain('configured 8 GPU/day');
    expect(html).toContain('assigned 2 GPU today');
    expect(html).toContain('requested 8');
    expect(html).toContain('assigned 2');
    expect(html).toContain('useful 8');
    expect(html).toContain('FUNDING BOTTLENECK');
    expect(html).toContain('COMPUTE BOTTLENECK');
    expect(html).toContain('TALENT BOTTLENECK');
    expect(html).toContain('3 alignment arrive D50');
    expect(html).toMatch(
      /<progress[^>]+aria-label="Alignment Control Science progress"/,
    );
  });

  it('routes program resource and pause controls through canonical actions', () => {
    const fixture = settledResearchFixture();
    const view = buildResearchPortfolioView({
      day: fixture.evidence.day,
      hiringDay: 43,
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      settlement: fixture.evidence.research!,
      limits: RULES.research.fundedPrograms.limits,
      hiringRules: RULES.talent.hiring,
    });
    const actions: PlayerAction[] = [];
    const card = FundedResearchProgramCard({
      definition: ALIGNMENT,
      program: view.programs[0],
      opportunity: view.opportunities.find(
        ({ definitionId }) => definitionId === ALIGNMENT.id,
      )!,
      hasSettlement: true,
      act: (action) => {
        actions.push(action);
        return [];
      },
    });
    const resources = findElement(
      card,
      (element) =>
        element.props.ariaLabel === 'Alignment Control Science resources',
    );
    const submit = resources?.props.onSubmit as
      ((event: FormEvent<HTMLFormElement>) => void) | undefined;
    submit?.(
      fakeSubmit({
        cashBudgetPerDay: 90_000,
        computeBudgetPerDay: 12,
        requestedTalentCapacity: 9,
      }),
    );
    const pause = findElement(
      card,
      (element) =>
        element.type === 'button' && element.props.children === 'PAUSE',
    );
    const onPause = pause?.props.onClick as (() => void) | undefined;
    onPause?.();

    expect(actions).toEqual([
      {
        type: 'setResearchProgramBudgets',
        programId: 'player-research-000001',
        cashBudgetPerDay: 90_000,
        computeBudgetPerDay: 12,
      },
      {
        type: 'setResearchTalentAllocation',
        programId: 'player-research-000001',
        requestedTalentCapacity: 9,
      },
      {
        type: 'setResearchProgramActive',
        programId: 'player-research-000001',
        active: false,
      },
    ]);
  });

  it('routes opportunity starts and aggregate hires through canonical actions', () => {
    const fixture = settledResearchFixture();
    const view = buildResearchPortfolioView({
      day: fixture.evidence.day,
      hiringDay: 43,
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      settlement: fixture.evidence.research!,
      limits: RULES.research.fundedPrograms.limits,
      hiringRules: RULES.talent.hiring,
      requestedHireHeadcounts: { alignment: 4 },
    });
    const actions: PlayerAction[] = [];
    const act = (action: PlayerAction) => {
      actions.push(action);
      return [];
    };
    const opportunity = FundedResearchProgramCard({
      definition: V07_RESEARCH_PROGRAM_DEFINITIONS[1]!,
      opportunity: view.opportunities.find(
        ({ definitionId }) =>
          definitionId === V07_RESEARCH_PROGRAM_DEFINITIONS[1]!.id,
      )!,
      hasSettlement: true,
      act,
    });
    const start = findElement(
      opportunity,
      (element) =>
        element.props.ariaLabel === 'Architecture Scaling Recipes start plan',
    );
    const onStart = start?.props.onSubmit as
      ((event: FormEvent<HTMLFormElement>) => void) | undefined;
    onStart?.(
      fakeSubmit({
        cashBudgetPerDay: 100_000,
        computeBudgetPerDay: 16,
        requestedTalentCapacity: 10,
      }),
    );

    ResearchTalentPanel({
      talent: view.talent,
      hasSettlement: true,
      act,
      onHireHeadcountChange: () => undefined,
    });
    const alignmentTalent = view.talent.domains.find(
      ({ domain }) => domain === 'alignment',
    )!;
    const talent = TalentHireForm({
      talent: alignmentTalent,
      act,
      onHeadcountChange: () => undefined,
    });
    const hire = findElement(
      talent,
      (element) =>
        element.type === 'form' &&
        element.props['aria-label'] === 'Hire alignment talent',
    );
    const onHire = hire?.props.onSubmit as
      ((event: FormEvent<HTMLFormElement>) => void) | undefined;
    const talentHtml = renderToStaticMarkup(talent);
    expect(talentHtml).toContain(
      '$1,000,000 recruiting now · arrives in 30 days on D73 · adds $4,000/day salary',
    );
    onHire?.(fakeSubmit({ headcount: 5 }));
    expect(actions).toHaveLength(1);
    onHire?.(fakeSubmit({ headcount: 4 }));

    expect(actions).toEqual([
      {
        type: 'startResearchProgram',
        definitionId: 'architecture-recipes',
        cashBudgetPerDay: 100_000,
        computeBudgetPerDay: 16,
        requestedTalentCapacity: 10,
      },
      {
        type: 'hireAggregateTalent',
        domain: 'alignment',
        headcount: 4,
      },
    ]);
  });

  it('shows the pure active-cap reason and does not dispatch START or RESUME', () => {
    const state = createInitialState(707_103, {
      rulesetId: V07_RULESET_ID,
    });
    const portfolio = state.research.portfolio!;
    const alignment = V07_RESEARCH_PROGRAM_DEFINITIONS.find(
      ({ id }) => id === 'alignment-control',
    )!;
    const activeDefinitions = V07_RESEARCH_PROGRAM_DEFINITIONS.filter(
      ({ id }) => id !== alignment.id,
    ).slice(0, RULES.research.fundedPrograms.limits.maximumActivePrograms);
    portfolio.programs = [
      ...activeDefinitions.map((definition, index) => ({
        id: `player-research-${String(index + 1).padStart(6, '0')}`,
        definitionId: definition.id,
        definitionVersion: definition.version,
        createdDay: 1,
        cashBudgetPerDay: 0,
        computeBudgetPerDay: 0,
        requestedTalentCapacity: 0,
        progress: 0,
        active: true,
        status: 'active' as const,
      })),
      {
        id: 'player-research-000005',
        definitionId: alignment.id,
        definitionVersion: alignment.version,
        createdDay: 1,
        cashBudgetPerDay: 0,
        computeBudgetPerDay: 0,
        requestedTalentCapacity: 0,
        progress: 0,
        active: false,
        status: 'planned',
      },
    ];
    portfolio.nextProgramSequence = 6;
    const view = buildResearchPortfolioView({
      actorId: 'player',
      day: 1,
      hiringDay: 1,
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      portfolio,
      talent: state.company.talent!,
      limits: RULES.research.fundedPrograms.limits,
      hiringRules: RULES.talent.hiring,
    });
    const opportunity = view.opportunities.find(
      ({ definitionId }) => definitionId === alignment.id,
    )!;
    const actions: PlayerAction[] = [];
    const card = FundedResearchProgramCard({
      definition: alignment,
      program: view.programs.find(
        ({ definitionId }) => definitionId === alignment.id,
      ),
      opportunity,
      hasSettlement: false,
      act: (action) => {
        actions.push(action);
        return [];
      },
    });
    const html = renderToStaticMarkup(card);
    const resume = findElement(
      card,
      (element) =>
        element.type === 'button' && element.props.children === 'RESUME',
    );
    const onResume = resume?.props.onClick as (() => void) | undefined;

    expect(html).toContain(
      'All 4 active program slots are in use. Pause one program before starting or resuming another.',
    );
    expect(html).toMatch(/<button[^>]+disabled=""[^>]*>RESUME<\/button>/);
    onResume?.();
    expect(actions).toEqual([]);

    const startOpportunity = view.opportunities.find(
      ({ definitionId }) => definitionId === 'systems-serving',
    )!;
    const startDefinition = V07_RESEARCH_PROGRAM_DEFINITIONS.find(
      ({ id }) => id === startOpportunity.definitionId,
    )!;
    const startCard = FundedResearchProgramCard({
      definition: startDefinition,
      opportunity: startOpportunity,
      hasSettlement: false,
      act: (action) => {
        actions.push(action);
        return [];
      },
    });
    const startForm = findElement(
      startCard,
      (element) =>
        element.props.ariaLabel === `${startDefinition.name} start plan`,
    );
    const onStart = startForm?.props.onSubmit as
      ((event: FormEvent<HTMLFormElement>) => void) | undefined;
    onStart?.(
      fakeSubmit({
        cashBudgetPerDay: startDefinition.usefulCashPerDay,
        computeBudgetPerDay: startDefinition.usefulComputePerDay,
        requestedTalentCapacity: startDefinition.talent.usefulCapacity,
      }),
    );
    expect(actions).toEqual([]);
  });

  it('does not dispatch a disabled or mismatched aggregate hire preview', () => {
    const state = createInitialState(707_104, {
      rulesetId: V07_RULESET_ID,
    });
    const view = buildResearchPortfolioView({
      actorId: 'player',
      day: 9,
      hiringDay: 9,
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      portfolio: state.research.portfolio!,
      talent: state.company.talent!,
      limits: RULES.research.fundedPrograms.limits,
      hiringRules: RULES.talent.hiring,
      requestedHireHeadcounts: { alignment: 0 },
    });
    const actions: PlayerAction[] = [];
    const form = TalentHireForm({
      talent: view.talent.domains.find(
        ({ domain }) => domain === 'alignment',
      )!,
      act: (action) => {
        actions.push(action);
        return [];
      },
      onHeadcountChange: () => undefined,
    });
    const html = renderToStaticMarkup(form);
    const hire = findElement(
      form,
      (element) =>
        element.type === 'form' &&
        element.props['aria-label'] === 'Hire alignment talent',
    );
    const onHire = hire?.props.onSubmit as
      | ((event: FormEvent<HTMLFormElement>) => void)
      | undefined;

    expect(html).toMatch(/<button[^>]+disabled=""[^>]*>HIRE<\/button>/);
    expect(html).toContain(
      'Requested aggregate headcount must be a positive safe integer.',
    );
    onHire?.(fakeSubmit({ headcount: 0 }));
    onHire?.(fakeSubmit({ headcount: 1 }));
    expect(actions).toEqual([]);
  });
});

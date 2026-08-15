import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ECOSYSTEM_WIN_THRESHOLD,
  REFERENCE_PARAMS_B,
  TRUST_WIN_THRESHOLD,
} from '../../src/engine/constants';
import { priceTermSheet } from '../../src/engine/company/funding';
import { createFundingRoundSystem } from '../../src/engine/company/FundingRoundSystem';
import type {
  CompanyCapitalState,
  FundingRoundOffer,
  FundingRoundPublication,
} from '../../src/engine/company/contracts';
import {
  LEGACY_V06_RULESET_ID,
  resolveRuleset,
  V07_RULESET_ID,
} from '../../src/engine/core/rules';
import { buildActionReceipt } from '../../src/engine/guidance/actionReceipt';
import {
  buildOpeningDecision,
  buildQuarterDecision,
} from '../../src/engine/guidance/decisionAdvisor';
import {
  buildFocusGuide,
  GUIDANCE_FOCUS_OPTIONS,
} from '../../src/engine/guidance/focusGuide';
import type {
  GuidanceFocus,
  GuidanceContext,
} from '../../src/engine/guidance/types';
import { applyActions } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type {
  ActorActionOutcome,
  GameState,
  PlayerAction,
  QuarterReport,
} from '../../src/engine/types';

function report(
  overrides: Partial<QuarterReport> = {},
): QuarterReport {
  return {
    quarter: 1,
    traces: [],
    headlines: [],
    warnings: [],
    benchmarkRank: 4,
    pricePerfRank: 4,
    ...overrides,
  };
}

function guidanceContext(
  overrides: Partial<GuidanceContext> = {},
): GuidanceContext {
  return {
    focus: 'frontier',
    state: createInitialState(17),
    latestReport: report(),
    runwayQuarters: 8,
    ...overrides,
  };
}

function acceptedAction(
  before: GameState,
  action: PlayerAction,
): {
  before: GameState;
  after: GameState;
  outcome: ActorActionOutcome;
} {
  const result = applyActions(before, [action]);
  const outcome = result.actorActions[0];
  expect(outcome, `missing canonical outcome for ${action.type}`).toBeDefined();
  expect(
    outcome.outcome,
    `${action.type} fixture must be accepted before its receipt is tested: ${result.warnings.join('; ')}`,
  ).toBe('accepted');
  return { before, after: result.state, outcome };
}

function v07Initial(): GameState {
  return createInitialState(707, { rulesetId: V07_RULESET_ID });
}

function v07ResearchState(): GameState {
  return acceptedAction(v07Initial(), {
    type: 'startResearchProgram',
    definitionId: 'architecture-recipes',
    cashBudgetPerDay: 100_000,
    computeBudgetPerDay: 16,
    requestedTalentCapacity: 10,
  }).after;
}

function v07FundingOffer(
  capital: CompanyCapitalState,
  roundId: string,
  id: string,
  investorId: string,
  investment: number,
): FundingRoundOffer {
  return {
    ...priceTermSheet(capital.capTable, {
      id,
      investorId,
      preMoneyValuation: 40_000_000,
      preferredClassId: `${id}-preferred`,
      antiDilution: 'broad-based-weighted-average',
      liquidationPreference: {
        multiple: 1,
        participation: 'non-participating',
      },
      tranches: [
        {
          id: `${id}-close`,
          investment,
          condition: { kind: 'on-close' },
        },
      ],
    }),
    roundId,
    stage: 'series-a',
    governance: {
      founderSeats: 1,
      investorSeats: 1,
      independentSeats: 1,
      protectedDecisions: ['new-financing', 'sale'],
    },
    expiresDay: 20,
  };
}

function v07FundingPublication(): FundingRoundPublication {
  return {
    publishedDay: 1,
    snapshot: {
      stage: 'founder',
      revenueRunRate: 2_000_000,
      grossMargin: 0.6,
      growth: 0.5,
      wau: 80_000,
      mau: 200_000,
      retention: 0.55,
      researchAssetValue: 5_000_000,
      frontierPosition: 0.75,
      risk: 0.2,
      cash: 25_000_000,
      recurringBurn: 100_000,
    },
    valuation: {
      before: 10_000_000,
      low: 30_000_000,
      base: 40_000_000,
      high: 50_000_000,
      contributions: [
        {
          source: 'revenue-run-rate',
          label: 'Revenue run rate',
          amount: 30_000_000,
        },
      ],
    },
  };
}

function v07OpenFundingState(): GameState {
  const state = v07Initial();
  const system = createFundingRoundSystem(
    resolveRuleset(state).finance.startupRounds.lifecycle,
  );
  const preparing = system.startFundingRound(state.company.capital!, {
    openedDay: 1,
    closesDay: 31,
  });
  const roundId = preparing.activeRoundId!;
  state.company.capital = system.publishFundingOffers(
    preparing,
    [
      v07FundingOffer(
        preparing,
        roundId,
        'alpha-offer',
        'alpha-capital',
        4_000_000,
      ),
      v07FundingOffer(
        preparing,
        roundId,
        'zeta-offer',
        'zeta-capital',
        5_000_000,
      ),
    ],
    v07FundingPublication(),
  );
  return state;
}

describe('Cycle 3 decision guidance contract', () => {
  it('opens with one executable move that names the exact tab, section, and control', () => {
    const state = createInitialState(17);
    const decision = buildOpeningDecision(state);

    expect(decision).toMatchObject({
      id: 'opening-start-pretrain',
      target: {
        tab: 'models',
        section: 'train-new-model',
        control: 'start-pretrain',
        label: 'Models & API → Train New Model → Start pretrain',
      },
      action: {
        type: 'startPretrain',
        name: 'Model-2',
        targetGpuDays: 1_000,
        reservedGpus: 50,
        paramsB: REFERENCE_PARAMS_B,
      },
    });
    expect(decision.instruction).toContain('Models & API');
    expect(decision.instruction).toContain('Start pretrain');

    if (!decision.action) {
      throw new Error('Opening guidance must include an executable PlayerAction');
    }
    const result = applyActions(state, [decision.action]);
    expect(result.actorActions[0]?.outcome).toBe('accepted');
  });

  it('prioritizes a concrete funding decision when cash and runway are critical', () => {
    const state = createInitialState(21);
    state.company.cash = 900_000;
    state.pendingOffer = {
      amount: 10_000_000,
      equityFraction: 0.2,
      valuation: 50_000_000,
      downRound: false,
    };

    const decision = buildQuarterDecision(
      guidanceContext({
        state,
        latestReport: report({ benchmarkRank: 4, pricePerfRank: 4 }),
        runwayQuarters: 1,
      }),
    );

    expect(decision).toMatchObject({
      id: 'protect-runway',
      urgency: 'critical',
      target: {
        tab: 'finance',
        control: 'accept-funding',
      },
      action: { type: 'acceptFunding' },
      signals: {
        cash: 900_000,
        runwayQuarters: 1,
        benchmarkRank: 4,
        training: 'idle',
      },
    });
  });

  it('turns a weak rank and idle training queue into a next-model decision', () => {
    const context = guidanceContext({
      latestReport: report({ benchmarkRank: 4, pricePerfRank: 3 }),
      runwayQuarters: 8,
    });
    const decision = buildQuarterDecision(context);

    expect(decision).toMatchObject({
      id: 'close-benchmark-gap',
      target: {
        tab: 'models',
        section: 'train-new-model',
        control: 'start-pretrain',
      },
      action: { type: 'startPretrain' },
      signals: {
        cash: context.state.company.cash,
        runwayQuarters: 8,
        benchmarkRank: 4,
        training: 'idle',
      },
    });
  });

  it('recognizes an active run instead of recommending a duplicate pretrain', () => {
    const started = applyActions(createInitialState(31), [
      {
        type: 'startPretrain',
        name: 'Atlas',
        targetGpuDays: 1_000,
        reservedGpus: 50,
        paramsB: REFERENCE_PARAMS_B,
      },
    ]).state;
    const run = started.trainingRuns[0];

    const decision = buildQuarterDecision(
      guidanceContext({
        state: started,
        latestReport: report({ benchmarkRank: 4 }),
        runwayQuarters: 8,
      }),
    );

    expect(decision).toMatchObject({
      id: 'monitor-active-training',
      target: {
        tab: 'models',
        section: 'training-run',
        control: run.id,
      },
      signals: {
        cash: started.company.cash,
        runwayQuarters: 8,
        benchmarkRank: 4,
        training: 'active',
      },
    });
    expect(decision.instruction).toContain('Atlas');
    expect(decision.action).toBeUndefined();
  });
});

describe('Cycle 3 advisory focus guide contract', () => {
  const focuses: readonly GuidanceFocus[] = [
    'frontier',
    'efficiency',
    'open',
    'enterprise',
  ];

  it.each(focuses)(
    'gives the advisory %s guide tracked guideposts without binding an ending',
    (focus) => {
      const guide = buildFocusGuide(
        guidanceContext({ focus }),
      );

      expect(guide).toMatchObject({
        focus,
        observedCount: 0,
      });
      expect(guide).not.toHaveProperty('crown');
      expect(guide.guideposts.length).toBeGreaterThanOrEqual(3);
      expect(guide.guideposts.every((guidepost) => guidepost.target)).toBe(
        true,
      );
      expect(guide.guideposts.filter(
        (guidepost) => guidepost.status === 'suggested',
      )).toHaveLength(1);
      expect(new Set(guide.guideposts.map((guidepost) => guidepost.status)))
        .toEqual(new Set(['suggested', 'available']));
    },
  );

  it('offers strategy lenses without promising a matching crown', () => {
    expect(GUIDANCE_FOCUS_OPTIONS.map((option) => option.id)).toEqual(focuses);
    for (const option of GUIDANCE_FOCUS_OPTIONS) {
      expect(option).not.toHaveProperty('crown');
    }
  });

  it('marks the frontier and efficiency leadership milestones from the actual ranks', () => {
    const frontier = buildFocusGuide(
      guidanceContext({
        focus: 'frontier',
        latestReport: report({ benchmarkRank: 1 }),
      }),
    );
    const efficiency = buildFocusGuide(
      guidanceContext({
        focus: 'efficiency',
        latestReport: report({ pricePerfRank: 1 }),
      }),
    );

    expect(
      frontier.guideposts.find(
        (guidepost) => guidepost.id === 'frontier-lead-benchmark',
      )?.status,
    ).toBe('observed');
    expect(
      efficiency.guideposts.find(
        (guidepost) => guidepost.id === 'efficiency-lead-price-perf',
      )?.status,
    ).toBe('observed');
  });

  it('marks open and enterprise progress from live strategic resources', () => {
    const openState = createInitialState(41);
    openState.models[0].status = 'openWeights';
    openState.company.ecosystem = ECOSYSTEM_WIN_THRESHOLD;
    const enterpriseState = createInitialState(42);
    enterpriseState.company.trust = TRUST_WIN_THRESHOLD;
    enterpriseState.dataSources = ['publisherDeal'];

    const open = buildFocusGuide(
      guidanceContext({ focus: 'open', state: openState }),
    );
    const enterprise = buildFocusGuide(
      guidanceContext({ focus: 'enterprise', state: enterpriseState }),
    );

    expect(
      open.guideposts.find(
        (guidepost) => guidepost.id === 'open-build-ecosystem',
      )?.status,
    ).toBe('observed');
    expect(
      enterprise.guideposts.find(
        (guidepost) => guidepost.id === 'enterprise-build-trust',
      )?.status,
    ).toBe('observed');
  });

  it('can recommend licensed provenance as an optional enterprise opportunity', () => {
    const state = createInitialState(43);
    const decision = buildQuarterDecision(
      guidanceContext({
        focus: 'enterprise',
        state,
        latestReport: report(),
      }),
    );

    expect(decision).toMatchObject({
      id: 'enterprise-provenance',
      title: expect.stringMatching(/provenance|publisher/i),
      urgency: 'normal',
      target: {
        tab: 'research',
        section: 'data-sources',
        control: 'publisherDeal',
        label: 'Research → Publisher Consortium Deal → Acquire',
      },
      action: {
        type: 'acquireDataSource',
        sourceId: 'publisherDeal',
      },
    });
    expect(decision.instruction).toMatch(/consider|optional|trade-?off/i);
  });

  it.each<GuidanceFocus>(['frontier', 'efficiency', 'open', 'enterprise'])(
    'tracks meaningful adoption inside the %s guide',
    (focus) => {
      const below = buildFocusGuide(
        guidanceContext({ focus, marketShare: 0.029 }),
      );
      const adopted = buildFocusGuide(
        guidanceContext({ focus, marketShare: 0.03 }),
      );

      expect(
        below.guideposts.find(
          (guidepost) => guidepost.id === 'meaningful-adoption',
        )?.status,
      ).not.toBe('observed');
      expect(
        adopted.guideposts.find(
          (guidepost) => guidepost.id === 'meaningful-adoption',
        )?.status,
      ).toBe('observed');
    },
  );
});

describe('Cycle 3 accepted action receipts contract', () => {
  const initial = () =>
    createInitialState(73, { rulesetId: LEGACY_V06_RULESET_ID });

  const cases: ReadonlyArray<{
    name: string;
    setup: () => {
      before: GameState;
      action: PlayerAction;
    };
    title: string;
    detail: RegExp;
  }> = [
    {
      name: 'GPU purchase',
      setup: () => ({
        before: initial(),
        action: { type: 'buyGpus', count: 10 },
      }),
      title: 'GPU order placed',
      detail: /10 GPUs/i,
    },
    {
      name: 'research budget',
      setup: () => ({
        before: initial(),
        action: {
          type: 'setResearchBudget',
          dollarsPerQuarter: 1_000_000,
        },
      }),
      title: 'R&D budget updated',
      detail: /\$1(?:\.0)?M.*quarter/i,
    },
    {
      name: 'research focus',
      setup: () => ({
        before: initial(),
        action: { type: 'setResearchFocus', nodeId: 'scalingRecipes' },
      }),
      title: 'Research focused',
      detail: /Scaling Recipes/i,
    },
    {
      name: 'training start',
      setup: () => ({
        before: initial(),
        action: {
          type: 'startPretrain',
          name: 'Atlas',
          targetGpuDays: 1_000,
          reservedGpus: 50,
          paramsB: REFERENCE_PARAMS_B,
        },
      }),
      title: 'Training started',
      detail: /Atlas.*1,?000 GPU-days/i,
    },
    {
      name: 'deployment',
      setup: () => {
        const before = initial();
        before.models[0].status = 'ready';
        return {
          before,
          action: { type: 'deploy', modelId: 'nova-1', price: 12 },
        };
      },
      title: 'Model deployed',
      detail: /Nova-1.*\$12(?:\.00)?/i,
    },
    {
      name: 'repricing',
      setup: () => ({
        before: initial(),
        action: { type: 'setPrice', modelId: 'nova-1', price: 8 },
      }),
      title: 'Price updated',
      detail: /Nova-1.*\$8(?:\.00)?/i,
    },
    {
      name: 'open release',
      setup: () => ({
        before: initial(),
        action: { type: 'releaseOpenWeights', modelId: 'nova-1' },
      }),
      title: 'Open weights released',
      detail: /Nova-1/i,
    },
    {
      name: 'funding',
      setup: () => {
        const before = initial();
        before.pendingOffer = {
          amount: 10_000_000,
          equityFraction: 0.2,
          valuation: 50_000_000,
          downRound: false,
        };
        return { before, action: { type: 'acceptFunding' } };
      },
      title: 'Funding accepted',
      detail: /\$10(?:\.0)?M.*20%/i,
    },
  ];

  it.each(cases)(
    'formats a positive $name receipt from the accepted canonical outcome',
    ({ setup, title, detail }) => {
      const { before, action } = setup();
      const input = acceptedAction(before, action);
      const receipt = buildActionReceipt(input);

      expect(receipt).toMatchObject({
        tone: 'success',
        actionType: action.type,
        title,
      });
      expect(receipt?.detail).toMatch(detail);
    },
  );

  it('does not turn rejected or autonomous actions into player success receipts', () => {
    const rejected = applyActions(initial(), [
      { type: 'buyGpus', count: -1 },
    ]);
    expect(
      buildActionReceipt({
        before: initial(),
        after: rejected.state,
        outcome: rejected.actorActions[0],
      }),
    ).toBeUndefined();

    const player = acceptedAction(initial(), {
      type: 'setPrice',
      modelId: 'nova-1',
      price: 9,
    });
    expect(
      buildActionReceipt({
        ...player,
        outcome: { ...player.outcome, actorId: 'cheapmind', origin: 'rival' },
      }),
    ).toBeUndefined();
  });
});

describe('v0.7 accepted action receipts contract', () => {
  const cases: ReadonlyArray<{
    name: string;
    setup: () => { before: GameState; action: PlayerAction };
    expected: {
      tone: 'success';
      actionType: PlayerAction['type'];
      title: string;
      detail: string;
    };
  }> = [
    {
      name: 'program start',
      setup: () => ({
        before: v07Initial(),
        action: {
          type: 'startResearchProgram',
          definitionId: 'architecture-recipes',
          cashBudgetPerDay: 100_000,
          computeBudgetPerDay: 16,
          requestedTalentCapacity: 10,
        },
      }),
      expected: {
        tone: 'success',
        actionType: 'startResearchProgram',
        title: 'Research program started',
        detail:
          'Architecture Scaling Recipes started at $100K/day, 16 GPUs/day, and 10 talent capacity.',
      },
    },
    {
      name: 'program budgets',
      setup: () => ({
        before: v07ResearchState(),
        action: {
          type: 'setResearchProgramBudgets',
          programId: 'player-research-000001',
          cashBudgetPerDay: 90_000,
          computeBudgetPerDay: 14,
        },
      }),
      expected: {
        tone: 'success',
        actionType: 'setResearchProgramBudgets',
        title: 'Research budgets updated',
        detail:
          'Architecture Scaling Recipes now has $90K/day and 14 GPUs/day.',
      },
    },
    {
      name: 'program talent',
      setup: () => ({
        before: v07ResearchState(),
        action: {
          type: 'setResearchTalentAllocation',
          programId: 'player-research-000001',
          requestedTalentCapacity: 8,
        },
      }),
      expected: {
        tone: 'success',
        actionType: 'setResearchTalentAllocation',
        title: 'Research talent updated',
        detail: 'Architecture Scaling Recipes now requests 8 talent capacity.',
      },
    },
    {
      name: 'program pause',
      setup: () => ({
        before: v07ResearchState(),
        action: {
          type: 'setResearchProgramActive',
          programId: 'player-research-000001',
          active: false,
        },
      }),
      expected: {
        tone: 'success',
        actionType: 'setResearchProgramActive',
        title: 'Research program paused',
        detail: 'Architecture Scaling Recipes will stop daily resource use.',
      },
    },
    {
      name: 'program resume',
      setup: () => {
        const before = acceptedAction(v07ResearchState(), {
          type: 'setResearchProgramActive',
          programId: 'player-research-000001',
          active: false,
        }).after;
        return {
          before,
          action: {
            type: 'setResearchProgramActive',
            programId: 'player-research-000001',
            active: true,
          },
        };
      },
      expected: {
        tone: 'success',
        actionType: 'setResearchProgramActive',
        title: 'Research program resumed',
        detail: 'Architecture Scaling Recipes will use its configured resources.',
      },
    },
    {
      name: 'aggregate hire',
      setup: () => ({
        before: v07Initial(),
        action: {
          type: 'hireAggregateTalent',
          domain: 'architectures',
          headcount: 2,
        },
      }),
      expected: {
        tone: 'success',
        actionType: 'hireAggregateTalent',
        title: 'Talent search started',
        detail:
          '2 architecture hires are due on day 31; $500K recruiting cost booked.',
      },
    },
    {
      name: 'funding-round start',
      setup: () => ({
        before: v07Initial(),
        action: { type: 'startFundingRound', stage: 'series-a' },
      }),
      expected: {
        tone: 'success',
        actionType: 'startFundingRound',
        title: 'Series A round started',
        detail: 'Series A is preparing and closes on day 31.',
      },
    },
  ];

  it.each(cases)('formats the accepted $name result', ({ setup, expected }) => {
    const { before, action } = setup();
    expect(buildActionReceipt(acceptedAction(before, action))).toEqual(expected);
  });

  it('names the selected v0.7 offer, immediate proceeds, stage, and derived founder ownership', () => {
    const before = v07OpenFundingState();
    before.pendingOffer = {
      amount: 1_000_000,
      equityFraction: 0.5,
      valuation: 2_000_000,
      downRound: false,
    };
    const input = acceptedAction(before, {
      type: 'acceptFunding',
      offerId: 'alpha-offer',
    });

    expect(buildActionReceipt(input)).toEqual({
      tone: 'success',
      actionType: 'acceptFunding',
      title: 'Funding accepted',
      detail:
        '$4.0M added from alpha-capital in Series A; founder ownership is 90.9%.',
    });
  });

  it('preserves the exact legacy funding receipt', () => {
    const before = createInitialState(73, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    before.pendingOffer = {
      amount: 10_000_000,
      equityFraction: 0.2,
      valuation: 50_000_000,
      downRound: false,
    };

    expect(
      buildActionReceipt(
        acceptedAction(before, { type: 'acceptFunding' }),
      ),
    ).toEqual({
      tone: 'success',
      actionType: 'acceptFunding',
      title: 'Funding accepted',
      detail: '$10.0M added for 20% equity.',
    });
  });

  it('explicitly omits a player receipt for incumbent-only budget requests', () => {
    const state = v07Initial();
    const action = {
      type: 'requestIncumbentCapitalBudget',
      amount: 10_000_000,
    } as unknown as PlayerAction;

    expect(
      buildActionReceipt({
        before: state,
        after: state,
        outcome: {
          actorId: 'player',
          origin: 'player',
          action,
          outcome: 'accepted',
          warnings: [],
        },
      }),
    ).toBeUndefined();

    const source = readFileSync(
      new URL('../../src/engine/guidance/actionReceipt.ts', import.meta.url),
      'utf8',
    );
    expect(source).toMatch(
      /case 'requestIncumbentCapitalBudget':\s*return undefined;/,
    );
  });
});

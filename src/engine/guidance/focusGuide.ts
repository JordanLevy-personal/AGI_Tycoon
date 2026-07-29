import {
  ECOSYSTEM_WIN_THRESHOLD,
  MEANINGFUL_ADOPTION_SHARE,
  REFERENCE_PARAMS_B,
  TRUST_WIN_THRESHOLD,
} from '../constants';
import type {
  FocusGuide,
  GuidanceFocus,
  GuidanceContext,
  GuideStep,
  NavigationTarget,
} from './types';

interface MilestoneDefinition {
  id: string;
  label: string;
  detail: string;
  target: NavigationTarget;
  complete(context: GuidanceContext): boolean;
}

interface FocusDefinition {
  label: string;
  summary: string;
  milestones: readonly MilestoneDefinition[];
}

const ADOPTION_MILESTONE: MilestoneDefinition = {
  id: 'meaningful-adoption',
  label: `Reach ${Math.round(MEANINGFUL_ADOPTION_SHARE * 100)}% market share`,
  detail: 'Broad adoption makes any strategic advantage matter.',
  target: {
    tab: 'market',
    section: 'market-share',
    control: 'player-share',
    label: 'Market → Market share',
  },
  complete: ({ marketShare }) =>
    (marketShare ?? 0) >= MEANINGFUL_ADOPTION_SHARE,
};

const modelsTarget = (
  control: string,
  label: string,
): NavigationTarget => ({
  tab: 'models',
  section: 'portfolio',
  control,
  label,
});

const FOCUS_GUIDES: Record<GuidanceFocus, FocusDefinition> = {
  frontier: {
    label: 'Frontier Lab',
    summary: 'Out-train the field, then turn benchmark leadership into adoption.',
    milestones: [
      {
        id: 'frontier-train',
        label: 'Start a successor model',
        detail: 'Put idle compute into a capability run.',
        target: {
          tab: 'models',
          section: 'train-new-model',
          control: 'start-pretrain',
          label: 'Models & API → Train New Model',
        },
        complete: ({ state }) =>
          state.trainingRuns.some((run) => run.kind === 'pretrain') ||
          state.models.length > 1,
      },
      {
        id: 'frontier-research',
        label: 'Unlock scaling leverage',
        detail: 'Scaling Recipes and data quality make each GPU-day count.',
        target: {
          tab: 'research',
          section: 'tech-tree',
          control: 'scalingRecipes',
          label: 'Research → Scaling Recipes',
        },
        complete: ({ state }) =>
          state.research.unlocked.includes('scalingRecipes'),
      },
      {
        id: 'frontier-lead-benchmark',
        label: 'Reach benchmark rank #1',
        detail: 'Benchmark leadership is strongest when customers also adopt it.',
        target: {
          tab: 'market',
          section: 'leaderboards',
          control: 'benchmark',
          label: 'Market → Benchmark leaderboard',
        },
        complete: ({ latestReport }) => latestReport?.benchmarkRank === 1,
      },
    ],
  },
  efficiency: {
    label: 'Efficient Utility',
    summary: 'Win on capability per dollar with throughput research and right-sized models.',
    milestones: [
      {
        id: 'efficiency-research',
        label: 'Focus Quantization',
        detail: 'Serving throughput is the foundation of the low-price strategy.',
        target: {
          tab: 'research',
          section: 'tech-tree',
          control: 'quantization',
          label: 'Research → Quantization',
        },
        complete: ({ state }) =>
          state.research.unlocked.includes('quantization'),
      },
      // Was "unlock and ship a distilled model" until 2026-07-28, when
      // distillation was parked (constants.ts DISTILLATION_ENABLED). The
      // milestone it replaces was unreachable without the mechanic — nothing
      // else in the engine lifts stats.efficiency above 50 — and a guide with
      // a step that can never turn green is worse than no guide.
      {
        id: 'efficiency-right-sized',
        label: 'Ship a right-sized model',
        detail:
          `Train under ${REFERENCE_PARAMS_B}B: a smaller model gives up some capability ` +
          'and serves proportionally more tokens per GPU, which is where the margin is.',
        target: {
          tab: 'models',
          section: 'train-new-model',
          control: 'start-pretrain',
          label: 'Models & API → Train New Model',
        },
        complete: ({ state }) =>
          state.models.some(
            (model) =>
              model.paramsB < REFERENCE_PARAMS_B &&
              (model.status === 'serving' || model.status === 'openWeights'),
          ),
      },
      {
        id: 'efficiency-lead-price-perf',
        label: 'Reach price/performance rank #1',
        detail: 'Keep quality credible while undercutting the frontier labs.',
        target: {
          tab: 'market',
          section: 'leaderboards',
          control: 'price-performance',
          label: 'Market → Price/performance leaderboard',
        },
        complete: ({ latestReport }) => latestReport?.pricePerfRank === 1,
      },
    ],
  },
  open: {
    label: 'Open Ecosystem',
    summary: 'Trade API exclusivity for ecosystem growth that compounds demand.',
    milestones: [
      {
        id: 'open-release',
        label: 'Release a model’s weights',
        detail: 'Open a capable release after establishing a serving successor.',
        target: modelsTarget('release-open-weights', 'Models & API → Release open weights'),
        complete: ({ state }) =>
          state.models.some((model) => model.status === 'openWeights'),
      },
      {
        id: 'open-build-ecosystem',
        label: `Reach ${ECOSYSTEM_WIN_THRESHOLD} ecosystem`,
        detail: 'Successive releases and community momentum build the moat.',
        target: {
          tab: 'dashboard',
          section: 'trajectory',
          control: 'ecosystem',
          label: 'Dashboard → Ecosystem',
        },
        complete: ({ state }) =>
          state.company.ecosystem >= ECOSYSTEM_WIN_THRESHOLD,
      },
    ],
  },
  enterprise: {
    label: 'Trusted Enterprise',
    summary: 'Protect service, improve alignment, and earn premium recurring demand.',
    milestones: [
      {
        id: 'enterprise-licensed-data',
        label: 'License publisher provenance',
        detail:
          'An optional trust boost and enterprise-oriented corpus can accelerate a premium position.',
        target: {
          tab: 'research',
          section: 'data-sources',
          control: 'publisherDeal',
          label: 'Research → Publisher Consortium Deal',
        },
        complete: ({ state }) => state.dataSources.includes('publisherDeal'),
      },
      {
        id: 'enterprise-successor',
        label: 'Build a credible successor',
        detail:
          'A stronger model creates room for premium service and later alignment work.',
        target: {
          tab: 'models',
          section: 'train-new-model',
          control: 'start-pretrain',
          label: 'Models & API → Train New Model',
        },
        complete: ({ state }) =>
          state.trainingRuns.some((run) => run.kind === 'pretrain') ||
          state.models.some(
            (model) =>
              model.id !== 'nova-1' &&
              model.stats.capability >= 40,
          ),
      },
      {
        id: 'enterprise-build-trust',
        label: `Build trust to ${TRUST_WIN_THRESHOLD}`,
        detail: 'Avoid outages while alignment and licensed data earn confidence.',
        target: {
          tab: 'dashboard',
          section: 'trajectory',
          control: 'trust',
          label: 'Dashboard → Trust',
        },
        complete: ({ state }) =>
          state.company.trust >= TRUST_WIN_THRESHOLD,
      },
      {
        id: 'enterprise-profitable',
        label: 'Finish with a profitable run rate',
        detail: 'Trust is a business strategy only when premium demand funds it.',
        target: {
          tab: 'dashboard',
          section: 'today',
          control: 'net',
          label: 'Dashboard → Today → Net',
        },
        complete: ({ state }) =>
          state.models
            .filter((model) => model.status === 'serving')
            .reduce((sum, model) => sum + model.demandBase * model.price, 0) >
          1_500_000 + state.company.gpus * 6_000,
      },
    ],
  },
};

export const GUIDANCE_FOCUS_OPTIONS = (
  Object.entries(FOCUS_GUIDES) as Array<[GuidanceFocus, FocusDefinition]>
).map(([id, guide]) => ({
  id,
  label: guide.label,
  summary: guide.summary,
}));

export function buildFocusGuide(
  context: GuidanceContext,
): FocusGuide {
  if (!context.focus) {
    throw new Error('A guidance focus is required to build its guideposts.');
  }
  const definition = FOCUS_GUIDES[context.focus];
  const definitions = [...definition.milestones, ADOPTION_MILESTONE];
  const observed = definitions.map((milestone) =>
    milestone.complete(context),
  );
  const suggestedIndex = observed.findIndex((value) => !value);
  const guideposts: GuideStep[] = definitions.map(
    (milestone, index) => ({
      id: milestone.id,
      label: milestone.label,
      detail: milestone.detail,
      target: milestone.target,
      status: observed[index]
        ? 'observed'
        : index === suggestedIndex
          ? 'suggested'
          : 'available',
    }),
  );

  return {
    focus: context.focus,
    label: definition.label,
    summary: definition.summary,
    observedCount: observed.filter(Boolean).length,
    guideposts,
    suggestedGuidepost:
      suggestedIndex >= 0 ? guideposts[suggestedIndex] : undefined,
  };
}

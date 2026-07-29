import { REFERENCE_PARAMS_B } from '../constants';
import { findDataSource } from '../data/dataSources';
import type { GameState, TrainingRun } from '../types';
import type {
  DecisionPrompt,
  DecisionSignals,
  GuidanceFocus,
  GuidanceContext,
  NavigationTarget,
} from './types';

/** The size the efficiency guide points at: a quarter of the reference, which
 * is exactly the serving economics distillation used to hand out free. */
const EFFICIENCY_PARAMS_B = REFERENCE_PARAMS_B / 4;

const MODELS_TRAIN_TARGET: NavigationTarget = {
  tab: 'models',
  section: 'train-new-model',
  control: 'start-pretrain',
  label: 'Models & API → Train New Model → Start pretrain',
};

function signals(context: GuidanceContext): DecisionSignals {
  const ready = context.state.models.some((model) => model.status === 'ready');
  return {
    cash: context.state.company.cash,
    runwayQuarters: context.runwayQuarters,
    benchmarkRank: context.latestReport?.benchmarkRank,
    pricePerfRank: context.latestReport?.pricePerfRank,
    training: ready
      ? 'ready'
      : context.state.trainingRuns.length > 0
        ? 'active'
        : 'idle',
  };
}

function activeRun(state: GameState): TrainingRun | undefined {
  return state.trainingRuns[0];
}

interface DecisionRule {
  id: string;
  matches(context: GuidanceContext, current: DecisionSignals): boolean;
  build(context: GuidanceContext, current: DecisionSignals): DecisionPrompt;
}

const DECISION_RULES: readonly DecisionRule[] = [
  {
    id: 'protect-runway',
    matches: (context, current) =>
      current.runwayQuarters !== undefined &&
      current.runwayQuarters <= 2 &&
      context.state.pendingOffer !== undefined,
    build: (_context, current) => ({
      id: 'protect-runway',
      title: 'Protect the runway',
      instruction:
        'Open Finance and decide on the live funding offer before committing more cash.',
      urgency: 'critical',
      target: {
        tab: 'finance',
        section: 'funding-offer',
        control: 'accept-funding',
        label: 'Finance → Funding Offer → Accept funding',
      },
      action: { type: 'acceptFunding' },
      signals: current,
    }),
  },
  {
    id: 'deploy-ready-model',
    matches: (_context, current) => current.training === 'ready',
    build: (context, current) => {
      const model = context.state.models.find((candidate) => candidate.status === 'ready');
      return {
        id: 'deploy-ready-model',
        title: `${model?.name ?? 'Your model'} is ready`,
        instruction:
          'Open Models & API, select the ready model, set a launch price, and deploy it before time advances.',
        urgency: 'warning',
        target: {
          tab: 'models',
          section: 'portfolio',
          control: model?.id ?? 'ready-model',
          label: 'Models & API → Ready model → Deploy',
        },
        ...(model
          ? { action: { type: 'deploy' as const, modelId: model.id, price: 10 } }
          : {}),
        signals: current,
      };
    },
  },
  {
    id: 'monitor-active-training',
    matches: (_context, current) => current.training === 'active',
    build: (context, current) => {
      const run = activeRun(context.state);
      const model = context.state.models.find((candidate) => candidate.id === run?.modelId);
      const remaining = run
        ? Math.max(0, run.targetGpuDays - run.investedGpuDays)
        : 0;
      return {
        id: 'monitor-active-training',
        title: `${model?.name ?? 'Training'} is in flight`,
        instruction:
          `${model?.name ?? 'The active run'} has ${Math.ceil(remaining).toLocaleString()} GPU-days left. ` +
          'Review its reservation against serving capacity before changing course.',
        urgency: 'normal',
        target: {
          tab: 'models',
          section: 'training-run',
          control: run?.id ?? 'active-training',
          label: 'Models & API → Active training run',
        },
        signals: current,
      };
    },
  },
  {
    id: 'enterprise-provenance',
    matches: (context, current) => {
      const source = findDataSource('publisherDeal');
      return (
        context.focus === 'enterprise' &&
        current.training === 'idle' &&
        !context.state.dataSources.includes('publisherDeal') &&
        source !== undefined &&
        context.state.company.cash >= source.cost
      );
    },
    build: (_context, current) => ({
      id: 'enterprise-provenance',
      title: 'Consider licensed provenance',
      instruction:
        'Publisher provenance is an optional $3M trade-off: it raises trust now and improves future enterprise-oriented training, but you can skip it or pivot later.',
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
      signals: current,
    }),
  },
  {
    id: 'efficiency-research',
    matches: (context) =>
      context.focus === 'efficiency' &&
      !context.state.research.unlocked.includes('quantization'),
    build: (context, current) => {
      const focused = context.state.research.focusNodeId === 'quantization';
      return {
        id: 'efficiency-research',
        title: focused ? 'Finish Quantization' : 'Make every GPU cheaper',
        instruction: focused
          ? 'Quantization is underway. Keep R&D funded and advance time until the throughput upgrade unlocks.'
          : 'Open Research, focus Quantization, and fund it before the efficiency race gets away.',
        urgency: 'normal',
        target: {
          tab: 'research',
          section: 'tech-tree',
          control: 'quantization',
          label: focused
            ? 'Research → Quantization progress'
            : 'Research → Quantization → Focus',
        },
        ...(!focused
          ? { action: { type: 'setResearchFocus' as const, nodeId: 'quantization' } }
          : {}),
        signals: current,
      };
    },
  },
  // Rewritten 2026-07-28, when distillation was parked (constants.ts
  // DISTILLATION_ENABLED). These three rules used to be one script — train a
  // teacher, unlock Distillation, distill it — and the identity has to buy the
  // same serving economics at the training desk now: train SMALL. The scaling
  // law charges (paramsB/reference)^0.5 inside the log, so a quarter-sized
  // model gives up ~6 capability against the same compute and serves four
  // times the tokens per GPU. Guidance says exactly that, because it is the
  // whole trade the player is being asked to make.
  {
    id: 'efficiency-train-right-sized',
    matches: (context, current) =>
      context.focus === 'efficiency' &&
      current.training === 'idle' &&
      !context.state.models.some(
        (model) => model.paramsB < REFERENCE_PARAMS_B,
      ),
    build: (_context, current) => ({
      id: 'efficiency-train-right-sized',
      title: 'Train small, on purpose',
      instruction:
        `Start a ${EFFICIENCY_PARAMS_B}B run in Models & API. It gives up some capability against ` +
        `a ${REFERENCE_PARAMS_B}B model on the same compute and serves ` +
        `${Math.round(REFERENCE_PARAMS_B / EFFICIENCY_PARAMS_B)}x the tokens per GPU — that gap is your margin.`,
      urgency: 'normal',
      target: MODELS_TRAIN_TARGET,
      action: {
        type: 'startPretrain',
        name: 'Base',
        targetGpuDays: 1_200,
        reservedGpus: 50,
        paramsB: EFFICIENCY_PARAMS_B,
      },
      signals: current,
    }),
  },
  {
    id: 'efficiency-throughput-chain',
    matches: (context) =>
      context.focus === 'efficiency' &&
      context.state.research.unlocked.includes('quantization') &&
      !context.state.research.unlocked.includes('speculativeDecoding'),
    build: (context, current) => ({
      id: 'efficiency-throughput-chain',
      title: 'Finish the throughput chain',
      instruction:
        'Focus Speculative Decoding & Batching in Research: every point of throughput is volume the low price can carry without another rack.',
      urgency: 'normal',
      target: {
        tab: 'research',
        section: 'tech-tree',
        control: 'speculativeDecoding',
        label: 'Research → Speculative Decoding & Batching → Focus',
      },
      ...(context.state.research.focusNodeId !== 'speculativeDecoding'
        ? {
            action: {
              type: 'setResearchFocus' as const,
              nodeId: 'speculativeDecoding',
            },
          }
        : {}),
      signals: current,
    }),
  },
  {
    id: 'open-release',
    matches: (context) =>
      context.focus === 'open' &&
      !context.state.models.some((model) => model.status === 'openWeights'),
    build: (_context, current) => ({
      id: 'open-release',
      title: 'Build something worth opening',
      instruction:
        'Train a successor first; after deployment, release its weights to compound ecosystem demand.',
      urgency: 'normal',
      target: MODELS_TRAIN_TARGET,
      action: {
        type: 'startPretrain',
        name: 'Libre',
        targetGpuDays: 1_000,
        reservedGpus: 50,
      },
      signals: current,
    }),
  },
  {
    id: 'enterprise-successor',
    matches: (context, current) =>
      context.focus === 'enterprise' &&
      current.training === 'idle' &&
      !context.state.models.some(
        (model) =>
          model.id !== 'nova-1' &&
          model.stats.capability >= 40,
      ),
    build: (_context, current) => ({
      id: 'enterprise-successor',
      title: 'Build a credible enterprise successor',
      instruction:
        'Train a measured successor without starving Nova-1. A stronger base creates room for premium service and effective alignment work.',
      urgency: 'normal',
      target: MODELS_TRAIN_TARGET,
      action: {
        type: 'startPretrain',
        name: 'Steady',
        reservedGpus: 50,
        targetGpuDays: 400,
      },
      signals: current,
    }),
  },
  {
    id: 'close-benchmark-gap',
    matches: (context, current) =>
      context.focus === 'frontier' &&
      (current.benchmarkRank ?? 4) > 1 &&
      current.training === 'idle',
    build: (_context, current) => ({
      id: 'close-benchmark-gap',
      title: 'Close the benchmark gap',
      instruction:
        'Open Models & API and start the next pretrain while your fleet is idle.',
      urgency: 'normal',
      target: MODELS_TRAIN_TARGET,
      action: {
        type: 'startPretrain',
        name: 'Model-2',
        targetGpuDays: 1_000,
        reservedGpus: 50,
      },
      signals: current,
    }),
  },
];

export function buildOpeningDecision(state: GameState): DecisionPrompt {
  return {
    id: 'opening-start-pretrain',
    title: 'Ship the next model',
    instruction:
      'Open Models & API → Train New Model, keep the 1,000 GPU-day / 50 GPU defaults, name Model-2, and press Start pretrain.',
    urgency: 'normal',
    target: MODELS_TRAIN_TARGET,
    action: {
      type: 'startPretrain',
      name: 'Model-2',
      targetGpuDays: 1_000,
      reservedGpus: 50,
      paramsB: state.models[0]?.paramsB ?? 70,
    },
    signals: {
      cash: state.company.cash,
      benchmarkRank: undefined,
      pricePerfRank: undefined,
      training: 'idle',
    },
  };
}

export function buildQuarterDecision(context: GuidanceContext): DecisionPrompt {
  const current = signals(context);
  const rule = DECISION_RULES.find((candidate) => candidate.matches(context, current));
  if (rule) return rule.build(context, current);

  const targetByFocus: Record<GuidanceFocus, NavigationTarget> = {
    frontier: {
      tab: 'market',
      section: 'leaderboards',
      control: 'benchmark',
      label: 'Market → Benchmark leaderboard',
    },
    efficiency: {
      tab: 'market',
      section: 'leaderboards',
      control: 'price-performance',
      label: 'Market → Price/performance leaderboard',
    },
    open: {
      tab: 'market',
      section: 'segments',
      control: 'developers',
      label: 'Market → Developer segment',
    },
    enterprise: {
      tab: 'dashboard',
      section: 'today',
      control: 'trust',
      label: 'Dashboard → Trust and service health',
    },
  };

  const generalTarget: NavigationTarget = {
    tab: 'dashboard',
    section: 'trajectory',
    label: 'Dashboard → Company trajectory',
  };

  return {
    id: 'review-position',
    title: 'Review your position',
    instruction:
      'Compare your company, product, and rival positions before committing the next quarter. You can switch guidance focus without changing the run.',
    urgency: 'normal',
    target: context.focus ? targetByFocus[context.focus] : generalTarget,
    signals: current,
  };
}

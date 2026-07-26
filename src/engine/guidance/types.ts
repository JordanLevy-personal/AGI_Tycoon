import type { GameState, PlayerAction, QuarterReport } from '../types';

/** A switchable coaching lens. It never constrains actions or ending rules. */
export type GuidanceFocus =
  | 'frontier'
  | 'efficiency'
  | 'open'
  | 'enterprise';

export type GuidanceTab =
  | 'dashboard'
  | 'models'
  | 'research'
  | 'compute'
  | 'market'
  | 'finance';

export interface NavigationTarget {
  tab: GuidanceTab;
  section?: string;
  control?: string;
  label: string;
}

export interface DecisionSignals {
  cash: number;
  runwayQuarters?: number;
  benchmarkRank?: number;
  pricePerfRank?: number;
  training: 'idle' | 'active' | 'ready';
}

export interface DecisionPrompt {
  id: string;
  title: string;
  instruction: string;
  urgency: 'normal' | 'warning' | 'critical';
  target: NavigationTarget;
  action?: PlayerAction;
  signals: DecisionSignals;
}

export interface GuidanceContext {
  focus?: GuidanceFocus;
  state: GameState;
  latestReport?: QuarterReport;
  runwayQuarters?: number;
  /** Latest observed player share, 0..1. */
  marketShare?: number;
}

export type GuideStepStatus = 'observed' | 'suggested' | 'available';

export interface GuideStep {
  id: string;
  label: string;
  target: NavigationTarget;
  status: GuideStepStatus;
  detail: string;
}

export interface FocusGuide {
  focus: GuidanceFocus;
  label: string;
  summary: string;
  observedCount: number;
  guideposts: GuideStep[];
  suggestedGuidepost?: GuideStep;
}

export interface ActionReceipt {
  tone: 'success';
  actionType: PlayerAction['type'];
  title: string;
  detail: string;
}

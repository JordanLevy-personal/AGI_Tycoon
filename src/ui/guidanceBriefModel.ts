import { buildOpeningDecision, buildQuarterDecision } from '../engine/guidance/decisionAdvisor';
import { buildFocusGuide } from '../engine/guidance/focusGuide';
import type {
  DecisionPrompt,
  FocusGuide,
  GuidanceFocus,
} from '../engine/guidance/types';
import type { GameState, QuarterReport } from '../engine/types';

export interface GuidanceBriefInput {
  state: GameState;
  focus?: GuidanceFocus;
  latestReport?: QuarterReport;
  latestHistory?: {
    burn: number;
    revenue: number;
  };
  marketShare?: number;
}

export interface GuidanceBriefSnapshot {
  decision: DecisionPrompt;
  focus: GuidanceFocus | undefined;
  guide: FocusGuide | undefined;
}

function isOpeningState(input: GuidanceBriefInput): boolean {
  return (
    input.state.quarter === 1 &&
    input.state.dayOfQuarter === 1 &&
    input.latestReport === undefined &&
    input.latestHistory === undefined &&
    input.state.trainingRuns.length === 0 &&
    input.state.pendingOffer === undefined &&
    !input.state.models.some((model) => model.status === 'ready')
  );
}

/** Pure adapter shared by the compact card and full advisory surface. */
export function buildGuidanceBriefModel(
  input: GuidanceBriefInput,
): GuidanceBriefSnapshot {
  const netBurn = input.latestHistory
    ? input.latestHistory.burn - input.latestHistory.revenue
    : 0;
  const runwayQuarters =
    netBurn > 0
      ? Math.max(0, Math.floor(input.state.company.cash / netBurn))
      : undefined;
  const context = {
    focus: input.focus,
    state: input.state,
    latestReport: input.latestReport,
    runwayQuarters,
    marketShare: input.marketShare,
  };

  return {
    decision: !input.focus && isOpeningState(input)
      ? buildOpeningDecision(input.state)
      : buildQuarterDecision(context),
    focus: input.focus,
    guide: input.focus ? buildFocusGuide(context) : undefined,
  };
}

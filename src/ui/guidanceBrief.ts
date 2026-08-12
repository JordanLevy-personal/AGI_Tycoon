import type { GuidanceFocus } from '../engine/guidance/types';
import {
  buildGuidanceBriefModel,
  type GuidanceBriefSnapshot,
} from './guidanceBriefModel';
import { useGame } from './store';

export interface GuidanceBriefModel extends GuidanceBriefSnapshot {
  setFocus: (focus: GuidanceFocus) => void;
}

/**
 * Adapts live store state into the existing pure guidance model. Rendering
 * surfaces can stay small while sharing one definition of the current move.
 */
export function useGuidanceBrief(): GuidanceBriefModel {
  const state = useGame((store) => store.state);
  const focus = useGame((store) => store.guidanceFocus);
  const setFocus = useGame((store) => store.setGuidanceFocus);
  const reports = useGame((store) => store.reports);
  const history = useGame((store) => store.history);
  const lastDay = useGame((store) => store.lastDay);
  const snapshot = buildGuidanceBriefModel({
    state,
    focus,
    latestReport: reports.at(-1),
    latestHistory: history.at(-1),
    marketShare: lastDay?.marketShare,
  });

  return {
    ...snapshot,
    setFocus,
  };
}

import type { ModelEntity, TrainingRun } from '../engine/types';

/**
 * Which models the portfolio table draws.
 *
 * A late-game lab has a dozen models on the books and reads five of them. The
 * table used to print all of them, every tab visit (Jordan, playtest
 * 2026-07-28: "that page gets a bit crowded"). So the default is the strongest
 * five, and the rest are one click away.
 *
 * Two rows are never hidden, whatever the ranking says:
 *
 *  - anything with a run in progress. A training model has no capability yet,
 *    so ranking alone would bury the one row with a clock on it.
 *  - the selected model, because the controls below the table operate on it.
 *    Guidance can select a model you were not looking at; the table has to
 *    follow.
 */

export const PORTFOLIO_COLLAPSED_ROWS = 5;

export interface PortfolioViewInput {
  models: ModelEntity[];
  /** Runs in flight; any model with one is pinned into view. */
  trainingRuns?: TrainingRun[];
  selectedId?: string;
  expanded: boolean;
}

export interface PortfolioView {
  /** The rows to draw, already ordered. */
  rows: ModelEntity[];
  empty: boolean;
  expanded: boolean;
  /** Models the collapsed view is holding back. Zero when expanded. */
  hiddenCount: number;
  /** False when collapsing hides nothing — a toggle that reveals nothing is
   * a lie, so the component omits it. */
  canExpand: boolean;
  toggleLabel: string;
}

/** Deprecated models sort last regardless of capability: they are history, and
 * history should not occupy a slot a trading model needs. Within each group,
 * strongest first. */
function _byRank(a: ModelEntity, b: ModelEntity): number {
  const aDead = a.status === 'deprecated' ? 1 : 0;
  const bDead = b.status === 'deprecated' ? 1 : 0;
  if (aDead !== bDead) return aDead - bDead;
  return b.stats.capability - a.stats.capability;
}

function _pinnedIds(input: PortfolioViewInput): Set<string> {
  const pinned = new Set<string>();
  for (const run of input.trainingRuns ?? []) {
    pinned.add(run.modelId);
  }
  for (const model of input.models) {
    if (model.status === 'training') pinned.add(model.id);
  }
  if (input.selectedId) pinned.add(input.selectedId);
  return pinned;
}

export function portfolioView(input: PortfolioViewInput): PortfolioView {
  const ranked = [...input.models].sort(_byRank);
  const total = ranked.length;

  if (input.expanded) {
    return {
      rows: ranked,
      empty: total === 0,
      expanded: true,
      hiddenCount: 0,
      canExpand: total > PORTFOLIO_COLLAPSED_ROWS,
      toggleLabel: `SHOW TOP ${PORTFOLIO_COLLAPSED_ROWS}`,
    };
  }

  const pinned = _pinnedIds(input);
  const top = new Set(
    ranked.slice(0, PORTFOLIO_COLLAPSED_ROWS).map((model) => model.id),
  );
  // One pass over the ranked list keeps the collapsed order identical to the
  // expanded one, so expanding never reshuffles the rows already on screen.
  const rows = ranked.filter(
    (model) => top.has(model.id) || pinned.has(model.id),
  );
  const hiddenCount = total - rows.length;

  return {
    rows,
    empty: total === 0,
    expanded: false,
    hiddenCount,
    canExpand: hiddenCount > 0,
    toggleLabel: `VIEW ALL (${total})`,
  };
}

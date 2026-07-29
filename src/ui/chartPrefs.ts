import type { SHARE_SEGMENT_VIEWS, ShareMode } from './shareSeries';

export type ShareViewId = (typeof SHARE_SEGMENT_VIEWS)[number]['id'];

export interface ShareChartPrefs {
  mode: ShareMode;
  view: ShareViewId;
}

/** Session-scoped, module-level memory (same pattern as the store's
 * rememberedSpeed): the chart unmounts on every tab switch, and losing the
 * tokens/day toggle each time was a Jordan-reported annoyance. Deliberately
 * not persisted to storage — a fresh session starts on the default read. */
let _prefs: ShareChartPrefs = { mode: 'percent', view: 'all' };

export function getShareChartPrefs(): ShareChartPrefs {
  return { ..._prefs };
}

export function rememberShareChartPrefs(update: Partial<ShareChartPrefs>): void {
  _prefs = { ..._prefs, ...update };
}

export interface PortfolioPrefs {
  /** True once the player has asked for the whole model list. */
  expanded: boolean;
}

/** Same session-scoped memory, same reason: the Models table defaults to the
 * top five, and a player who expanded it should not have to expand it again
 * every time they check the market. */
let _portfolioPrefs: PortfolioPrefs = { expanded: false };

export function getPortfolioPrefs(): PortfolioPrefs {
  return { ..._portfolioPrefs };
}

export function rememberPortfolioPrefs(update: Partial<PortfolioPrefs>): void {
  _portfolioPrefs = { ..._portfolioPrefs, ...update };
}

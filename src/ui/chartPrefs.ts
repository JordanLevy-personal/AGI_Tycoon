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

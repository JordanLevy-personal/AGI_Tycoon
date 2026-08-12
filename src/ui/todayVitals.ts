import type { DayStats } from '../engine/types';

/**
 * Which day the dashboard is showing, and whether it happened.
 *
 * A fresh run opens paused on day 1 with nothing simulated, so every vital read
 * `--` and the player made the opening decision — the one the whole run
 * branches from — against a blank grid. The engine can project the day it is
 * about to run without running it (`previewDay`), which fills the grid honestly
 * as long as the UI never lets the projection pass for a measurement.
 */
export interface TodayVitals {
  day?: DayStats;
  /** True when `day` is the day the sim WOULD run, not one it did. */
  projected: boolean;
}

export function todayVitals(
  lastDay?: DayStats,
  preview?: DayStats,
): TodayVitals {
  if (lastDay) return { day: lastDay, projected: false };
  return { day: preview, projected: preview !== undefined };
}

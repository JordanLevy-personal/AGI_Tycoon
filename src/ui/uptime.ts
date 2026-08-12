import type { DayStats } from '../engine/types';

/**
 * Did this lab actually deliver?
 *
 * Trust says whether a lab is *liked*; uptime says whether it *served*. The
 * two come apart constantly — a lab can hold high trust for a week while
 * quietly turning away a third of its requests, and the market notices long
 * before trust does.
 *
 * Measured as one ratio over the summed window rather than a mean of daily
 * ratios, because a mean lets a tiny perfect day cancel a huge failed one.
 * Derived entirely from the per-actor daily rows the store already keeps —
 * the engine gains no state for this.
 */

/** Long enough to be a reputation, short enough to be recoverable. */
export const UPTIME_WINDOW_DAYS = 30;

/** actorId -> 0..1 delivered fraction. */
export type UptimeByActor = Record<string, number>;

export function buildUptime(
  dailySeries: readonly DayStats[],
  windowDays: number = UPTIME_WINDOW_DAYS,
): UptimeByActor {
  const window = dailySeries.slice(-Math.max(1, Math.floor(windowDays)));
  const demanded: Record<string, number> = {};
  const served: Record<string, number> = {};

  for (const day of window) {
    for (const actor of day.actorStats ?? []) {
      demanded[actor.actorId] = (demanded[actor.actorId] ?? 0) + Math.max(0, actor.demandTokens);
      served[actor.actorId] = (served[actor.actorId] ?? 0) + Math.max(0, actor.servedTokens);
    }
  }

  return Object.fromEntries(
    Object.keys(demanded).map((actorId) => [
      actorId,
      // Nobody asked for anything: a lab with no queue has no outage. Reporting
      // 0/0 as zero would brand a pre-launch lab as permanently down.
      demanded[actorId] > 0
        ? Math.min(1, served[actorId] / demanded[actorId])
        : 1,
    ]),
  );
}

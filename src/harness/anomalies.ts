import { benchmarkLeaderboard } from '../engine/_market';
import {
  LAUNCH_RAMP_DAYS,
  OPEN_WEIGHTS_RAMP_DAYS,
  TRUST_WIN_THRESHOLD,
} from '../engine/constants';
import type { ActorDayStats, DayResult, PlayerAction } from '../engine/types';

/**
 * The autoplay harness's smoke alarm.
 *
 * A playtester caught the bench-at-ready bug by noticing his old model's book
 * double on a day he had changed nothing. The harness ran that same day
 * hundreds of times and said nothing, because it only ever looked at quarter
 * closes and final endings. These detectors look at every day.
 *
 * A detector reads a rolling window of settled days and returns anomalies —
 * "this number moved and I cannot name a market act that moved it". The value
 * is entirely in the *cannot name* half, so the rule about what counts as an
 * explanation is the load-bearing design here:
 *
 * - Market acts explain things. A deploy, a reprice, an open-weights release,
 *   a deprecation, a lab leaving, a lab crossing the trust bar: each of these
 *   re-divides a contested, zero-sum pool, and every lab's book may move.
 * - Announcements do not. A model finishing training, a post-train landing, a
 *   research node completing: these are buzz. Buzz is real (it pays hype and
 *   momentum) but it is bounded, and it cannot move a lab's contested demand
 *   by a quarter. When one shows up next to a jump it is recorded as a
 *   *candidate cause* — a lead for whoever reads the report — never as a
 *   licence to stay quiet. That distinction is what would have caught the bug
 *   this module was written for.
 */

export interface Anomaly {
  /** Which detector raised it. */
  detector: string;
  day: number;
  /** `player` or a rival id. */
  actorId: string;
  lab: string;
  /** One line, readable in a report without opening the JSON. */
  summary: string;
  /** The numbers behind the summary, for anyone diffing runs. */
  metrics: Record<string, number>;
  /** Things that happened nearby which do NOT explain it — the leads. */
  candidateCauses: string[];
}

/** Today plus the settled days behind it, newest first. */
export interface AnomalyWindow {
  day: number;
  today: DayResult;
  /** `history[0]` is yesterday, `history[1]` the day before, and so on. */
  history: readonly DayResult[];
}

export type AnomalyDetector = (window: AnomalyWindow) => Anomaly[];

/** How much day-over-day movement in a lab's requested demand is worth a look.
 * Measured, not guessed: across the seven balance policies at seeds 1-3 the
 * unexplained tail tops out around 42% (a trust-bar crossing), and the
 * bench-at-ready bug moved a book by 111%. 25% sits clear of the ordinary
 * contest churn and well under the x1.75 leader halo. */
export const DEMAND_JUMP_THRESHOLD = 0.25;

/** Books this thin are rounding error; a lab with nothing to sell will swing
 * by any percentage you like. In M tokens/day. */
export const DEMAND_JUMP_FLOOR = 1;

/** Service degradation worth explaining at all. */
export const IDLE_FLEET_DEGRADATION_THRESHOLD = 0.01;

/** Spare capacity, as a fraction of what the day's book needed, before an idle
 * fleet counts as idle. Absorbs the float in `gpusServing`. */
export const IDLE_FLEET_SLACK = 0.02;

/** ...and an absolute floor in whole GPUs, so a lab with no fleet at all —
 * everything reserved to a training run — is not read as one with spare
 * capacity. */
export const IDLE_FLEET_MIN_SPARE_GPUS = 1;

/** How far back a detector may look. One launch ramp, plus today. */
export const ANOMALY_HISTORY_DAYS = LAUNCH_RAMP_DAYS + 1;

/** Causes land on the tick after the act: every actor's offers are priced at
 * the opening of a day, so a deploy on day D shows up in demand on day D+1.
 * An explanation is therefore accepted from today or yesterday. */
const _IMMEDIATE_LOOKBACK_DAYS = 2;

/** Acts that change what is on offer, whoever performs them. The pool is
 * zero-sum, so one lab's reprice is every lab's explanation. */
const _OFFER_CHANGES = new Set<PlayerAction['type']>([
  'deploy',
  'setPrice',
  'releaseOpenWeights',
  'deprecate',
]);

/** Events that rearrange the field for everyone. */
const _MARKET_EVENTS = new Set(['rivalExit', 'rivalWindDown', 'rivalRelease']);

/** Events that are buzz, not a market act. Reported, never accepted. */
const _ANNOUNCEMENTS = new Set(['modelReady', 'posttrainComplete', 'researchComplete']);

export const ANOMALY_DETECTORS: Record<string, AnomalyDetector> = {
  'demand-jump': _detectDemandJump,
  'idle-fleet-degradation': _detectIdleFleetDegradation,
};

export const ANOMALY_DETECTOR_IDS = Object.keys(ANOMALY_DETECTORS);

/** Run every detector over one day. */
export function scanDayForAnomalies(window: AnomalyWindow): Anomaly[] {
  return ANOMALY_DETECTOR_IDS.flatMap((id) => ANOMALY_DETECTORS[id]!(window));
}

// ---------------------------------------------------------------------------
// Detector 1: a book that moved with nothing behind it
// ---------------------------------------------------------------------------

function _detectDemandJump(window: AnomalyWindow): Anomaly[] {
  const yesterday = window.history[0];
  if (!yesterday) {
    return [];
  }

  const anomalies: Anomaly[] = [];
  for (const row of window.today.dayStats.actorStats) {
    const before = _rowFor(yesterday, row.actorId);
    if (!before || before.demandTokens <= DEMAND_JUMP_FLOOR) {
      continue;
    }
    const delta = (row.demandTokens - before.demandTokens) / before.demandTokens;
    if (Math.abs(delta) < DEMAND_JUMP_THRESHOLD) {
      continue;
    }
    if (_marketExplanations(window, row.actorId).length > 0) {
      continue;
    }
    anomalies.push({
      detector: 'demand-jump',
      day: window.day,
      actorId: row.actorId,
      lab: row.labName,
      summary:
        `${row.labName} demand moved ${_signed(delta)} ` +
        `(${before.demandTokens.toFixed(0)} -> ${row.demandTokens.toFixed(0)} M tok/day) ` +
        'with no market act behind it',
      metrics: {
        deltaFraction: delta,
        demandBefore: before.demandTokens,
        demandAfter: row.demandTokens,
      },
      candidateCauses: _candidateCauses(window, row.actorId),
    });
  }
  return anomalies;
}

/**
 * Every reason this lab's book was entitled to move. Non-empty means "not an
 * anomaly"; the contents are never reported, because a suppressed day is not
 * a finding.
 */
function _marketExplanations(window: AnomalyWindow, actorId: string): string[] {
  const found: string[] = [];
  const days = [window.today, ...window.history];

  for (let back = 0; back < days.length; back += 1) {
    const day = days[back]!;
    const immediate = back < _IMMEDIATE_LOOKBACK_DAYS;

    for (const entry of day.actorActions) {
      if (entry.outcome !== 'accepted') continue;
      const own = entry.actorId === actorId;
      const type = entry.action.type;
      // A lab's own launch is a demand curve, not an instant: LAUNCH_RAMP_DAYS
      // of arriving customers, every one of them a legitimate day-over-day
      // move. Same for the drain after opening weights.
      if (own && type === 'deploy' && back < LAUNCH_RAMP_DAYS) {
        found.push(`own deploy (day -${back})`);
      } else if (own && type === 'releaseOpenWeights' && back < OPEN_WEIGHTS_RAMP_DAYS) {
        found.push(`own open-weights release (day -${back})`);
      } else if (immediate && own) {
        // A lab that pulled any lever owns what happened next.
        found.push(`own ${type} (day -${back})`);
      } else if (immediate && _OFFER_CHANGES.has(type)) {
        found.push(`${entry.actorId} ${type} (day -${back})`);
      }
    }

    if (immediate) {
      for (const event of day.events) {
        if (_MARKET_EVENTS.has(event.kind)) {
          found.push(`${event.kind} (day -${back})`);
        }
      }
    }
  }

  // The trust halo is a cliff (x1.35 at TRUST_WIN_THRESHOLD) sitting on a
  // continuously drifting number, so a lab creeping across it moves every
  // lab's share on one tick with nobody having done anything.
  for (let back = 0; back + 1 < days.length && back < _IMMEDIATE_LOOKBACK_DAYS; back += 1) {
    const crossers = _trustBarCrossers(days[back + 1]!, days[back]!);
    for (const lab of crossers) {
      found.push(`${lab} crossed the trust bar (day -${back})`);
    }
  }

  return found;
}

/** Labs whose trust crossed TRUST_WIN_THRESHOLD, in either direction. */
function _trustBarCrossers(before: DayResult, after: DayResult): string[] {
  const crossed: string[] = [];
  for (const row of after.dayStats.actorStats) {
    const previous = _rowFor(before, row.actorId);
    if (!previous) continue;
    if (
      (previous.trust >= TRUST_WIN_THRESHOLD) !==
      (row.trust >= TRUST_WIN_THRESHOLD)
    ) {
      crossed.push(row.labName);
    }
  }
  return crossed;
}

/**
 * Leads. Things that happened next to the jump and could not account for it:
 * announcements, and a change of hands at the top of the capability board.
 *
 * Both are on this list rather than the explanation list on purpose. The bug
 * that prompted this module was exactly "a model finished training and the
 * board leader changed, so the lab's demand went up 111%" — reading those two
 * facts as an explanation would have made the detector complicit.
 */
function _candidateCauses(window: AnomalyWindow, actorId: string): string[] {
  const leads: string[] = [];
  const days = [window.today, ...window.history].slice(0, _IMMEDIATE_LOOKBACK_DAYS);

  for (let back = 0; back < days.length; back += 1) {
    for (const event of days[back]!.events) {
      if (!_ANNOUNCEMENTS.has(event.kind)) continue;
      const whose = event.actorId === actorId ? 'own' : (event.actorId ?? 'unknown');
      leads.push(`${whose} ${event.kind} (day -${back})`);
    }
  }

  const leaderNow = _benchmarkLeader(window.today);
  for (let back = 1; back < days.length + 1; back += 1) {
    const past = window.history[back - 1];
    if (!past) break;
    const leaderThen = _benchmarkLeader(past);
    if (leaderThen !== undefined && leaderNow !== undefined && leaderThen !== leaderNow) {
      leads.push(`benchmark leader ${leaderThen} -> ${leaderNow} (day -${back})`);
      break;
    }
  }

  return leads;
}

function _benchmarkLeader(result: DayResult): string | undefined {
  return benchmarkLeaderboard(result.state)[0]?.lab;
}

// ---------------------------------------------------------------------------
// Detector 2: dropping requests with the fleet standing idle
// ---------------------------------------------------------------------------

/**
 * `gpusServing / (1 - degradation)` is the fleet the day's book actually
 * needed — the same arithmetic the scripted policies size their purchases
 * with. If that number fits inside `freeGpus` and the lab still dropped
 * requests, the allocator left capacity on the floor.
 */
function _detectIdleFleetDegradation(window: AnomalyWindow): Anomaly[] {
  const anomalies: Anomaly[] = [];
  for (const row of window.today.dayStats.actorStats) {
    if (row.degradation <= IDLE_FLEET_DEGRADATION_THRESHOLD) {
      continue;
    }
    const needed = _gpusNeeded(row);
    const spare = row.freeGpus - needed * (1 + IDLE_FLEET_SLACK);
    if (spare < IDLE_FLEET_MIN_SPARE_GPUS) {
      continue;
    }
    anomalies.push({
      detector: 'idle-fleet-degradation',
      day: window.day,
      actorId: row.actorId,
      lab: row.labName,
      summary:
        `${row.labName} dropped ${(row.degradation * 100).toFixed(0)}% of its book ` +
        `with ${spare.toFixed(0)} GPUs spare (needed ${needed.toFixed(0)}, free ${row.freeGpus.toFixed(0)})`,
      metrics: {
        degradation: row.degradation,
        gpusNeeded: needed,
        gpusServing: row.gpusServing,
        freeGpus: row.freeGpus,
        spareGpus: spare,
      },
      candidateCauses: [],
    });
  }
  return anomalies;
}

function _gpusNeeded(row: ActorDayStats): number {
  return row.gpusServing / Math.max(0.05, 1 - row.degradation);
}

// ---------------------------------------------------------------------------

function _rowFor(result: DayResult, actorId: string): ActorDayStats | undefined {
  return result.dayStats.actorStats.find((row) => row.actorId === actorId);
}

function _signed(fraction: number): string {
  return `${fraction >= 0 ? '+' : ''}${(fraction * 100).toFixed(1)}%`;
}

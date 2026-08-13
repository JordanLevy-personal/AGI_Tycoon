import { benchmarkLeaderboard } from '../engine/_market';
import {
  LAUNCH_RAMP_DAYS,
  OPEN_WEIGHTS_RAMP_DAYS,
  RIVAL_SERVE_FLOOR_SHARE,
} from '../engine/constants';
import { runwayQuartersFromDailyNet } from '../engine/_funding';
import { DISTRESSED_RUNWAY_QUARTERS } from '../engine/ai/RivalFundingResponse';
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
 *   a deprecation, or a lab leaving: each of these
 *   re-divides a contested, zero-sum pool, and every lab's book may move.
 * - Current-ruleset user facts explain things only when the settled user book
 *   reconciles to demand. A material activity change, or switching caused by
 *   an offer that expired yesterday, can then name the upstream cause.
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
 * The benchmark and reliability preferences are smooth in v0.4, so neither
 * supplies a hidden threshold exemption. The bench-at-ready bug moved a book
 * by 111%; 25% remains clear of ordinary contest churn. */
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

/** GPUs a lab must have had on a training reservation before "it served
 * nothing" is a choice rather than a shortage. One whole rack. */
export const STARVED_SERVING_MIN_RESERVED_GPUS = 1;

/** How far back a detector may look. One launch ramp, plus today. */
export const ANOMALY_HISTORY_DAYS = LAUNCH_RAMP_DAYS + 1;

/** Causes land on the tick after the act: every actor's offers are priced at
 * the opening of a day, so a deploy on day D shows up in demand on day D+1.
 * An explanation is therefore accepted from today or yesterday. */
const _IMMEDIATE_LOOKBACK_DAYS = 2;

/** The user cause must account for at least half of the observed movement.
 * This leaves ordinary daily activity and cohort churn below the alarm. */
const _MINIMUM_USER_CAUSAL_SHARE = 0.5;

/** DayStats and UserEconomyDay are written from the same settled token book.
 * Only float noise is acceptable when that identity is checked. */
const _USER_BOOK_RELATIVE_TOLERANCE = 1e-9;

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
  'starved-serving': _detectStarvedServing,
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
    if (_userDemandExplanations(window, before, row).length > 0) {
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
        'with no causal market or user fact behind it',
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
 * Current-ruleset demand is the exact requested-token book for active user
 * cohorts. These explanations are accepted only after that identity is
 * checked on both days. This keeps a partial or unrelated user record from
 * hiding an unexplained market jump.
 */
function _userDemandExplanations(
  window: AnomalyWindow,
  before: ActorDayStats,
  after: ActorDayStats,
): string[] {
  const yesterday = window.history[0];
  const beforeUsers = yesterday?.userEconomy;
  const afterUsers = window.today.userEconomy;
  if (
    !yesterday ||
    !beforeUsers ||
    !afterUsers ||
    beforeUsers.day !== window.day - 1 ||
    afterUsers.day !== window.day
  ) {
    return [];
  }

  const beforeSummary = beforeUsers.actorSummaries.find(
    (summary) => summary.actorId === after.actorId,
  );
  const afterSummary = afterUsers.actorSummaries.find(
    (summary) => summary.actorId === after.actorId,
  );
  if (
    !beforeSummary ||
    !afterSummary ||
    !_sameSettledBook(beforeSummary.requestedTokens, before.demandTokens) ||
    !_sameSettledBook(afterSummary.requestedTokens, after.demandTokens)
  ) {
    return [];
  }

  const demandDelta = (after.demandTokens - before.demandTokens) / before.demandTokens;
  const found: string[] = [];
  if (
    _materialUserChange(
      beforeSummary.activeToday,
      afterSummary.activeToday,
      demandDelta,
    )
  ) {
    found.push('reconciled active-user change');
  }

  const priorUsers = window.history[1]?.userEconomy;
  const priorSummary = priorUsers?.day === window.day - 2
    ? priorUsers.actorSummaries.find((summary) => summary.actorId === after.actorId)
    : undefined;
  if (
    priorSummary &&
    _materialUserChange(
      priorSummary.activeToday,
      beforeSummary.activeToday,
      demandDelta,
    )
  ) {
    // Settled D-1 activity is an input to D demand. This catches the explicit
    // zero-activity bucket that follows a fully starved serving day.
    found.push('reconciled prior-day activity change');
  }

  if (_expiredOfferLifecycleExplains(window, after.actorId, demandDelta)) {
    found.push('expired-offer lifecycle reallocation');
  }
  return found;
}

function _materialUserChange(
  beforeActivity: number,
  afterActivity: number,
  demandDelta: number,
): boolean {
  if (
    !Number.isFinite(beforeActivity) ||
    !Number.isFinite(afterActivity) ||
    beforeActivity <= 0
  ) {
    return false;
  }
  const activityDelta = (afterActivity - beforeActivity) / beforeActivity;
  return (
    activityDelta * demandDelta > 0 &&
    Math.abs(activityDelta) >= Math.abs(demandDelta) * _MINIMUM_USER_CAUSAL_SHARE
  );
}

function _sameSettledBook(left: number, right: number): boolean {
  if (!Number.isFinite(left) || !Number.isFinite(right)) {
    return false;
  }
  return (
    Math.abs(left - right) <=
    _USER_BOOK_RELATIVE_TOLERANCE * Math.max(1, Math.abs(left), Math.abs(right))
  );
}

/**
 * Enterprise terms are immutable. The first day after expiry may move a large
 * cohort across labs. Require the exact expired plan, segment, direction, and
 * a comparable volume; ordinary switching under an active plan is not enough.
 */
function _expiredOfferLifecycleExplains(
  window: AnomalyWindow,
  actorId: string,
  demandDelta: number,
): boolean {
  const userDay = window.today.userEconomy;
  if (!userDay || userDay.day !== window.day) {
    return false;
  }

  const expiredPlanSegments = new Map<string, string>();
  for (const result of [window.today, ...window.history.slice(0, 1)]) {
    for (const actor of result.state.dataEconomy.actors) {
      for (const plan of actor.subscriptionPlans) {
        if (plan.expiresDay === window.day - 1) {
          expiredPlanSegments.set(plan.id, plan.segmentId);
        }
      }
    }
  }

  const expiredMovedBySegment = new Map<string, number>();
  for (const flow of userDay.flows) {
    const expiredSegment = expiredPlanSegments.get(flow.subscriptionPlanId);
    if (flow.day !== window.day || expiredSegment !== flow.segmentId) {
      continue;
    }
    const moved = flow.switchedOutUsers + flow.churnedUsers;
    if (moved <= 0) {
      continue;
    }
    expiredMovedBySegment.set(
      flow.segmentId,
      (expiredMovedBySegment.get(flow.segmentId) ?? 0) + moved,
    );
  }

  for (const [segmentId, expiredMoved] of expiredMovedBySegment) {
    let switchedIn = 0;
    let switchedOut = 0;
    for (const flow of userDay.flows) {
      if (
        flow.day !== window.day ||
        flow.labId !== actorId ||
        flow.segmentId !== segmentId
      ) {
        continue;
      }
      switchedIn += flow.switchedInUsers;
      switchedOut += flow.switchedOutUsers + flow.churnedUsers;
    }

    const relevantMovement = demandDelta > 0 ? switchedIn : switchedOut;
    const oppositeMovement = demandDelta > 0 ? switchedOut : switchedIn;
    if (
      relevantMovement > oppositeMovement &&
      relevantMovement >= expiredMoved * _MINIMUM_USER_CAUSAL_SHARE
    ) {
      return true;
    }
  }
  return false;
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

  return found;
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
// Detector 3: a solvent lab that trained through its own order book
// ---------------------------------------------------------------------------

/**
 * The serve-first contract, as an instrument.
 *
 * Jordan reported this class twice — "cheapmind will spend all their compute on
 * training and just not serve anyone" — and neither existing detector could
 * see it. `idle-fleet-degradation` asks whether the allocator left capacity on
 * the floor, and correctly answers "no" when a training reservation is holding
 * the fleet: from its point of view the GPUs are spoken for. That is exactly
 * the state being complained about.
 *
 * So this one asks the operator's question instead. A lab was asked for a real
 * book, delivered almost none of it, had GPUs on a training reservation while
 * that happened, and was not short of money. No market explains that; a lab
 * that has stopped serving because it cannot afford capacity is a different
 * story and is exempt, which is why the runway test is here rather than a bare
 * cash threshold — a lab can be sitting on cash and still be dying.
 *
 * Rivals only. A player who parks the cluster on a training run is playing
 * badly on purpose, and `starve-inference` is a scripted policy that does
 * precisely that.
 */
function _detectStarvedServing(window: AnomalyWindow): Anomaly[] {
  const anomalies: Anomaly[] = [];
  for (const row of window.today.dayStats.actorStats) {
    if (row.actorKind !== 'rival') continue;
    if (row.demandTokens <= DEMAND_JUMP_FLOOR) continue;
    const servedShare = row.servedTokens / row.demandTokens;
    if (servedShare >= RIVAL_SERVE_FLOOR_SHARE) continue;
    // A lab with nothing held back was simply too small for its book. That is
    // a capacity story — the market working — not an allocation defect.
    if (row.reservedGpus < STARVED_SERVING_MIN_RESERVED_GPUS) continue;
    const runway = runwayQuartersFromDailyNet(row.cash, row.netToday);
    if (runway !== null && runway < DISTRESSED_RUNWAY_QUARTERS) continue;
    anomalies.push({
      detector: 'starved-serving',
      day: window.day,
      actorId: row.actorId,
      lab: row.labName,
      summary:
        `${row.labName} delivered ${(servedShare * 100).toFixed(0)}% of its book ` +
        `with ${row.reservedGpus.toFixed(0)} GPUs on training and ` +
        `$${(row.cash / 1e6).toFixed(1)}M in the bank`,
      metrics: {
        servedShare,
        demandTokens: row.demandTokens,
        reservedGpus: row.reservedGpus,
        freeGpus: row.freeGpus,
        cash: row.cash,
        runwayQuarters: runway ?? Number.POSITIVE_INFINITY,
      },
      candidateCauses: [],
    });
  }
  return anomalies;
}

// ---------------------------------------------------------------------------

function _rowFor(result: DayResult, actorId: string): ActorDayStats | undefined {
  return result.dayStats.actorStats.find((row) => row.actorId === actorId);
}

function _signed(fraction: number): string {
  return `${fraction >= 0 ? '+' : ''}${(fraction * 100).toFixed(1)}%`;
}

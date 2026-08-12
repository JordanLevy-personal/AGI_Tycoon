import { DAYS_PER_QUARTER } from '../constants';
import type {
  RivalMarketEvidence,
  RivalMarketMemory,
} from '../types';

export type {
  RivalMarketEvidence,
  RivalMarketMemory,
} from '../types';

export function recordRivalMarketEvidence(
  memory: RivalMarketMemory,
  evidence: RivalMarketEvidence,
): RivalMarketMemory {
  return [
    ...memory.map((entry) => structuredClone(entry)),
    structuredClone(evidence),
  ];
}

/**
 * Keep the first observation and close of every observed quarter, plus the
 * latest day. Response rules retain their causal quarter trend without making
 * a full run repeatedly clone every daily sample.
 */
export function compactRivalMarketMemory(
  memory: RivalMarketMemory,
): RivalMarketMemory {
  const ordered = [...memory].sort((left, right) => left.day - right.day);
  const firstDayByQuarter = new Map<number, number>();
  for (const entry of ordered) {
    if (!firstDayByQuarter.has(entry.quarter)) {
      firstDayByQuarter.set(entry.quarter, entry.day);
    }
  }
  const latestDay = ordered.at(-1)?.day;

  return ordered
    .filter(
      (entry) =>
        entry.day === firstDayByQuarter.get(entry.quarter) ||
        entry.day % DAYS_PER_QUARTER === 0 ||
        entry.day === latestDay,
    )
    .map((entry) => structuredClone(entry));
}

/** A Dn decision may inspect Dn-1 and earlier, never its own outcome. */
export function visibleRivalMarketEvidence(
  memory: RivalMarketMemory,
  decisionDay: number,
): RivalMarketEvidence[] {
  return memory
    .filter((entry) => entry.day < decisionDay)
    .map((entry) => structuredClone(entry))
    .sort((left, right) => left.day - right.day);
}

/** Quarter-close evidence becomes causal input on the following day. */
export function completedQuarterEvidence(
  memory: RivalMarketMemory,
  decisionDay: number,
): RivalMarketEvidence[] {
  return visibleRivalMarketEvidence(memory, decisionDay).filter(
    (entry) => entry.day % DAYS_PER_QUARTER === 0,
  );
}

export interface RivalShareLossSignal {
  quarter: number;
  opened: RivalMarketEvidence;
  closed: RivalMarketEvidence;
  shareLoss: number;
}

/**
 * Prefer the completed quarter's own opening/closing evidence. Sparse fixtures
 * and migrated saves can still compare consecutive quarter closes.
 */
export function latestCompletedShareLoss(
  memory: RivalMarketMemory,
  decisionDay: number,
): RivalShareLossSignal | undefined {
  const visible = visibleRivalMarketEvidence(memory, decisionDay);
  const completed = visible.filter(
    (entry) => entry.day % DAYS_PER_QUARTER === 0,
  );
  const closed = completed.at(-1);
  if (!closed) return undefined;

  const sameQuarter = visible.filter(
    (entry) => entry.quarter === closed.quarter && entry.day <= closed.day,
  );
  const quarterOpen = sameQuarter[0];
  const previousClose = completed.at(-2);
  const opened =
    quarterOpen && quarterOpen.day < closed.day ? quarterOpen : previousClose;
  if (!opened || opened.marketShare <= 0) return undefined;

  return {
    quarter: closed.quarter,
    opened,
    closed,
    shareLoss: Math.max(
      0,
      (opened.marketShare - closed.marketShare) / opened.marketShare,
    ),
  };
}

import type {
  FundingOffer,
  PlayerAction,
  RivalStrategy,
} from '../types';

export const DISTRESSED_RUNWAY_QUARTERS = 3;

/**
 * One closed finance period. It contains realized facts rather than a forecast:
 * the quarter's net, its positive burn, and the runway calculated when the
 * books closed.
 */
export interface RivalFundingQuarterEvidence {
  quarter: number;
  closedDay: number;
  realizedNet: number;
  netBurn: number;
  /** `null` is the replay-safe representation of unbounded runway. */
  runwayQuarters: number | null;
}

/** Narrow funding decision boundary; mutation stays in the canonical executor. */
export interface RivalFundingResponseInput {
  day: number;
  quarter: number;
  strategy: RivalStrategy;
  cash: number;
  pendingOffer?: FundingOffer;
  priorQuarter?: RivalFundingQuarterEvidence;
}

export type RivalFundingResponseRule =
  | 'v07-resource-doctrine'
  | 'no-pending-offer'
  | 'no-causal-quarter-evidence'
  | 'invalid-quarter-evidence'
  | 'cash-distress-accept'
  | 'profitable-quarter-hold'
  | 'runway-distress-accept'
  | 'adequate-runway-hold';

export interface RivalFundingResponse {
  actions: PlayerAction[];
  ruleId: RivalFundingResponseRule;
  evidenceDay?: number;
  evidenceQuarter?: number;
  runwayQuarters?: number | null;
  rationale: string;
}

function hold(
  ruleId: RivalFundingResponseRule,
  rationale: string,
  evidence?: RivalFundingQuarterEvidence,
): RivalFundingResponse {
  return {
    actions: [],
    ruleId,
    ...(evidence
      ? {
          evidenceDay: evidence.closedDay,
          evidenceQuarter: evidence.quarter,
          runwayQuarters: evidence.runwayQuarters,
        }
      : {}),
    rationale,
  };
}

function accept(
  ruleId:
    | 'cash-distress-accept'
    | 'runway-distress-accept',
  rationale: string,
  evidence?: RivalFundingQuarterEvidence,
): RivalFundingResponse {
  return {
    actions: [{ type: 'acceptFunding' }],
    ruleId,
    ...(evidence
      ? {
          evidenceDay: evidence.closedDay,
          evidenceQuarter: evidence.quarter,
          runwayQuarters: evidence.runwayQuarters,
        }
      : {}),
    rationale,
  };
}

function isCausalPriorQuarter(
  input: RivalFundingResponseInput,
  evidence: RivalFundingQuarterEvidence,
): boolean {
  return (
    Number.isInteger(evidence.quarter) &&
    evidence.quarter === input.quarter - 1 &&
    Number.isFinite(evidence.closedDay) &&
    evidence.closedDay < input.day
  );
}

function isValidFinanceEvidence(
  evidence: RivalFundingQuarterEvidence,
): boolean {
  const validRunway = evidence.netBurn === 0
    ? evidence.runwayQuarters === null ||
      evidence.runwayQuarters === Infinity
    : typeof evidence.runwayQuarters === 'number' &&
      Number.isFinite(evidence.runwayQuarters) &&
      evidence.runwayQuarters >= 0;
  return (
    Number.isFinite(evidence.realizedNet) &&
    Number.isFinite(evidence.netBurn) &&
    evidence.netBurn >= 0 &&
    validRunway
  );
}

function money(value: number): string {
  const sign = value < 0 ? '-' : '';
  return `${sign}$${Math.abs(value).toFixed(0)}`;
}

/**
 * Decide whether a rival should accept its existing offer.
 *
 * Financing survival has one common threshold: strategy changes how a company
 * competes, not whether three quarters of runway is insolvency pressure. The
 * only output with effects is the canonical `acceptFunding` action.
 */
export function selectRivalFundingResponse(
  input: RivalFundingResponseInput,
): RivalFundingResponse {
  if (!input.pendingOffer) {
    return hold(
      'no-pending-offer',
      `${input.strategy} has no pending financing offer to evaluate.`,
    );
  }

  if (Number.isFinite(input.cash) && input.cash <= 0) {
    const evidence =
      input.priorQuarter &&
      isCausalPriorQuarter(input, input.priorQuarter) &&
      isValidFinanceEvidence(input.priorQuarter)
        ? input.priorQuarter
        : undefined;
    return accept(
      'cash-distress-accept',
      `${input.strategy} has ${money(input.cash)} starting cash and accepts the pending offer to continue operating.`,
      evidence,
    );
  }

  const evidence = input.priorQuarter;
  if (!evidence || !isCausalPriorQuarter(input, evidence)) {
    return hold(
      'no-causal-quarter-evidence',
      `${input.strategy} holds the offer because no settled prior-quarter book is causally available.`,
    );
  }

  if (!isValidFinanceEvidence(evidence)) {
    return hold(
      'invalid-quarter-evidence',
      `${input.strategy} holds the offer because the settled Q${evidence.quarter} finance evidence is invalid.`,
    );
  }

  if (evidence.realizedNet >= 0 || evidence.netBurn === 0) {
    return hold(
      'profitable-quarter-hold',
      `${input.strategy} realized ${money(evidence.realizedNet)} net in Q${evidence.quarter} and holds the offer without burn pressure.`,
      evidence,
    );
  }

  if (
    evidence.runwayQuarters !== null &&
    evidence.runwayQuarters < DISTRESSED_RUNWAY_QUARTERS
  ) {
    return accept(
      'runway-distress-accept',
      `${input.strategy} has ${evidence.runwayQuarters.toFixed(2)} quarters of runway after Q${evidence.quarter}, below the ${DISTRESSED_RUNWAY_QUARTERS}-quarter survival threshold, and accepts the pending offer.`,
      evidence,
    );
  }

  return hold(
    'adequate-runway-hold',
    `${input.strategy} has ${
      evidence.runwayQuarters === null
        ? 'unbounded'
        : evidence.runwayQuarters.toFixed(2)
    } quarters of runway after Q${evidence.quarter} and holds the offer.`,
    evidence,
  );
}

import { createFundingRoundSystem } from './FundingRoundSystem.js';
import type {
  CompanyCapitalState,
  FinanceSnapshot,
  FundingEvidence,
  FundingMilestone,
  FundingRoundOffer,
  FundingRoundRules,
  FundingRoundTransitionResult,
  FundingTranche,
  ValuationExplanation,
} from './contracts.js';

export interface ActorFundingCashContribution {
  readonly source: 'funding';
  readonly label: string;
  readonly amount: number;
}

export interface ActorFundingCashTrace {
  readonly before: number;
  readonly contributions: readonly ActorFundingCashContribution[];
  readonly after: number;
}

export interface ActorFundingLifecycleEvent {
  readonly kind:
    | 'offer-published'
    | 'offer-accepted'
    | 'round-failed'
    | 'tranche-funded'
    | 'tranche-cancelled';
  readonly roundId: string;
  readonly offerId?: string;
  readonly investorId?: string;
  readonly trancheId?: string;
  readonly cashProceeds: number;
  readonly issuedShares: number;
  /** Exact central accrual booking for a proceeds-bearing transition. */
  readonly cashTrace?: ActorFundingCashTrace;
  /** Exact public condition and observed value for a milestone transition. */
  readonly milestone?: FundingMilestone & { readonly actual: number | null };
  /** Complete published legal terms for offer-publication evidence. */
  readonly offer?: FundingRoundOffer;
  /** Exact public inputs used to value a published offer book. */
  readonly snapshot?: FinanceSnapshot;
  /** Exact named valuation trace used to price a published offer book. */
  readonly valuation?: ValuationExplanation;
}

export interface ActorFundingOfferPublication {
  readonly offers: readonly FundingRoundOffer[];
  readonly snapshot: FinanceSnapshot;
  readonly valuation: ValuationExplanation;
}

export interface ActorFundingDayInput {
  readonly capital: Readonly<CompanyCapitalState>;
  readonly evidence: FundingEvidence;
  readonly rules: FundingRoundRules;
  readonly publication?: Readonly<ActorFundingOfferPublication>;
}

export interface ActorFundingDayResult {
  readonly capital: CompanyCapitalState;
  readonly cashContributions: readonly ActorFundingCashContribution[];
  readonly fundedTrancheIds: readonly string[];
  readonly cancelledTrancheIds: readonly string[];
  readonly events: readonly ActorFundingLifecycleEvent[];
}

export interface ActorAcceptedFundingOfferInput {
  readonly offer: Readonly<FundingRoundOffer>;
  readonly transition: Readonly<FundingRoundTransitionResult>;
}

export interface ActorFundingDaySchedule {
  readonly capital: Readonly<CompanyCapitalState>;
  readonly day: number;
  readonly publicationScheduled?: boolean;
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) {
    return value;
  }
  for (const child of Object.values(value as Record<string, unknown>)) {
    deepFreeze(child);
  }
  return Object.freeze(value);
}

function milestoneEvidence(
  tranche: Readonly<FundingTranche>,
  evidence: FundingEvidence,
): ActorFundingLifecycleEvent['milestone'] {
  if (tranche.condition.kind !== 'milestone') return undefined;
  const milestone = tranche.condition.milestone;
  return {
    metricId: milestone.metricId,
    comparator: milestone.comparator,
    threshold: milestone.threshold,
    actual: evidence.metrics[milestone.metricId] ?? null,
    deadlineDay: milestone.deadlineDay,
  };
}

/**
 * Report whether today's public evidence can change the durable lifecycle.
 * A preparing/open round is inert until publication or expiry, and a resolved
 * agreement is inert forever. Keeping that schedule law beside settlement
 * lets adapters avoid cloning and revalidating the full cap table on no-op
 * days without duplicating any pricing, milestone, or expiry decision.
 */
export function needsActorFundingDaySettlement(
  input: ActorFundingDaySchedule,
): boolean {
  if (input.publicationScheduled) return true;

  const activeRound = input.capital.activeRoundId
    ? input.capital.rounds.find(
        (round) => round.id === input.capital.activeRoundId,
      )
    : undefined;
  if (input.capital.activeRoundId && !activeRound) return true;
  if (
    activeRound &&
    activeRound.status !== 'preparing' &&
    activeRound.status !== 'open'
  ) {
    return true;
  }
  if (activeRound && input.day > activeRound.closesDay) return true;

  return input.capital.acceptedAgreements.some((agreement) => {
    const funded = new Set(agreement.fundedTrancheIds);
    const cancelled = new Set(agreement.cancelledTrancheIds);
    const offered = new Set(agreement.offer.tranches.map(({ id }) => id));
    if (
      [...funded].some((id) => cancelled.has(id) || !offered.has(id)) ||
      [...cancelled].some((id) => !offered.has(id))
    ) {
      return true;
    }
    return agreement.offer.tranches.some(
      (tranche) => !funded.has(tranche.id) && !cancelled.has(tranche.id),
    );
  });
}

/**
 * Adapt the accepted on-close tranche to the same transient funding contract
 * used by daily milestone settlement. The integration layer books the returned
 * contribution, so the event, cash trace, and cap-table transition cannot
 * select different proceeds.
 */
export function acceptedFundingOfferResult(
  input: ActorAcceptedFundingOfferInput,
): ActorFundingDayResult {
  const onClose = input.offer.tranches.find(
    (tranche) =>
      tranche.condition.kind === 'on-close' &&
      input.transition.fundedTrancheIds.includes(tranche.id),
  );
  if (!onClose) {
    throw new Error(
      `Accepted offer ${input.offer.id} has no funded on-close tranche.`,
    );
  }
  if (input.transition.cashProceeds !== onClose.investment) {
    throw new Error(
      `Accepted offer ${input.offer.id} cash proceeds do not match its on-close tranche.`,
    );
  }
  const contribution: ActorFundingCashContribution = {
    source: 'funding',
    label: `On-close funding ${onClose.id} from ${input.offer.investorId}`,
    amount: input.transition.cashProceeds,
  };
  const event: ActorFundingLifecycleEvent = {
    kind: 'offer-accepted',
    roundId: input.offer.roundId,
    offerId: input.offer.id,
    investorId: input.offer.investorId,
    trancheId: onClose.id,
    cashProceeds: contribution.amount,
    issuedShares: contribution.amount / input.offer.pricePerShare,
  };
  return deepFreeze({
    capital: structuredClone(input.transition.state),
    cashContributions: [contribution],
    fundedTrancheIds: [...input.transition.fundedTrancheIds],
    cancelledTrancheIds: [...input.transition.cancelledTrancheIds],
    events: [event],
  });
}

/** Settle one actor's open and accepted startup rounds from explicit evidence. */
export function settleActorFundingDay(
  input: ActorFundingDayInput,
): ActorFundingDayResult {
  const system = createFundingRoundSystem(input.rules);
  const openRound = input.capital.activeRoundId
    ? input.capital.rounds.find(
        (round) => round.id === input.capital.activeRoundId,
      )
    : undefined;
  let capital = system.expireFundingRound(
    structuredClone(input.capital) as CompanyCapitalState,
    input.evidence.day,
  );
  const cashContributions: ActorFundingCashContribution[] = [];
  const fundedTrancheIds: string[] = [];
  const cancelledTrancheIds: string[] = [];
  const events: ActorFundingLifecycleEvent[] = [];

  if (
    openRound?.status === 'open' &&
    capital.rounds.find((round) => round.id === openRound.id)?.status ===
      'failed'
  ) {
    events.push({
      kind: 'round-failed',
      roundId: openRound.id,
      cashProceeds: 0,
      issuedShares: 0,
    });
  }

  for (const agreement of capital.acceptedAgreements) {
    const result = system.evaluateFundingTranches(
      capital,
      agreement.offer.roundId,
      input.evidence,
    );
    capital = result.state;
    fundedTrancheIds.push(...result.fundedTrancheIds);
    cancelledTrancheIds.push(...result.cancelledTrancheIds);
    for (const trancheId of result.fundedTrancheIds) {
      const tranche = agreement.offer.tranches.find(
        (candidate) => candidate.id === trancheId,
      );
      if (!tranche) {
        throw new Error(
          `Funded tranche ${trancheId} is absent from offer ${agreement.offer.id}.`,
        );
      }
      events.push({
        kind: 'tranche-funded',
        roundId: agreement.offer.roundId,
        offerId: agreement.offer.id,
        investorId: agreement.offer.investorId,
        trancheId,
        cashProceeds: tranche.investment,
        issuedShares: tranche.investment / agreement.offer.pricePerShare,
        milestone: milestoneEvidence(tranche, input.evidence),
      });
      cashContributions.push({
        source: 'funding',
        label:
          `Milestone funding ${trancheId} from ` + agreement.offer.investorId,
        amount: tranche.investment,
      });
    }
    for (const trancheId of result.cancelledTrancheIds) {
      const tranche = agreement.offer.tranches.find(
        (candidate) => candidate.id === trancheId,
      );
      if (!tranche) {
        throw new Error(
          `Cancelled tranche ${trancheId} is absent from offer ${agreement.offer.id}.`,
        );
      }
      events.push({
        kind: 'tranche-cancelled',
        roundId: agreement.offer.roundId,
        offerId: agreement.offer.id,
        investorId: agreement.offer.investorId,
        trancheId,
        cashProceeds: 0,
        issuedShares: 0,
        milestone: milestoneEvidence(tranche, input.evidence),
      });
    }
  }

  // Existing contractual obligations settle before a new offer book is
  // published. The next round must price against every share that became due
  // from the older agreement on this same public-evidence boundary.
  if (input.publication) {
    capital = system.publishFundingOffers(capital, input.publication.offers, {
      publishedDay: input.evidence.day,
      snapshot: input.publication.snapshot,
      valuation: input.publication.valuation,
    });
    const publishedRound = capital.rounds.find(
      (round) => round.id === capital.activeRoundId,
    );
    if (!publishedRound || publishedRound.status !== 'open') {
      throw new Error(
        'Funding offer publication did not open the active round.',
      );
    }
    for (const offer of publishedRound.offers) {
      events.push({
        kind: 'offer-published',
        roundId: publishedRound.id,
        offerId: offer.id,
        investorId: offer.investorId,
        cashProceeds: 0,
        issuedShares: 0,
        offer: structuredClone(offer),
        snapshot: structuredClone(input.publication.snapshot),
        valuation: structuredClone(input.publication.valuation),
      });
    }
  }

  return deepFreeze({
    capital,
    cashContributions,
    fundedTrancheIds: fundedTrancheIds.toSorted(),
    cancelledTrancheIds: cancelledTrancheIds.toSorted(),
    events,
  });
}

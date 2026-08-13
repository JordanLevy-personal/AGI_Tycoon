import { createFundingRoundSystem } from './FundingRoundSystem.js';
import type {
  CompanyCapitalState,
  FundingEvidence,
  FundingRoundRules,
} from './contracts.js';

export interface ActorFundingCashContribution {
  readonly source: 'funding';
  readonly label: string;
  readonly amount: number;
}

export interface ActorFundingDayInput {
  readonly capital: Readonly<CompanyCapitalState>;
  readonly evidence: FundingEvidence;
  readonly rules: FundingRoundRules;
}

export interface ActorFundingDayResult {
  readonly capital: CompanyCapitalState;
  readonly cashContributions: readonly ActorFundingCashContribution[];
  readonly fundedTrancheIds: readonly string[];
  readonly cancelledTrancheIds: readonly string[];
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

/** Settle one actor's open and accepted startup rounds from explicit evidence. */
export function settleActorFundingDay(
  input: ActorFundingDayInput,
): ActorFundingDayResult {
  const system = createFundingRoundSystem(input.rules);
  let capital = system.expireFundingRound(
    structuredClone(input.capital) as CompanyCapitalState,
    input.evidence.day,
  );
  const cashContributions: ActorFundingCashContribution[] = [];
  const fundedTrancheIds: string[] = [];
  const cancelledTrancheIds: string[] = [];

  for (const agreement of capital.acceptedAgreements) {
    const result = system.evaluateFundingTranches(
      capital,
      agreement.offer.roundId,
      input.evidence,
    );
    capital = result.state;
    fundedTrancheIds.push(...result.fundedTrancheIds);
    cancelledTrancheIds.push(...result.cancelledTrancheIds);
    if (result.cashProceeds > 0) {
      cashContributions.push({
        source: 'funding',
        label: `Milestone funding from ${agreement.offer.investorId}`,
        amount: result.cashProceeds,
      });
    }
  }

  return deepFreeze({
    capital,
    cashContributions,
    fundedTrancheIds: fundedTrancheIds.toSorted(),
    cancelledTrancheIds: cancelledTrancheIds.toSorted(),
  });
}

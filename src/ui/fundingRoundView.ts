import { ownershipBreakdown } from "../engine/company/capTable.js";
import type {
  AntiDilution,
  CapTable,
  CompanyCapitalState,
  ExitWaterfall,
  FinanceSnapshot,
  FundingRound,
  FundingRoundOffer,
  GovernanceTerms,
  LiquidationPreference,
  OptionPoolTopUpResult,
  OwnershipBreakdown,
  ProtectedDecision,
  ValuationContribution,
  ValuationExplanation,
} from "../engine/company/contracts.js";

export interface FundingProjectionInput {
  readonly cashProceeds: number;
  readonly capTable: CapTable;
  readonly ownership: OwnershipBreakdown;
  readonly runwayDays: number | null;
}

export interface BuildFundingRoundViewInput {
  readonly day: number;
  readonly snapshot: FinanceSnapshot;
  readonly valuation: ValuationExplanation;
  readonly capital: CompanyCapitalState;
  readonly round: FundingRound;
  readonly offer: FundingRoundOffer;
  readonly currentRunwayDays: number | null;
  readonly immediateFunding: FundingProjectionInput;
  readonly fullyFundedFunding: FundingProjectionInput;
  readonly exitWaterfall: ExitWaterfall;
  readonly optionPoolTopUp?: OptionPoolTopUpResult;
  readonly founderHolderId?: string;
}

export interface FundingValuationView {
  readonly low: number;
  readonly base: number;
  readonly high: number;
  readonly reasons: readonly ValuationContribution[];
}

export interface FundingRunwayView {
  readonly currentDays: number | null;
  readonly immediateDays: number | null;
  readonly fullyFundedDays: number | null;
}

export interface FundingTermsView {
  readonly preMoneyValuation: number;
  readonly investment: number;
  readonly postMoneyValuation: number;
  readonly pricePerShare: number;
  readonly liquidationPreference: LiquidationPreference;
  readonly antiDilution: AntiDilution;
}

export interface FundingOptionPoolView {
  readonly holderId: string;
  readonly securityClassId: string;
  readonly targetPreMoneyOwnershipFraction: number;
  readonly dilutionBearerHolderIds: readonly string[];
  readonly addedShares: number;
}

export type FundingTrancheView =
  | {
      readonly id: string;
      readonly investment: number;
      readonly kind: "on-close";
    }
  | {
      readonly id: string;
      readonly investment: number;
      readonly kind: "milestone";
      readonly metricId: string;
      readonly comparator: "at-least" | "at-most";
      readonly threshold: number;
      readonly deadlineDay: number;
    };

export interface FundingRoundView {
  readonly day: number;
  readonly stage: FundingRound["stage"];
  readonly roundId: string;
  readonly offerId: string;
  readonly investorId: string;
  readonly financeSnapshot: FinanceSnapshot;
  readonly valuation: FundingValuationView;
  readonly runway: FundingRunwayView;
  readonly terms: FundingTermsView;
  readonly dilution: {
    readonly immediate: number;
    readonly fullyFunded: number;
  };
  readonly capTable: {
    readonly before: OwnershipBreakdown;
    readonly proFormaPreMoney: OwnershipBreakdown;
    readonly immediate: OwnershipBreakdown;
    readonly fullyFunded: OwnershipBreakdown;
  };
  readonly optionPool?: FundingOptionPoolView;
  readonly governance: GovernanceTerms;
  readonly protectedDecisions: readonly ProtectedDecision[];
  readonly tranches: readonly FundingTrancheView[];
  readonly deadlines: {
    readonly offerExpiresDay: number;
    readonly roundClosesDay: number;
  };
  readonly exitExample: ExitWaterfall;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}

function founderOwnership(
  ownership: OwnershipBreakdown,
  founderHolderId: string,
): number {
  const position = ownership.positions.find(
    ({ holderId }) => holderId === founderHolderId,
  );
  if (!position) {
    throw new Error(
      `Funding view cannot find founder holder ${founderHolderId}.`,
    );
  }
  return position.ownershipFraction;
}

function founderDilution(
  before: OwnershipBreakdown,
  after: OwnershipBreakdown,
  founderHolderId: string,
): number {
  const beforeOwnership = founderOwnership(before, founderHolderId);
  if (beforeOwnership <= 0) {
    throw new Error("Funding view founder ownership must be positive.");
  }
  return 1 - founderOwnership(after, founderHolderId) / beforeOwnership;
}

function trancheView(
  tranche: FundingRoundOffer["tranches"][number],
): FundingTrancheView {
  if (tranche.condition.kind === "on-close") {
    return {
      id: tranche.id,
      investment: tranche.investment,
      kind: "on-close",
    };
  }
  return {
    id: tranche.id,
    investment: tranche.investment,
    kind: "milestone",
    metricId: tranche.condition.milestone.metricId,
    comparator: tranche.condition.milestone.comparator,
    threshold: tranche.condition.milestone.threshold,
    deadlineDay: tranche.condition.milestone.deadlineDay,
  };
}

/**
 * Prepare one offer for display from canonical finance projections. This
 * builder does not price shares, fund tranches, project runway, or run a
 * waterfall.
 */
export function buildFundingRoundView(
  input: BuildFundingRoundViewInput,
): FundingRoundView {
  const beforeOwnership = ownershipBreakdown(input.capital.capTable);
  const founderHolderId = input.founderHolderId ?? "founder";
  const investment = input.fullyFundedFunding.cashProceeds;
  if (
    (input.offer.optionPool === undefined) !==
    (input.optionPoolTopUp === undefined)
  ) {
    throw new Error(
      "Funding view option-pool projection must match the published offer.",
    );
  }
  if (
    input.offer.optionPool &&
    input.optionPoolTopUp &&
    JSON.stringify(input.offer.optionPool) !==
      JSON.stringify(input.optionPoolTopUp.terms)
  ) {
    throw new Error(
      "Funding view option-pool projection must use the published terms.",
    );
  }

  return deepFreeze({
    day: input.day,
    stage: input.round.stage,
    roundId: input.round.id,
    offerId: input.offer.id,
    investorId: input.offer.investorId,
    financeSnapshot: { ...input.snapshot },
    valuation: {
      low: input.valuation.low,
      base: input.valuation.base,
      high: input.valuation.high,
      reasons: input.valuation.contributions.map((reason) => ({ ...reason })),
    },
    runway: {
      currentDays: input.currentRunwayDays,
      immediateDays: input.immediateFunding.runwayDays,
      fullyFundedDays: input.fullyFundedFunding.runwayDays,
    },
    terms: {
      preMoneyValuation: input.offer.preMoneyValuation,
      investment,
      postMoneyValuation: input.offer.preMoneyValuation + investment,
      pricePerShare: input.offer.pricePerShare,
      liquidationPreference: { ...input.offer.liquidationPreference },
      antiDilution: input.offer.antiDilution,
    },
    dilution: {
      immediate: founderDilution(
        beforeOwnership,
        input.immediateFunding.ownership,
        founderHolderId,
      ),
      fullyFunded: founderDilution(
        beforeOwnership,
        input.fullyFundedFunding.ownership,
        founderHolderId,
      ),
    },
    capTable: {
      before: beforeOwnership,
      proFormaPreMoney: structuredClone(
        input.optionPoolTopUp?.ownershipAfter ?? beforeOwnership,
      ),
      immediate: structuredClone(input.immediateFunding.ownership),
      fullyFunded: structuredClone(input.fullyFundedFunding.ownership),
    },
    ...(input.optionPoolTopUp === undefined
      ? {}
      : {
          optionPool: {
            holderId: input.optionPoolTopUp.terms.holderId,
            securityClassId: input.optionPoolTopUp.terms.securityClassId,
            targetPreMoneyOwnershipFraction:
              input.optionPoolTopUp.terms
                .targetPreMoneyOwnershipFraction,
            dilutionBearerHolderIds: [
              ...input.optionPoolTopUp.terms.dilutionBearerHolderIds,
            ],
            addedShares: input.optionPoolTopUp.addedShares,
          },
        }),
    governance: structuredClone(input.offer.governance),
    protectedDecisions: [...input.offer.governance.protectedDecisions],
    tranches: input.offer.tranches.map(trancheView),
    deadlines: {
      offerExpiresDay: input.offer.expiresDay,
      roundClosesDay: input.round.closesDay,
    },
    exitExample: structuredClone(input.exitWaterfall),
  });
}

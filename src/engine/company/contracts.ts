export type AntiDilution =
  | 'none'
  | 'broad-based-weighted-average';

/** v0.7 starts with the normal venture baseline. More aggressive terms must
 * become an explicit future union member rather than an unlabeled number. */
export interface LiquidationPreference {
  readonly multiple: 1;
  readonly participation: 'non-participating';
}

export interface CommonSecurityClass {
  readonly id: string;
  readonly kind: 'common';
}

export interface PreferredSecurityClass {
  readonly id: string;
  readonly kind: 'preferred';
  /** The cash price paid for one preferred share. */
  readonly originalIssuePrice: number;
  /** Price used to calculate the current as-converted common share count. */
  readonly conversionPrice: number;
  readonly antiDilution: AntiDilution;
  readonly liquidationPreference: LiquidationPreference;
}

export type SecurityClass =
  | CommonSecurityClass
  | PreferredSecurityClass;

export interface Holding {
  readonly holderId: string;
  readonly securityClassId: string;
  /** Shares are never rounded. Percent ownership is always derived. */
  readonly shares: number;
}

export interface CapTable {
  readonly securityClasses: readonly SecurityClass[];
  readonly holdings: readonly Holding[];
}

export interface OwnershipPosition {
  readonly holderId: string;
  readonly asConvertedShares: number;
  readonly ownershipFraction: number;
}

export interface OwnershipBreakdown {
  readonly totalAsConvertedShares: number;
  readonly positions: readonly OwnershipPosition[];
}

/** A priced round can require a visible employee pool before investor shares. */
export interface OptionPoolTopUpTerms {
  readonly holderId: string;
  readonly securityClassId: string;
  /** Target ownership on the fully diluted pre-money cap table. */
  readonly targetPreMoneyOwnershipFraction: number;
  /** Existing holders whose ownership falls when the pool grows. */
  readonly dilutionBearerHolderIds: readonly string[];
}

export interface OptionPoolTopUpResult {
  readonly terms: OptionPoolTopUpTerms;
  readonly capTable: CapTable;
  readonly addedShares: number;
  readonly ownershipBefore: OwnershipBreakdown;
  readonly ownershipAfter: OwnershipBreakdown;
}

export interface PricedShareIssuance {
  readonly holderId: string;
  readonly preferredClassId: string;
  readonly pricePerShare: number;
  readonly investment: number;
  readonly antiDilution: AntiDilution;
  readonly liquidationPreference: LiquidationPreference;
}

export interface PricedShareIssuanceResult {
  readonly capTable: CapTable;
  readonly issuedShares: number;
}

export interface FundingMilestone {
  readonly metricId: string;
  readonly comparator: 'at-least' | 'at-most';
  readonly threshold: number;
  readonly deadlineDay: number;
}

export interface FundingTranche {
  readonly id: string;
  readonly investment: number;
  readonly condition:
    | { readonly kind: 'on-close' }
    | {
        readonly kind: 'milestone';
        readonly milestone: FundingMilestone;
      };
}

export interface TermSheet {
  readonly id: string;
  readonly investorId: string;
  readonly preMoneyValuation: number;
  readonly pricePerShare: number;
  readonly preferredClassId: string;
  readonly antiDilution: AntiDilution;
  readonly liquidationPreference: LiquidationPreference;
  /** Optional only for compatibility with terms priced before pool support. */
  readonly optionPool?: OptionPoolTopUpTerms;
  readonly tranches: readonly FundingTranche[];
}

export interface AcceptedTermSheet {
  readonly termSheet: TermSheet;
  readonly fundedTrancheIds: readonly string[];
}

export interface FundingEvidence {
  readonly day: number;
  readonly metrics: Readonly<Record<string, number>>;
}

export type TrancheFundingRejection =
  | 'unknown-tranche'
  | 'already-funded'
  | 'milestone-not-met'
  | 'milestone-expired';

export type TrancheFundingResult =
  | {
      readonly status: 'funded';
      readonly capTable: CapTable;
      readonly agreement: AcceptedTermSheet;
      /** The integration layer must book this through the cash accrual helper. */
      readonly cashProceeds: number;
      readonly issuedShares: number;
    }
  | {
      readonly status: 'rejected';
      readonly reason: TrancheFundingRejection;
    };

export type ExitElection = 'preference' | 'convert';

export interface ExitClassElection {
  readonly securityClassId: string;
  readonly election: ExitElection;
}

export interface ExitPayout {
  readonly holderId: string;
  readonly securityClassId: string;
  readonly amount: number;
}

export interface ExitWaterfall {
  readonly proceeds: number;
  readonly elections: readonly ExitClassElection[];
  readonly payouts: readonly ExitPayout[];
  readonly totalPayout: number;
}

export type CompanyStage =
  | 'founder'
  | 'series-a'
  | 'series-b'
  | 'growth'
  | 'public-incumbent';

export type StartupStage = Exclude<CompanyStage, 'public-incumbent'>;

/** Public facts used by startup valuation and runway projections. */
export interface FinanceSnapshot {
  readonly stage: CompanyStage;
  readonly revenueRunRate: number;
  readonly grossMargin: number;
  readonly growth: number;
  readonly wau: number;
  readonly mau: number;
  readonly retention: number;
  readonly researchAssetValue: number;
  readonly frontierPosition: number;
  readonly risk: number;
  readonly cash: number;
  readonly recurringBurn: number;
}

export interface RunwayInput {
  readonly cash: number;
  readonly recurringBurn: number;
}

export interface RunwayModel {
  runwayDays(input: RunwayInput): number | null;
}

export type ValuationContributionSource =
  | 'revenue-run-rate'
  | 'gross-margin'
  | 'growth'
  | 'weekly-active-users'
  | 'monthly-active-users'
  | 'retention'
  | 'research-assets'
  | 'frontier-position'
  | 'cash'
  | 'recurring-burn'
  | 'risk'
  | 'valuation-bound';

export interface ValuationContribution {
  readonly source: ValuationContributionSource;
  readonly label: string;
  readonly amount: number;
}

export interface ValuationExplanation {
  /** The stage value before public-fact contributions. */
  readonly before: number;
  readonly low: number;
  readonly base: number;
  readonly high: number;
  readonly contributions: readonly ValuationContribution[];
}

export interface ValuationModel {
  value(input: FinanceSnapshot): ValuationExplanation;
}

/** All values are injected balance data. The model has no hidden globals. */
export interface StartupValuationRules {
  readonly stageBaseValuations: Readonly<Record<StartupStage, number>>;
  readonly maximumGrowth: number;
  readonly revenueRunRateMultiple: number;
  readonly grossMarginRevenueMultiple: number;
  readonly growthStageWeight: number;
  readonly weeklyActiveUserValue: number;
  readonly monthlyActiveUserValue: number;
  readonly retentionStageWeight: number;
  readonly researchAssetMultiple: number;
  readonly frontierStageWeight: number;
  readonly cashMultiple: number;
  readonly burnPenaltyDays: number;
  readonly riskStageWeight: number;
  readonly lowDiscount: number;
  readonly highPremium: number;
  readonly minimumValuation: number;
  readonly maximumValuation: number;
}

export type ProtectedDecision =
  | 'new-financing'
  | 'sale'
  | 'major-debt'
  | 'charter-change';

export interface GovernanceTerms {
  readonly founderSeats: number;
  readonly investorSeats: number;
  readonly independentSeats: number;
  readonly protectedDecisions: readonly ProtectedDecision[];
}

export type FundingStage = Exclude<StartupStage, 'founder'>;

/** A published offer keeps the priced terms and adds visible lifecycle terms. */
export interface FundingRoundOffer extends TermSheet {
  readonly roundId: string;
  readonly stage: FundingStage;
  readonly governance: GovernanceTerms;
  readonly expiresDay: number;
}

export type FundingRoundStatus =
  | 'preparing'
  | 'open'
  | 'accepted'
  | 'failed';

/** Exact public facts and valuation trace used to create a round's offers. */
export interface FundingRoundPublication {
  readonly publishedDay: number;
  readonly snapshot: FinanceSnapshot;
  readonly valuation: ValuationExplanation;
}

export interface FundingRound {
  readonly id: string;
  readonly stage: FundingStage;
  readonly openedDay: number;
  readonly closesDay: number;
  readonly offers: readonly FundingRoundOffer[];
  readonly status: FundingRoundStatus;
  /** Optional only for compatibility with rounds published before this context existed. */
  readonly publication?: FundingRoundPublication;
  readonly acceptedOfferId?: string;
}

export interface AcceptedFundingAgreement {
  readonly offer: FundingRoundOffer;
  readonly fundedTrancheIds: readonly string[];
  readonly cancelledTrancheIds: readonly string[];
}

export interface CompanyCapitalState {
  readonly stage: StartupStage;
  readonly capTable: CapTable;
  readonly governance: GovernanceTerms;
  readonly rounds: readonly FundingRound[];
  readonly activeRoundId?: string;
  readonly acceptedAgreements: readonly AcceptedFundingAgreement[];
  readonly nextRoundSequence: number;
}

export interface IncumbentOperatingObligation {
  readonly id: string;
  readonly label: string;
  readonly amountPerDay: number;
}

/** A recurring operating source fixed by the resolved public-incumbent law.
 * The central accrual book remains the only authority that changes cash. */
export interface IncumbentOperatingCashFlow {
  readonly id: string;
  readonly label: string;
  readonly amountPerDay: number;
}

export interface IncumbentCapitalBudget {
  readonly approvedAmount: number;
  readonly committedAmount: number;
  readonly approvedDay: number;
}

export interface IncumbentCapitalBudgetRequest {
  readonly id: string;
  readonly requestedDay: number;
  readonly decisionDay: number;
  readonly amount: number;
}

export interface IncumbentProgramCommitment {
  readonly programId: string;
  readonly committedDay: number;
  readonly amount: number;
}

/** Separate authority for a public incumbent. It never substitutes for a
 * startup cap table or venture funding lifecycle. */
export interface IncumbentFinanceState {
  readonly stage: 'public-incumbent';
  readonly obligations: readonly IncumbentOperatingObligation[];
  readonly approvalDecisionDelayDays: number;
  readonly capitalBudget: IncumbentCapitalBudget;
  readonly pendingBudgetRequest?: IncumbentCapitalBudgetRequest;
  readonly commitments: readonly IncumbentProgramCommitment[];
  readonly nextBudgetRequestSequence: number;
  readonly lastSettledDay: number;
}

export interface IncumbentFinanceContribution {
  readonly source: string;
  readonly label: string;
  readonly amount: number;
}

export interface IncumbentFinanceMetricTrace {
  readonly metric: 'operating-cash' | 'approved-capital-budget' | 'committed-capital';
  readonly before: number;
  readonly contributions: readonly IncumbentFinanceContribution[];
  readonly after: number;
}

export interface IncumbentFinanceRules {
  readonly version: 'v0.7';
  readonly approvalDecisionDelayDays: number;
  readonly maximumObligations: number;
  readonly maximumCommitments: number;
  readonly maximumCapitalBudget: number;
  readonly maximumBudgetRequestAmount: number;
  readonly maximumBudgetRequestSequence: number;
  readonly openingApprovedCapitalBudget: number;
  readonly operatingCashFlows: readonly IncumbentOperatingCashFlow[];
  readonly openingObligations: readonly IncumbentOperatingObligation[];
}

export interface FundingRoundWindow {
  readonly openedDay: number;
  readonly closesDay: number;
}

export interface FundingRoundTransitionResult {
  readonly state: CompanyCapitalState;
  /** The integration layer must book this through the cash accrual helper. */
  readonly cashProceeds: number;
  readonly fundedTrancheIds: readonly string[];
  readonly cancelledTrancheIds: readonly string[];
}

export interface FundingRoundRules {
  readonly version: 'v0.7';
  readonly maximumRounds: number;
  readonly maximumOffersPerRound: number;
  readonly maximumTranchesPerOffer: number;
  readonly maximumSecurityClasses: number;
  readonly maximumHoldings: number;
  readonly maximumAcceptedAgreements: number;
  readonly maximumRoundSequence: number;
  readonly maximumBoardSeats: number;
  /** Optional only for compatibility with early v0.7 test rule fixtures. */
  readonly maximumOptionPoolTargetPreMoneyOwnershipFraction?: number;
}

export interface FundingRoundSystem {
  readonly rules: FundingRoundRules;
  startFundingRound(
    state: CompanyCapitalState,
    window: FundingRoundWindow,
  ): CompanyCapitalState;
  publishFundingOffers(
    state: CompanyCapitalState,
    offers: readonly FundingRoundOffer[],
    publication?: FundingRoundPublication,
  ): CompanyCapitalState;
  acceptFundingOffer(
    state: CompanyCapitalState,
    offerId: string,
    evidence: FundingEvidence,
  ): FundingRoundTransitionResult;
  evaluateFundingTranches(
    state: CompanyCapitalState,
    roundId: string,
    evidence: FundingEvidence,
  ): FundingRoundTransitionResult;
  expireFundingRound(
    state: CompanyCapitalState,
    day: number,
  ): CompanyCapitalState;
}

/** Injected balance values for the first two normal startup investor offers. */
export interface FundingPolicyRules {
  readonly version: 'v0.7';
  readonly offerLifetimeDays: number;
  readonly minimumOnCloseInvestment: number;
  readonly maximumOnCloseInvestment: number;
  readonly milestoneInvestmentFraction: number;
  readonly minimumTotalInvestment: number;
  readonly maximumTotalInvestment: number;
  readonly founderFriendlyValuationFactor: number;
  readonly protectiveValuationFactor: number;
  readonly milestoneMonthlyActiveUserGrowthFactor: number;
  readonly milestoneDeadlineDays: number;
  /** Present only for v0.7 startup-round rulesets. */
  readonly optionPoolTargetPreMoneyOwnershipFraction?: number;
}

export interface FundingPolicyInput {
  readonly snapshot: FinanceSnapshot;
  readonly valuation: ValuationExplanation;
  readonly capital: Readonly<CompanyCapitalState>;
  readonly round: Readonly<FundingRound>;
  /** One seeded stream supplied by the engine or a deterministic test. */
  readonly rng: () => number;
}

/** Offer creation is substitutable; legal settlement stays in FundingRoundSystem. */
export interface FundingPolicy {
  createOffers(input: FundingPolicyInput): readonly FundingRoundOffer[];
}

function freezeInPlace(value: unknown): void {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return;
  for (const child of Object.values(value as Record<string, unknown>)) {
    freezeInPlace(child);
  }
  Object.freeze(value);
}

/** Clone before freezing so a pure finance result never freezes caller data. */
export function frozenFinanceClone<T>(value: T): T {
  const clone = structuredClone(value);
  freezeInPlace(clone);
  return clone;
}

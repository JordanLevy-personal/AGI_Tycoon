import {
  applyOptionPoolTopUp,
  canonicalizeCapTable,
  canonicalizeOptionPoolTopUpTerms,
  totalAsConvertedShares,
} from './capTable.js';
import type {
  AcceptedFundingAgreement,
  AntiDilution,
  CompanyCapitalState,
  FinanceSnapshot,
  FundingEvidence,
  FundingRound,
  FundingRoundOffer,
  FundingRoundPublication,
  FundingRoundRules,
  FundingRoundStatus,
  FundingRoundSystem,
  FundingRoundTransitionResult,
  FundingRoundWindow,
  FundingStage,
  FundingTranche,
  GovernanceTerms,
  LiquidationPreference,
  OptionPoolTopUpResult,
  ProtectedDecision,
  StartupStage,
  TermSheet,
  ValuationContribution,
  ValuationContributionSource,
  ValuationExplanation,
} from './contracts.js';
import { frozenFinanceClone } from './contracts.js';
import { fundTranche } from './funding.js';

const MAX_IDENTIFIER_LENGTH = 64;
const CANONICAL_ROUND_ID_CAPACITY = 9_999;
const COMPATIBILITY_MAXIMUM_OPTION_POOL_TARGET = 0.2;

const FUNDING_STAGES: readonly FundingStage[] = [
  'series-a',
  'series-b',
  'growth',
];
const PROTECTED_DECISIONS: readonly ProtectedDecision[] = [
  'charter-change',
  'major-debt',
  'new-financing',
  'sale',
];
const FOUNDER_ONLY_GOVERNANCE: GovernanceTerms = {
  founderSeats: 1,
  investorSeats: 0,
  independentSeats: 0,
  protectedDecisions: [],
};
const VALUATION_CONTRIBUTION_SOURCES: readonly ValuationContributionSource[] = [
  'revenue-run-rate',
  'gross-margin',
  'growth',
  'weekly-active-users',
  'monthly-active-users',
  'retention',
  'research-assets',
  'frontier-position',
  'cash',
  'recurring-burn',
  'risk',
  'valuation-bound',
];

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function requireIdentifier(value: string, label: string): void {
  if (
    typeof value !== 'string' ||
    value.trim().length === 0 ||
    value !== value.trim()
  ) {
    throw new Error(`${label} must be a non-empty canonical identifier`);
  }
  if (value.length > MAX_IDENTIFIER_LENGTH) {
    throw new Error(
      `${label} must contain at most ${MAX_IDENTIFIER_LENGTH} characters`,
    );
  }
}

function requireFinitePositive(value: number, label: string): void {
  if (!Number.isFinite(value)) {
    throw new Error(`${label} must be finite`);
  }
  if (value <= 0) {
    throw new Error(`${label} must be positive`);
  }
}

function requireFinite(value: number, label: string): void {
  if (!Number.isFinite(value)) {
    throw new Error(`${label} must be finite`);
  }
}

function requireFiniteNonnegative(value: number, label: string): void {
  requireFinite(value, label);
  if (value < 0) {
    throw new Error(`${label} must be non-negative`);
  }
}

function requireUnitRange(value: number, label: string): void {
  requireFinite(value, label);
  if (value < 0 || value > 1) {
    throw new Error(`${label} must be in the range 0 to 1`);
  }
}

function requireDay(value: number, label: string): void {
  if (!Number.isFinite(value)) {
    throw new Error(`${label} must be finite`);
  }
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer`);
  }
}

function requireNonnegativeInteger(value: number, label: string): void {
  if (!Number.isFinite(value)) {
    throw new Error(`${label} must be finite`);
  }
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer`);
  }
}

function requirePositiveRule(value: number, label: string): void {
  if (!Number.isFinite(value)) {
    throw new Error(`${label} must be finite`);
  }
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${label} must be a positive safe integer`);
  }
}

function validateRules(source: FundingRoundRules): FundingRoundRules {
  if (!source || typeof source !== 'object') {
    throw new Error('Funding round rules are required');
  }
  if (source.version !== 'v0.7') {
    throw new Error('Funding round rules version must be v0.7');
  }
  requirePositiveRule(source.maximumRounds, 'Maximum rounds');
  requirePositiveRule(
    source.maximumOffersPerRound,
    'Maximum offers per round',
  );
  if (source.maximumOffersPerRound < 2) {
    throw new Error('Maximum offers per round must be at least 2');
  }
  requirePositiveRule(
    source.maximumTranchesPerOffer,
    'Maximum tranches per offer',
  );
  requirePositiveRule(
    source.maximumSecurityClasses,
    'Maximum security classes',
  );
  requirePositiveRule(source.maximumHoldings, 'Maximum holdings');
  requireNonnegativeInteger(
    source.maximumAcceptedAgreements,
    'Maximum accepted agreements',
  );
  requirePositiveRule(source.maximumRoundSequence, 'Maximum round sequence');
  if (source.maximumRoundSequence > CANONICAL_ROUND_ID_CAPACITY) {
    throw new Error(
      `Maximum round sequence must be at most ${CANONICAL_ROUND_ID_CAPACITY}`,
    );
  }
  requirePositiveRule(source.maximumBoardSeats, 'Maximum board seats');
  const maximumOptionPoolTarget =
    source.maximumOptionPoolTargetPreMoneyOwnershipFraction ??
    COMPATIBILITY_MAXIMUM_OPTION_POOL_TARGET;
  requireUnitRange(
    maximumOptionPoolTarget,
    'Maximum option-pool target ownership',
  );
  if (maximumOptionPoolTarget === 0) {
    throw new Error('Maximum option-pool target ownership must be positive');
  }
  return frozenFinanceClone(source);
}

function canonicalGovernance(
  value: GovernanceTerms,
  rules: FundingRoundRules,
): GovernanceTerms {
  if (!value || typeof value !== 'object') {
    throw new Error('Governance terms are required');
  }
  requireNonnegativeInteger(value.founderSeats, 'Founder board seats');
  requireNonnegativeInteger(value.investorSeats, 'Investor board seats');
  requireNonnegativeInteger(value.independentSeats, 'Independent board seats');
  const totalSeats =
    value.founderSeats + value.investorSeats + value.independentSeats;
  if (totalSeats === 0) {
    throw new Error('Board must contain at least one seat');
  }
  if (totalSeats > rules.maximumBoardSeats) {
    throw new Error(
      `Board must contain at most ${rules.maximumBoardSeats} seats`,
    );
  }
  if (!Array.isArray(value.protectedDecisions)) {
    throw new Error('Protected decisions must be an array');
  }
  const decisions = new Set<ProtectedDecision>();
  for (const decision of value.protectedDecisions) {
    if (!PROTECTED_DECISIONS.includes(decision)) {
      throw new Error(`Unsupported protected decision: ${String(decision)}`);
    }
    if (decisions.has(decision)) {
      throw new Error(`Duplicate protected decision: ${decision}`);
    }
    decisions.add(decision);
  }
  return {
    founderSeats: value.founderSeats,
    investorSeats: value.investorSeats,
    independentSeats: value.independentSeats,
    protectedDecisions: [...decisions].sort(compareText),
  };
}

function validatePreference(value: LiquidationPreference): void {
  if (!value || value.multiple !== 1) {
    throw new Error('Liquidation preference must be a finite 1x term');
  }
  if (value.participation !== 'non-participating') {
    throw new Error('Liquidation preference must be non-participating');
  }
}

function validateAntiDilution(value: AntiDilution): void {
  if (value !== 'none' && value !== 'broad-based-weighted-average') {
    throw new Error(`Unsupported anti-dilution term: ${String(value)}`);
  }
}

function canonicalTranches(
  tranches: readonly FundingTranche[],
  rules: FundingRoundRules,
): readonly FundingTranche[] {
  if (!Array.isArray(tranches) || tranches.length === 0) {
    throw new Error('Offer must contain at least one tranche');
  }
  if (tranches.length > rules.maximumTranchesPerOffer) {
    throw new Error(
      `Offer must contain at most ${rules.maximumTranchesPerOffer} tranches`,
    );
  }
  const ids = new Set<string>();
  const canonical = tranches.map((tranche): FundingTranche => {
    requireIdentifier(tranche.id, 'Tranche id');
    if (ids.has(tranche.id)) {
      throw new Error(`Duplicate tranche id: ${tranche.id}`);
    }
    ids.add(tranche.id);
    requireFinitePositive(tranche.investment, `${tranche.id} investment`);
    if (tranche.condition.kind === 'on-close') {
      return {
        id: tranche.id,
        investment: tranche.investment,
        condition: { kind: 'on-close' },
      };
    }
    if (tranche.condition.kind !== 'milestone') {
      throw new Error(`Unsupported tranche condition for ${tranche.id}`);
    }
    const { milestone } = tranche.condition;
    requireIdentifier(milestone.metricId, `${tranche.id} milestone metric`);
    if (
      milestone.comparator !== 'at-least' &&
      milestone.comparator !== 'at-most'
    ) {
      throw new Error(`Unsupported milestone comparator for ${tranche.id}`);
    }
    if (!Number.isFinite(milestone.threshold)) {
      throw new Error(`${tranche.id} milestone threshold must be finite`);
    }
    requireDay(milestone.deadlineDay, `${tranche.id} milestone deadline`);
    return {
      id: tranche.id,
      investment: tranche.investment,
      condition: {
        kind: 'milestone',
        milestone: {
          metricId: milestone.metricId,
          comparator: milestone.comparator,
          threshold: milestone.threshold,
          deadlineDay: milestone.deadlineDay,
        },
      },
    };
  });
  return canonical.sort((left, right) => compareText(left.id, right.id));
}

function canonicalTermSheet(
  value: TermSheet,
  rules: FundingRoundRules,
): TermSheet {
  requireIdentifier(value.id, 'Offer id');
  requireIdentifier(value.investorId, 'Investor id');
  requireIdentifier(value.preferredClassId, 'Preferred class id');
  requireFinitePositive(value.preMoneyValuation, 'Pre-money valuation');
  requireFinitePositive(value.pricePerShare, 'Price per share');
  validateAntiDilution(value.antiDilution);
  validatePreference(value.liquidationPreference);
  const optionPool =
    value.optionPool === undefined
      ? undefined
      : canonicalizeOptionPoolTopUpTerms(value.optionPool);
  const maximumOptionPoolTarget =
    rules.maximumOptionPoolTargetPreMoneyOwnershipFraction ??
    COMPATIBILITY_MAXIMUM_OPTION_POOL_TARGET;
  if (
    optionPool &&
    optionPool.targetPreMoneyOwnershipFraction > maximumOptionPoolTarget
  ) {
    throw new Error(
      `Option-pool target ownership must be at most ${maximumOptionPoolTarget}`,
    );
  }
  return {
    id: value.id,
    investorId: value.investorId,
    preMoneyValuation: value.preMoneyValuation,
    pricePerShare: value.pricePerShare,
    preferredClassId: value.preferredClassId,
    antiDilution: value.antiDilution,
    liquidationPreference: {
      multiple: 1,
      participation: 'non-participating',
    },
    ...(optionPool === undefined ? {} : { optionPool }),
    tranches: canonicalTranches(value.tranches, rules),
  };
}

function requireFundingStage(value: FundingStage, label: string): void {
  if (!FUNDING_STAGES.includes(value)) {
    throw new Error(`${label} must be a supported funding stage`);
  }
}

function canonicalOfferValue(
  value: FundingRoundOffer,
  rules: FundingRoundRules,
): FundingRoundOffer {
  const terms = canonicalTermSheet(value, rules);
  requireIdentifier(value.roundId, 'Offer round id');
  requireFundingStage(value.stage, 'Offer stage');
  requireDay(value.expiresDay, 'Offer expiry day');
  return {
    ...terms,
    roundId: value.roundId,
    stage: value.stage,
    governance: canonicalGovernance(value.governance, rules),
    expiresDay: value.expiresDay,
  };
}

function requireSingleOnCloseTranche(offer: FundingRoundOffer): void {
  const count = offer.tranches.filter(
    ({ condition }) => condition.kind === 'on-close',
  ).length;
  if (count !== 1) {
    throw new Error('Offer must contain exactly one on-close tranche');
  }
}

function canonicalOfferForRound(
  value: FundingRoundOffer,
  round: FundingRound,
  rules: FundingRoundRules,
): FundingRoundOffer {
  const offer = canonicalOfferValue(value, rules);
  if (offer.roundId !== round.id) {
    throw new Error('Offer round id must match the active round id');
  }
  if (offer.stage !== round.stage) {
    throw new Error('Offer stage must match the active round stage');
  }
  if (
    offer.expiresDay < round.openedDay ||
    offer.expiresDay > round.closesDay
  ) {
    throw new Error('Offer expiry must be inside the round window');
  }
  requireSingleOnCloseTranche(offer);
  for (const tranche of offer.tranches) {
    if (
      tranche.condition.kind === 'milestone' &&
      tranche.condition.milestone.deadlineDay < round.openedDay
    ) {
      throw new Error('Milestone deadline must not precede the round');
    }
  }
  return offer;
}

function companyStageBeforeRound(stage: FundingStage): StartupStage {
  switch (stage) {
    case 'series-a':
      return 'founder';
    case 'series-b':
      return 'series-a';
    case 'growth':
      return 'series-b';
  }
}

function canonicalFinanceSnapshot(
  value: FinanceSnapshot,
  round: FundingRound,
): FinanceSnapshot {
  if (!value || typeof value !== 'object') {
    throw new Error('Funding publication snapshot is required');
  }
  if (value.stage !== companyStageBeforeRound(round.stage)) {
    throw new Error(
      'Funding publication snapshot stage must match the company stage before the round',
    );
  }
  requireFiniteNonnegative(value.revenueRunRate, 'Revenue run rate');
  requireUnitRange(value.grossMargin, 'Gross margin');
  requireFinite(value.growth, 'Growth');
  requireFiniteNonnegative(value.wau, 'WAU');
  requireFiniteNonnegative(value.mau, 'MAU');
  if (value.wau > value.mau) {
    throw new Error('WAU must not exceed MAU');
  }
  requireUnitRange(value.retention, 'Retention');
  requireFiniteNonnegative(value.researchAssetValue, 'Research asset value');
  requireUnitRange(value.frontierPosition, 'Frontier position');
  requireUnitRange(value.risk, 'Risk');
  requireFiniteNonnegative(value.cash, 'Cash');
  requireFinite(value.recurringBurn, 'Recurring burn');
  return {
    stage: value.stage,
    revenueRunRate: value.revenueRunRate,
    grossMargin: value.grossMargin,
    growth: value.growth,
    wau: value.wau,
    mau: value.mau,
    retention: value.retention,
    researchAssetValue: value.researchAssetValue,
    frontierPosition: value.frontierPosition,
    risk: value.risk,
    cash: value.cash,
    recurringBurn: value.recurringBurn,
  };
}

function canonicalValuationContribution(
  value: ValuationContribution,
): ValuationContribution {
  if (!value || typeof value !== 'object') {
    throw new Error('Valuation contribution is required');
  }
  if (!VALUATION_CONTRIBUTION_SOURCES.includes(value.source)) {
    throw new Error(
      `Unsupported valuation contribution source: ${String(value.source)}`,
    );
  }
  requireIdentifier(value.label, 'Valuation contribution label');
  requireFinite(value.amount, `${value.label} valuation contribution`);
  return {
    source: value.source,
    label: value.label,
    amount: value.amount,
  };
}

function canonicalValuationExplanation(
  value: ValuationExplanation,
): ValuationExplanation {
  if (!value || typeof value !== 'object') {
    throw new Error('Funding publication valuation is required');
  }
  requireFiniteNonnegative(value.before, 'Valuation before');
  requireFinitePositive(value.low, 'Low valuation');
  requireFinitePositive(value.base, 'Base valuation');
  requireFinitePositive(value.high, 'High valuation');
  if (value.low > value.base || value.base > value.high) {
    throw new Error('Valuation range must be ordered');
  }
  if (!Array.isArray(value.contributions)) {
    throw new Error('Valuation contributions must be an array');
  }
  const contributions = value.contributions.map(
    canonicalValuationContribution,
  );
  const traced =
    value.before +
    contributions.reduce(
      (sum, contribution) => sum + contribution.amount,
      0,
    );
  requireFinite(traced, 'Traced valuation');
  if (traced !== value.base) {
    throw new Error('Valuation explanation must reconcile exactly');
  }
  return {
    before: value.before,
    low: value.low,
    base: value.base,
    high: value.high,
    contributions,
  };
}

function canonicalPublicationForRound(
  value: FundingRoundPublication,
  round: FundingRound,
  offers: readonly FundingRoundOffer[],
): FundingRoundPublication {
  if (!value || typeof value !== 'object') {
    throw new Error('Funding round publication is required');
  }
  requireDay(value.publishedDay, 'Funding publication day');
  if (
    value.publishedDay < round.openedDay ||
    value.publishedDay > round.closesDay
  ) {
    throw new Error('Funding publication day must be inside the round window');
  }
  const snapshot = canonicalFinanceSnapshot(value.snapshot, round);
  const valuation = canonicalValuationExplanation(value.valuation);
  for (const offer of offers) {
    if (
      offer.preMoneyValuation < valuation.low ||
      offer.preMoneyValuation > valuation.high
    ) {
      throw new Error(
        'Offer pre-money valuation must be inside the published valuation range',
      );
    }
  }
  return {
    publishedDay: value.publishedDay,
    snapshot,
    valuation,
  };
}

function canonicalRoundStatus(value: FundingRoundStatus): FundingRoundStatus {
  if (
    value !== 'preparing' &&
    value !== 'open' &&
    value !== 'accepted' &&
    value !== 'failed'
  ) {
    throw new Error(`Unsupported funding round status: ${String(value)}`);
  }
  return value;
}

function requireCanonicalRoundId(value: string): void {
  requireIdentifier(value, 'Funding round id');
  if (!/^funding-round-\d{4}$/.test(value)) {
    throw new Error('Funding round id must use the canonical bounded format');
  }
}

function canonicalRoundValue(
  value: FundingRound,
  rules: FundingRoundRules,
): FundingRound {
  requireCanonicalRoundId(value.id);
  requireFundingStage(value.stage, 'Funding round stage');
  requireDay(value.openedDay, 'Funding round opened day');
  requireDay(value.closesDay, 'Funding round close day');
  if (value.closesDay <= value.openedDay) {
    throw new Error('Funding round close day must be after its open day');
  }
  if (!Array.isArray(value.offers)) {
    throw new Error('Funding round offers must be an array');
  }
  if (value.offers.length > rules.maximumOffersPerRound) {
    throw new Error(
      `Funding round must contain at most ${rules.maximumOffersPerRound} offers`,
    );
  }
  const provisional: FundingRound = {
    id: value.id,
    stage: value.stage,
    openedDay: value.openedDay,
    closesDay: value.closesDay,
    offers: [],
    status: value.status,
  };
  const offerIds = new Set<string>();
  const offers = value.offers
    .map((offer) => canonicalOfferForRound(offer, provisional, rules))
    .sort((left, right) => compareText(left.id, right.id));
  for (const offer of offers) {
    if (offerIds.has(offer.id)) {
      throw new Error(`Duplicate offer id: ${offer.id}`);
    }
    offerIds.add(offer.id);
  }
  const status = canonicalRoundStatus(value.status);
  const publication =
    value.publication === undefined
      ? undefined
      : canonicalPublicationForRound(value.publication, provisional, offers);
  if (status === 'preparing' && offers.length !== 0) {
    throw new Error('A preparing round cannot contain published offers');
  }
  if (status === 'preparing' && publication !== undefined) {
    throw new Error('A preparing round cannot contain a publication context');
  }
  if (publication !== undefined && offers.length < 2) {
    throw new Error('A funding publication must reference published offers');
  }
  if (
    (status === 'open' || status === 'accepted') &&
    publication === undefined
  ) {
    throw new Error(
      'Funding publication context is required for an open or accepted round',
    );
  }
  if ((status === 'open' || status === 'accepted') && offers.length < 2) {
    throw new Error('An open or accepted round must contain at least two offers');
  }
  if (status === 'accepted') {
    requireIdentifier(value.acceptedOfferId ?? '', 'Accepted offer id');
    if (!offers.some(({ id }) => id === value.acceptedOfferId)) {
      throw new Error('Accepted offer id must reference a published offer');
    }
  } else if (value.acceptedOfferId !== undefined) {
    throw new Error('Only an accepted round can name an accepted offer');
  }
  return {
    id: value.id,
    stage: value.stage,
    openedDay: value.openedDay,
    closesDay: value.closesDay,
    offers,
    status,
    ...(publication === undefined ? {} : { publication }),
    ...(value.acceptedOfferId === undefined
      ? {}
      : { acceptedOfferId: value.acceptedOfferId }),
  };
}

function canonicalIdList(
  values: readonly string[],
  label: string,
): readonly string[] {
  if (!Array.isArray(values)) {
    throw new Error(`${label} must be an array`);
  }
  const ids = new Set<string>();
  for (const value of values) {
    requireIdentifier(value, label);
    if (ids.has(value)) {
      throw new Error(`Duplicate ${label.toLowerCase()}: ${value}`);
    }
    ids.add(value);
  }
  return [...ids].sort(compareText);
}

function canonicalAgreementValue(
  value: AcceptedFundingAgreement,
  rules: FundingRoundRules,
): AcceptedFundingAgreement {
  const offer = canonicalOfferValue(value.offer, rules);
  requireSingleOnCloseTranche(offer);
  const validTranches = new Map(
    offer.tranches.map((tranche) => [tranche.id, tranche]),
  );
  const fundedTrancheIds = canonicalIdList(
    value.fundedTrancheIds,
    'Funded tranche id',
  );
  const cancelledTrancheIds = canonicalIdList(
    value.cancelledTrancheIds,
    'Cancelled tranche id',
  );
  for (const trancheId of [...fundedTrancheIds, ...cancelledTrancheIds]) {
    if (!validTranches.has(trancheId)) {
      throw new Error(`Agreement references unknown tranche: ${trancheId}`);
    }
  }
  for (const trancheId of cancelledTrancheIds) {
    if (fundedTrancheIds.includes(trancheId)) {
      throw new Error(`Tranche cannot be funded and cancelled: ${trancheId}`);
    }
    if (validTranches.get(trancheId)?.condition.kind !== 'milestone') {
      throw new Error('Only a milestone tranche can be cancelled');
    }
  }
  const onClose = offer.tranches.find(
    ({ condition }) => condition.kind === 'on-close',
  );
  if (!onClose || !fundedTrancheIds.includes(onClose.id)) {
    throw new Error('Accepted agreement must fund its on-close tranche');
  }
  return { offer, fundedTrancheIds, cancelledTrancheIds };
}

function sameCanonicalOffer(
  left: FundingRoundOffer,
  right: FundingRoundOffer,
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function sameCanonicalGovernance(
  left: GovernanceTerms,
  right: GovernanceTerms,
): boolean {
  return (
    left.founderSeats === right.founderSeats &&
    left.investorSeats === right.investorSeats &&
    left.independentSeats === right.independentSeats &&
    left.protectedDecisions.length === right.protectedDecisions.length &&
    left.protectedDecisions.every(
      (decision, index) => decision === right.protectedDecisions[index],
    )
  );
}

function requireAcceptedFundingStageHistory(
  agreements: readonly AcceptedFundingAgreement[],
): void {
  for (const [index, agreement] of agreements.entries()) {
    if (agreement.offer.stage !== FUNDING_STAGES[index]) {
      throw new Error(
        `Accepted funding stage history must follow ${FUNDING_STAGES.join(', ')} without skips or duplicates`,
      );
    }
  }
}

function roundSequence(roundId: string): number {
  return Number(roundId.slice('funding-round-'.length));
}

function canonicalStateValue(
  value: CompanyCapitalState,
  rules: FundingRoundRules,
): CompanyCapitalState {
  if (!value || typeof value !== 'object') {
    throw new Error('Company capital state is required');
  }
  if (
    value.stage !== 'founder' &&
    value.stage !== 'series-a' &&
    value.stage !== 'series-b' &&
    value.stage !== 'growth'
  ) {
    throw new Error('Company capital state requires a startup stage');
  }
  if (
    !Number.isSafeInteger(value.nextRoundSequence) ||
    value.nextRoundSequence < 1 ||
    value.nextRoundSequence > rules.maximumRoundSequence + 1
  ) {
    throw new Error('Round sequence must be a bounded positive integer');
  }
  if (!Array.isArray(value.rounds)) {
    throw new Error('Funding rounds must be an array');
  }
  if (value.rounds.length > rules.maximumRounds) {
    throw new Error(
      `Company must contain at most ${rules.maximumRounds} funding rounds`,
    );
  }
  const roundIds = new Set<string>();
  const rounds = value.rounds
    .map((round) => canonicalRoundValue(round, rules))
    .sort((left, right) => compareText(left.id, right.id));
  for (const round of rounds) {
    if (roundIds.has(round.id)) {
      throw new Error(`Duplicate funding round id: ${round.id}`);
    }
    roundIds.add(round.id);
    if (roundSequence(round.id) >= value.nextRoundSequence) {
      throw new Error('Round sequence must follow all existing round ids');
    }
  }
  if (!Array.isArray(value.acceptedAgreements)) {
    throw new Error('Accepted agreements must be an array');
  }
  if (value.acceptedAgreements.length > rules.maximumAcceptedAgreements) {
    throw new Error(
      `Company must contain at most ${rules.maximumAcceptedAgreements} accepted agreements`,
    );
  }
  const agreementRoundIds = new Set<string>();
  const acceptedAgreements = value.acceptedAgreements
    .map((agreement) => canonicalAgreementValue(agreement, rules))
    .sort(
      (left, right) =>
        compareText(left.offer.roundId, right.offer.roundId) ||
        compareText(left.offer.id, right.offer.id),
    );
  for (const agreement of acceptedAgreements) {
    if (agreementRoundIds.has(agreement.offer.roundId)) {
      throw new Error('A funding round can have only one accepted agreement');
    }
    agreementRoundIds.add(agreement.offer.roundId);
    const round = rounds.find(({ id }) => id === agreement.offer.roundId);
    if (
      !round ||
      round.status !== 'accepted' ||
      round.acceptedOfferId !== agreement.offer.id
    ) {
      throw new Error('Accepted agreement must match an accepted round offer');
    }
    const publishedOffer = round.offers.find(
      ({ id }) => id === agreement.offer.id,
    );
    if (!publishedOffer || !sameCanonicalOffer(publishedOffer, agreement.offer)) {
      throw new Error(
        'Accepted agreement terms must match the published offer exactly',
      );
    }
  }
  for (const round of rounds) {
    if (
      round.status === 'accepted' &&
      !agreementRoundIds.has(round.id)
    ) {
      throw new Error('Accepted round must have one accepted agreement');
    }
  }
  requireAcceptedFundingStageHistory(acceptedAgreements);
  const activeRounds = rounds.filter(
    ({ status }) => status === 'preparing' || status === 'open',
  );
  if (value.activeRoundId === undefined) {
    if (activeRounds.length !== 0) {
      throw new Error('A preparing or open round must be the active round');
    }
  } else {
    requireCanonicalRoundId(value.activeRoundId);
    if (
      activeRounds.length !== 1 ||
      activeRounds[0]?.id !== value.activeRoundId
    ) {
      throw new Error('Active round id must reference the only active round');
    }
  }
  const latestAgreement = acceptedAgreements.at(-1);
  const expectedStage = latestAgreement?.offer.stage ?? 'founder';
  if (value.stage !== expectedStage) {
    throw new Error(
      `Company stage must match ${latestAgreement ? 'its latest accepted round' : 'founder before an accepted round'}`,
    );
  }
  const activeRound = activeRounds[0];
  if (activeRound) {
    let expectedActiveStage: FundingStage;
    try {
      expectedActiveStage = nextFundingStage(value.stage);
    } catch {
      throw new Error(
        'Growth is the final supported startup funding stage and cannot have an active round',
      );
    }
    if (activeRound.stage !== expectedActiveStage) {
      throw new Error(
        `Active round stage must match the next legal stage ${expectedActiveStage} after company stage ${value.stage}`,
      );
    }
  }
  const governance = canonicalGovernance(value.governance, rules);
  const expectedGovernance =
    latestAgreement?.offer.governance ?? FOUNDER_ONLY_GOVERNANCE;
  if (!sameCanonicalGovernance(governance, expectedGovernance)) {
    throw new Error(
      latestAgreement
        ? 'Company governance must match its latest accepted offer'
        : 'Company governance must match the founder-only baseline before an accepted agreement',
    );
  }
  const capTable = canonicalizeCapTable(value.capTable);
  if (capTable.securityClasses.length > rules.maximumSecurityClasses) {
    throw new Error(
      `Cap table must contain at most ${rules.maximumSecurityClasses} security classes`,
    );
  }
  if (capTable.holdings.length > rules.maximumHoldings) {
    throw new Error(
      `Cap table must contain at most ${rules.maximumHoldings} holdings`,
    );
  }
  return {
    stage: value.stage,
    capTable,
    governance,
    rounds,
    ...(value.activeRoundId === undefined
      ? {}
      : { activeRoundId: value.activeRoundId }),
    acceptedAgreements,
    nextRoundSequence: value.nextRoundSequence,
  };
}

/** Validate a durable capital snapshot without changing it. */
export function assertValidCompanyCapitalState(
  state: CompanyCapitalState,
  sourceRules: FundingRoundRules,
): void {
  canonicalStateValue(state, validateRules(sourceRules));
}

function nextFundingStage(stage: StartupStage): FundingStage {
  switch (stage) {
    case 'founder':
      return 'series-a';
    case 'series-a':
      return 'series-b';
    case 'series-b':
      return 'growth';
    case 'growth':
      throw new Error('Growth is the final supported startup funding stage');
  }
}

function validateWindow(window: FundingRoundWindow): void {
  requireDay(window.openedDay, 'Funding round opened day');
  requireDay(window.closesDay, 'Funding round close day');
  if (window.closesDay <= window.openedDay) {
    throw new Error('Funding round close day must be after its open day');
  }
}

function validateEvidence(evidence: FundingEvidence): void {
  if (!evidence || typeof evidence !== 'object') {
    throw new Error('Funding evidence is required');
  }
  requireDay(evidence.day, 'Funding evidence day');
  if (!evidence.metrics || typeof evidence.metrics !== 'object') {
    throw new Error('Funding evidence metrics must be a record');
  }
  for (const [metricId, value] of Object.entries(evidence.metrics)) {
    requireIdentifier(metricId, 'Funding evidence metric id');
    if (!Number.isFinite(value)) {
      throw new Error(`${metricId} funding evidence must be finite`);
    }
  }
}

function replaceRound(
  rounds: readonly FundingRound[],
  replacement: FundingRound,
): readonly FundingRound[] {
  return rounds.map((round) =>
    round.id === replacement.id ? replacement : round,
  );
}

function transitionResult(
  state: CompanyCapitalState,
  cashProceeds: number,
  fundedTrancheIds: readonly string[],
  cancelledTrancheIds: readonly string[],
  rules: FundingRoundRules,
): FundingRoundTransitionResult {
  if (!Number.isFinite(cashProceeds) || cashProceeds < 0) {
    throw new Error('Cash proceeds must be finite and non-negative');
  }
  return frozenFinanceClone({
    state: canonicalStateValue(state, rules),
    cashProceeds,
    fundedTrancheIds: [...fundedTrancheIds].sort(compareText),
    cancelledTrancheIds: [...cancelledTrancheIds].sort(compareText),
  });
}

function startFundingRound(
  sourceState: CompanyCapitalState,
  window: FundingRoundWindow,
  rules: FundingRoundRules,
): CompanyCapitalState {
  const state = canonicalStateValue(sourceState, rules);
  validateWindow(window);
  if (state.activeRoundId !== undefined) {
    throw new Error('Company already has an active round');
  }
  if (state.rounds.length >= rules.maximumRounds) {
    throw new Error(
      `Company can contain at most ${rules.maximumRounds} funding rounds`,
    );
  }
  if (state.nextRoundSequence > rules.maximumRoundSequence) {
    throw new Error(
      `Round sequence must be at most ${rules.maximumRoundSequence}`,
    );
  }
  const id = `funding-round-${String(state.nextRoundSequence).padStart(4, '0')}`;
  if (state.rounds.some((round) => round.id === id)) {
    throw new Error(`Funding round id already exists: ${id}`);
  }
  const round: FundingRound = {
    id,
    stage: nextFundingStage(state.stage),
    openedDay: window.openedDay,
    closesDay: window.closesDay,
    offers: [],
    status: 'preparing',
  };
  return frozenFinanceClone(
    canonicalStateValue({
      ...state,
      rounds: [...state.rounds, round],
      activeRoundId: id,
      nextRoundSequence: state.nextRoundSequence + 1,
    }, rules),
  );
}

function publishFundingOffers(
  sourceState: CompanyCapitalState,
  sourceOffers: readonly FundingRoundOffer[],
  sourcePublication: FundingRoundPublication | undefined,
  rules: FundingRoundRules,
): CompanyCapitalState {
  const state = canonicalStateValue(sourceState, rules);
  const activeRound = state.rounds.find(
    ({ id }) => id === state.activeRoundId,
  );
  if (!activeRound || activeRound.status !== 'preparing') {
    throw new Error('Company has no active preparing round');
  }
  if (!Array.isArray(sourceOffers) || sourceOffers.length < 2) {
    throw new Error('Funding round must publish at least two offers');
  }
  if (sourceOffers.length > rules.maximumOffersPerRound) {
    throw new Error(
      `Funding round must publish at most ${rules.maximumOffersPerRound} offers`,
    );
  }
  const offerIds = new Set<string>();
  const offers = sourceOffers
    .map((sourceOffer) => {
      const offer = canonicalOfferForRound(sourceOffer, activeRound, rules);
      if (offerIds.has(offer.id)) {
        throw new Error(`Duplicate offer id: ${offer.id}`);
      }
      offerIds.add(offer.id);
      const pricingCapTable =
        offer.optionPool === undefined
          ? state.capTable
          : applyOptionPoolTopUp(state.capTable, offer.optionPool).capTable;
      const fullyDilutedShares = totalAsConvertedShares(pricingCapTable);
      const expectedPrice = offer.preMoneyValuation / fullyDilutedShares;
      if (
        !Number.isFinite(expectedPrice) ||
        offer.pricePerShare !== expectedPrice
      ) {
        throw new Error(
          'Offer price per share must match the fully diluted cap table',
        );
      }
      return offer;
    })
    .sort((left, right) => compareText(left.id, right.id));
  const publishedRound: FundingRound = {
    ...activeRound,
    offers,
    status: 'open',
    ...(sourcePublication === undefined
      ? {}
      : { publication: sourcePublication }),
  };
  return frozenFinanceClone(
    canonicalStateValue({
      ...state,
      rounds: replaceRound(state.rounds, publishedRound),
    }, rules),
  );
}

function acceptFundingOffer(
  sourceState: CompanyCapitalState,
  offerId: string,
  evidence: FundingEvidence,
  rules: FundingRoundRules,
): FundingRoundTransitionResult {
  const state = canonicalStateValue(sourceState, rules);
  requireIdentifier(offerId, 'Accepted offer id');
  validateEvidence(evidence);
  const activeRound = state.rounds.find(
    ({ id }) => id === state.activeRoundId,
  );
  if (!activeRound || activeRound.status !== 'open') {
    throw new Error('Company has no active open round');
  }
  const offer = activeRound.offers.find(({ id }) => id === offerId);
  if (!offer) {
    throw new Error(`Unknown funding offer: ${offerId}`);
  }
  if (evidence.day < activeRound.openedDay) {
    throw new Error('Offer cannot be accepted before the round opens');
  }
  if (evidence.day < activeRound.publication!.publishedDay) {
    throw new Error('Offer cannot be accepted before its publication day');
  }
  if (evidence.day > offer.expiresDay) {
    throw new Error(`Funding offer has expired: ${offerId}`);
  }
  let proFormaTopUp: OptionPoolTopUpResult | undefined;
  try {
    proFormaTopUp =
      offer.optionPool === undefined
        ? undefined
        : applyOptionPoolTopUp(state.capTable, offer.optionPool);
  } catch {
    throw new Error(
      'Funding offer price is stale for the current fully diluted cap table',
    );
  }
  const currentFullyDilutedShares = totalAsConvertedShares(
    proFormaTopUp?.capTable ?? state.capTable,
  );
  const currentPricePerShare =
    offer.preMoneyValuation / currentFullyDilutedShares;
  if (
    !Number.isFinite(currentPricePerShare) ||
    offer.pricePerShare !== currentPricePerShare
  ) {
    throw new Error(
      'Funding offer price is stale for the current fully diluted cap table',
    );
  }
  const onClose = offer.tranches.find(
    ({ condition }) => condition.kind === 'on-close',
  );
  if (!onClose) {
    throw new Error('Funding offer has no on-close tranche');
  }
  const funding = fundTranche(
    proFormaTopUp?.capTable ?? state.capTable,
    { termSheet: offer, fundedTrancheIds: [] },
    onClose.id,
    evidence,
  );
  if (funding.status !== 'funded') {
    throw new Error(`On-close tranche was rejected: ${funding.reason}`);
  }
  const agreement: AcceptedFundingAgreement = {
    offer,
    fundedTrancheIds: funding.agreement.fundedTrancheIds,
    cancelledTrancheIds: [],
  };
  const acceptedRound: FundingRound = {
    ...activeRound,
    status: 'accepted',
    acceptedOfferId: offer.id,
  };
  return transitionResult(
    {
      ...state,
      stage: activeRound.stage,
      capTable: funding.capTable,
      governance: offer.governance,
      rounds: replaceRound(state.rounds, acceptedRound),
      acceptedAgreements: [...state.acceptedAgreements, agreement],
      activeRoundId: undefined,
    },
    funding.cashProceeds,
    [onClose.id],
    [],
    rules,
  );
}

function evaluateFundingTranches(
  sourceState: CompanyCapitalState,
  roundId: string,
  evidence: FundingEvidence,
  rules: FundingRoundRules,
): FundingRoundTransitionResult {
  const state = canonicalStateValue(sourceState, rules);
  requireCanonicalRoundId(roundId);
  validateEvidence(evidence);
  const agreementIndex = state.acceptedAgreements.findIndex(
    ({ offer }) => offer.roundId === roundId,
  );
  if (agreementIndex < 0) {
    throw new Error(`Unknown accepted funding agreement: ${roundId}`);
  }
  const agreement = state.acceptedAgreements[agreementIndex]!;
  let capTable = state.capTable;
  let cashProceeds = 0;
  const funded = new Set(agreement.fundedTrancheIds);
  const cancelled = new Set(agreement.cancelledTrancheIds);
  const newlyFunded: string[] = [];
  const newlyCancelled: string[] = [];

  for (const tranche of agreement.offer.tranches) {
    if (
      tranche.condition.kind !== 'milestone' ||
      funded.has(tranche.id) ||
      cancelled.has(tranche.id)
    ) {
      continue;
    }
    if (evidence.day > tranche.condition.milestone.deadlineDay) {
      cancelled.add(tranche.id);
      newlyCancelled.push(tranche.id);
      continue;
    }
    const result = fundTranche(
      capTable,
      {
        termSheet: agreement.offer,
        fundedTrancheIds: [...funded],
      },
      tranche.id,
      evidence,
    );
    if (result.status === 'rejected') {
      if (result.reason === 'milestone-not-met') continue;
      throw new Error(`Milestone tranche was rejected: ${result.reason}`);
    }
    const nextCashProceeds = cashProceeds + result.cashProceeds;
    if (!Number.isFinite(nextCashProceeds)) {
      throw new Error('Cash proceeds must remain finite');
    }
    cashProceeds = nextCashProceeds;
    capTable = result.capTable;
    funded.add(tranche.id);
    newlyFunded.push(tranche.id);
  }

  const updatedAgreement: AcceptedFundingAgreement = {
    offer: agreement.offer,
    fundedTrancheIds: [...funded].sort(compareText),
    cancelledTrancheIds: [...cancelled].sort(compareText),
  };
  const acceptedAgreements = [...state.acceptedAgreements];
  acceptedAgreements[agreementIndex] = updatedAgreement;
  return transitionResult(
    { ...state, capTable, acceptedAgreements },
    cashProceeds,
    newlyFunded,
    newlyCancelled,
    rules,
  );
}

function expireFundingRound(
  sourceState: CompanyCapitalState,
  day: number,
  rules: FundingRoundRules,
): CompanyCapitalState {
  const state = canonicalStateValue(sourceState, rules);
  requireDay(day, 'Funding round evaluation day');
  const activeRound = state.rounds.find(
    ({ id }) => id === state.activeRoundId,
  );
  if (!activeRound || day <= activeRound.closesDay) {
    return frozenFinanceClone(state);
  }
  const failedRound: FundingRound = {
    ...activeRound,
    status: 'failed',
  };
  return frozenFinanceClone(
    canonicalStateValue({
      ...state,
      rounds: replaceRound(state.rounds, failedRound),
      activeRoundId: undefined,
    }, rules),
  );
}

export function createFundingRoundSystem(
  sourceRules: FundingRoundRules,
): FundingRoundSystem {
  const rules = validateRules(sourceRules);
  return Object.freeze({
    rules,
    startFundingRound(
      state: CompanyCapitalState,
      window: FundingRoundWindow,
    ): CompanyCapitalState {
      return startFundingRound(state, window, rules);
    },
    publishFundingOffers(
      state: CompanyCapitalState,
      offers: readonly FundingRoundOffer[],
      publication?: FundingRoundPublication,
    ): CompanyCapitalState {
      return publishFundingOffers(state, offers, publication, rules);
    },
    acceptFundingOffer(
      state: CompanyCapitalState,
      offerId: string,
      evidence: FundingEvidence,
    ): FundingRoundTransitionResult {
      return acceptFundingOffer(state, offerId, evidence, rules);
    },
    evaluateFundingTranches(
      state: CompanyCapitalState,
      roundId: string,
      evidence: FundingEvidence,
    ): FundingRoundTransitionResult {
      return evaluateFundingTranches(state, roundId, evidence, rules);
    },
    expireFundingRound(
      state: CompanyCapitalState,
      day: number,
    ): CompanyCapitalState {
      return expireFundingRound(state, day, rules);
    },
  });
}

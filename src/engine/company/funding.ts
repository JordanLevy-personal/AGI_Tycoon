import {
  applyOptionPoolTopUp,
  canonicalizeOptionPoolTopUpTerms,
  issuePricedShares,
  totalAsConvertedShares,
} from './capTable.js';
import type {
  AcceptedTermSheet,
  CapTable,
  FundingEvidence,
  FundingTranche,
  LiquidationPreference,
  TermSheet,
  TrancheFundingResult,
} from './contracts.js';
import { frozenFinanceClone } from './contracts.js';

export type { TrancheFundingResult } from './contracts.js';

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function requireIdentifier(value: string, label: string): void {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${label} must be a non-empty identifier`);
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

function requireFiniteNonnegative(value: number, label: string): void {
  if (!Number.isFinite(value)) {
    throw new Error(`${label} must be finite`);
  }
  if (value < 0) {
    throw new Error(`${label} must be non-negative`);
  }
}

function validatePreference(value: LiquidationPreference): void {
  if (!value || value.multiple !== 1) {
    throw new Error('Liquidation preference must be a finite 1x term');
  }
  if (value.participation !== 'non-participating') {
    throw new Error('Liquidation preference must be non-participating');
  }
}

function canonicalTranches(
  tranches: readonly FundingTranche[],
): readonly FundingTranche[] {
  if (!Array.isArray(tranches) || tranches.length === 0) {
    throw new Error('Term sheet must contain at least one tranche');
  }
  const ids = new Set<string>();
  const result = tranches.map((tranche): FundingTranche => {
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
    const milestone = tranche.condition.milestone;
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
    requireFiniteNonnegative(
      milestone.deadlineDay,
      `${tranche.id} milestone deadline`,
    );
    if (!Number.isInteger(milestone.deadlineDay)) {
      throw new Error(`${tranche.id} milestone deadline must be an integer`);
    }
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
  return result.sort((left, right) => compareText(left.id, right.id));
}

function canonicalTermSheetValue(sheet: TermSheet): TermSheet {
  requireIdentifier(sheet.id, 'Term sheet id');
  requireIdentifier(sheet.investorId, 'Investor id');
  requireIdentifier(sheet.preferredClassId, 'Preferred class id');
  requireFinitePositive(sheet.preMoneyValuation, 'Pre-money valuation');
  requireFinitePositive(sheet.pricePerShare, 'Price per share');
  if (
    sheet.antiDilution !== 'none' &&
    sheet.antiDilution !== 'broad-based-weighted-average'
  ) {
    throw new Error(`Unsupported anti-dilution term: ${sheet.antiDilution}`);
  }
  validatePreference(sheet.liquidationPreference);
  return {
    id: sheet.id,
    investorId: sheet.investorId,
    preMoneyValuation: sheet.preMoneyValuation,
    pricePerShare: sheet.pricePerShare,
    preferredClassId: sheet.preferredClassId,
    antiDilution: sheet.antiDilution,
    liquidationPreference: {
      multiple: 1,
      participation: 'non-participating',
    },
    ...(sheet.optionPool === undefined
      ? {}
      : { optionPool: canonicalizeOptionPoolTopUpTerms(sheet.optionPool) }),
    tranches: canonicalTranches(sheet.tranches),
  };
}

export function priceTermSheet(
  table: CapTable,
  draft: Omit<TermSheet, 'pricePerShare'>,
): TermSheet {
  requireFinitePositive(draft.preMoneyValuation, 'Pre-money valuation');
  const pricedTable =
    draft.optionPool === undefined
      ? table
      : applyOptionPoolTopUp(table, draft.optionPool).capTable;
  const pricePerShare =
    draft.preMoneyValuation / totalAsConvertedShares(pricedTable);
  requireFinitePositive(pricePerShare, 'Price per share');
  return frozenFinanceClone(
    canonicalTermSheetValue({ ...draft, pricePerShare }),
  );
}

function canonicalAgreementValue(
  agreement: AcceptedTermSheet,
): AcceptedTermSheet {
  const termSheet = canonicalTermSheetValue(agreement.termSheet);
  if (!Array.isArray(agreement.fundedTrancheIds)) {
    throw new Error('Funded tranche ids must be an array');
  }
  const validIds = new Set(termSheet.tranches.map(({ id }) => id));
  const fundedTrancheIds = [...new Set(agreement.fundedTrancheIds)].sort(
    compareText,
  );
  for (const trancheId of fundedTrancheIds) {
    requireIdentifier(trancheId, 'Funded tranche id');
    if (!validIds.has(trancheId)) {
      throw new Error(`Funded tranche id is unknown: ${trancheId}`);
    }
  }
  return { termSheet, fundedTrancheIds };
}

function validateEvidence(evidence: FundingEvidence): void {
  requireFiniteNonnegative(evidence.day, 'Funding evidence day');
  if (!Number.isInteger(evidence.day)) {
    throw new Error('Funding evidence day must be an integer');
  }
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

function rejected(reason: Extract<TrancheFundingResult, {
  status: 'rejected';
}>['reason']): TrancheFundingResult {
  return frozenFinanceClone({ status: 'rejected', reason });
}

export function fundTranche(
  table: CapTable,
  agreement: AcceptedTermSheet,
  trancheId: string,
  evidence: FundingEvidence,
): TrancheFundingResult {
  // Validate the whole input boundary even if the requested tranche is absent.
  totalAsConvertedShares(table);
  requireIdentifier(trancheId, 'Requested tranche id');
  validateEvidence(evidence);
  const canonicalAgreement = canonicalAgreementValue(agreement);
  const tranche = canonicalAgreement.termSheet.tranches.find(
    (candidate) => candidate.id === trancheId,
  );
  if (!tranche) return rejected('unknown-tranche');
  if (canonicalAgreement.fundedTrancheIds.includes(trancheId)) {
    return rejected('already-funded');
  }

  if (tranche.condition.kind === 'milestone') {
    const { milestone } = tranche.condition;
    if (evidence.day > milestone.deadlineDay) {
      return rejected('milestone-expired');
    }
    const actual = evidence.metrics[milestone.metricId];
    if (actual === undefined) return rejected('milestone-not-met');
    const satisfied =
      milestone.comparator === 'at-least'
        ? actual >= milestone.threshold
        : actual <= milestone.threshold;
    if (!satisfied) return rejected('milestone-not-met');
  }

  const sheet = canonicalAgreement.termSheet;
  const issuance = issuePricedShares(table, {
    holderId: sheet.investorId,
    preferredClassId: sheet.preferredClassId,
    pricePerShare: sheet.pricePerShare,
    investment: tranche.investment,
    antiDilution: sheet.antiDilution,
    liquidationPreference: sheet.liquidationPreference,
  });
  return frozenFinanceClone({
    status: 'funded',
    capTable: issuance.capTable,
    agreement: {
      termSheet: sheet,
      fundedTrancheIds: [
        ...canonicalAgreement.fundedTrancheIds,
        trancheId,
      ].sort(compareText),
    },
    cashProceeds: tranche.investment,
    issuedShares: issuance.issuedShares,
  });
}

import type {
  AntiDilution,
  CapTable,
  Holding,
  LiquidationPreference,
  OwnershipBreakdown,
  PreferredSecurityClass,
  PricedShareIssuance,
  PricedShareIssuanceResult,
  SecurityClass,
} from './contracts';
import { frozenFinanceClone } from './contracts';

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

function validateAntiDilution(value: AntiDilution): void {
  if (value !== 'none' && value !== 'broad-based-weighted-average') {
    throw new Error(`Unsupported anti-dilution term: ${String(value)}`);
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

function cloneSecurityClass(securityClass: SecurityClass): SecurityClass {
  requireIdentifier(securityClass.id, 'Security class id');
  if (securityClass.kind === 'common') {
    return { id: securityClass.id, kind: 'common' };
  }
  if (securityClass.kind !== 'preferred') {
    throw new Error('Security class kind must be common or preferred');
  }
  requireFinitePositive(
    securityClass.originalIssuePrice,
    `${securityClass.id} original issue price`,
  );
  requireFinitePositive(
    securityClass.conversionPrice,
    `${securityClass.id} conversion price`,
  );
  validateAntiDilution(securityClass.antiDilution);
  validatePreference(securityClass.liquidationPreference);
  return {
    id: securityClass.id,
    kind: 'preferred',
    originalIssuePrice: securityClass.originalIssuePrice,
    conversionPrice: securityClass.conversionPrice,
    antiDilution: securityClass.antiDilution,
    liquidationPreference: {
      multiple: 1,
      participation: 'non-participating',
    },
  };
}

function canonicalTableValue(table: CapTable): CapTable {
  if (!table || !Array.isArray(table.securityClasses)) {
    throw new Error('Cap table security classes must be an array');
  }
  if (!Array.isArray(table.holdings)) {
    throw new Error('Cap table holdings must be an array');
  }

  const securityClasses = table.securityClasses
    .map(cloneSecurityClass)
    .sort((left, right) => compareText(left.id, right.id));
  const classIds = new Set<string>();
  for (const securityClass of securityClasses) {
    if (classIds.has(securityClass.id)) {
      throw new Error(`Duplicate security class id: ${securityClass.id}`);
    }
    classIds.add(securityClass.id);
  }

  const sortedHoldings = table.holdings
    .map((holding): Holding => {
      requireIdentifier(holding.holderId, 'Holder id');
      requireIdentifier(holding.securityClassId, 'Holding security class id');
      requireFinitePositive(
        holding.shares,
        `${holding.holderId} share count`,
      );
      if (!classIds.has(holding.securityClassId)) {
        throw new Error(
          `Holding references unknown class ${holding.securityClassId}`,
        );
      }
      return {
        holderId: holding.holderId,
        securityClassId: holding.securityClassId,
        shares: holding.shares,
      };
    })
    .sort(
      (left, right) =>
        compareText(left.holderId, right.holderId) ||
        compareText(left.securityClassId, right.securityClassId),
    );

  const holdings: Holding[] = [];
  for (const holding of sortedHoldings) {
    const previous = holdings.at(-1);
    if (
      previous &&
      previous.holderId === holding.holderId &&
      previous.securityClassId === holding.securityClassId
    ) {
      const shares = previous.shares + holding.shares;
      requireFinitePositive(shares, `${holding.holderId} merged share count`);
      holdings[holdings.length - 1] = { ...previous, shares };
    } else {
      holdings.push(holding);
    }
  }
  if (holdings.length === 0) {
    throw new Error('Cap table must contain at least one holding');
  }
  return { securityClasses, holdings };
}

/** Validate, merge duplicate positions, sort by stable ids, and detach input. */
export function canonicalizeCapTable(table: CapTable): CapTable {
  return frozenFinanceClone(canonicalTableValue(table));
}

function classMap(table: CapTable): ReadonlyMap<string, SecurityClass> {
  return new Map(
    table.securityClasses.map((securityClass) => [
      securityClass.id,
      securityClass,
    ]),
  );
}

function holdingAsConvertedShares(
  holding: Holding,
  classes: ReadonlyMap<string, SecurityClass>,
): number {
  const securityClass = classes.get(holding.securityClassId);
  if (!securityClass) {
    throw new Error(`Unknown security class ${holding.securityClassId}`);
  }
  const shares =
    securityClass.kind === 'common'
      ? holding.shares
      : holding.shares *
        (securityClass.originalIssuePrice / securityClass.conversionPrice);
  requireFinitePositive(shares, `${holding.holderId} as-converted shares`);
  return shares;
}

function totalForCanonicalTable(table: CapTable): number {
  const classes = classMap(table);
  const total = table.holdings.reduce(
    (sum, holding) => sum + holdingAsConvertedShares(holding, classes),
    0,
  );
  requireFinitePositive(total, 'Total as-converted shares');
  return total;
}

export function totalAsConvertedShares(table: CapTable): number {
  return totalForCanonicalTable(canonicalTableValue(table));
}

export function ownershipBreakdown(table: CapTable): OwnershipBreakdown {
  const canonical = canonicalTableValue(table);
  const classes = classMap(canonical);
  const byHolder = new Map<string, number>();
  for (const holding of canonical.holdings) {
    byHolder.set(
      holding.holderId,
      (byHolder.get(holding.holderId) ?? 0) +
        holdingAsConvertedShares(holding, classes),
    );
  }
  const sharePositions = [...byHolder.entries()]
    .sort(([left], [right]) => compareText(left, right))
    .map(([holderId, asConvertedShares]) => ({
      holderId,
      asConvertedShares,
    }));
  const totalAsConvertedShares = sharePositions.reduce(
    (sum, position) => sum + position.asConvertedShares,
    0,
  );
  requireFinitePositive(totalAsConvertedShares, 'Total as-converted shares');

  return frozenFinanceClone({
    totalAsConvertedShares,
    positions: sharePositions.map((position) => ({
      ...position,
      ownershipFraction:
        position.asConvertedShares / totalAsConvertedShares,
    })),
  });
}

function samePreference(
  left: LiquidationPreference,
  right: LiquidationPreference,
): boolean {
  return (
    left.multiple === right.multiple &&
    left.participation === right.participation
  );
}

function adjustedPreferredClass(
  securityClass: PreferredSecurityClass,
  issuance: PricedShareIssuance,
  fullyDilutedBefore: number,
  issuedShares: number,
): PreferredSecurityClass {
  if (
    securityClass.antiDilution !== 'broad-based-weighted-average' ||
    issuance.pricePerShare >= securityClass.conversionPrice
  ) {
    return securityClass;
  }
  const oldConversionPrice = securityClass.conversionPrice;
  const oldPriceEquivalentShares =
    issuance.investment / oldConversionPrice;
  const conversionPrice =
    oldConversionPrice *
    ((fullyDilutedBefore + oldPriceEquivalentShares) /
      (fullyDilutedBefore + issuedShares));
  requireFinitePositive(
    conversionPrice,
    `${securityClass.id} adjusted conversion price`,
  );
  return { ...securityClass, conversionPrice };
}

export function issuePricedShares(
  table: CapTable,
  issuance: PricedShareIssuance,
): PricedShareIssuanceResult {
  const canonical = canonicalTableValue(table);
  requireIdentifier(issuance.holderId, 'Investor holder id');
  requireIdentifier(issuance.preferredClassId, 'Preferred class id');
  requireFinitePositive(issuance.pricePerShare, 'Price per share');
  requireFinitePositive(issuance.investment, 'Investment');
  validateAntiDilution(issuance.antiDilution);
  validatePreference(issuance.liquidationPreference);

  const issuedShares = issuance.investment / issuance.pricePerShare;
  requireFinitePositive(issuedShares, 'Issued shares');
  const existingClass = canonical.securityClasses.find(
    (securityClass) => securityClass.id === issuance.preferredClassId,
  );
  if (existingClass) {
    if (existingClass.kind !== 'preferred') {
      throw new Error(
        `${issuance.preferredClassId} is not a preferred security class`,
      );
    }
    if (
      existingClass.originalIssuePrice !== issuance.pricePerShare ||
      existingClass.antiDilution !== issuance.antiDilution ||
      !samePreference(
        existingClass.liquidationPreference,
        issuance.liquidationPreference,
      )
    ) {
      throw new Error(
        `${issuance.preferredClassId} terms do not match the existing class`,
      );
    }
  }

  const fullyDilutedBefore = totalForCanonicalTable(canonical);
  const securityClasses = canonical.securityClasses.map((securityClass) =>
    securityClass.kind === 'preferred'
      ? adjustedPreferredClass(
          securityClass,
          issuance,
          fullyDilutedBefore,
          issuedShares,
        )
      : securityClass,
  );
  if (!existingClass) {
    securityClasses.push({
      id: issuance.preferredClassId,
      kind: 'preferred',
      originalIssuePrice: issuance.pricePerShare,
      conversionPrice: issuance.pricePerShare,
      antiDilution: issuance.antiDilution,
      liquidationPreference: {
        multiple: 1,
        participation: 'non-participating',
      },
    });
  }

  const capTable = canonicalTableValue({
    securityClasses,
    holdings: [
      ...canonical.holdings,
      {
        holderId: issuance.holderId,
        securityClassId: issuance.preferredClassId,
        shares: issuedShares,
      },
    ],
  });
  return frozenFinanceClone({ capTable, issuedShares });
}

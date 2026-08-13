import { canonicalizeCapTable } from './capTable';
import type {
  CapTable,
  ExitPayout,
  ExitWaterfall,
  Holding,
  PreferredSecurityClass,
  SecurityClass,
} from './contracts';
import { frozenFinanceClone } from './contracts';

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function requireFiniteNonnegative(value: number, label: string): void {
  if (!Number.isFinite(value)) {
    throw new Error(`${label} must be finite`);
  }
  if (value < 0) {
    throw new Error(`${label} must be non-negative`);
  }
}

interface WeightedHolding {
  readonly holding: Holding;
  readonly weight: number;
}

function holdingKey(holding: Holding): string {
  return `${holding.holderId}\u0000${holding.securityClassId}`;
}

/** Assign the final recipient the arithmetic remainder so each pool reconciles
 * exactly instead of accumulating a display-rounding residual. */
function allocateExact(
  amount: number,
  recipients: readonly WeightedHolding[],
): ReadonlyMap<string, number> {
  const allocations = new Map<string, number>();
  if (recipients.length === 0) {
    if (amount !== 0) {
      throw new Error('Exit pool has no eligible recipients');
    }
    return allocations;
  }
  const totalWeight = recipients.reduce(
    (sum, recipient) => sum + recipient.weight,
    0,
  );
  if (!Number.isFinite(totalWeight) || totalWeight <= 0) {
    throw new Error('Exit allocation weight must be finite and positive');
  }
  let allocated = 0;
  recipients.forEach((recipient, index) => {
    const value =
      index === recipients.length - 1
        ? amount - allocated
        : amount * (recipient.weight / totalWeight);
    requireFiniteNonnegative(value, 'Exit payout');
    allocations.set(holdingKey(recipient.holding), value);
    allocated += value;
  });
  return allocations;
}

function mergeAllocations(
  target: Map<string, number>,
  source: ReadonlyMap<string, number>,
): void {
  for (const [key, amount] of source) {
    target.set(key, (target.get(key) ?? 0) + amount);
  }
}

function asConvertedWeight(
  holding: Holding,
  securityClass: SecurityClass,
): number {
  return securityClass.kind === 'common'
    ? holding.shares
    : holding.shares *
        (securityClass.originalIssuePrice / securityClass.conversionPrice);
}

function preferredClaim(
  holding: Holding,
  securityClass: PreferredSecurityClass,
): number {
  return (
    holding.shares *
    securityClass.originalIssuePrice *
    securityClass.liquidationPreference.multiple
  );
}

export function calculateExitWaterfall(
  table: CapTable,
  proceeds: number,
): ExitWaterfall {
  requireFiniteNonnegative(proceeds, 'Exit proceeds');
  const canonical = canonicalizeCapTable(table);
  const classes = new Map(
    canonical.securityClasses.map((securityClass) => [
      securityClass.id,
      securityClass,
    ]),
  );
  const preferredClasses = canonical.securityClasses.filter(
    (securityClass): securityClass is PreferredSecurityClass =>
      securityClass.kind === 'preferred',
  );
  if (preferredClasses.length > 1) {
    throw new Error('The v0.7 waterfall supports one preferred class');
  }

  const payouts = new Map<string, number>(
    canonical.holdings.map((holding) => [holdingKey(holding), 0]),
  );
  if (preferredClasses.length === 0) {
    mergeAllocations(
      payouts,
      allocateExact(
        proceeds,
        canonical.holdings.map((holding) => ({
          holding,
          weight: holding.shares,
        })),
      ),
    );
  }

  const preferredClass = preferredClasses[0];
  let election: 'preference' | 'convert' | undefined;
  if (preferredClass) {
    const preferredHoldings = canonical.holdings.filter(
      (holding) => holding.securityClassId === preferredClass.id,
    );
    const commonHoldings = canonical.holdings.filter((holding) => {
      const securityClass = classes.get(holding.securityClassId);
      return securityClass?.kind === 'common';
    });
    const allAsConverted = canonical.holdings.map((holding) => {
      const securityClass = classes.get(holding.securityClassId);
      if (!securityClass) {
        throw new Error(`Unknown security class ${holding.securityClassId}`);
      }
      return {
        holding,
        weight: asConvertedWeight(holding, securityClass),
      };
    });
    const preferredAsConvertedShares = preferredHoldings.reduce(
      (sum, holding) =>
        sum + asConvertedWeight(holding, preferredClass),
      0,
    );
    const allAsConvertedShares = allAsConverted.reduce(
      (sum, position) => sum + position.weight,
      0,
    );
    const totalPreference = preferredHoldings.reduce(
      (sum, holding) => sum + preferredClaim(holding, preferredClass),
      0,
    );
    const preferencePayout = Math.min(proceeds, totalPreference);
    const conversionPayout =
      proceeds * (preferredAsConvertedShares / allAsConvertedShares);
    election =
      conversionPayout > preferencePayout ? 'convert' : 'preference';

    if (election === 'convert') {
      mergeAllocations(payouts, allocateExact(proceeds, allAsConverted));
    } else {
      mergeAllocations(
        payouts,
        allocateExact(
          preferencePayout,
          preferredHoldings.map((holding) => ({
            holding,
            weight: preferredClaim(holding, preferredClass),
          })),
        ),
      );
      mergeAllocations(
        payouts,
        allocateExact(
          proceeds - preferencePayout,
          commonHoldings.map((holding) => ({
            holding,
            weight: holding.shares,
          })),
        ),
      );
    }
  }

  const payoutRows: ExitPayout[] = canonical.holdings
    .map((holding) => ({
      holderId: holding.holderId,
      securityClassId: holding.securityClassId,
      amount: payouts.get(holdingKey(holding)) ?? 0,
    }))
    .sort(
      (left, right) =>
        compareText(left.holderId, right.holderId) ||
        compareText(left.securityClassId, right.securityClassId),
    );
  return frozenFinanceClone({
    proceeds,
    elections:
      preferredClass && election
        ? [{ securityClassId: preferredClass.id, election }]
        : [],
    payouts: payoutRows,
    totalPayout: proceeds,
  });
}

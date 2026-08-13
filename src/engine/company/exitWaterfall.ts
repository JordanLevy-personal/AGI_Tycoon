import { canonicalizeCapTable } from './capTable.js';
import type {
  CapTable,
  ExitPayout,
  ExitWaterfall,
  Holding,
  PreferredSecurityClass,
  SecurityClass,
} from './contracts.js';
import { frozenFinanceClone } from './contracts.js';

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

interface PreferredClassPosition {
  readonly securityClass: PreferredSecurityClass;
  readonly preferenceClaim: number;
  readonly asConvertedWeight: number;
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
  const payouts = new Map<string, number>(
    canonical.holdings.map((holding) => [holdingKey(holding), 0]),
  );
  const preferredPositions: readonly PreferredClassPosition[] =
    preferredClasses.map((securityClass) => {
      const holdings = canonical.holdings.filter(
        (holding) => holding.securityClassId === securityClass.id,
      );
      return {
        securityClass,
        preferenceClaim: holdings.reduce(
          (sum, holding) => sum + preferredClaim(holding, securityClass),
          0,
        ),
        asConvertedWeight: holdings.reduce(
          (sum, holding) => sum + asConvertedWeight(holding, securityClass),
          0,
        ),
      };
    });
  const totalPreference = preferredPositions.reduce(
    (sum, position) => sum + position.preferenceClaim,
    0,
  );
  const convertedClassIds = new Set<string>();

  if (totalPreference <= proceeds) {
    let remainingPreference = totalPreference;
    let residualWeight = canonical.holdings.reduce((sum, holding) => {
      const securityClass = classes.get(holding.securityClassId);
      if (!securityClass) {
        throw new Error(`Unknown security class ${holding.securityClassId}`);
      }
      return securityClass.kind === 'common'
        ? sum + asConvertedWeight(holding, securityClass)
        : sum;
    }, 0);
    const conversionCandidates = preferredPositions
      .filter((position) => position.asConvertedWeight > 0)
      .toSorted(
        (left, right) =>
          left.preferenceClaim / left.asConvertedWeight -
            right.preferenceClaim / right.asConvertedWeight ||
          compareText(left.securityClass.id, right.securityClass.id),
      );

    // Convert the lowest break-even class first. Each successful conversion
    // keeps the residual price above every earlier threshold, so elections
    // can only move from preference to conversion and finish at one stable set.
    for (const candidate of conversionCandidates) {
      const nextPreference =
        remainingPreference - candidate.preferenceClaim;
      const nextResidualWeight =
        residualWeight + candidate.asConvertedWeight;
      const conversionPayout =
        (proceeds - nextPreference) *
        (candidate.asConvertedWeight / nextResidualWeight);
      if (conversionPayout <= candidate.preferenceClaim) {
        break;
      }
      convertedClassIds.add(candidate.securityClass.id);
      remainingPreference = nextPreference;
      residualWeight = nextResidualWeight;
    }
  }

  const preferenceRecipients: WeightedHolding[] = [];
  const residualRecipients: WeightedHolding[] = [];
  for (const holding of canonical.holdings) {
    const securityClass = classes.get(holding.securityClassId);
    if (!securityClass) {
      throw new Error(`Unknown security class ${holding.securityClassId}`);
    }
    if (
      securityClass.kind === 'preferred' &&
      !convertedClassIds.has(securityClass.id)
    ) {
      preferenceRecipients.push({
        holding,
        weight: preferredClaim(holding, securityClass),
      });
    } else {
      residualRecipients.push({
        holding,
        weight: asConvertedWeight(holding, securityClass),
      });
    }
  }
  const remainingPreference = preferenceRecipients.reduce(
    (sum, recipient) => sum + recipient.weight,
    0,
  );
  const preferencePool = Math.min(proceeds, remainingPreference);
  mergeAllocations(
    payouts,
    allocateExact(preferencePool, preferenceRecipients),
  );
  mergeAllocations(
    payouts,
    allocateExact(proceeds - preferencePool, residualRecipients),
  );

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
    elections: preferredClasses.map((securityClass) => ({
      securityClassId: securityClass.id,
      election: convertedClassIds.has(securityClass.id)
        ? ('convert' as const)
        : ('preference' as const),
    })),
    payouts: payoutRows,
    totalPayout: proceeds,
  });
}

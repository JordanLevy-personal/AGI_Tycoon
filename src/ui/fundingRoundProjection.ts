import {
  applyOptionPoolTopUp,
  ownershipBreakdown,
  totalAsConvertedShares,
} from '../engine/company/capTable.js';
import type {
  AcceptedTermSheet,
  CompanyCapitalState,
  OptionPoolTopUpResult,
} from '../engine/company/contracts.js';
import { calculateExitWaterfall } from '../engine/company/exitWaterfall.js';
import { fundTranche } from '../engine/company/funding.js';
import { createRunwayModel } from '../engine/company/RunwayModel.js';
import {
  buildFundingRoundView,
  type FundingRoundView,
} from './fundingRoundView.js';

export interface BuildFundingRoundProjectionInput {
  readonly day: number;
  readonly capital: Readonly<CompanyCapitalState>;
  readonly roundId: string;
  readonly offerId: string;
  readonly exitProceeds?: number;
}

export type FundingRoundProjection =
  | { readonly kind: 'ready'; readonly view: FundingRoundView }
  | { readonly kind: 'unavailable'; readonly reason: string };

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}

/**
 * Compose one display projection from the pure finance laws. This adapter does
 * not price shares, fund the durable round, or invent valuation facts.
 */
export function buildFundingRoundProjection(
  input: BuildFundingRoundProjectionInput,
): FundingRoundProjection {
  const round = input.capital.rounds.find(({ id }) => id === input.roundId);
  const offer = round?.offers.find(({ id }) => id === input.offerId);
  if (!round || !offer) {
    return deepFreeze({
      kind: 'unavailable',
      reason: 'The selected funding offer is no longer available.',
    });
  }
  if (input.capital.activeRoundId !== round.id || round.status !== 'open') {
    return deepFreeze({
      kind: 'unavailable',
      reason: 'This funding round is no longer open.',
    });
  }
  if (input.day > offer.expiresDay) {
    return deepFreeze({
      kind: 'unavailable',
      reason: 'This funding offer has expired.',
    });
  }
  if (!round.publication) {
    return deepFreeze({
      kind: 'unavailable',
      reason: 'This saved offer has no durable valuation context.',
    });
  }
  let optionPoolTopUp: OptionPoolTopUpResult | undefined;
  try {
    optionPoolTopUp =
      offer.optionPool === undefined
        ? undefined
        : applyOptionPoolTopUp(input.capital.capTable, offer.optionPool);
  } catch {
    return deepFreeze({
      kind: 'unavailable',
      reason: 'This funding offer is stale for the current cap table.',
    });
  }
  const proFormaCapTable = optionPoolTopUp?.capTable ?? input.capital.capTable;
  const currentPricePerShare =
    offer.preMoneyValuation / totalAsConvertedShares(proFormaCapTable);
  if (
    !Number.isFinite(currentPricePerShare) ||
    currentPricePerShare !== offer.pricePerShare
  ) {
    return deepFreeze({
      kind: 'unavailable',
      reason: 'This funding offer is stale for the current cap table.',
    });
  }
  if (
    offer.tranches.some(
      (tranche) =>
        tranche.condition.kind === 'milestone' &&
        input.day > tranche.condition.milestone.deadlineDay,
    )
  ) {
    return deepFreeze({
      kind: 'unavailable',
      reason: 'This funding offer has a missed milestone deadline.',
    });
  }
  const exitProceeds =
    input.exitProceeds ?? round.publication.valuation.high * 2;
  if (!Number.isFinite(exitProceeds) || exitProceeds < 0) {
    throw new Error('Funding projection exit proceeds must be non-negative.');
  }

  let capTable = structuredClone(proFormaCapTable);
  let agreement: AcceptedTermSheet = {
    termSheet: offer,
    fundedTrancheIds: [],
  };
  let immediateCash = 0;
  let fullCash = 0;
  let immediateCapTable = capTable;
  for (const tranche of offer.tranches) {
    const metrics =
      tranche.condition.kind === 'milestone'
        ? {
            [tranche.condition.milestone.metricId]:
              tranche.condition.milestone.threshold,
          }
        : {};
    const result = fundTranche(capTable, agreement, tranche.id, {
      day: input.day,
      metrics,
    });
    if (result.status !== 'funded') {
      throw new Error(
        `Funding projection could not fund ${tranche.id}: ${result.reason}.`,
      );
    }
    capTable = result.capTable;
    agreement = result.agreement;
    fullCash += result.cashProceeds;
    if (tranche.condition.kind === 'on-close') {
      immediateCash += result.cashProceeds;
      immediateCapTable = result.capTable;
    }
  }

  const snapshot = round.publication.snapshot;
  const runway = createRunwayModel();
  const view = buildFundingRoundView({
    day: input.day,
    snapshot,
    valuation: round.publication.valuation,
    capital: structuredClone(input.capital),
    round,
    offer,
    currentRunwayDays: runway.runwayDays(snapshot),
    immediateFunding: {
      cashProceeds: immediateCash,
      capTable: immediateCapTable,
      ownership: ownershipBreakdown(immediateCapTable),
      runwayDays: runway.runwayDays({
        cash: snapshot.cash + immediateCash,
        recurringBurn: snapshot.recurringBurn,
      }),
    },
    fullyFundedFunding: {
      cashProceeds: fullCash,
      capTable,
      ownership: ownershipBreakdown(capTable),
      runwayDays: runway.runwayDays({
        cash: snapshot.cash + fullCash,
        recurringBurn: snapshot.recurringBurn,
      }),
    },
    exitWaterfall: calculateExitWaterfall(capTable, exitProceeds),
    ...(optionPoolTopUp === undefined ? {} : { optionPoolTopUp }),
  });
  return deepFreeze({ kind: 'ready', view });
}

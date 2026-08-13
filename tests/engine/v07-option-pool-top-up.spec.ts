import { describe, expect, it } from 'vitest';
import {
  applyOptionPoolTopUp,
  ownershipBreakdown,
} from '../../src/engine/company/capTable';
import { createFundingPolicy } from '../../src/engine/company/FundingPolicy';
import {
  assertValidCompanyCapitalState,
  createFundingRoundSystem,
} from '../../src/engine/company/FundingRoundSystem';
import type {
  CapTable,
  CompanyCapitalState,
  FinanceSnapshot,
  FundingRoundPublication,
  ValuationExplanation,
} from '../../src/engine/company/contracts';
import {
  LEGACY_V06_RULESET,
  resolveRuleset,
  V07_RULESET_ID,
} from '../../src/engine/core/rules';
import { createRng } from '../../src/engine/rng';

const RULESET = resolveRuleset(V07_RULESET_ID, 'challenger');
const LIFECYCLE_RULES = RULESET.finance.startupRounds.lifecycle;
const POLICY_RULES = RULESET.finance.startupRounds.policy;
const OPTION_POOL_TARGET =
  POLICY_RULES.optionPoolTargetPreMoneyOwnershipFraction;
const MAXIMUM_OPTION_POOL_TARGET =
  LIFECYCLE_RULES.maximumOptionPoolTargetPreMoneyOwnershipFraction;
if (
  OPTION_POOL_TARGET === undefined ||
  MAXIMUM_OPTION_POOL_TARGET === undefined
) {
  throw new Error('v0.7 option-pool rules are not injected.');
}

function founderTable(): CapTable {
  return {
    securityClasses: [{ id: 'common', kind: 'common' }],
    holdings: [
      {
        holderId: 'founder',
        securityClassId: 'common',
        shares: 10_000_000,
      },
    ],
  };
}

function capital(): CompanyCapitalState {
  return {
    stage: 'founder',
    capTable: founderTable(),
    governance: {
      founderSeats: 1,
      investorSeats: 0,
      independentSeats: 0,
      protectedDecisions: [],
    },
    rounds: [],
    acceptedAgreements: [],
    nextRoundSequence: 1,
  };
}

function snapshot(): FinanceSnapshot {
  return {
    stage: 'founder',
    revenueRunRate: 2_000_000,
    grossMargin: 0.6,
    growth: 0.5,
    wau: 80_000,
    mau: 200_000,
    retention: 0.55,
    researchAssetValue: 5_000_000,
    frontierPosition: 0.75,
    risk: 0.2,
    cash: 3_000_000,
    recurringBurn: 100_000,
  };
}

function valuation(): ValuationExplanation {
  return {
    before: 10_000_000,
    low: 30_000_000,
    base: 40_000_000,
    high: 50_000_000,
    contributions: [
      {
        source: 'revenue-run-rate',
        label: 'Revenue run rate',
        amount: 30_000_000,
      },
    ],
  };
}

function publication(): FundingRoundPublication {
  return {
    publishedDay: 11,
    snapshot: snapshot(),
    valuation: valuation(),
  };
}

function openRound(): CompanyCapitalState {
  const system = createFundingRoundSystem(LIFECYCLE_RULES);
  const preparing = system.startFundingRound(capital(), {
    openedDay: 10,
    closesDay: 40,
  });
  const round = preparing.rounds[0]!;
  const offers = createFundingPolicy(POLICY_RULES).createOffers({
    snapshot: snapshot(),
    valuation: valuation(),
    capital: preparing,
    round,
    rng: createRng(70_717),
  });
  return system.publishFundingOffers(preparing, offers, publication());
}

function expectDeepFrozen(value: unknown): void {
  if (!value || typeof value !== 'object') return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value as Record<string, unknown>)) {
    expectDeepFrozen(child);
  }
}

describe('v0.7 employee option-pool top-up', () => {
  it('projects the exact pre-money top-up and canonical dilution bearers without mutation', () => {
    const table: CapTable = {
      securityClasses: [{ id: 'common', kind: 'common' }],
      holdings: [
        { holderId: 'zeta-founder', securityClassId: 'common', shares: 4_000_000 },
        { holderId: 'alpha-founder', securityClassId: 'common', shares: 6_000_000 },
      ],
    };
    const before = structuredClone(table);
    const result = applyOptionPoolTopUp(table, {
      holderId: 'employee-option-pool',
      securityClassId: 'common',
      targetPreMoneyOwnershipFraction: 0.1,
      dilutionBearerHolderIds: ['zeta-founder', 'alpha-founder'],
    });

    expect(result.addedShares).toBeCloseTo(10_000_000 / 9, 8);
    expect(result.terms.dilutionBearerHolderIds).toEqual([
      'alpha-founder',
      'zeta-founder',
    ]);
    expect(
      result.ownershipAfter.positions.find(
        ({ holderId }) => holderId === 'employee-option-pool',
      )?.ownershipFraction,
    ).toBeCloseTo(0.1, 12);
    expect(
      result.ownershipAfter.positions.find(
        ({ holderId }) => holderId === 'alpha-founder',
      )?.ownershipFraction,
    ).toBeCloseTo(0.54, 12);
    expect(result.ownershipBefore).toEqual(ownershipBreakdown(table));
    expect(result.capTable.holdings.map(({ holderId }) => holderId)).toEqual([
      'alpha-founder',
      'employee-option-pool',
      'zeta-founder',
    ]);
    expect(table).toEqual(before);
    expectDeepFrozen(result);
  });

  it('publishes a bounded explicit pool term and prices against its pro forma shares', () => {
    const state = openRound();
    const round = state.rounds[0]!;

    for (const offer of round.offers) {
      expect(offer.optionPool).toEqual({
        holderId: 'employee-option-pool',
        securityClassId: 'common',
        targetPreMoneyOwnershipFraction: OPTION_POOL_TARGET,
        dilutionBearerHolderIds: ['founder'],
      });
      const proForma = applyOptionPoolTopUp(capital().capTable, offer.optionPool!);
      expect(offer.pricePerShare).toBe(
        offer.preMoneyValuation /
          proForma.ownershipAfter.totalAsConvertedShares,
      );
      expect(
        proForma.ownershipAfter.positions.find(
          ({ holderId }) => holderId === 'employee-option-pool',
        )?.ownershipFraction,
      ).toBeCloseTo(
        OPTION_POOL_TARGET,
        12,
      );
    }
    expect(
      OPTION_POOL_TARGET,
    ).toBeLessThanOrEqual(MAXIMUM_OPTION_POOL_TARGET);
  });

  it('does not change the frozen v0.6 finance-rules shape', () => {
    expect(
      'optionPoolTargetPreMoneyOwnershipFraction' in
        LEGACY_V06_RULESET.finance.startupRounds.policy,
    ).toBe(false);
    expect(
      'maximumOptionPoolTargetPreMoneyOwnershipFraction' in
        LEGACY_V06_RULESET.finance.startupRounds.lifecycle,
    ).toBe(false);
  });

  it('rejects a policy target outside the explicit lifecycle bound', () => {
    expect(() =>
      createFundingPolicy({
        ...POLICY_RULES,
        optionPoolTargetPreMoneyOwnershipFraction: 1,
      }),
    ).toThrow(/option-pool target ownership.*between 0 and 1/i);

    const system = createFundingRoundSystem(LIFECYCLE_RULES);
    const preparing = system.startFundingRound(capital(), {
      openedDay: 10,
      closesDay: 40,
    });
    const round = preparing.rounds[0]!;
    const offers = createFundingPolicy(POLICY_RULES).createOffers({
      snapshot: snapshot(),
      valuation: valuation(),
      capital: preparing,
      round,
      rng: createRng(70_717),
    });
    const targetAboveBound = MAXIMUM_OPTION_POOL_TARGET + 0.01;
    const oversized = offers.map((offer, index) =>
      index === 0
        ? {
            ...offer,
            optionPool: {
              ...offer.optionPool!,
              targetPreMoneyOwnershipFraction: targetAboveBound,
            },
          }
        : offer,
    );

    expect(() => system.publishFundingOffers(preparing, oversized)).toThrow(
      /option-pool target ownership.*at most/i,
    );
  });

  it('applies the pool once before the on-close issuance and preserves the published terms', () => {
    const system = createFundingRoundSystem(LIFECYCLE_RULES);
    const open = openRound();
    const offer = open.rounds[0]!.offers[0]!;
    const accepted = system.acceptFundingOffer(open, offer.id, {
      day: 20,
      metrics: {},
    });
    const acceptedOwnership = ownershipBreakdown(accepted.state.capTable);
    const poolAfterClose = acceptedOwnership.positions.find(
      ({ holderId }) => holderId === 'employee-option-pool',
    )!;
    const agreement = accepted.state.acceptedAgreements[0]!;

    expect(agreement.offer.optionPool).toEqual(offer.optionPool);
    expect(poolAfterClose.asConvertedShares).toBeCloseTo(
      10_000_000 / 9,
      8,
    );
    expect(() =>
      system.acceptFundingOffer(accepted.state, offer.id, {
        day: 21,
        metrics: {},
      }),
    ).toThrow(/no active open round/i);

    const milestone = offer.tranches.find(
      ({ condition }) => condition.kind === 'milestone',
    )!;
    const funded = system.evaluateFundingTranches(
      accepted.state,
      offer.roundId,
      {
        day: 21,
        metrics: {
          [milestone.condition.kind === 'milestone'
            ? milestone.condition.milestone.metricId
            : 'unused']:
            milestone.condition.kind === 'milestone'
              ? milestone.condition.milestone.threshold
              : 0,
        },
      },
    );
    expect(
      ownershipBreakdown(funded.state.capTable).positions.find(
        ({ holderId }) => holderId === 'employee-option-pool',
      )?.asConvertedShares,
    ).toBe(poolAfterClose.asConvertedShares);
    assertValidCompanyCapitalState(funded.state, LIFECYCLE_RULES);
  });

  it('atomically rejects a price made stale after publication, including its top-up', () => {
    const system = createFundingRoundSystem(LIFECYCLE_RULES);
    const state = openRound();
    const offer = state.rounds[0]!.offers[0]!;
    const stale = structuredClone(state);
    stale.capTable = {
      ...stale.capTable,
      holdings: [
        ...stale.capTable.holdings,
        { holderId: 'founder', securityClassId: 'common', shares: 1 },
      ],
    };
    const before = structuredClone(stale);

    expect(() =>
      system.acceptFundingOffer(stale, offer.id, { day: 20, metrics: {} }),
    ).toThrow(/offer price.*stale.*fully diluted/i);
    expect(stale).toEqual(before);
  });

  it('reports a later holder as stale instead of silently changing the dilution bearers', () => {
    const system = createFundingRoundSystem(LIFECYCLE_RULES);
    const state = openRound();
    const offer = state.rounds[0]!.offers[0]!;
    const stale = structuredClone(state);
    stale.capTable = {
      ...stale.capTable,
      holdings: [
        ...stale.capTable.holdings,
        {
          holderId: 'later-holder',
          securityClassId: 'common',
          shares: 1_000,
        },
      ],
    };

    expect(() =>
      system.acceptFundingOffer(stale, offer.id, { day: 20, metrics: {} }),
    ).toThrow(/offer price.*stale.*fully diluted/i);
  });

  it('rejects an agreement whose accepted pool term differs from the published offer', () => {
    const system = createFundingRoundSystem(LIFECYCLE_RULES);
    const open = openRound();
    const offer = open.rounds[0]!.offers[0]!;
    const accepted = system.acceptFundingOffer(open, offer.id, {
      day: 20,
      metrics: {},
    }).state;
    const tampered = structuredClone(accepted);
    const agreement = tampered.acceptedAgreements[0]!;
    agreement.offer = {
      ...agreement.offer,
      optionPool: {
        ...agreement.offer.optionPool!,
        targetPreMoneyOwnershipFraction:
          agreement.offer.optionPool!.targetPreMoneyOwnershipFraction + 0.01,
      },
    };

    expect(() =>
      assertValidCompanyCapitalState(tampered, LIFECYCLE_RULES),
    ).toThrow(/accepted agreement.*published offer|terms.*match/i);
  });
});

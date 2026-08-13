import { describe, expect, it } from 'vitest';
import { applyOptionPoolTopUp } from '../../src/engine/company/capTable';
import { createFundingPolicy } from '../../src/engine/company/FundingPolicy';
import { createFundingRoundSystem } from '../../src/engine/company/FundingRoundSystem';
import type {
  CompanyCapitalState,
  FinanceSnapshot,
  FundingPolicyRules,
  FundingRoundOffer,
} from '../../src/engine/company/contracts';
import { createStartupValuationModel } from '../../src/engine/company/StartupValuationModel';
import { resolveRuleset, V07_RULESET_ID } from '../../src/engine/core/rules';
import { createRng } from '../../src/engine/rng';

const RULESET = resolveRuleset(V07_RULESET_ID, 'challenger');
const POLICY_RULES = RULESET.finance.startupRounds.policy;
const OPTION_POOL_TARGET =
  POLICY_RULES.optionPoolTargetPreMoneyOwnershipFraction;
if (OPTION_POOL_TARGET === undefined) {
  throw new Error('v0.7 option-pool rules are not injected.');
}

function capital(): CompanyCapitalState {
  return {
    stage: 'founder',
    capTable: {
      securityClasses: [{ id: 'common', kind: 'common' }],
      holdings: [
        {
          holderId: 'founder',
          securityClassId: 'common',
          shares: 10_000_000,
        },
      ],
    },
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

function snapshot(
  overrides: Partial<FinanceSnapshot> = {},
): FinanceSnapshot {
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
    ...overrides,
  };
}

function preparingCapital(): CompanyCapitalState {
  return createFundingRoundSystem(
    RULESET.finance.startupRounds.lifecycle,
  ).startFundingRound(capital(), { openedDay: 90, closesDay: 120 });
}

function offers(
  seed: number,
  input = snapshot(),
): readonly FundingRoundOffer[] {
  const preparing = preparingCapital();
  const round = preparing.rounds[0]!;
  const valuation = createStartupValuationModel(
    RULESET.finance.startupRounds.valuation,
  ).value(input);
  return createFundingPolicy(POLICY_RULES).createOffers({
    snapshot: input,
    valuation,
    capital: preparing,
    round,
    rng: createRng(seed),
  });
}

function expectDeepFrozen(value: unknown): void {
  if (!value || typeof value !== 'object') return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value as Record<string, unknown>)) {
    expectDeepFrozen(child);
  }
}

describe('v0.7 pure funding policy', () => {
  it('creates two distinct, stage-valid term sheets that the round system accepts', () => {
    const preparing = preparingCapital();
    const round = preparing.rounds[0]!;
    const input = snapshot();
    const valuation = createStartupValuationModel(
      RULESET.finance.startupRounds.valuation,
    ).value(input);
    const generated = createFundingPolicy(POLICY_RULES).createOffers({
      snapshot: input,
      valuation,
      capital: preparing,
      round,
      rng: createRng(70_713),
    });
    const open = createFundingRoundSystem(
      RULESET.finance.startupRounds.lifecycle,
    ).publishFundingOffers(preparing, generated, {
      publishedDay: 90,
      snapshot: input,
      valuation,
    });

    expect(generated).toHaveLength(2);
    expect(generated.map(({ investorId }) => investorId)).toEqual([
      'patient-capital',
      'protective-capital',
    ]);
    expect(generated[0]!.preMoneyValuation).toBeGreaterThan(
      generated[1]!.preMoneyValuation,
    );
    expect(generated[0]!.governance.investorSeats).toBe(0);
    expect(generated[1]!.governance).toMatchObject({
      investorSeats: 1,
      independentSeats: 1,
      protectedDecisions: ['new-financing', 'sale'],
    });
    for (const offer of generated) {
      expect(offer.roundId).toBe(round.id);
      expect(offer.stage).toBe(round.stage);
      expect(offer.expiresDay).toBe(110);
      const proForma = applyOptionPoolTopUp(
        preparing.capTable,
        offer.optionPool!,
      );
      expect(offer.pricePerShare).toBe(
        offer.preMoneyValuation /
          proForma.ownershipAfter.totalAsConvertedShares,
      );
      expect(
        offer.tranches.filter(({ condition }) => condition.kind === 'on-close'),
      ).toHaveLength(1);
      expect(
        offer.tranches.filter(({ condition }) => condition.kind === 'milestone'),
      ).toHaveLength(1);
    }
    expect(open.rounds[0]?.status).toBe('open');
    expectDeepFrozen(generated);
  });

  it('is deterministic for one seeded public snapshot and actor-substitutable', () => {
    const source = snapshot();
    const first = offers(77, source);
    const repeated = offers(77, structuredClone(source));
    const rivalEquivalent = offers(77, structuredClone(source));

    expect(repeated).toEqual(first);
    expect(rivalEquivalent).toEqual(first);
    expect(offers(78, source)).not.toEqual(first);
  });

  it('changes legal value within bounded terms without inventing success', () => {
    const weak = offers(
      77,
      snapshot({
        revenueRunRate: 0,
        growth: -0.5,
        wau: 0,
        mau: 0,
        retention: 0,
        researchAssetValue: 0,
        frontierPosition: 0,
        risk: 1,
        cash: 0,
        recurringBurn: 200_000,
      }),
    );
    const strong = offers(
      77,
      snapshot({
        revenueRunRate: 10_000_000,
        growth: 1,
        wau: 200_000,
        mau: 500_000,
        retention: 0.8,
        researchAssetValue: 15_000_000,
        frontierPosition: 1,
        risk: 0.05,
        cash: 10_000_000,
        recurringBurn: 50_000,
      }),
    );

    expect(strong[0]!.preMoneyValuation).toBeGreaterThan(
      weak[0]!.preMoneyValuation,
    );
    expect(strong[0]!.tranches[0]!.investment).toBeLessThanOrEqual(
      POLICY_RULES.maximumOnCloseInvestment,
    );
    expect(weak[0]!.tranches[0]!.investment).toBeGreaterThanOrEqual(
      POLICY_RULES.minimumOnCloseInvestment,
    );
    expect(strong[0]!.tranches[1]!.condition).toMatchObject({
      kind: 'milestone',
      milestone: {
        metricId: 'mau',
        comparator: 'at-least',
        deadlineDay: 210,
      },
    });
  });

  it.each([
    snapshot({
      revenueRunRate: 0,
      growth: -2,
      wau: 0,
      mau: 0,
      retention: 0,
      researchAssetValue: 0,
      frontierPosition: 0,
      risk: 1,
      cash: 0,
      recurringBurn: 1_000_000,
    }),
    snapshot({
      revenueRunRate: 1_000_000_000,
      growth: 2,
      wau: 100_000_000,
      mau: 100_000_000,
      retention: 1,
      researchAssetValue: 1_000_000_000,
      frontierPosition: 1,
      risk: 0,
      cash: 1_000_000_000,
      recurringBurn: 0,
    }),
  ])('keeps every offer inside the exact valuation range at its bounds', (input) => {
    const valuation = createStartupValuationModel(
      RULESET.finance.startupRounds.valuation,
    ).value(input);
    for (const offer of offers(77, input)) {
      expect(offer.preMoneyValuation).toBeGreaterThanOrEqual(valuation.low);
      expect(offer.preMoneyValuation).toBeLessThanOrEqual(valuation.high);
    }
  });

  it('rejects malformed rules, unsupported stage use, and caller mutation', () => {
    const mutableRules = structuredClone(POLICY_RULES) as {
      -readonly [Key in keyof FundingPolicyRules]: FundingPolicyRules[Key];
    };
    const policy = createFundingPolicy(mutableRules);
    const preparing = preparingCapital();
    const input = snapshot();
    const valuation = createStartupValuationModel(
      RULESET.finance.startupRounds.valuation,
    ).value(input);
    const beforeMutation = policy.createOffers({
      snapshot: input,
      valuation,
      capital: preparing,
      round: preparing.rounds[0]!,
      rng: createRng(77),
    });
    mutableRules.maximumTotalInvestment = 1;
    expect(
      policy.createOffers({
        snapshot: input,
        valuation,
        capital: preparing,
        round: preparing.rounds[0]!,
        rng: createRng(77),
      }),
    ).toEqual(beforeMutation);
    expect(() =>
      createFundingPolicy({
        ...POLICY_RULES,
        milestoneInvestmentFraction: 1.5,
      }),
    ).toThrow(/milestone.*fraction/i);
    expect(() =>
      policy.createOffers({
        snapshot: snapshot(),
        valuation: createStartupValuationModel(
          RULESET.finance.startupRounds.valuation,
        ).value(snapshot()),
        capital: capital(),
        round: {
          id: 'funding-round-0001',
          stage: 'series-a',
          openedDay: 90,
          closesDay: 120,
          offers: [],
          status: 'preparing',
        },
        rng: createRng(1),
      }),
    ).toThrow(/active preparing round/i);
  });
});

import { describe, expect, it } from 'vitest';
import {
  CURRENT_BASE_RULESET,
  CURRENT_RULESET_ID,
  DIFFICULTY_PRESETS,
  LEGACY_V06_RULESET,
  LEGACY_V06_RULESET_ID,
  resolveRuleset,
  V07_BASE_RULESET,
  V07_RULESET_ID,
} from '../../../src/engine/core/rules';
import { TALENT_DOMAINS } from '../../../src/engine/talent/contracts';

function expectDeepFrozen(value: unknown): void {
  if (typeof value !== 'object' || value === null) return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value as Record<string, unknown>)) {
    expectDeepFrozen(child);
  }
}

describe('v0.7 versioned research, talent, and finance laws', () => {
  it('makes the fully integrated v0.7 laws the current default', () => {
    expect(CURRENT_RULESET_ID).toBe(V07_RULESET_ID);
    expect(CURRENT_BASE_RULESET).toBe(V07_BASE_RULESET);
    expect(LEGACY_V06_RULESET_ID).toBe('v0.6.0');

    const legacy = resolveRuleset(LEGACY_V06_RULESET_ID, 'challenger');

    expect(legacy.research.mode).toBe('legacy-nodes');
    expect(legacy.talent.mode).toBe('inert');
    expect(legacy.finance.mode).toBe('legacy-offer');
    expectDeepFrozen(legacy);
  });

  it('resolves explicit v0.6 identity from the frozen v0.6 base', () => {
    const legacy = resolveRuleset(LEGACY_V06_RULESET_ID, 'frontier');
    const expected = DIFFICULTY_PRESETS.frontier.apply(LEGACY_V06_RULESET);

    expect(legacy).toEqual(expected);
    expect(resolveRuleset.toString()).toMatch(
      /resolvedPreset\(LEGACY_V06_RULESET,\s*difficultyId\)/,
    );
  });

  it('resolves an explicit deeply frozen v0.7 rules record without changing difficulty overlays', () => {
    const challenger = resolveRuleset(V07_RULESET_ID, 'challenger');
    const founder = resolveRuleset(V07_RULESET_ID, 'founder');

    expect(challenger.id).toBe('v0.7.0');
    expect(challenger.research.mode).toBe('funded-programs');
    expect(challenger.talent.mode).toBe('aggregate');
    expect(challenger.finance.mode).toBe('startup-rounds');
    expect(challenger.talent.openingDomains.map(({ domain }) => domain)).toEqual(
      TALENT_DOMAINS,
    );
    expect(
      challenger.talent.openingDomains.every(
        ({ headcount, quality, capacityPerHead, salaryPerHeadPerDay }) =>
          headcount >= 0 &&
          quality > 0 &&
          capacityPerHead > 0 &&
          salaryPerHeadPerDay >= 0,
      ),
    ).toBe(true);
    expect(challenger.research.fundedPrograms.settlement.maximumPrograms).toBe(
      challenger.research.fundedPrograms.limits.maximumPrograms,
    );
    expect(
      challenger.finance.startupRounds.lifecycle.maximumSecurityClasses,
    ).toBeGreaterThanOrEqual(3);
    expect(challenger.finance.startupRounds.lifecycle).toMatchObject({
      version: 'v0.7',
      maximumRounds: 3,
      maximumOffersPerRound: 4,
      maximumTranchesPerOffer: 4,
      maximumAcceptedAgreements: 3,
      maximumBoardSeats: 7,
    });
    expect(
      challenger.finance.startupRounds.valuation.maximumValuation,
    ).toBeGreaterThan(
      challenger.finance.startupRounds.valuation.minimumValuation,
    );
    expect(challenger.finance.startupRounds).toMatchObject({
      preparationDays: 1,
      roundWindowDays: 30,
      policy: {
        version: 'v0.7',
        offerLifetimeDays: 20,
        minimumOnCloseInvestment: 2_000_000,
        maximumOnCloseInvestment: 8_000_000,
        milestoneInvestmentFraction: 0.5,
        minimumTotalInvestment: 4_000_000,
        maximumTotalInvestment: 15_000_000,
        founderFriendlyValuationFactor: 1,
        protectiveValuationFactor: 0.9,
        milestoneMonthlyActiveUserGrowthFactor: 1.25,
        milestoneDeadlineDays: 120,
      },
    });
    expect(challenger.finance.publicIncumbent).toEqual({
      version: 'v0.7',
      approvalDecisionDelayDays: 30,
      maximumObligations: 8,
      maximumCommitments: 32,
      maximumCapitalBudget: 250_000_000,
      maximumBudgetRequestAmount: 100_000_000,
      maximumBudgetRequestSequence: 9_999,
      openingApprovedCapitalBudget: 15_000_000,
      operatingCashFlows: [
        {
          id: 'legacy-products',
          label: 'Legacy products operating cash',
          amountPerDay: 250_000,
        },
      ],
      openingObligations: [
        {
          id: 'legacy-products',
          label: 'Legacy product support',
          amountPerDay: 45_000,
        },
        {
          id: 'public-company-base',
          label: 'Public-company cost base',
          amountPerDay: 30_000,
        },
        {
          id: 'infrastructure-commitments',
          label: 'Infrastructure commitments',
          amountPerDay: 25_000,
        },
      ],
    });
    expect(founder.finance.openingCash).toBeGreaterThan(
      challenger.finance.openingCash,
    );
    expect(founder.research).toEqual(challenger.research);
    expect(founder.talent).toEqual(challenger.talent);
    expect(founder.finance.mode).toBe(challenger.finance.mode);
    expectDeepFrozen(challenger);
    expectDeepFrozen(founder);
  });

  it('defines the exact lean six-domain opening roster for fresh v0.7 games', () => {
    const openingDomains = resolveRuleset(
      V07_RULESET_ID,
      'challenger',
    ).talent.openingDomains;

    expect(
      openingDomains.map(({ domain, headcount, capacityPerHead }) => ({
        domain,
        headcount,
        capacity: headcount * capacityPerHead,
      })),
    ).toEqual([
      { domain: 'alignment', headcount: 2, capacity: 2 },
      { domain: 'architectures', headcount: 3, capacity: 3 },
      { domain: 'automation', headcount: 0, capacity: 0 },
      { domain: 'data', headcount: 3, capacity: 3 },
      { domain: 'efficiency', headcount: 0, capacity: 0 },
      { domain: 'systems', headcount: 0, capacity: 0 },
    ]);
  });

  it('prices the fresh v0.7 opening roster at exactly $9,700 per day', () => {
    const openingDomains = resolveRuleset(
      V07_RULESET_ID,
      'challenger',
    ).talent.openingDomains;

    expect(
      openingDomains.reduce(
        (total, { headcount, salaryPerHeadPerDay }) =>
          total + headcount * salaryPerHeadPerDay,
        0,
      ),
    ).toBe(9_700);
  });

  it.each(['v0.3.1', 'v0.4.0', 'v0.5.0', 'v0.6.0'] as const)(
    'keeps %s on inert legacy modes',
    (rulesetId) => {
      const rules = resolveRuleset(rulesetId, 'challenger');

      expect(rules.research.mode).toBe('legacy-nodes');
      expect(rules.talent.mode).toBe('inert');
      expect(rules.finance.mode).toBe('legacy-offer');
    },
  );
});

import { describe, expect, it } from 'vitest';
import {
  LEGACY_V06_RULESET_ID,
  resolveRuleset,
} from '../../src/engine/core/rules';
import {
  settleDataEconomy,
  type SettledDataEconomy,
} from '../../src/engine/data/DataEconomySystem';
import type { DataRetention } from '../../src/engine/data/contracts';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type {
  ActorDataEconomyState,
  GameState,
  Segment,
} from '../../src/engine/types';
import type { CohortServingRow } from '../../src/engine/users/SubscriptionServingAdapter';
import type { SubscriptionPlan } from '../../src/engine/users/SubscriptionPlanValidator';
import { createLoyaltyModel } from '../../src/engine/users/LoyaltyModel';

interface ServingSeed {
  readonly cohortId: string;
  readonly segmentId: Segment;
  readonly servedTokens: number;
  readonly activeUsers?: number;
}

const RETENTIONS = [
  'zero-retention',
  'opt-in-retention',
  'standard-retention',
] as const satisfies readonly DataRetention[];

function plan(
  actorId: string,
  segmentId: Segment,
  retention: DataRetention,
  sequence: number,
): SubscriptionPlan {
  return {
    id: `${actorId}-${segmentId}-${sequence}-${retention}`,
    actorId,
    modelId: `${actorId}-model`,
    segmentId,
    kind: segmentId === 'enterprise' ? 'enterprise-contract' : 'paid-api',
    pricePerMonth: 20,
    includedTokens: 1_000,
    overagePrice: 0.01,
    startsDay: 1,
    durationDays: 30,
    expiresDay: 30,
    dataPolicyId: `${actorId}-${retention}`,
  };
}

function actor(
  actorId: string,
  retention: DataRetention,
  seeds: readonly ServingSeed[],
): ActorDataEconomyState {
  return {
    actorId,
    subscriptionPlans: seeds.map((seed, index) =>
      plan(actorId, seed.segmentId, retention, index + 1),
    ),
    subscriptionPriceChanges: [],
    corpus: {
      labId: actorId,
      slices: [],
      policy: { id: `${actorId}-${retention}`, retention },
    },
    corpusSelection: { selectedSourceIds: [], curationStrength: 0 },
    syntheticPrograms: [],
    nextSubscriptionPlanSequence: seeds.length + 1,
    nextSyntheticProgramSequence: 1,
  };
}

function servingRows(
  value: ActorDataEconomyState,
  seeds: readonly ServingSeed[],
): CohortServingRow[] {
  return seeds.map((seed, index) => ({
    cohortId: seed.cohortId,
    actorId: value.actorId,
    modelId: `${value.actorId}-model`,
    segmentId: seed.segmentId,
    subscriptionPlanId: value.subscriptionPlans[index]!.id,
    activeUsers: seed.activeUsers ?? 100,
    requestedTokens: seed.servedTokens,
    servedTokens: seed.servedTokens,
    unservedTokens: 0,
    serviceRate: 1,
  }));
}

function settle(
  actors: readonly ActorDataEconomyState[],
  rows: readonly CohortServingRow[],
): SettledDataEconomy {
  return settleDataEconomy({
    day: 7,
    dataEconomy: { actors: actors.map((value) => structuredClone(value)) },
    serving: rows.map((row) => ({ ...row })),
    resources: actors.map((value) => ({
      actorId: value.actorId,
      actorKind: value.actorId === 'player' ? 'player' : 'rival',
      idleCompute: 0,
      availableCash: 0,
      generators: [],
    })),
    rules: resolveRuleset('v0.6.0').dataEconomy,
  });
}

function onePolicyEffect(
  segmentId: Segment,
  retention: DataRetention,
  actorId = 'player',
): {
  readonly requestedTrustDelta: number;
  readonly relationshipHarmSeverity: number;
  readonly requestedSatisfactionDelta: number;
} {
  const seeds = [{ cohortId: `${actorId}-${segmentId}`, segmentId, servedTokens: 100 }];
  const value = actor(actorId, retention, seeds);
  const result = settle([value], servingRows(value, seeds));
  const outcome = result.day.dataPolicyOutcomes[0];
  if (!outcome) throw new Error('Missing data-policy outcome.');
  const relationshipHarmSeverity =
    result.policyHarmByCohortId[outcome.cohortId] ?? Number.NaN;
  const loyalty = createLoyaltyModel(
    resolveRuleset('v0.6.0').users.loyalty,
  ).update({
    subject: {
      actorId,
      modelId: outcome.modelId,
      cohortId: outcome.cohortId,
    },
    day: 7,
    users: 100,
    relationship: {
      loyalty: 0.5,
      satisfaction: 0.5,
      switchingFriction: 0.5,
    },
    evidence: {
      reliability: { requestedTokens: 100, servedTokens: 100 },
      offerValue: 1,
      trust: 0.5,
      identityFit: 0.5,
      incidents: [],
      priceChange: { previousPrice: 20, currentPrice: 20 },
      dataPolicy: {
        policyId: outcome.policyId,
        harmSeverity: relationshipHarmSeverity,
      },
    },
  });
  const policyContribution = loyalty.contributions.find(
    (contribution) => contribution.sourceKind === 'data-policy',
  );
  return {
    requestedTrustDelta: outcome.requestedTrustDelta,
    relationshipHarmSeverity,
    requestedSatisfactionDelta:
      policyContribution?.requestedDelta.satisfaction ?? Number.NaN,
  };
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function configureRetention(
  state: GameState,
  actorId: string,
  retention: DataRetention,
): void {
  const value = state.dataEconomy.actors.find(
    (candidate) => candidate.actorId === actorId,
  );
  if (!value) throw new Error(`Missing data-economy actor ${actorId}.`);
  const policyId = `${actorId}-${retention}`;
  value.corpus = {
    ...value.corpus,
    policy: { id: policyId, retention },
  };
  value.subscriptionPlans = value.subscriptionPlans.map((current) => ({
    ...current,
    dataPolicyId: policyId,
  }));
}

describe('v0.6 segment-specific privacy and data-policy contracts', () => {
  it('makes the three equal-cohort privacy policies matter more to enterprise relationships', () => {
    const enterprise = Object.fromEntries(
      RETENTIONS.map((retention) => [
        retention,
        onePolicyEffect('enterprise', retention),
      ]),
    ) as Record<DataRetention, ReturnType<typeof onePolicyEffect>>;
    const massMarket = Object.fromEntries(
      RETENTIONS.map((retention) => [
        retention,
        onePolicyEffect('massMarket', retention),
      ]),
    ) as Record<DataRetention, ReturnType<typeof onePolicyEffect>>;

    for (const effects of [enterprise, massMarket]) {
      expect(effects['zero-retention'].requestedTrustDelta).toBeGreaterThan(
        effects['opt-in-retention'].requestedTrustDelta,
      );
      expect(effects['opt-in-retention'].requestedTrustDelta).toBeGreaterThan(
        effects['standard-retention'].requestedTrustDelta,
      );
      expect(effects['zero-retention'].relationshipHarmSeverity).toBeLessThan(
        effects['opt-in-retention'].relationshipHarmSeverity,
      );
      expect(effects['opt-in-retention'].relationshipHarmSeverity).toBeLessThan(
        effects['standard-retention'].relationshipHarmSeverity,
      );
    }

    const enterpriseTrustGap =
      enterprise['zero-retention'].requestedTrustDelta -
      enterprise['standard-retention'].requestedTrustDelta;
    const massMarketTrustGap =
      massMarket['zero-retention'].requestedTrustDelta -
      massMarket['standard-retention'].requestedTrustDelta;
    expect(enterpriseTrustGap).toBeGreaterThan(massMarketTrustGap);

    const enterpriseRelationshipGap =
      enterprise['zero-retention'].requestedSatisfactionDelta -
      enterprise['standard-retention'].requestedSatisfactionDelta;
    const massMarketRelationshipGap =
      massMarket['zero-retention'].requestedSatisfactionDelta -
      massMarket['standard-retention'].requestedSatisfactionDelta;
    expect(enterpriseRelationshipGap).toBeGreaterThan(
      massMarketRelationshipGap,
    );
  });

  it('is invariant to actor order, serving-row order, and an equivalent row split', () => {
    const unsplitSeed = [
      {
        cohortId: 'enterprise-all',
        segmentId: 'enterprise' as const,
        servedTokens: 100,
        activeUsers: 100,
      },
    ];
    const splitSeeds = [
      {
        cohortId: 'enterprise-b',
        segmentId: 'enterprise' as const,
        servedTokens: 60,
        activeUsers: 60,
      },
      {
        cohortId: 'enterprise-a',
        segmentId: 'enterprise' as const,
        servedTokens: 40,
        activeUsers: 40,
      },
    ];
    const unsplitActor = actor('player', 'standard-retention', unsplitSeed);
    const splitActor = actor('player', 'standard-retention', splitSeeds);
    const unsplit = settle(
      [unsplitActor],
      servingRows(unsplitActor, unsplitSeed),
    );
    const splitRows = servingRows(splitActor, splitSeeds);
    const split = settle([splitActor], splitRows);
    const reversed = settle([splitActor], [...splitRows].reverse());

    expect(split).toEqual(reversed);
    expect(split.trustDeltaByActor.player).toBeCloseTo(
      unsplit.trustDeltaByActor.player ?? Number.NaN,
      12,
    );
    expect(
      sum(split.day.dataPolicyOutcomes.map((row) => row.requestedTrustDelta)),
    ).toBeCloseTo(
      sum(unsplit.day.dataPolicyOutcomes.map((row) => row.requestedTrustDelta)),
      12,
    );
    expect(
      sum(split.day.dataPolicyOutcomes.map((row) => row.corpusTokensB)),
    ).toBeCloseTo(
      sum(unsplit.day.dataPolicyOutcomes.map((row) => row.corpusTokensB)),
      12,
    );

    const rivalSeeds = [
      { cohortId: 'rival-mass', segmentId: 'massMarket' as const, servedTokens: 80 },
    ];
    const rival = actor('rival-a', 'opt-in-retention', rivalSeeds);
    const forwardActors = settle(
      [splitActor, rival],
      [...splitRows, ...servingRows(rival, rivalSeeds)],
    );
    const reverseActors = settle(
      [rival, splitActor],
      [...servingRows(rival, rivalSeeds), ...splitRows].reverse(),
    );
    expect(forwardActors).toEqual(reverseActors);
  });

  it('uses the same pure policy law after player/rival actor substitution', () => {
    const player = onePolicyEffect('enterprise', 'standard-retention', 'player');
    const rival = onePolicyEffect(
      'enterprise',
      'standard-retention',
      'rival-substitute',
    );
    expect(rival).toEqual(player);
  });

  it.each([
    {
      label: 'positive trust at the 100 ceiling',
      retention: 'zero-retention' as const,
      trust: 100,
      satisfaction: 1,
      removeService: false,
    },
    {
      label: 'harmful policy at the zero floor',
      retention: 'standard-retention' as const,
      trust: 0,
      satisfaction: 0,
      removeService: true,
    },
  ])(
    'emits applied consequences that equal actual accrual and relationship changes: $label',
    ({ retention, trust, satisfaction, removeService }) => {
      const state = createInitialState(60_646, {
        rulesetId: LEGACY_V06_RULESET_ID,
      });
      configureRetention(state, 'player', retention);
      state.company.trust = trust;
      state.userMarket.cohorts = state.userMarket.cohorts.map((cohort) =>
        cohort.labId === 'player'
          ? {
              ...cohort,
              loyalty: satisfaction,
              satisfaction,
              switchingFriction: satisfaction,
            }
          : cohort,
      );
      if (removeService) {
        state.company.gpus = 0;
        state.company.rentedGpus = 0;
        state.company.rentals = {};
        state.company.autoRentedGpus = 0;
        state.company.autoRent = undefined;
      }

      const result = runDay(state, []);
      const rows = result.dataEconomy?.dataPolicyOutcomes.filter(
        (row) => row.actorId === 'player',
      );
      expect(rows?.length).toBeGreaterThan(0);
      if (!rows) throw new Error('Missing player data-policy outcomes.');
      const trustAccrual = sum(
        (result.state.accrual.contributions.trust ?? [])
          .filter((entry) => entry.source.startsWith('dataPolicy:'))
          .map((entry) => entry.amount),
      );
      expect(sum(rows.map((row) => row.appliedTrustDelta))).toBeCloseTo(
        trustAccrual,
        12,
      );
      expect(sum(rows.map((row) => row.appliedTrustDelta))).toBeCloseTo(0, 12);
      const requestedTrust = sum(
        rows.map((row) => row.requestedTrustDelta),
      );
      if (retention === 'zero-retention') {
        expect(requestedTrust).toBeGreaterThan(0);
      } else {
        expect(requestedTrust).toBeLessThan(0);
      }

      const userRows = new Map(
        result.userEconomy?.cohorts.map((cohort) => [cohort.cohortId, cohort]),
      );
      for (const row of rows) {
        const contribution = userRows
          .get(row.cohortId)
          ?.loyaltyContributions.find(
            (candidate) => candidate.sourceKind === 'data-policy',
          );
        expect(contribution, row.cohortId).toBeDefined();
        expect(row.requestedSatisfactionDelta, row.cohortId).toBe(
          contribution?.requestedDelta.satisfaction,
        );
        expect(row.appliedSatisfactionDelta, row.cohortId).toBe(
          contribution?.appliedDelta.satisfaction,
        );
      }
      if (retention === 'standard-retention') {
        expect(
          rows.every((row) => row.appliedSatisfactionDelta === 0),
        ).toBe(true);
      }
    },
  );
});

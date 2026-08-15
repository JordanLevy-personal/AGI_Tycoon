import { describe, expect, it } from 'vitest';
import { ownershipBreakdown } from '../../src/engine/company/capTable';
import {
  needsActorFundingDaySettlement,
  settleActorFundingDay,
} from '../../src/engine/company/ActorFundingDay';
import type {
  CompanyCapitalState,
  FundingRoundOffer,
  FundingRoundPublication,
  GovernanceTerms,
} from '../../src/engine/company/contracts';
import { priceTermSheet } from '../../src/engine/company/funding';
import { createFundingRoundSystem } from '../../src/engine/company/FundingRoundSystem';
import {
  LEGACY_V06_RULESET_ID,
  resolveRuleset,
  V07_RULESET_ID,
} from '../../src/engine/core/rules';
import { runDay } from '../../src/engine/simulation';
import { createInitialState, currentDay } from '../../src/engine/state';
import type { Company, GameState, Rival } from '../../src/engine/types';

const CLOSE_PROCEEDS = 1_000_000;
const MILESTONE_PROCEEDS = 3_000_000;
const PRE_MONEY_VALUATION = 40_000_000;
const RELEASED_MODEL_METRIC = 'released-model';

const INVESTOR_GOVERNANCE = {
  founderSeats: 1,
  investorSeats: 1,
  independentSeats: 1,
  protectedDecisions: ['new-financing', 'sale'],
} as const satisfies GovernanceTerms;

function fundingPublication(publishedDay: number): FundingRoundPublication {
  return {
    publishedDay,
    snapshot: {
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
    },
    valuation: {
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
    },
  };
}

type ActorKind = 'player' | 'rival';

interface ActorTarget {
  readonly kind: ActorKind;
  readonly id: string;
}

interface FundingFixtureOptions {
  readonly closesDay: number;
  readonly milestoneDeadlineDay: number;
  readonly milestoneThreshold: number;
}

function v07State(seed: number, dayOfQuarter = 1): GameState {
  const state = createInitialState(seed, { rulesetId: V07_RULESET_ID });
  state.dayOfQuarter = dayOfQuarter;
  for (const rival of state.rivals) {
    rival.decision.nextDecisionDay = 1_000_000;
  }
  return state;
}

function targetFor(state: GameState, kind: ActorKind): ActorTarget {
  return kind === 'player'
    ? { kind, id: 'player' }
    : { kind, id: state.rivals[0]!.id };
}

function targetRival(state: GameState, target: ActorTarget): Rival {
  const rival = state.rivals.find(({ id }) => id === target.id);
  if (!rival) throw new Error(`Missing rival ${target.id}`);
  return rival;
}

function targetCompany(state: GameState, target: ActorTarget): Company {
  return target.kind === 'player'
    ? state.company
    : targetRival(state, target).company;
}

function targetCapital(
  state: GameState,
  target: ActorTarget,
): CompanyCapitalState {
  const capital = targetCompany(state, target).capital;
  if (!capital) throw new Error(`${target.id} has no v0.7 capital state`);
  return capital;
}

function investorShares(capital: CompanyCapitalState): number {
  return (
    ownershipBreakdown(capital.capTable).positions.find(
      ({ holderId }) => holderId === 'alpha-investor',
    )?.asConvertedShares ?? 0
  );
}

function offer(
  capital: CompanyCapitalState,
  roundId: string,
  id: string,
  investorId: string,
  options: FundingFixtureOptions,
): FundingRoundOffer {
  const terms = priceTermSheet(capital.capTable, {
    id,
    investorId,
    preMoneyValuation: PRE_MONEY_VALUATION,
    preferredClassId: `${id}-preferred`,
    antiDilution: 'broad-based-weighted-average',
    liquidationPreference: {
      multiple: 1,
      participation: 'non-participating',
    },
    tranches: [
      {
        id: `${id}-close`,
        investment: CLOSE_PROCEEDS,
        condition: { kind: 'on-close' },
      },
      {
        id: `${id}-release`,
        investment: MILESTONE_PROCEEDS,
        condition: {
          kind: 'milestone',
          milestone: {
            metricId: RELEASED_MODEL_METRIC,
            comparator: 'at-least',
            threshold: options.milestoneThreshold,
            deadlineDay: options.milestoneDeadlineDay,
          },
        },
      },
    ],
  });
  return {
    ...terms,
    roundId,
    stage: 'series-a',
    governance: INVESTOR_GOVERNANCE,
    expiresDay: options.closesDay,
  };
}

function openCapital(
  source: CompanyCapitalState,
  openedDay: number,
  options: FundingFixtureOptions,
): CompanyCapitalState {
  const lifecycle = resolveRuleset(V07_RULESET_ID, 'challenger').finance
    .startupRounds.lifecycle;
  const system = createFundingRoundSystem(lifecycle);
  const preparing = system.startFundingRound(source, {
    openedDay,
    closesDay: options.closesDay,
  });
  const roundId = preparing.activeRoundId;
  if (!roundId) throw new Error('Funding fixture did not create a round');
  return system.publishFundingOffers(
    preparing,
    [
      offer(preparing, roundId, 'zeta-offer', 'zeta-investor', options),
      offer(preparing, roundId, 'alpha-offer', 'alpha-investor', options),
    ],
    fundingPublication(openedDay),
  );
}

function acceptedCapital(
  source: CompanyCapitalState,
  acceptedDay: number,
  options: FundingFixtureOptions,
): CompanyCapitalState {
  const lifecycle = resolveRuleset(V07_RULESET_ID, 'challenger').finance
    .startupRounds.lifecycle;
  return createFundingRoundSystem(lifecycle).acceptFundingOffer(
    openCapital(source, acceptedDay, options),
    'alpha-offer',
    { day: acceptedDay, metrics: {} },
  ).state;
}

function installAcceptedRound(
  state: GameState,
  target: ActorTarget,
  options: FundingFixtureOptions,
): void {
  const company = targetCompany(state, target);
  company.capital = acceptedCapital(
    targetCapital(state, target),
    currentDay(state),
    options,
  );
  company.cash += CLOSE_PROCEEDS;
  company.ownershipFraction =
    ownershipBreakdown(company.capital.capTable).positions.find(
      ({ holderId }) => holderId === 'founder',
    )?.ownershipFraction ?? 0;
}

function cashFundingContribution(state: GameState): number {
  return (state.accrual.contributions.cash ?? [])
    .filter(({ source }) => source === 'funding')
    .reduce((sum, contribution) => sum + contribution.amount, 0);
}

function expectPlayerCashTraceToReconcile(state: GameState): void {
  const before = state.accrual.startValues.cash;
  if (before === undefined) throw new Error('Player cash trace has no start');
  const contributions = state.accrual.contributions.cash ?? [];
  expect(
    before + contributions.reduce((sum, row) => sum + row.amount, 0),
  ).toBeCloseTo(state.company.cash, 8);
}

function withoutCapital(state: GameState): GameState {
  const clone = structuredClone(state);
  delete clone.company.capital;
  for (const rival of clone.rivals) delete rival.company.capital;
  return clone;
}

describe('v0.7 daily milestone-tranche settlement', () => {
  it('evaluates only a lifecycle boundary that can still change capital', () => {
    const source = v07State(70_710);
    const day = currentDay(source);
    const rules = resolveRuleset(V07_RULESET_ID, 'challenger').finance
      .startupRounds.lifecycle;
    const accepted = acceptedCapital(source.company.capital!, day, {
      closesDay: day + 2,
      milestoneDeadlineDay: day + 2,
      milestoneThreshold: 1,
    });

    expect(
      needsActorFundingDaySettlement({ capital: accepted, day }),
    ).toBe(true);

    const funded = settleActorFundingDay({
      capital: accepted,
      evidence: { day, metrics: { [RELEASED_MODEL_METRIC]: 1 } },
      rules,
    }).capital;
    expect(
      needsActorFundingDaySettlement({ capital: funded, day: day + 1 }),
    ).toBe(false);

    const open = openCapital(source.company.capital!, day, {
      closesDay: day + 2,
      milestoneDeadlineDay: day + 2,
      milestoneThreshold: 1,
    });
    expect(needsActorFundingDaySettlement({ capital: open, day })).toBe(false);
    expect(
      needsActorFundingDaySettlement({ capital: open, day: day + 3 }),
    ).toBe(true);
    expect(
      needsActorFundingDaySettlement({
        capital: source.company.capital!,
        day,
        publicationScheduled: true,
      }),
    ).toBe(true);

    expect(
      needsActorFundingDaySettlement({
        capital: {
          ...source.company.capital!,
          activeRoundId: 'missing-round',
        },
        day,
      }),
      'an invalid active identity must reach canonical validation',
    ).toBe(true);

    const fundedAgreement = funded.acceptedAgreements[0]!;
    const contradictory: CompanyCapitalState = {
      ...funded,
      acceptedAgreements: [
        {
          ...fundedAgreement,
          cancelledTrancheIds: ['alpha-offer-release'],
        },
      ],
    };
    expect(
      needsActorFundingDaySettlement({ capital: contradictory, day }),
      'contradictory terminal evidence must not bypass validation',
    ).toBe(true);
  });

  it.each(['player', 'rival'] as const)(
    'funds one accepted %s milestone from closed public evidence exactly once',
    (kind) => {
      const qualifying = v07State(kind === 'player' ? 70_711 : 70_712);
      const blocked = v07State(kind === 'player' ? 70_711 : 70_712);
      const qualifyingTarget = targetFor(qualifying, kind);
      const blockedTarget = targetFor(blocked, kind);
      const day = currentDay(qualifying);
      installAcceptedRound(qualifying, qualifyingTarget, {
        closesDay: day + 2,
        milestoneDeadlineDay: day + 2,
        milestoneThreshold: 1,
      });
      installAcceptedRound(blocked, blockedTarget, {
        closesDay: day + 2,
        milestoneDeadlineDay: day + 2,
        milestoneThreshold: 2,
      });
      const sourceCapital = structuredClone(
        targetCapital(qualifying, qualifyingTarget),
      );
      const sourceCash = targetCompany(qualifying, qualifyingTarget).cash;

      const first = runDay(qualifying, []);
      const blockedFirst = runDay(blocked, []);
      const firstCompany = targetCompany(first.state, qualifyingTarget);
      const blockedFirstCompany = targetCompany(
        blockedFirst.state,
        blockedTarget,
      );
      const firstCapital = targetCapital(first.state, qualifyingTarget);

      expect(
        firstCompany.cash - blockedFirstCompany.cash,
        `${kind} must book only the milestone proceeds`,
      ).toBe(MILESTONE_PROCEEDS);
      expect(investorShares(firstCapital) - investorShares(sourceCapital)).toBe(
        MILESTONE_PROCEEDS / 4,
      );
      expect(firstCapital.acceptedAgreements[0]).toMatchObject({
        offer: { id: 'alpha-offer' },
        fundedTrancheIds: ['alpha-offer-close', 'alpha-offer-release'],
        cancelledTrancheIds: [],
      });

      const second = runDay(first.state, []);
      const blockedSecond = runDay(blockedFirst.state, []);
      expect(targetCapital(second.state, qualifyingTarget)).toEqual(firstCapital);
      expect(
        targetCompany(second.state, qualifyingTarget).cash -
          targetCompany(blockedSecond.state, blockedTarget).cash,
      ).toBe(MILESTONE_PROCEEDS);
      expect(targetCapital(qualifying, qualifyingTarget)).toEqual(sourceCapital);
      expect(targetCompany(qualifying, qualifyingTarget).cash).toBe(sourceCash);

      if (kind === 'player') {
        expect(cashFundingContribution(first.state)).toBe(MILESTONE_PROCEEDS);
        expect(cashFundingContribution(second.state)).toBe(MILESTONE_PROCEEDS);
        expectPlayerCashTraceToReconcile(first.state);
        expectPlayerCashTraceToReconcile(second.state);
      }
    },
  );

  it.each(['player', 'rival'] as const)(
    'cancels one missed %s milestone after its deadline and never issues shares',
    (kind) => {
      const source = v07State(kind === 'player' ? 70_713 : 70_714);
      const target = targetFor(source, kind);
      const day = currentDay(source);
      installAcceptedRound(source, target, {
        closesDay: day + 2,
        milestoneDeadlineDay: day,
        milestoneThreshold: 2,
      });
      const accepted = structuredClone(targetCapital(source, target));
      const acceptedShares = investorShares(accepted);

      const deadline = runDay(source, []);
      expect(
        targetCapital(deadline.state, target).acceptedAgreements[0]
          ?.cancelledTrancheIds,
      ).toEqual([]);

      const expired = runDay(deadline.state, []);
      const expiredCapital = targetCapital(expired.state, target);
      expect(expiredCapital.acceptedAgreements[0]).toMatchObject({
        fundedTrancheIds: ['alpha-offer-close'],
        cancelledTrancheIds: ['alpha-offer-release'],
      });
      expect(investorShares(expiredCapital)).toBe(acceptedShares);

      const repeated = runDay(expired.state, []);
      expect(targetCapital(repeated.state, target)).toEqual(expiredCapital);
      expect(investorShares(targetCapital(repeated.state, target))).toBe(
        acceptedShares,
      );
      if (kind === 'player') {
        expect(cashFundingContribution(repeated.state)).toBe(0);
        expectPlayerCashTraceToReconcile(repeated.state);
      }
    },
  );

  it.each(['player', 'rival'] as const)(
    'fails an unaccepted %s round only after the public close day, deterministically',
    (kind) => {
      const source = v07State(kind === 'player' ? 70_715 : 70_716, 2);
      const target = targetFor(source, kind);
      const day = currentDay(source);
      targetCompany(source, target).capital = openCapital(
        targetCapital(source, target),
        day - 1,
        {
          closesDay: day,
          milestoneDeadlineDay: day + 1,
          milestoneThreshold: 1,
        },
      );

      const onCloseDay = runDay(source, []);
      const replayedCloseDay = runDay(source, []);
      expect(targetCapital(onCloseDay.state, target)).toEqual(
        targetCapital(replayedCloseDay.state, target),
      );
      expect(targetCapital(onCloseDay.state, target)).toMatchObject({
        activeRoundId: 'funding-round-0001',
        rounds: [{ status: 'open' }],
      });

      const expired = runDay(onCloseDay.state, []);
      const replayedExpired = runDay(replayedCloseDay.state, []);
      expect(targetCapital(expired.state, target)).toEqual(
        targetCapital(replayedExpired.state, target),
      );
      expect(targetCapital(expired.state, target)).toMatchObject({
        rounds: [{ status: 'failed' }],
      });
      expect(targetCapital(expired.state, target).activeRoundId).toBeUndefined();

      const repeated = runDay(expired.state, []);
      expect(targetCapital(repeated.state, target)).toEqual(
        targetCapital(expired.state, target),
      );
    },
  );
});

describe('v0.6 funding lifecycle compatibility', () => {
  it('keeps schema-five capital inert and the legacy daily result exact', () => {
    const baseline = createInitialState(60_717, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    baseline.dayOfQuarter = 1;
    for (const rival of baseline.rivals) {
      rival.decision.nextDecisionDay = 1_000_000;
    }
    const projected = structuredClone(baseline);
    const v07 = v07State(70_717);
    const day = currentDay(projected);
    projected.company.capital = acceptedCapital(v07.company.capital!, day, {
      closesDay: day + 2,
      milestoneDeadlineDay: day + 2,
      milestoneThreshold: 1,
    });
    for (const rival of projected.rivals) {
      rival.company.capital = structuredClone(projected.company.capital);
    }
    const capitalBefore = [
      projected.company.capital,
      ...projected.rivals.map((rival) => rival.company.capital),
    ].map((capital) => structuredClone(capital));

    const expected = runDay(baseline, []);
    const actual = runDay(projected, []);

    expect([
      actual.state.company.capital,
      ...actual.state.rivals.map((rival) => rival.company.capital),
    ]).toEqual(capitalBefore);
    expect(withoutCapital(actual.state)).toEqual(expected.state);
    expect({ ...actual, state: withoutCapital(actual.state) }).toEqual(expected);
  });
});

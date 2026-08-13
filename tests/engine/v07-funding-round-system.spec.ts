import { describe, expect, it } from 'vitest';
import { ownershipBreakdown } from '../../src/engine/company/capTable';
import {
  assertValidCompanyCapitalState,
  createFundingRoundSystem,
} from '../../src/engine/company/FundingRoundSystem';
import type {
  CapTable,
  CompanyCapitalState,
  FinanceSnapshot,
  FundingRoundOffer,
  FundingRoundPublication,
  FundingRoundRules,
  GovernanceTerms,
  LiquidationPreference,
  ValuationExplanation,
} from '../../src/engine/company/contracts';
import { priceTermSheet } from '../../src/engine/company/funding';

const STANDARD_PREFERENCE = {
  multiple: 1,
  participation: 'non-participating',
} as const satisfies LiquidationPreference;

const FOUNDER_GOVERNANCE = {
  founderSeats: 1,
  investorSeats: 0,
  independentSeats: 0,
  protectedDecisions: [],
} as const satisfies GovernanceTerms;

const BALANCED_GOVERNANCE = {
  founderSeats: 1,
  investorSeats: 1,
  independentSeats: 1,
  protectedDecisions: ['sale', 'new-financing'],
} as const satisfies GovernanceTerms;

const TEST_RULES = freezeFixture({
  version: 'v0.7',
  maximumRounds: 3,
  maximumOffersPerRound: 4,
  maximumTranchesPerOffer: 4,
  maximumSecurityClasses: 4,
  maximumHoldings: 8,
  maximumAcceptedAgreements: 3,
  maximumRoundSequence: 3,
  maximumBoardSeats: 7,
} as const satisfies FundingRoundRules);

const {
  acceptFundingOffer,
  evaluateFundingTranches,
  expireFundingRound,
  publishFundingOffers,
  startFundingRound,
} = createFundingRoundSystem(TEST_RULES);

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

function founderCapitalState(
  overrides: Partial<CompanyCapitalState> = {},
): CompanyCapitalState {
  return {
    stage: 'founder',
    capTable: founderTable(),
    governance: FOUNDER_GOVERNANCE,
    rounds: [],
    acceptedAgreements: [],
    nextRoundSequence: 1,
    ...overrides,
  };
}

function freezeFixture<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value as Record<string, unknown>)) {
      freezeFixture(child);
    }
    Object.freeze(value);
  }
  return value;
}

function expectDeepFrozen(value: unknown): void {
  if (!value || typeof value !== 'object') return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value as Record<string, unknown>)) {
    expectDeepFrozen(child);
  }
}

function offer(
  table: CapTable,
  roundId: string,
  id: string,
  investorId: string,
  governance: GovernanceTerms = BALANCED_GOVERNANCE,
  stage: FundingRoundOffer['stage'] = 'series-a',
  expiresDay = 30,
): FundingRoundOffer {
  const priced = priceTermSheet(table, {
    id,
    investorId,
    preMoneyValuation: 40_000_000,
    preferredClassId: `${id}-preferred`,
    antiDilution: 'broad-based-weighted-average',
    liquidationPreference: STANDARD_PREFERENCE,
    tranches: [
      {
        id: 'growth',
        investment: 6_000_000,
        condition: {
          kind: 'milestone',
          milestone: {
            metricId: 'mau',
            comparator: 'at-least',
            threshold: 100_000,
            deadlineDay: 35,
          },
        },
      },
      {
        id: 'close',
        investment: 4_000_000,
        condition: { kind: 'on-close' },
      },
    ],
  });
  return {
    ...priced,
    roundId,
    stage,
    governance,
    expiresDay,
  };
}

function preparingRound(): CompanyCapitalState {
  return startFundingRound(founderCapitalState(), {
    openedDay: 10,
    closesDay: 40,
  });
}

function financeSnapshot(
  stage: FinanceSnapshot['stage'] = 'founder',
): FinanceSnapshot {
  return {
    stage,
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

function publication(
  overrides: Partial<FundingRoundPublication> = {},
): FundingRoundPublication {
  return {
    publishedDay: 11,
    snapshot: financeSnapshot(),
    valuation: valuation(),
    ...overrides,
  };
}

function openRound(): CompanyCapitalState {
  const preparing = preparingRound();
  return publishFundingOffers(preparing, [
    offer(
      preparing.capTable,
      'funding-round-0001',
      'zeta-offer',
      'zeta-investor',
    ),
    offer(
      preparing.capTable,
      'funding-round-0001',
      'alpha-offer',
      'alpha-investor',
    ),
  ], publication());
}

function acceptedRound() {
  return acceptFundingOffer(openRound(), 'alpha-offer', {
    day: 20,
    metrics: {},
  });
}

function acceptNextRound(
  source: CompanyCapitalState,
  openedDay: number,
): CompanyCapitalState {
  const preparing = startFundingRound(source, {
    openedDay,
    closesDay: 40,
  });
  const round = preparing.rounds.find(
    ({ id }) => id === preparing.activeRoundId,
  )!;
  const alphaOfferId = `${round.id}-alpha`;
  const open = publishFundingOffers(
    preparing,
    [
      offer(
        preparing.capTable,
        round.id,
        alphaOfferId,
        `${round.stage}-investor-a`,
        BALANCED_GOVERNANCE,
        round.stage,
        openedDay + 6,
      ),
      offer(
        preparing.capTable,
        round.id,
        `${round.id}-zeta`,
        `${round.stage}-investor-z`,
        BALANCED_GOVERNANCE,
        round.stage,
        openedDay + 6,
      ),
    ],
    publication({
      publishedDay: openedDay + 1,
      snapshot: financeSnapshot(source.stage),
    }),
  );
  return acceptFundingOffer(open, alphaOfferId, {
    day: openedDay + 2,
    metrics: {},
  }).state;
}

function relabelOnlyAcceptedRound(
  source: CompanyCapitalState,
  stage: FundingRoundOffer['stage'],
  snapshotStage: FinanceSnapshot['stage'],
): CompanyCapitalState {
  const state = structuredClone(source);
  state.stage = stage;
  const round = state.rounds[0]!;
  round.stage = stage;
  round.offers = round.offers.map((publishedOffer) => ({
    ...publishedOffer,
    stage,
  }));
  round.publication = {
    ...round.publication!,
    snapshot: {
      ...round.publication!.snapshot,
      stage: snapshotStage,
    },
  };
  state.acceptedAgreements[0] = {
    ...state.acceptedAgreements[0]!,
    offer: {
      ...state.acceptedAgreements[0]!.offer,
      stage,
    },
  };
  return state;
}

describe('v0.7 pure funding-round lifecycle', () => {
  it('starts the next stage with one canonical bounded round id', () => {
    const input = freezeFixture(founderCapitalState());
    const before = structuredClone(input);
    const result = startFundingRound(input, {
      openedDay: 10,
      closesDay: 40,
    });

    expect(result).toMatchObject({
      stage: 'founder',
      activeRoundId: 'funding-round-0001',
      nextRoundSequence: 2,
      rounds: [
        {
          id: 'funding-round-0001',
          stage: 'series-a',
          openedDay: 10,
          closesDay: 40,
          offers: [],
          status: 'preparing',
        },
      ],
    });
    expect(input).toEqual(before);
    expectDeepFrozen(result);
    expect(
      startFundingRound(structuredClone(founderCapitalState()), {
        openedDay: 10,
        closesDay: 40,
      }),
    ).toEqual(result);
    expect(() =>
      startFundingRound(result, { openedDay: 50, closesDay: 80 }),
    ).toThrow(/active round/i);
    expect(() =>
      startFundingRound(
        founderCapitalState({ nextRoundSequence: Number.MAX_SAFE_INTEGER }),
        { openedDay: 10, closesDay: 40 },
      ),
    ).toThrow(/sequence.*bounded/i);
    expect(() =>
      startFundingRound(founderCapitalState(), {
        openedDay: 10,
        closesDay: 10,
      }),
    ).toThrow(/close.*after.*open/i);
  });

  it('publishes two or more validated offers in canonical order', () => {
    const preparing = freezeFixture(preparingRound());
    const before = structuredClone(preparing);
    const sourcePublication = publication();
    const published = publishFundingOffers(preparing, [
      offer(
        preparing.capTable,
        'funding-round-0001',
        'zeta-offer',
        'zeta-investor',
      ),
      offer(
        preparing.capTable,
        'funding-round-0001',
        'alpha-offer',
        'alpha-investor',
      ),
    ], sourcePublication);
    const round = published.rounds[0];

    expect(round.status).toBe('open');
    expect(round.offers.map(({ id }) => id)).toEqual([
      'alpha-offer',
      'zeta-offer',
    ]);
    expect(round.offers[0]?.tranches.map(({ id }) => id)).toEqual([
      'close',
      'growth',
    ]);
    expect(round.offers[0]?.governance.protectedDecisions).toEqual([
      'new-financing',
      'sale',
    ]);
    expect(round.publication).toEqual(publication());
    expect(preparing).toEqual(before);
    expectDeepFrozen(published);

    const mutablePublication = sourcePublication as unknown as {
      snapshot: { cash: number };
      valuation: { contributions: Array<{ amount: number }> };
    };
    mutablePublication.snapshot.cash = 1;
    mutablePublication.valuation.contributions[0]!.amount = 1;
    expect(round.publication).toEqual(publication());

    expect(() =>
      publishFundingOffers(
        preparing,
        [
          offer(
            preparing.capTable,
            'funding-round-0001',
            'legacy-alpha',
            'legacy-investor-a',
          ),
          offer(
            preparing.capTable,
            'funding-round-0001',
            'legacy-zeta',
            'legacy-investor-z',
          ),
        ],
      ),
    ).toThrow(/publication.*required/i);

    expect(() =>
      publishFundingOffers(preparing, [
        offer(
          preparing.capTable,
          'funding-round-0001',
          'only-offer',
          'only-investor',
        ),
      ]),
    ).toThrow(/at least two/i);
    expect(() =>
      publishFundingOffers(
        preparing,
        Array.from({ length: 5 }, (_, index) =>
          offer(
            preparing.capTable,
            'funding-round-0001',
            `offer-${index}`,
            `investor-${index}`,
          ),
        ),
      ),
    ).toThrow(/at most 4/i);
    const duplicated = offer(
      preparing.capTable,
      'funding-round-0001',
      'duplicate',
      'investor',
    );
    expect(() =>
      publishFundingOffers(preparing, [duplicated, duplicated]),
    ).toThrow(/duplicate offer/i);
    expect(() =>
      publishFundingOffers(preparing, [
        offer(
          preparing.capTable,
          'another-round',
          'wrong-round',
          'investor-a',
        ),
        offer(
          preparing.capTable,
          'funding-round-0001',
          'valid-offer',
          'investor-b',
        ),
      ]),
    ).toThrow(/round id/i);
    expect(() =>
      publishFundingOffers(preparing, [
        {
          ...offer(
            preparing.capTable,
            'funding-round-0001',
            'expired-offer',
            'investor-a',
          ),
          expiresDay: 41,
        },
        offer(
          preparing.capTable,
          'funding-round-0001',
          'valid-offer',
          'investor-b',
        ),
      ]),
    ).toThrow(/expiry.*round window/i);
    expect(() =>
      publishFundingOffers(preparing, [
        {
          ...offer(
            preparing.capTable,
            'funding-round-0001',
            'bad-board',
            'investor-a',
          ),
          governance: {
            ...BALANCED_GOVERNANCE,
            investorSeats: 8,
          },
        },
        offer(
          preparing.capTable,
          'funding-round-0001',
          'valid-offer',
          'investor-b',
        ),
      ]),
    ).toThrow(/board.*at most 7/i);
  });

  it.each([
    {
      name: 'publication day before the round',
      value: publication({ publishedDay: 9 }),
      hint: /publication day.*round window/i,
    },
    {
      name: 'snapshot stage that does not precede the round stage',
      value: publication({ snapshot: financeSnapshot('series-a') }),
      hint: /snapshot stage.*company stage/i,
    },
    {
      name: 'snapshot fraction outside its bound',
      value: publication({
        snapshot: { ...financeSnapshot(), retention: 1.01 },
      }),
      hint: /retention.*0 to 1/i,
    },
    {
      name: 'snapshot whose weekly users exceed monthly users',
      value: publication({
        snapshot: { ...financeSnapshot(), wau: 200_001 },
      }),
      hint: /WAU.*MAU/i,
    },
    {
      name: 'non-finite snapshot fact',
      value: publication({
        snapshot: { ...financeSnapshot(), cash: Number.NaN },
      }),
      hint: /cash.*finite/i,
    },
    {
      name: 'unordered valuation range',
      value: publication({
        valuation: { ...valuation(), low: 40_000_001 },
      }),
      hint: /valuation range.*ordered/i,
    },
    {
      name: 'valuation trace that does not reconcile',
      value: publication({
        valuation: {
          ...valuation(),
          contributions: [
            {
              source: 'revenue-run-rate',
              label: 'Revenue run rate',
              amount: 29_999_999,
            },
          ],
        },
      }),
      hint: /valuation.*reconcile exactly/i,
    },
  ])('rejects $name', ({ value, hint }) => {
    const preparing = preparingRound();
    expect(() =>
      publishFundingOffers(
        preparing,
        [
          offer(
            preparing.capTable,
            'funding-round-0001',
            'alpha-offer',
            'alpha-investor',
          ),
          offer(
            preparing.capTable,
            'funding-round-0001',
            'zeta-offer',
            'zeta-investor',
          ),
        ],
        value,
      ),
    ).toThrow(hint);
  });

  it('accepts one offer and funds its on-close tranche exactly once', () => {
    const input = freezeFixture(openRound());
    const before = structuredClone(input);
    const result = acceptFundingOffer(input, 'alpha-offer', {
      day: 20,
      metrics: {},
    });
    const round = result.state.rounds[0];
    const agreement = result.state.acceptedAgreements[0];
    const ownership = ownershipBreakdown(result.state.capTable);

    expect(result.cashProceeds).toBe(4_000_000);
    expect(result.fundedTrancheIds).toEqual(['close']);
    expect(result.cancelledTrancheIds).toEqual([]);
    expect(result.state.stage).toBe('series-a');
    expect(result.state.activeRoundId).toBeUndefined();
    expect(result.state.governance).toEqual({
      ...BALANCED_GOVERNANCE,
      protectedDecisions: ['new-financing', 'sale'],
    });
    expect(round).toMatchObject({
      status: 'accepted',
      acceptedOfferId: 'alpha-offer',
      publication: publication(),
    });
    expect(round.offers.map(({ id }) => id)).toEqual([
      'alpha-offer',
      'zeta-offer',
    ]);
    expect(agreement).toMatchObject({
      offer: {
        id: 'alpha-offer',
        roundId: 'funding-round-0001',
      },
      fundedTrancheIds: ['close'],
      cancelledTrancheIds: [],
    });
    expect(
      ownership.positions.find(({ holderId }) => holderId === 'alpha-investor')
        ?.asConvertedShares,
    ).toBe(1_000_000);
    expect(input).toEqual(before);
    expectDeepFrozen(result);
    expect(() =>
      acceptFundingOffer(result.state, 'zeta-offer', {
        day: 21,
        metrics: {},
      }),
    ).toThrow(/no active open round/i);
    expect(() =>
      acceptFundingOffer(openRound(), 'alpha-offer', {
        day: 31,
        metrics: {},
      }),
    ).toThrow(/offer.*expired/i);

    const next = startFundingRound(result.state, {
      openedDay: 50,
      closesDay: 80,
    });
    expect(next.rounds.at(-1)?.stage).toBe('series-b');
  });

  it('rejects an offer acceptance before its durable publication day', () => {
    const open = openRound();

    expect(() =>
      acceptFundingOffer(open, 'alpha-offer', {
        day: 10,
        metrics: {},
      }),
    ).toThrow(/accept.*before.*publication day|publication day.*accept/i);
  });

  it('funds a qualifying milestone once and returns cash for central booking', () => {
    const accepted = freezeFixture(acceptedRound().state);
    const before = structuredClone(accepted);
    const blocked = evaluateFundingTranches(
      accepted,
      'funding-round-0001',
      { day: 25, metrics: { mau: 99_999 } },
    );

    expect(blocked.cashProceeds).toBe(0);
    expect(blocked.fundedTrancheIds).toEqual([]);
    expect(blocked.cancelledTrancheIds).toEqual([]);

    const funded = evaluateFundingTranches(
      blocked.state,
      'funding-round-0001',
      { day: 25, metrics: { mau: 100_000 } },
    );
    const agreement = funded.state.acceptedAgreements[0];

    expect(funded.cashProceeds).toBe(6_000_000);
    expect(funded.fundedTrancheIds).toEqual(['growth']);
    expect(funded.cancelledTrancheIds).toEqual([]);
    expect(agreement?.fundedTrancheIds).toEqual(['close', 'growth']);
    expect(
      ownershipBreakdown(funded.state.capTable).positions.find(
        ({ holderId }) => holderId === 'alpha-investor',
      )?.asConvertedShares,
    ).toBe(2_500_000);

    const repeated = evaluateFundingTranches(
      funded.state,
      'funding-round-0001',
      { day: 26, metrics: { mau: 110_000 } },
    );
    expect(repeated.cashProceeds).toBe(0);
    expect(repeated.fundedTrancheIds).toEqual([]);
    expect(repeated.cancelledTrancheIds).toEqual([]);
    expect(repeated.state).toEqual(funded.state);
    expect(accepted).toEqual(before);
    expectDeepFrozen(blocked);
    expectDeepFrozen(funded);
    expectDeepFrozen(repeated);
  });

  it('rejects an accepted agreement whose terms diverge from its published offer', () => {
    const state = structuredClone(acceptedRound().state);
    const agreement = state.acceptedAgreements[0]!;
    const growth = agreement.offer.tranches.find(({ id }) => id === 'growth')!;
    agreement.offer = {
      ...agreement.offer,
      tranches: agreement.offer.tranches.map((tranche) =>
        tranche.id === growth.id
          ? { ...tranche, investment: tranche.investment + 1 }
          : tranche,
      ),
    };

    expect(() => assertValidCompanyCapitalState(state, TEST_RULES)).toThrow(
      /accepted agreement.*published offer|terms.*match/i,
    );
  });

  it.each([
    {
      name: 'preparing',
      state: (() => {
        const source = preparingRound();
        return {
          ...source,
          rounds: source.rounds.map((round) => ({
            ...round,
            stage: 'series-b' as const,
          })),
        };
      })(),
    },
    {
      name: 'open',
      state: (() => {
        const source = openRound();
        return {
          ...source,
          rounds: source.rounds.map((round) => ({
            ...round,
            stage: 'series-b' as const,
            offers: round.offers.map((publishedOffer) => ({
              ...publishedOffer,
              stage: 'series-b' as const,
            })),
            publication: {
              ...round.publication!,
              snapshot: {
                ...round.publication!.snapshot,
                stage: 'series-a' as const,
              },
            },
          })),
        };
      })(),
    },
  ])('rejects an active $name round that skips the next legal stage', ({ state }) => {
    expect(() => assertValidCompanyCapitalState(state, TEST_RULES)).toThrow(
      /active round stage.*next legal stage.*series-a/i,
    );
  });

  it('rejects an active round after the company reaches growth stage', () => {
    const seriesA = acceptedRound().state;
    const seriesB = acceptNextRound(seriesA, 21);
    const growth = acceptNextRound(seriesB, 24);
    const state: CompanyCapitalState = {
      ...growth,
      rounds: [
        ...growth.rounds,
        {
          id: 'funding-round-0004',
          stage: 'growth',
          openedDay: 30,
          closesDay: 60,
          offers: [],
          status: 'preparing',
        },
      ],
      activeRoundId: 'funding-round-0004',
      nextRoundSequence: 5,
    };
    const growthRules: FundingRoundRules = {
      ...TEST_RULES,
      maximumRounds: 4,
      maximumRoundSequence: 4,
    };

    expect(() => assertValidCompanyCapitalState(state, growthRules)).toThrow(
      /growth.*final supported.*active round|active round.*growth/i,
    );
  });

  it.each([
    { name: 'open', source: openRound() },
    { name: 'accepted', source: acceptedRound().state },
  ])('rejects a durable $name round without publication context', ({ source }) => {
    const state: CompanyCapitalState = {
      ...source,
      rounds: source.rounds.map(({ publication: _publication, ...round }) =>
        round,
      ),
    };

    expect(() => assertValidCompanyCapitalState(state, TEST_RULES)).toThrow(
      /open or accepted round.*publication|publication.*required/i,
    );
  });

  it('rejects durable governance that differs from the latest accepted offer', () => {
    const accepted = acceptedRound().state;
    const state: CompanyCapitalState = {
      ...accepted,
      governance: FOUNDER_GOVERNANCE,
    };

    expect(() => assertValidCompanyCapitalState(state, TEST_RULES)).toThrow(
      /governance.*latest accepted offer/i,
    );
  });

  it('rejects non-founder governance before the first accepted agreement', () => {
    const state = founderCapitalState({ governance: BALANCED_GOVERNANCE });

    expect(() => assertValidCompanyCapitalState(state, TEST_RULES)).toThrow(
      /governance.*founder-only baseline/i,
    );
  });

  it.each([
    {
      name: 'Series B without accepted Series A',
      state: relabelOnlyAcceptedRound(
        acceptedRound().state,
        'series-b',
        'series-a',
      ),
    },
    {
      name: 'growth without accepted Series A and Series B',
      state: relabelOnlyAcceptedRound(
        acceptedRound().state,
        'growth',
        'series-b',
      ),
    },
  ])('rejects accepted $name', ({ state }) => {
    expect(() => assertValidCompanyCapitalState(state, TEST_RULES)).toThrow(
      /accepted funding stage history.*series-a.*series-b.*growth/i,
    );
  });

  it('rejects a non-founder stage when no funding agreement exists', () => {
    const skipped = founderCapitalState({ stage: 'series-b' });

    expect(() => assertValidCompanyCapitalState(skipped, TEST_RULES)).toThrow(
      /company stage.*founder|accepted round/i,
    );
  });

  it('accepts the ordered Series A, Series B, and growth stage history', () => {
    const seriesA = acceptedRound().state;
    const seriesB = acceptNextRound(seriesA, 21);
    const growth = acceptNextRound(seriesB, 24);
    const before = structuredClone(growth);

    expect(() =>
      assertValidCompanyCapitalState(growth, TEST_RULES),
    ).not.toThrow();
    expect(growth.acceptedAgreements.map(({ offer }) => offer.stage)).toEqual([
      'series-a',
      'series-b',
      'growth',
    ]);
    expect(growth).toEqual(before);
  });

  it('allows a failed Series A followed by an accepted Series A retry', () => {
    const firstAttempt = startFundingRound(founderCapitalState(), {
      openedDay: 10,
      closesDay: 20,
    });
    const failed = expireFundingRound(firstAttempt, 21);
    const retried = acceptNextRound(failed, 22);

    expect(() =>
      assertValidCompanyCapitalState(retried, TEST_RULES),
    ).not.toThrow();
    expect(retried.rounds.map(({ stage, status }) => ({ stage, status }))).toEqual([
      { stage: 'series-a', status: 'failed' },
      { stage: 'series-a', status: 'accepted' },
    ]);
  });

  it('atomically rejects a later offer made stale by an older milestone share issue', () => {
    const seriesA = acceptedRound().state;
    const preparingSeriesB = startFundingRound(seriesA, {
      openedDay: 21,
      closesDay: 60,
    });
    const roundId = preparingSeriesB.activeRoundId!;
    const openSeriesB = publishFundingOffers(
      preparingSeriesB,
      [
        offer(
          preparingSeriesB.capTable,
          roundId,
          'series-b-alpha',
          'series-b-investor-a',
          BALANCED_GOVERNANCE,
          'series-b',
          50,
        ),
        offer(
          preparingSeriesB.capTable,
          roundId,
          'series-b-zeta',
          'series-b-investor-z',
          BALANCED_GOVERNANCE,
          'series-b',
          50,
        ),
      ],
      publication({
        publishedDay: 22,
        snapshot: financeSnapshot('series-a'),
      }),
    );
    const fundedOlderMilestone = evaluateFundingTranches(
      openSeriesB,
      'funding-round-0001',
      { day: 25, metrics: { mau: 100_000 } },
    ).state;
    const before = structuredClone(fundedOlderMilestone);

    expect(() =>
      acceptFundingOffer(fundedOlderMilestone, 'series-b-alpha', {
        day: 26,
        metrics: {},
      }),
    ).toThrow(/offer price.*stale.*fully diluted/i);
    expect(fundedOlderMilestone).toEqual(before);
  });

  it('cancels an expired milestone once and never issues its cash or shares', () => {
    const accepted = acceptedRound().state;
    const expired = evaluateFundingTranches(
      accepted,
      'funding-round-0001',
      { day: 36, metrics: { mau: 100_000 } },
    );

    expect(expired.cashProceeds).toBe(0);
    expect(expired.fundedTrancheIds).toEqual([]);
    expect(expired.cancelledTrancheIds).toEqual(['growth']);
    expect(expired.state.acceptedAgreements[0]?.cancelledTrancheIds).toEqual([
      'growth',
    ]);

    const repeated = evaluateFundingTranches(
      expired.state,
      'funding-round-0001',
      { day: 37, metrics: { mau: 200_000 } },
    );
    expect(repeated.cashProceeds).toBe(0);
    expect(repeated.fundedTrancheIds).toEqual([]);
    expect(repeated.cancelledTrancheIds).toEqual([]);
    expect(repeated.state).toEqual(expired.state);
    expect(
      ownershipBreakdown(repeated.state.capTable).positions.find(
        ({ holderId }) => holderId === 'alpha-investor',
      )?.asConvertedShares,
    ).toBe(1_000_000);
  });

  it('fails an unaccepted round after close and is actor-neutral', () => {
    const open = openRound();
    const stillOpen = expireFundingRound(open, 40);
    const failed = expireFundingRound(open, 41);
    const rivalCopy = expireFundingRound(structuredClone(open), 41);

    expect(stillOpen.rounds[0]?.status).toBe('open');
    expect(failed.rounds[0]?.status).toBe('failed');
    expect(failed.rounds[0]?.publication).toEqual(publication());
    expect(failed.activeRoundId).toBeUndefined();
    expect(rivalCopy).toEqual(failed);
    expect(expireFundingRound(failed, 42)).toEqual(failed);
    expect(() =>
      acceptFundingOffer(failed, 'alpha-offer', {
        day: 42,
        metrics: {},
      }),
    ).toThrow(/no active open round/i);
    expectDeepFrozen(failed);
  });
});

describe('v0.7 injected funding-round bounds', () => {
  it('detaches and freezes one explicit versioned rules dependency', () => {
    const rules = structuredClone(TEST_RULES);
    const system = createFundingRoundSystem(rules);
    const expected = system.startFundingRound(founderCapitalState(), {
      openedDay: 10,
      closesDay: 40,
    });

    (rules as { maximumOffersPerRound: number }).maximumOffersPerRound = 1;
    (rules as { maximumRoundSequence: number }).maximumRoundSequence = 99;

    expect(
      system.startFundingRound(founderCapitalState(), {
        openedDay: 10,
        closesDay: 40,
      }),
    ).toEqual(expected);
    expect(Object.isFrozen(system)).toBe(true);
    expect(Object.isFrozen(system.rules)).toBe(true);
    expect(system.rules).toEqual(TEST_RULES);
  });

  it('enforces the injected tranche, cap-table, and agreement limits', () => {
    const system = createFundingRoundSystem(TEST_RULES);
    const preparing = system.startFundingRound(founderCapitalState(), {
      openedDay: 10,
      closesDay: 40,
    });
    const oversized = offer(
      preparing.capTable,
      'funding-round-0001',
      'oversized-offer',
      'investor-a',
    );
    expect(() =>
      system.publishFundingOffers(preparing, [
        {
          ...oversized,
          tranches: [
            ...oversized.tranches,
            ...[1, 2, 3].map((suffix) => ({
              id: `milestone-${suffix}`,
              investment: 1_000_000,
              condition: {
                kind: 'milestone' as const,
                milestone: {
                  metricId: `metric-${suffix}`,
                  comparator: 'at-least' as const,
                  threshold: 1,
                  deadlineDay: 35,
                },
              },
            })),
          ],
        },
        offer(
          preparing.capTable,
          'funding-round-0001',
          'valid-offer',
          'investor-b',
        ),
      ]),
    ).toThrow(/at most 4 tranches/i);

    const tooManyClasses = founderCapitalState({
      capTable: {
        securityClasses: Array.from({ length: 5 }, (_, index) => ({
          id: `common-${index}`,
          kind: 'common' as const,
        })),
        holdings: Array.from({ length: 5 }, (_, index) => ({
          holderId: `founder-${index}`,
          securityClassId: `common-${index}`,
          shares: 1,
        })),
      },
    });
    expect(() =>
      system.startFundingRound(tooManyClasses, {
        openedDay: 10,
        closesDay: 40,
      }),
    ).toThrow(/at most 4 security classes/i);

    const tooManyHoldings = founderCapitalState({
      capTable: {
        securityClasses: [{ id: 'common', kind: 'common' }],
        holdings: Array.from({ length: 9 }, (_, index) => ({
          holderId: `founder-${index}`,
          securityClassId: 'common',
          shares: 1,
        })),
      },
    });
    expect(() =>
      system.startFundingRound(tooManyHoldings, {
        openedDay: 10,
        closesDay: 40,
      }),
    ).toThrow(/at most 8 holdings/i);

    const accepted = acceptedRound().state;
    expect(() =>
      createFundingRoundSystem({
        ...TEST_RULES,
        maximumAcceptedAgreements: 0,
      }).evaluateFundingTranches(accepted, 'funding-round-0001', {
        day: 25,
        metrics: {},
      }),
    ).toThrow(/at most 0 accepted agreements/i);
  });

  it('enforces maximum rounds independently from maximum round sequence', () => {
    const system = createFundingRoundSystem({
      ...TEST_RULES,
      maximumRounds: 1,
      maximumRoundSequence: 3,
    });
    const first = system.startFundingRound(founderCapitalState(), {
      openedDay: 10,
      closesDay: 20,
    });
    const failed = system.expireFundingRound(first, 21);

    expect(() =>
      system.startFundingRound(failed, {
        openedDay: 30,
        closesDay: 40,
      }),
    ).toThrow(/at most 1 funding round/i);
  });

  it('enforces maximum round sequence independently from maximum rounds', () => {
    const system = createFundingRoundSystem({
      ...TEST_RULES,
      maximumRounds: 3,
      maximumRoundSequence: 1,
    });
    const first = system.startFundingRound(founderCapitalState(), {
      openedDay: 10,
      closesDay: 20,
    });
    const failed = system.expireFundingRound(first, 21);

    expect(() =>
      system.startFundingRound(failed, {
        openedDay: 30,
        closesDay: 40,
      }),
    ).toThrow(/sequence.*at most 1/i);
  });

  it('rejects invalid versioned rules at construction', () => {
    expect(() =>
      createFundingRoundSystem({
        ...TEST_RULES,
        version: 'v0.8' as 'v0.7',
      }),
    ).toThrow(/rules version.*v0\.7/i);
    expect(() =>
      createFundingRoundSystem({
        ...TEST_RULES,
        maximumRounds: Number.NaN,
      }),
    ).toThrow(/maximum rounds.*finite/i);
    expect(() =>
      createFundingRoundSystem({
        ...TEST_RULES,
        maximumOffersPerRound: 1,
      }),
    ).toThrow(/maximum offers.*at least 2/i);
  });
});

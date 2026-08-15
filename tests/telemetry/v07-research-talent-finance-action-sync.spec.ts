import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { priceTermSheet } from '../../src/engine/company/funding';
import { createFundingRoundSystem } from '../../src/engine/company/FundingRoundSystem';
import type {
  CompanyCapitalState,
  FundingRoundOffer,
  FundingRoundPublication,
  FundingRoundRules,
  GovernanceTerms,
} from '../../src/engine/company/contracts';
import { V07_RULESET_ID } from '../../src/engine/core/rules';

class MemoryStorage implements Storage {
  readonly #values = new Map<string, string>();

  get length(): number {
    return this.#values.size;
  }

  clear(): void {
    this.#values.clear();
  }

  getItem(key: string): string | null {
    return this.#values.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.#values.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.#values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.#values.set(key, value);
  }
}

const FUNDING_RULES: FundingRoundRules = {
  version: 'v0.7',
  maximumRounds: 3,
  maximumOffersPerRound: 4,
  maximumTranchesPerOffer: 4,
  maximumSecurityClasses: 8,
  maximumHoldings: 32,
  maximumAcceptedAgreements: 3,
  maximumRoundSequence: 9_999,
  maximumBoardSeats: 7,
};

const GOVERNANCE: GovernanceTerms = {
  founderSeats: 1,
  investorSeats: 1,
  independentSeats: 1,
  protectedDecisions: ['new-financing'],
};

function offer(capital: CompanyCapitalState, id: string): FundingRoundOffer {
  return {
    ...priceTermSheet(capital.capTable, {
      id,
      investorId: `${id}-investor`,
      preMoneyValuation: 40_000_000,
      preferredClassId: `${id}-preferred`,
      antiDilution: 'broad-based-weighted-average',
      liquidationPreference: {
        multiple: 1,
        participation: 'non-participating',
      },
      tranches: [
        {
          id: `${id}-close`,
          investment: 4_000_000,
          condition: { kind: 'on-close' },
        },
      ],
    }),
    roundId: 'funding-round-0001',
    stage: 'series-a',
    governance: GOVERNANCE,
    expiresDay: 20,
  };
}

function fundingPublication(): FundingRoundPublication {
  return {
    publishedDay: 1,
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
      cash: 25_000_000,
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

function openRound(capital: CompanyCapitalState): CompanyCapitalState {
  const system = createFundingRoundSystem(FUNDING_RULES);
  const preparing = system.startFundingRound(capital, {
    openedDay: 1,
    closesDay: 30,
  });
  return system.publishFundingOffers(
    preparing,
    [
      offer(preparing, 'alpha-offer'),
      offer(preparing, 'zeta-offer'),
    ],
    fundingPublication(),
  );
}

async function flushSync(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(70_714);
  vi.stubGlobal('localStorage', new MemoryStorage());
  vi.stubGlobal('sessionStorage', new MemoryStorage());
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(undefined, { status: 204 })),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('v0.7 action-time research, talent, and finance telemetry', () => {
  it('persists and syncs round-opening and accepted-offer evidence without a tick', async () => {
    const { useGame } = await import('../../src/ui/store');
    const fetchMock = vi.mocked(fetch);

    useGame.getState().newGame({ rulesetId: V07_RULESET_ID });
    fetchMock.mockClear();
    useGame.getState().act({
      type: 'startFundingRound',
      stage: 'series-a',
    });
    await flushSync();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const opening = JSON.parse(
      String(fetchMock.mock.calls[0]?.[1]?.body),
    ) as {
      payload: {
        fundingEvents: unknown[];
        capitalSnapshots: Array<{
          day: number;
          actorId: string;
          activeRoundId?: string;
        }>;
      };
    };
    expect(opening.payload.fundingEvents).toEqual([]);
    expect(opening.payload.capitalSnapshots).toEqual([
      expect.objectContaining({
        day: 1,
        actorId: 'player',
        activeRoundId: 'funding-round-0001',
      }),
    ]);

    useGame.getState().newGame({ rulesetId: V07_RULESET_ID });
    const openState = structuredClone(useGame.getState().state);
    openState.company.capital = openRound(openState.company.capital!);
    useGame.setState({ state: openState });
    fetchMock.mockClear();
    useGame.getState().act({
      type: 'acceptFunding',
      offerId: 'alpha-offer',
    });
    await flushSync();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const accepted = JSON.parse(
      String(fetchMock.mock.calls[0]?.[1]?.body),
    ) as {
      payload: {
        fundingEvents: Array<{
          kind: string;
          offerId?: string;
          trancheId?: string;
          cashProceeds: number;
          issuedShares: number;
        }>;
        capitalSnapshots: unknown[];
      };
    };
    expect(accepted.payload.fundingEvents).toEqual([
      expect.objectContaining({
        kind: 'offer-accepted',
        offerId: 'alpha-offer',
        trancheId: 'alpha-offer-close',
        cashProceeds: 4_000_000,
        issuedShares: 1_000_000,
      }),
    ]);
    expect(accepted.payload.capitalSnapshots).toHaveLength(1);

    const stored = JSON.parse(
      sessionStorage.getItem('agi-tycoon-telemetry-v1') ?? 'null',
    ) as {
      payload: {
        recoveryBaseCursor: {
          fundingEvents: number;
          capitalSnapshots: number;
        };
      };
    };
    expect(stored.payload.recoveryBaseCursor).toMatchObject({
      fundingEvents: 1,
      capitalSnapshots: 1,
    });
  });
});

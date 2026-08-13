import { describe, expect, it } from 'vitest';
import { AggregateTalentProvider } from '../../../src/engine/talent/AggregateTalentProvider';
import type {
  AggregateTalentDomainState,
  AggregateTalentState,
  TalentDomain,
  TalentProvider,
} from '../../../src/engine/talent/contracts';

const CANONICAL_DOMAINS = [
  'alignment',
  'architectures',
  'automation',
  'data',
  'efficiency',
  'systems',
] as const satisfies readonly TalentDomain[];

const SHUFFLED_DOMAINS: readonly AggregateTalentDomainState[] = [
  {
    domain: 'systems',
    headcount: 3,
    quality: 0.9,
    capacityPerHead: 2,
    salaryPerHeadPerDay: 900,
  },
  {
    domain: 'data',
    headcount: 4,
    quality: 1.1,
    capacityPerHead: 1.5,
    salaryPerHeadPerDay: 800,
  },
  {
    domain: 'automation',
    headcount: 1,
    quality: 1.4,
    capacityPerHead: 3,
    salaryPerHeadPerDay: 1_200,
  },
  {
    domain: 'architectures',
    headcount: 2,
    quality: 1.25,
    capacityPerHead: 2.5,
    salaryPerHeadPerDay: 1_500,
  },
  {
    domain: 'alignment',
    headcount: 5,
    quality: 0.8,
    capacityPerHead: 1,
    salaryPerHeadPerDay: 700,
  },
  {
    domain: 'efficiency',
    headcount: 0,
    quality: 1.3,
    capacityPerHead: 4,
    salaryPerHeadPerDay: 1_100,
  },
];

function aggregateState(
  domains: readonly AggregateTalentDomainState[] = SHUFFLED_DOMAINS,
): AggregateTalentState {
  return {
    providerId: 'aggregate-v1',
    domains: domains.map((domain) => ({ ...domain })),
    pendingHires: [
      {
        id: 'hire-1',
        domain: 'efficiency',
        headcount: 5,
        arrivesDay: 20,
        recruitingCost: 250_000,
      },
    ],
    nextHireSequence: 2,
  };
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) {
    return value;
  }
  for (const key of Reflect.ownKeys(value)) {
    deepFreeze((value as Record<PropertyKey, unknown>)[key]);
  }
  return Object.freeze(value);
}

describe('AggregateTalentProvider', () => {
  it('projects one detached, deep-frozen supply row per domain without counting pending hires', () => {
    const source = deepFreeze(aggregateState());
    const sourceBefore = structuredClone(source);
    const provider: TalentProvider = new AggregateTalentProvider(source);

    const supply = provider.getSupply();

    expect(supply).toEqual([
      { domain: 'alignment', capacity: 5, quality: 0.8 },
      { domain: 'architectures', capacity: 5, quality: 1.25 },
      { domain: 'automation', capacity: 3, quality: 1.4 },
      { domain: 'data', capacity: 6, quality: 1.1 },
      { domain: 'efficiency', capacity: 0, quality: 1.3 },
      { domain: 'systems', capacity: 6, quality: 0.9 },
    ]);
    expect(supply.map((row) => row.domain)).toEqual(CANONICAL_DOMAINS);
    expect(Object.isFrozen(supply)).toBe(true);
    for (const row of supply) {
      expect(Object.isFrozen(row)).toBe(true);
      expect(row).not.toBe(
        source.domains.find((domain) => domain.domain === row.domain),
      );
    }
    expect(source).toEqual(sourceBefore);
  });

  it('is input-order invariant and rejects non-finite or negative domain values', () => {
    const forward = deepFreeze(aggregateState());
    const reversed = deepFreeze(aggregateState([...SHUFFLED_DOMAINS].reverse()));
    const forwardBefore = structuredClone(forward);
    const reversedBefore = structuredClone(reversed);

    expect(new AggregateTalentProvider(forward).getSupply()).toEqual(
      new AggregateTalentProvider(reversed).getSupply(),
    );
    expect(forward).toEqual(forwardBefore);
    expect(reversed).toEqual(reversedBefore);

    const malformedCases: readonly {
      readonly name: string;
      corrupt(state: AggregateTalentState): void;
    }[] = [
      {
        name: 'negative headcount',
        corrupt(state) {
          state.domains[0]!.headcount = -1;
        },
      },
      {
        name: 'non-finite quality',
        corrupt(state) {
          state.domains[0]!.quality = Number.NaN;
        },
      },
      {
        name: 'non-finite capacity per head',
        corrupt(state) {
          state.domains[0]!.capacityPerHead = Number.POSITIVE_INFINITY;
        },
      },
      {
        name: 'negative salary',
        corrupt(state) {
          state.domains[0]!.salaryPerHeadPerDay = -1;
        },
      },
    ];

    for (const malformed of malformedCases) {
      const state = aggregateState();
      malformed.corrupt(state);
      expect(
        () => new AggregateTalentProvider(state).getSupply(),
        malformed.name,
      ).toThrow(/finite non-negative/i);
    }
  });
});

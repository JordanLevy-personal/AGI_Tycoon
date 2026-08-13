import { describe, expect, it } from 'vitest';
import {
  settleTalentDay,
  startAggregateHire,
} from '../../../src/engine/talent/TalentHiringSystem';
import {
  TALENT_DOMAINS,
  type AggregateTalentDomainState,
  type AggregateTalentState,
} from '../../../src/engine/talent/contracts';

const RULES = {
  maximumPendingHires: 4,
  maximumHeadcountPerDomain: 10,
  recruitingDelayDays: 3,
  recruitingCostPerHead: 50_000,
} as const;

const SHUFFLED_DOMAINS: readonly AggregateTalentDomainState[] = [
  {
    domain: 'systems',
    headcount: 2,
    quality: 0.9,
    capacityPerHead: 2,
    salaryPerHeadPerDay: 70,
  },
  {
    domain: 'data',
    headcount: 3,
    quality: 1.1,
    capacityPerHead: 1.5,
    salaryPerHeadPerDay: 200,
  },
  {
    domain: 'automation',
    headcount: 1,
    quality: 1.4,
    capacityPerHead: 3,
    salaryPerHeadPerDay: 150,
  },
  {
    domain: 'architectures',
    headcount: 2,
    quality: 1.25,
    capacityPerHead: 2.5,
    salaryPerHeadPerDay: 100,
  },
  {
    domain: 'alignment',
    headcount: 1,
    quality: 0.8,
    capacityPerHead: 1,
    salaryPerHeadPerDay: 80,
  },
  {
    domain: 'efficiency',
    headcount: 0,
    quality: 1.3,
    capacityPerHead: 4,
    salaryPerHeadPerDay: 120,
  },
];

function talentState(
  overrides: Partial<AggregateTalentState> = {},
): AggregateTalentState {
  return {
    providerId: 'aggregate-v1',
    domains: SHUFFLED_DOMAINS.map((row) => ({ ...row })),
    pendingHires: [
      {
        id: 'aggregate-hire-000001',
        domain: 'systems',
        headcount: 1,
        arrivesDay: 12,
        recruitingCost: 50_000,
      },
    ],
    nextHireSequence: 2,
    ...overrides,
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

function expectDeepFrozen(value: unknown): void {
  if (typeof value !== 'object' || value === null) return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value)) expectDeepFrozen(child);
}

describe('TalentHiringSystem', () => {
  it('starts one bounded pending hire with canonical state and a detached recruiting contribution', () => {
    const source = deepFreeze(talentState());
    const sourceBefore = structuredClone(source);

    const result = startAggregateHire({
      state: source,
      day: 10,
      domain: 'data',
      headcount: 2,
      rules: RULES,
    });

    expect(result.recruitingCashContribution).toBe(-100_000);
    expect(result.state.nextHireSequence).toBe(3);
    expect(result.state.domains.map((row) => row.domain)).toEqual(
      TALENT_DOMAINS,
    );
    expect(result.state.pendingHires).toEqual([
      {
        id: 'aggregate-hire-000001',
        domain: 'systems',
        headcount: 1,
        arrivesDay: 12,
        recruitingCost: 50_000,
      },
      {
        id: 'aggregate-hire-000002',
        domain: 'data',
        headcount: 2,
        arrivesDay: 13,
        recruitingCost: 100_000,
      },
    ]);
    expect(result.state).not.toBe(source);
    expect(result.state.domains).not.toBe(source.domains);
    expect(result.state.pendingHires).not.toBe(source.pendingHires);
    for (const row of result.state.domains) {
      expect(row).not.toBe(
        source.domains.find((sourceRow) => sourceRow.domain === row.domain),
      );
    }
    expectDeepFrozen(result);
    expect(source).toEqual(sourceBefore);
  });

  it('matures due hires once, removes them, and charges salary only for settled headcount', () => {
    const source = deepFreeze(
      talentState({
        pendingHires: [
          {
            id: 'aggregate-hire-000003',
            domain: 'data',
            headcount: 4,
            arrivesDay: 8,
            recruitingCost: 200_000,
          },
          {
            id: 'aggregate-hire-000002',
            domain: 'architectures',
            headcount: 3,
            arrivesDay: 7,
            recruitingCost: 150_000,
          },
        ],
        nextHireSequence: 4,
      }),
    );
    const sourceBefore = structuredClone(source);

    const settled = settleTalentDay({ state: source, day: 7, rules: RULES });

    expect(settled.state.domains.map((row) => row.domain)).toEqual(
      TALENT_DOMAINS,
    );
    expect(
      settled.state.domains.find((row) => row.domain === 'architectures')
        ?.headcount,
    ).toBe(5);
    expect(
      settled.state.domains.find((row) => row.domain === 'data')?.headcount,
    ).toBe(3);
    expect(settled.state.pendingHires).toEqual([
      {
        id: 'aggregate-hire-000003',
        domain: 'data',
        headcount: 4,
        arrivesDay: 8,
        recruitingCost: 200_000,
      },
    ]);
    expect(settled.salaryCashContribution).toBe(-1_470);
    expectDeepFrozen(settled);

    const repeated = settleTalentDay({
      state: settled.state,
      day: 7,
      rules: RULES,
    });
    expect(
      repeated.state.domains.find((row) => row.domain === 'architectures')
        ?.headcount,
    ).toBe(5);
    expect(repeated.salaryCashContribution).toBe(-1_470);
    expect(source).toEqual(sourceBefore);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects invalid requested headcount %s without mutation',
    (headcount) => {
      const source = talentState();
      const sourceBefore = structuredClone(source);

      expect(() =>
        startAggregateHire({
          state: source,
          day: 10,
          domain: 'data',
          headcount,
          rules: RULES,
        }),
      ).toThrow(/positive safe integer/i);
      expect(source).toEqual(sourceBefore);
    },
  );

  it('enforces pending, projected-headcount, sequence, and day bounds without mutation', () => {
    const pendingAtLimit = talentState({
      pendingHires: Array.from({ length: RULES.maximumPendingHires }, (_, index) => ({
        id: `aggregate-hire-${String(index + 1).padStart(6, '0')}`,
        domain: 'systems' as const,
        headcount: 1,
        arrivesDay: 20 + index,
        recruitingCost: RULES.recruitingCostPerHead,
      })),
      nextHireSequence: 5,
    });
    const projectedOverLimit = talentState({
      pendingHires: [
        {
          id: 'aggregate-hire-000001',
          domain: 'data',
          headcount: 4,
          arrivesDay: 12,
          recruitingCost: 200_000,
        },
      ],
    });
    const exhaustedSequence = talentState({
      nextHireSequence: Number.MAX_SAFE_INTEGER,
    });
    const unsafeDay = talentState();

    const cases = [
      {
        state: pendingAtLimit,
        day: 10,
        domain: 'data' as const,
        headcount: 1,
        message: /pending hire limit/i,
      },
      {
        state: projectedOverLimit,
        day: 10,
        domain: 'data' as const,
        headcount: 4,
        message: /headcount limit/i,
      },
      {
        state: exhaustedSequence,
        day: 10,
        domain: 'data' as const,
        headcount: 1,
        message: /sequence/i,
      },
      {
        state: unsafeDay,
        day: Number.MAX_SAFE_INTEGER,
        domain: 'data' as const,
        headcount: 1,
        message: /arrival day/i,
      },
    ];

    for (const entry of cases) {
      const before = structuredClone(entry.state);
      expect(() =>
        startAggregateHire({
          state: entry.state,
          day: entry.day,
          domain: entry.domain,
          headcount: entry.headcount,
          rules: RULES,
        }),
      ).toThrow(entry.message);
      expect(entry.state).toEqual(before);
    }
  });

  it('rejects malformed talent state and rules before either operation mutates input', () => {
    const malformedStates: AggregateTalentState[] = [
      talentState({
        domains: SHUFFLED_DOMAINS.slice(1).map((row) => ({ ...row })),
      }),
      talentState({
        domains: [
          ...SHUFFLED_DOMAINS.map((row) => ({ ...row })),
          { ...SHUFFLED_DOMAINS[0]! },
        ],
      }),
      talentState({
        domains: SHUFFLED_DOMAINS.map((row, index) => ({
          ...row,
          quality: index === 0 ? Number.NaN : row.quality,
        })),
      }),
      talentState({ nextHireSequence: 1.5 }),
      talentState({
        pendingHires: [
          {
            id: 'aggregate-hire-000001',
            domain: 'systems',
            headcount: 1,
            arrivesDay: Number.POSITIVE_INFINITY,
            recruitingCost: 50_000,
          },
        ],
      }),
    ];
    const malformedRules = [
      { ...RULES, maximumPendingHires: -1 },
      { ...RULES, maximumHeadcountPerDomain: 1.5 },
      { ...RULES, recruitingDelayDays: Number.NaN },
      { ...RULES, recruitingCostPerHead: Number.POSITIVE_INFINITY },
    ];

    for (const state of malformedStates) {
      const before = structuredClone(state);
      expect(() =>
        startAggregateHire({
          state,
          day: 10,
          domain: 'data',
          headcount: 1,
          rules: RULES,
        }),
      ).toThrow();
      expect(() => settleTalentDay({ state, day: 10, rules: RULES })).toThrow();
      expect(state).toEqual(before);
    }

    for (const rules of malformedRules) {
      const state = talentState();
      const before = structuredClone(state);
      expect(() =>
        startAggregateHire({
          state,
          day: 10,
          domain: 'data',
          headcount: 1,
          rules,
        }),
      ).toThrow();
      expect(() => settleTalentDay({ state, day: 10, rules })).toThrow();
      expect(state).toEqual(before);
    }
  });
});

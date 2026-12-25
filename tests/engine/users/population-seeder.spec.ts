import { describe, expect, it, vi } from 'vitest';
import {
  createPopulationSeeder,
  type PopulationSeederRules,
  type StablePopulationDraw,
} from '../../../src/engine/users/PopulationSeeder';
import { deepFreeze, expectDeepFrozen } from './fixtures';

const MILLION_SCALE_RULES = {
  maximumCohorts: 256,
  segments: [
    {
      segmentId: 'developers',
      initialUsers: 10_000_000,
      initialVariationFraction: 0.1,
      maximumUsers: 12_000_000,
      organicUsersPerDay: 40_000,
      organicVariationFraction: 0.25,
      initialRelationship: {
        loyalty: 0.2,
        satisfaction: 0.55,
        switchingFriction: 0.15,
      },
      usage: {
        medianTokensPerActiveUser: 120_000,
        tailShape: 1.4,
        maximumTokensPerUser: 2_000_000,
      },
    },
    {
      segmentId: 'enterprise',
      initialUsers: 2_000_000,
      initialVariationFraction: 0.05,
      maximumUsers: 2_100_000,
      organicUsersPerDay: 10_000,
      organicVariationFraction: 0.2,
      initialRelationship: {
        loyalty: 0.35,
        satisfaction: 0.65,
        switchingFriction: 0.3,
      },
      usage: {
        medianTokensPerActiveUser: 500_000,
        tailShape: 0.8,
        maximumTokensPerUser: 5_000_000,
      },
    },
    {
      segmentId: 'massMarket',
      initialUsers: 30_000_000,
      initialVariationFraction: 0.1,
      maximumUsers: 50_000_000,
      organicUsersPerDay: 60_000,
      organicVariationFraction: 0,
      initialRelationship: {
        loyalty: 0.1,
        satisfaction: 0.5,
        switchingFriction: 0.1,
      },
      usage: {
        medianTokensPerActiveUser: 20_000,
        tailShape: 2,
        maximumTokensPerUser: 1_000_000,
      },
    },
  ],
} as const satisfies PopulationSeederRules;

function fixedDraw(value: number): StablePopulationDraw {
  return () => value;
}

describe('v0.6 PopulationSeeder contract', () => {
  it('pins finite segment populations from one seed and stable domain streams', () => {
    const draw = vi.fn<StablePopulationDraw>(fixedDraw(0.75));
    const seeder = createPopulationSeeder(MILLION_SCALE_RULES, draw);

    const market = seeder.seed({ gameSeed: 47, day: 1 });

    expect(market.segmentPopulations).toEqual([
      expect.objectContaining({
        segmentId: 'developers',
        totalUsers: 10_500_000,
        unallocatedUsers: 10_500_000,
      }),
      expect.objectContaining({
        segmentId: 'enterprise',
        totalUsers: 2_050_000,
        unallocatedUsers: 2_050_000,
      }),
      expect.objectContaining({
        segmentId: 'massMarket',
        totalUsers: 31_500_000,
        unallocatedUsers: 31_500_000,
      }),
    ]);
    expect(market.cohorts).toEqual([]);
    expect(market.nextCohortSequence).toBe(1);
    expect(market.maximumCohorts).toBe(256);
    expect(draw).toHaveBeenCalledTimes(3);
    expect(draw.mock.calls.map((call) => call[1])).toEqual([
      'v0.6-user-population-initial',
      'v0.6-user-population-initial',
      'v0.6-user-population-initial',
    ]);
    expect(
      market.segmentPopulations.every(
        (segment) =>
          Number.isSafeInteger(segment.totalUsers) &&
          segment.totalUsers >= 0 &&
          segment.unallocatedUsers === segment.totalUsers,
      ),
    ).toBe(true);
    expectDeepFrozen(market);
  });

  it('adds a finite daily organic population without crossing a segment cap', () => {
    const draw = vi.fn<StablePopulationDraw>(fixedDraw(0.75));
    const seeder = createPopulationSeeder(MILLION_SCALE_RULES, draw);
    const seeded = seeder.seed({ gameSeed: 47, day: 1 });
    const nearCap = {
      ...seeded,
      segmentPopulations: seeded.segmentPopulations.map((segment) =>
        segment.segmentId === 'enterprise'
          ? {
              ...segment,
              totalUsers: 2_099_000,
              unallocatedUsers: 2_099_000,
            }
          : segment,
      ),
    };

    const outcome = seeder.advance({
      gameSeed: 47,
      day: 2,
      market: nearCap,
    });

    expect(outcome.additions).toEqual([
      {
        segmentId: 'developers',
        usersAdded: 45_000,
        populationBefore: 10_500_000,
        populationAfter: 10_545_000,
      },
      {
        segmentId: 'enterprise',
        usersAdded: 1_000,
        populationBefore: 2_099_000,
        populationAfter: 2_100_000,
      },
      {
        segmentId: 'massMarket',
        usersAdded: 60_000,
        populationBefore: 31_500_000,
        populationAfter: 31_560_000,
      },
    ]);
    for (const addition of outcome.additions) {
      expect(addition.populationBefore + addition.usersAdded).toBe(
        addition.populationAfter,
      );
      const before = nearCap.segmentPopulations.find(
        (segment) => segment.segmentId === addition.segmentId,
      )!;
      const after = outcome.market.segmentPopulations.find(
        (segment) => segment.segmentId === addition.segmentId,
      )!;
      expect(after.unallocatedUsers).toBe(
        before.unallocatedUsers + addition.usersAdded,
      );
      expect(after.totalUsers).toBeLessThanOrEqual(
        MILLION_SCALE_RULES.segments.find(
          (segment) => segment.segmentId === addition.segmentId,
        )!.maximumUsers,
      );
    }
    expect(draw).toHaveBeenCalledTimes(6);
    expect(draw.mock.calls.slice(3).map((call) => call[1])).toEqual([
      'v0.6-user-population-organic',
      'v0.6-user-population-organic',
      'v0.6-user-population-organic',
    ]);
    expect(outcome.market.nextCohortSequence).toBe(1);
    expect(outcome.market.maximumCohorts).toBe(256);
    expectDeepFrozen(outcome);
  });

  it('uses a constant number of draws per segment instead of one draw per user', () => {
    const draw = vi.fn<StablePopulationDraw>(fixedDraw(0.5));
    const seeder = createPopulationSeeder(MILLION_SCALE_RULES, draw);
    const seeded = seeder.seed({ gameSeed: 912, day: 1 });

    const { market } = seeder.advance({ gameSeed: 912, day: 2, market: seeded });

    expect(
      market.segmentPopulations.reduce(
        (total, segment) => total + segment.totalUsers,
        0,
      ),
    ).toBeGreaterThan(40_000_000);
    expect(draw).toHaveBeenCalledTimes(
      MILLION_SCALE_RULES.segments.length * 2,
    );
  });

  it('is canonical across rule order and deterministic across save-equivalent replay', () => {
    const canonicalRules = deepFreeze(structuredClone(MILLION_SCALE_RULES));
    const reversedRules = deepFreeze({
      ...structuredClone(MILLION_SCALE_RULES),
      segments: [...MILLION_SCALE_RULES.segments].reverse(),
    });
    const before = structuredClone({ canonicalRules, reversedRules });
    const canonicalSeeder = createPopulationSeeder(canonicalRules);
    const reversedSeeder = createPopulationSeeder(reversedRules);

    const first = canonicalSeeder.seed({ gameSeed: 808, day: 1 });
    const replay = canonicalSeeder.seed({ gameSeed: 808, day: 1 });
    const reordered = reversedSeeder.seed({ gameSeed: 808, day: 1 });
    const otherSeed = canonicalSeeder.seed({ gameSeed: 809, day: 1 });
    const resumed = canonicalSeeder.advance({
      gameSeed: 808,
      day: 77,
      market: deepFreeze(structuredClone(first)),
    });
    const resumedReplay = canonicalSeeder.advance({
      gameSeed: 808,
      day: 77,
      market: deepFreeze(structuredClone(first)),
    });

    expect(replay).toEqual(first);
    expect(reordered).toEqual(first);
    expect(otherSeed.segmentPopulations).not.toEqual(first.segmentPopulations);
    expect(resumedReplay).toEqual(resumed);
    expect({ canonicalRules, reversedRules }).toEqual(before);
    expectDeepFrozen(first);
    expectDeepFrozen(resumed);
  });
});

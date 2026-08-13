import { beforeAll, describe, expect, it, vi } from 'vitest';
import { DAYS_PER_QUARTER, GAME_LENGTH_QUARTERS } from '../../src/engine/constants';
import {
  CURRENT_RULESET_ID,
  LEGACY_V06_RULESET_ID,
  V07_RULESET_ID,
} from '../../src/engine/core/rules';
import { createInitialState } from '../../src/engine/state';
import type { EndingEvaluation } from '../../src/engine/types';
import { advanceTickBatch } from '../../src/ui/tickBatch';
import {
  AUTOPLAY_POLICY_IDS,
  renderAutoplayReport,
  runAutoplay,
  type AutoplayRun,
} from '../../src/harness/autoplay';

const FULL_RUN = GAME_LENGTH_QUARTERS * DAYS_PER_QUARTER;
const FULL_RUN_TIMEOUT_MS = 45_000;

/** What the UI tick loop would do with the same starting state and no input. */
function endingViaTickBatch(seed: number, days: number): {
  ending?: EndingEvaluation;
  day: number;
} {
  let state = {
    ...createInitialState(seed, { rulesetId: LEGACY_V06_RULESET_ID }),
    eventsEnabled: false,
  };
  for (let day = 1; day <= days; day += 1) {
    const batch = advanceTickBatch(state, 1);
    state = batch.final.state;
    if (batch.ending) {
      return { ending: batch.ending, day: batch.final.dayStats.day };
    }
  }
  return { day: days };
}

describe('autoplay policy registry', () => {
  it('exposes every scripted identity plus the degenerate controls', () => {
    expect([...AUTOPLAY_POLICY_IDS].sort()).toEqual([
      'cheap',
      'consumer-flywheel',
      'do-nothing',
      'enterprise',
      'frontier',
      'mediocre',
      'open',
      'privacy-enterprise',
      'starve-inference',
    ]);
  });
});

describe('runAutoplay', { timeout: FULL_RUN_TIMEOUT_MS }, () => {
  it(
    'is deterministic for a given seed and policy',
    () => {
      const first = runAutoplay({
        seed: 3,
        policyId: 'frontier',
        days: FULL_RUN,
        rulesetId: LEGACY_V06_RULESET_ID,
      });
      const second = runAutoplay({
        seed: 3,
        policyId: 'frontier',
        days: FULL_RUN,
        rulesetId: LEGACY_V06_RULESET_ID,
      });

      expect(second.ending).toEqual(first.ending);
      expect(second.endingDay).toEqual(first.endingDay);
      expect(second.quarters).toEqual(first.quarters);
      expect(second.final).toEqual(first.final);
    },
    45_000,
  );

  it('records the config, seed and policy that produced the run', () => {
    const run = runAutoplay({
      seed: 11,
      policyId: 'cheap',
      days: FULL_RUN,
      rulesetId: LEGACY_V06_RULESET_ID,
    });

    expect(run.seed).toBe(11);
    expect(run.policy).toBe('cheap');
    expect(run.config.days).toBe(FULL_RUN);
    expect(run.config.eventsEnabled).toBe(false);
    expect(run.config.rulesetId).toBe(LEGACY_V06_RULESET_ID);
  });

  it('samples a quarterly series with requested and served share', () => {
    const run = runAutoplay({
      seed: 5,
      policyId: 'frontier',
      days: FULL_RUN,
      rulesetId: LEGACY_V06_RULESET_ID,
    });

    expect(run.quarters.length).toBeGreaterThan(0);
    expect(run.quarters.map((sample) => sample.quarter)).toEqual(
      run.quarters.map((_, index) => index + 1),
    );
    for (const sample of run.quarters) {
      expect(sample.day).toBe(sample.quarter * DAYS_PER_QUARTER);
      expect(sample.marketShareRequested).toBeGreaterThanOrEqual(0);
      expect(sample.marketShareRequested).toBeLessThanOrEqual(1);
      expect(sample.marketShareServed).toBeGreaterThanOrEqual(0);
      expect(sample.marketShareServed).toBeLessThanOrEqual(1);
      expect(sample.benchmarkRank).toBeGreaterThanOrEqual(1);
      expect(sample.bestCapability).toBeGreaterThan(0);
      expect(Object.keys(sample.rivalCapabilities).length).toBeGreaterThan(0);
    }
  });

  it('plays to the horizon and reports the terminal ending', () => {
    const run = runAutoplay({
      seed: 2,
      policyId: 'do-nothing',
      days: FULL_RUN,
      rulesetId: LEGACY_V06_RULESET_ID,
    });

    expect(run.endingDay).toBe(FULL_RUN);
    expect(run.ending?.primary).toBe('marketIrrelevance');
    expect(run.final.day).toBe(FULL_RUN);
    expect(run.quarters).toHaveLength(GAME_LENGTH_QUARTERS);
  });

  it('stops the day the engine ends the run', () => {
    const run = runAutoplay({
      seed: 2,
      policyId: 'do-nothing',
      days: FULL_RUN + 500,
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    expect(run.endingDay).toBe(FULL_RUN);
    expect(run.final.day).toBe(FULL_RUN);
  });
});

describe('event deck', () => {
  const SHORT = 4 * DAYS_PER_QUARTER;
  let seed1WithoutDeck: AutoplayRun;
  let seed1WithDeck: AutoplayRun;
  let seed9WithoutDeck: AutoplayRun;
  let seed9WithDeck: AutoplayRun;

  beforeAll(() => {
    seed1WithoutDeck = runAutoplay({
      seed: 1,
      policyId: 'do-nothing',
      days: SHORT,
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    seed1WithDeck = runAutoplay({
      seed: 1,
      policyId: 'do-nothing',
      days: SHORT,
      eventsEnabled: true,
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    seed9WithoutDeck = runAutoplay({
      seed: 9,
      policyId: 'do-nothing',
      days: SHORT,
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    seed9WithDeck = runAutoplay({
      seed: 9,
      policyId: 'do-nothing',
      days: SHORT,
      eventsEnabled: true,
      rulesetId: LEGACY_V06_RULESET_ID,
    });
  }, FULL_RUN_TIMEOUT_MS);

  it('is out of play by default and dealt in on request', () => {
    expect(seed1WithoutDeck.config.eventsEnabled).toBe(false);
    expect(seed1WithDeck.config.eventsEnabled).toBe(true);
  });

  it('is no longer the only thing the seed changes', () => {
    expect(seed9WithDeck.quarters).not.toEqual(seed1WithDeck.quarters);
    // Cycle 0 found that the deck was the seed's only consumer, and this
    // expectation used to assert exactly that, with the note "delete this the
    // day the engine gains stochastic rivals or markets". Cycle 3 is that day:
    // rival cadence and training, segment demand, and GPU restock all draw
    // seeded now, so a sweep with the deck out measures a real spread. The
    // determinism contract itself is pinned above and in
    // `tests/engine/seeded-variance.spec.ts`.
    expect(seed9WithoutDeck.quarters).not.toEqual(seed1WithoutDeck.quarters);
  });
});

describe('headless/UI ending parity', () => {
  it.each([1, 2, 3])(
    'ends seed %i exactly where the tick loop would',
    (seed) => {
      const harness = runAutoplay({
        seed,
        policyId: 'do-nothing',
        days: FULL_RUN,
        rulesetId: LEGACY_V06_RULESET_ID,
      });
      const ui = endingViaTickBatch(seed, FULL_RUN);

      expect(harness.ending).toEqual(ui.ending);
      expect(harness.endingDay).toBe(ui.day);
    },
    45_000,
  );
});

function fixtureRun(
  policy: string,
  seed: number,
  primary: EndingEvaluation['primary'],
  overrides: Partial<AutoplayRun> = {},
): AutoplayRun {
  return {
    config: { days: FULL_RUN, eventsEnabled: false },
    seed,
    policy,
    ending: { primary, achieved: primary === 'frontierLab' ? ['frontierLab'] : [] },
    endingDay: FULL_RUN,
    quarters: [1, 2].map((quarter) => ({
      quarter,
      day: quarter * DAYS_PER_QUARTER,
      cash: 10_000_000 * quarter,
      revenuePerDay: 100_000 * quarter,
      netPerDay: 25_000 * quarter,
      benchmarkRank: quarter,
      pricePerfRank: 3,
      marketShareRequested: 0.1 * quarter,
      marketShareServed: 0.09 * quarter,
      bestCapability: 50 + quarter,
      rivalCapabilities: { FrontierMax: 60 + quarter },
    })),
    final: {
      day: FULL_RUN,
      quarter: GAME_LENGTH_QUARTERS,
      cash: 42_000_000,
      valuation: 90_000_000,
      trust: 55,
      hype: 40,
      ecosystem: 10,
      ownershipFraction: 0.8,
      benchmarkRank: 1,
      pricePerfRank: 3,
      marketShareRequested: 0.2,
      marketShareServed: 0.18,
      bestCapability: 62,
      revenuePerDay: 200_000,
      netPerDay: 50_000,
      rivals: [
        {
          id: 'rival-frontier',
          name: 'FrontierMax',
          strategy: 'frontier',
          capability: 62,
          price: 20,
          cash: 30_000_000,
        },
      ],
    },
    // Cycle 3: every run carries what the shared compute market did.
    compute: {
      spotPriceStart: 60_000,
      spotPricePeak: 84_000,
      spotPriceEnd: 68_000,
      maxLeadTimeDays: 31,
      minAvailableSupply: 120,
      shelfShortDays: 0,
      peakRentPerQuarter: 18_000,
      peakBacklogUnits: 640,
      productionStart: 200,
      productionEnd: 340,
      hyperscalerFleetStart: 720,
      hyperscalerFleetEnd: 910,
      peakHyperscalerUtilization: 0.86,
      playerOrders: 4,
      maxPlayerWaitDays: 52,
    },
    rivalOperations: [],
    anomalies: [],
    ...overrides,
  };
}

describe('renderAutoplayReport', () => {
  const runs: AutoplayRun[] = [
    fixtureRun('frontier', 1, 'efficientUtility', {
      ending: {
        primary: 'efficientUtility',
        achieved: ['frontierLab', 'efficientUtility'],
      },
    }),
    fixtureRun('frontier', 2, 'alsoRan'),
    fixtureRun('do-nothing', 1, 'marketIrrelevance'),
  ];

  it('reports sparse archived runs as v0.6 after the current ruleset advances', async () => {
    vi.resetModules();
    vi.doMock('../../src/engine/core/rules', async (importOriginal) => {
      const actual = await importOriginal<
        typeof import('../../src/engine/core/rules')
      >();
      return { ...actual, CURRENT_RULESET_ID: V07_RULESET_ID };
    });

    try {
      const { renderAutoplayReport: renderWithAdvancedCurrent } = await import(
        '../../src/harness/autoplay'
      );
      const report = renderWithAdvancedCurrent(runs, {
        runstamp: 'ruleset-header',
      });

      expect(
        report.split('\n').filter((line) => line.startsWith('- ruleset:')),
      ).toEqual([`- ruleset: ${LEGACY_V06_RULESET_ID}`]);
    } finally {
      vi.doUnmock('../../src/engine/core/rules');
      vi.resetModules();
    }
  });

  it('reports an explicit v0.7 ruleset exactly', () => {
    const v07Run = fixtureRun('frontier', 3, 'alsoRan', {
      config: {
        days: FULL_RUN,
        eventsEnabled: false,
        rulesetId: V07_RULESET_ID,
        difficultyId: 'challenger',
      },
    });

    const report = renderAutoplayReport([v07Run], {
      runstamp: 'v07-ruleset-header',
    });

    expect(
      report.split('\n').filter((line) => line.startsWith('- ruleset:')),
    ).toEqual([`- ruleset: ${V07_RULESET_ID}`]);
  });

  it('rejects a report that mixes rulesets', () => {
    const v07Run = fixtureRun('frontier', 3, 'alsoRan', {
      config: {
        days: FULL_RUN,
        eventsEnabled: false,
        rulesetId: V07_RULESET_ID,
        difficultyId: 'challenger',
      },
    });

    expect(() =>
      renderAutoplayReport([...runs, v07Run], { runstamp: 'mixed' }),
    ).toThrow(/exactly one ruleset.*v0\.6\.0.*v0\.7\.0/i);
  });

  it('tabulates the headline-ending distribution per policy', () => {
    const report = renderAutoplayReport(runs, { runstamp: '2026-07-27' });

    expect(report).toContain('# Autoplay report');
    expect(report).toContain('2026-07-27');
    expect(report).toContain('## Headline endings');
    expect(report.split('\n')).not.toContain('## Endings');
    // One row per policy, one column per observed headline, counts in cells.
    const frontierRow = report
      .split('\n')
      .find((line) => line.startsWith('| frontier |'));
    expect(frontierRow).toBeDefined();
    expect(frontierRow).toMatch(/\|\s*2\s*\|/); // two runs
    const endingsHeader = report
      .split('\n')
      .find(
        (line) =>
          line.includes('efficientUtility') && line.includes('alsoRan'),
      );
    expect(endingsHeader).toBeDefined();
    expect(report).toContain('marketIrrelevance');
  });

  it('counts every achieved crown and reports each maintained policy target', () => {
    const targetRuns: AutoplayRun[] = [
      fixtureRun('frontier', 1, 'efficientUtility', {
        ending: {
          primary: 'efficientUtility',
          achieved: ['frontierLab', 'efficientUtility'],
        },
      }),
      fixtureRun('cheap', 1, 'frontierLab', {
        ending: {
          primary: 'frontierLab',
          achieved: ['frontierLab', 'efficientUtility'],
        },
      }),
      fixtureRun('open', 1, 'efficientUtility', {
        ending: {
          primary: 'efficientUtility',
          achieved: ['efficientUtility', 'openEcosystem'],
        },
      }),
      fixtureRun('enterprise', 1, 'efficientUtility', {
        ending: {
          primary: 'efficientUtility',
          achieved: ['efficientUtility', 'trustedEnterprise'],
        },
      }),
      fixtureRun('privacy-enterprise', 1, 'efficientUtility', {
        ending: {
          primary: 'efficientUtility',
          achieved: ['efficientUtility', 'trustedEnterprise'],
        },
      }),
      fixtureRun('consumer-flywheel', 1, 'frontierLab', {
        ending: {
          primary: 'frontierLab',
          achieved: ['frontierLab', 'efficientUtility'],
        },
      }),
      fixtureRun('mediocre', 1, 'alsoRan'),
    ];

    const report = renderAutoplayReport(targetRuns, { runstamp: 'x' });

    expect(report).toContain('## Achieved crowns');
    expect(report).toContain(
      '| policy | runs | target crown | target achieved | frontierLab | efficientUtility | openEcosystem | trustedEnterprise |',
    );
    expect(report).toContain(
      '| frontier | 1 | frontierLab | 1/1 (100.0%) | 1 | 1 | 0 | 0 |',
    );
    expect(report).toContain(
      '| open | 1 | openEcosystem | 1/1 (100.0%) | 0 | 1 | 1 | 0 |',
    );
    expect(report).toContain(
      '| privacy-enterprise | 1 | trustedEnterprise | 1/1 (100.0%) | 0 | 1 | 0 | 1 |',
    );
    expect(report).toContain(
      '| consumer-flywheel | 1 | efficientUtility | 1/1 (100.0%) | 1 | 1 | 0 | 0 |',
    );
    expect(report).toContain(
      '| mediocre | 1 | - | - | 0 | 0 | 0 | 0 |',
    );
  });

  it('reports the v0.7 consumer flywheel without a required crown', () => {
    const run = fixtureRun('consumer-flywheel', 1, 'efficientUtility', {
      config: {
        days: FULL_RUN,
        eventsEnabled: false,
        rulesetId: V07_RULESET_ID,
        difficultyId: 'challenger',
      },
      ending: {
        primary: 'efficientUtility',
        achieved: ['efficientUtility'],
      },
    });

    const report = renderAutoplayReport([run], { runstamp: 'v0.7-targets' });
    const achievedSection = report
      .split('## Achieved crowns')[1]!
      .split('## Outcomes')[0]!;

    expect(achievedSection).toContain(
      '| consumer-flywheel | 1 | - | - | 0 | 1 | 0 | 0 |',
    );
  });

  it('keeps target achievement attached to difficulty-prefixed matrix rows', () => {
    const matrixRuns: AutoplayRun[] = [
      fixtureRun('open', 1, 'efficientUtility', {
        config: {
          days: FULL_RUN,
          eventsEnabled: false,
          rulesetId: CURRENT_RULESET_ID,
          difficultyId: 'founder',
        },
        ending: {
          primary: 'efficientUtility',
          achieved: ['efficientUtility', 'openEcosystem'],
        },
      }),
      fixtureRun('open', 1, 'openEcosystem', {
        config: {
          days: FULL_RUN,
          eventsEnabled: false,
          rulesetId: CURRENT_RULESET_ID,
          difficultyId: 'frontier',
        },
        ending: {
          primary: 'openEcosystem',
          achieved: ['openEcosystem'],
        },
      }),
    ];

    const report = renderAutoplayReport(matrixRuns, { runstamp: 'matrix' });

    expect(report).toContain(
      '| founder/open | 1 | openEcosystem | 1/1 (100.0%) | 0 | 1 | 1 | 0 |',
    );
    expect(report).toContain(
      '| frontier/open | 1 | openEcosystem | 1/1 (100.0%) | 0 | 0 | 1 | 0 |',
    );
  });

  it('reports median net/day and median final share per policy', () => {
    const report = renderAutoplayReport(runs, { runstamp: 'x' });

    expect(report).toContain('## Outcomes');
    expect(report).toContain('median net/day');
    expect(report).toContain('median share (served)');
  });

  it('renders a bench-rank trajectory row per policy', () => {
    const report = renderAutoplayReport(runs, { runstamp: 'x' });

    expect(report).toContain('## Bench rank trajectory');
    expect(report).toContain('| Q1 | Q2 |');
    const trajectory = report
      .split('\n')
      .filter((line) => line.startsWith('| frontier |'));
    expect(trajectory.length).toBeGreaterThanOrEqual(2);
  });

  it('is stable for identical inputs so two versions can be diffed', () => {
    expect(renderAutoplayReport(runs, { runstamp: 'x' })).toBe(
      renderAutoplayReport(runs, { runstamp: 'x' }),
    );
  });

  it('renders who held the bench lead and how long the player held it', () => {
    const report = renderAutoplayReport(runs, { runstamp: 'x' });

    expect(report).toContain('## Who held the bench lead');
    expect(report).toContain('median quarters at #1');
  });

  it('renders the labs standing in the producer queue, rivals included', () => {
    const report = renderAutoplayReport(runs, { runstamp: 'x' });

    expect(report).toContain('## Rival GPU orders');
  });
});

/**
 * Difficulty instrumentation (2026-07-28).
 *
 * "I just always go frontier" is a claim about a *trajectory*, not an ending:
 * the frontier identity takes the benchmark lead and nobody ever takes it back.
 * Measuring that needs two numbers the harness did not have — who actually held
 * the lead at each quarter close, and how many quarters the player spent at #1 —
 * plus the missing demand side of the compute queue, which is rivals buying.
 */
describe('difficulty and rival-compute instrumentation', () => {
  let frontierRun: AutoplayRun;

  beforeAll(() => {
    frontierRun = runAutoplay({
      seed: 1,
      policyId: 'frontier',
      days: FULL_RUN,
      rulesetId: LEGACY_V06_RULESET_ID,
    });
  }, FULL_RUN_TIMEOUT_MS);

  it('names the lab holding the benchmark lead at every quarter close', () => {
    expect(frontierRun.quarters.length).toBeGreaterThan(0);
    for (const sample of frontierRun.quarters) {
      expect(typeof sample.benchLeaderLab).toBe('string');
      expect(sample.benchLeaderLab.length).toBeGreaterThan(0);
    }
  });

  it('counts the quarters the player closed at benchmark rank 1', () => {
    expect(frontierRun.final.quartersAtRank1).toBe(
      frontierRun.quarters.filter((sample) => sample.benchmarkRank === 1)
        .length,
    );
  });

  it('records every GPU order a rival lab placed, with its size and day', () => {
    expect(Array.isArray(frontierRun.compute.rivalOrders)).toBe(true);
    for (const order of frontierRun.compute.rivalOrders) {
      expect(order.units).toBeGreaterThan(0);
      expect(order.day).toBeGreaterThan(0);
      expect(order.quarter).toBeGreaterThanOrEqual(1);
      expect(order.lab.length).toBeGreaterThan(0);
    }
  });

  it('reports how each rival lab actually operated: serving, renting, owning', () => {
    expect(frontierRun.rivalOperations.length).toBeGreaterThan(0);
    for (const sample of frontierRun.rivalOperations) {
      expect(sample.lab.length).toBeGreaterThan(0);
      expect(sample.daysWithDemand).toBeGreaterThan(0);
      expect(sample.daysZeroServed).toBeGreaterThanOrEqual(0);
      expect(sample.daysZeroServed).toBeLessThanOrEqual(sample.daysWithDemand);
      expect(sample.peakAutoRentedGpus).toBeGreaterThanOrEqual(0);
      expect(sample.ownedGpusEnd).toBeGreaterThanOrEqual(0);
    }
  });

  it('renders the rival operating table so a run can be read without the JSON', () => {
    const report = renderAutoplayReport(
      [
        runAutoplay({
          seed: 1,
          policyId: 'frontier',
          days: DAYS_PER_QUARTER * 2,
          rulesetId: LEGACY_V06_RULESET_ID,
        }),
      ],
      { runstamp: 'x' },
    );

    expect(report).toContain('## Rival operations');
    expect(report).toContain('auto-rented');
  });

  it('samples queue occupancy for every quarter of the run, not just the first four', () => {
    expect(frontierRun.compute.scarcityByQuarter.length).toBeGreaterThanOrEqual(
      frontierRun.quarters.length,
    );
  });
});

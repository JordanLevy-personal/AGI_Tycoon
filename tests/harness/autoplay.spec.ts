import { describe, expect, it } from 'vitest';
import { DAYS_PER_QUARTER, GAME_LENGTH_QUARTERS } from '../../src/engine/constants';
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

/** What the UI tick loop would do with the same starting state and no input. */
function endingViaTickBatch(seed: number, days: number): {
  ending?: EndingEvaluation;
  day: number;
} {
  let state = { ...createInitialState(seed), eventsEnabled: false };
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
      'do-nothing',
      'enterprise',
      'frontier',
      'mediocre',
      'open',
      'starve-inference',
    ]);
  });
});

describe('runAutoplay', () => {
  it('is deterministic for a given seed and policy', () => {
    const first = runAutoplay({ seed: 3, policyId: 'frontier', days: FULL_RUN });
    const second = runAutoplay({ seed: 3, policyId: 'frontier', days: FULL_RUN });

    expect(second.ending).toEqual(first.ending);
    expect(second.endingDay).toEqual(first.endingDay);
    expect(second.quarters).toEqual(first.quarters);
    expect(second.final).toEqual(first.final);
  });

  it('records the config, seed and policy that produced the run', () => {
    const run = runAutoplay({ seed: 11, policyId: 'cheap', days: FULL_RUN });

    expect(run.seed).toBe(11);
    expect(run.policy).toBe('cheap');
    expect(run.config.days).toBe(FULL_RUN);
    expect(run.config.eventsEnabled).toBe(false);
  });

  it('samples a quarterly series with requested and served share', () => {
    const run = runAutoplay({ seed: 5, policyId: 'frontier', days: FULL_RUN });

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
    const run = runAutoplay({ seed: 2, policyId: 'do-nothing', days: FULL_RUN });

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
    });
    expect(run.endingDay).toBe(FULL_RUN);
    expect(run.final.day).toBe(FULL_RUN);
  });
});

describe('event deck', () => {
  const SHORT = 4 * DAYS_PER_QUARTER;

  it('is out of play by default and dealt in on request', () => {
    expect(
      runAutoplay({ seed: 1, policyId: 'do-nothing', days: SHORT }).config
        .eventsEnabled,
    ).toBe(false);
    expect(
      runAutoplay({
        seed: 1,
        policyId: 'do-nothing',
        days: SHORT,
        eventsEnabled: true,
      }).config.eventsEnabled,
    ).toBe(true);
  });

  it('is no longer the only thing the seed changes', () => {
    const withDeck = (seed: number) =>
      runAutoplay({
        seed,
        policyId: 'do-nothing',
        days: SHORT,
        eventsEnabled: true,
      }).quarters;
    const withoutDeck = (seed: number) =>
      runAutoplay({ seed, policyId: 'do-nothing', days: SHORT }).quarters;

    expect(withDeck(9)).not.toEqual(withDeck(1));
    // Cycle 0 found that the deck was the seed's only consumer, and this
    // expectation used to assert exactly that, with the note "delete this the
    // day the engine gains stochastic rivals or markets". Cycle 3 is that day:
    // rival cadence and training, segment demand, and GPU restock all draw
    // seeded now, so a sweep with the deck out measures a real spread. The
    // determinism contract itself is pinned above and in
    // `tests/engine/seeded-variance.spec.ts`.
    expect(withoutDeck(9)).not.toEqual(withoutDeck(1));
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
      });
      const ui = endingViaTickBatch(seed, FULL_RUN);

      expect(harness.ending).toEqual(ui.ending);
      expect(harness.endingDay).toBe(ui.day);
    },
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
    ...overrides,
  };
}

describe('renderAutoplayReport', () => {
  const runs: AutoplayRun[] = [
    fixtureRun('frontier', 1, 'frontierLab'),
    fixtureRun('frontier', 2, 'alsoRan'),
    fixtureRun('do-nothing', 1, 'marketIrrelevance'),
  ];

  it('tabulates the endings distribution per policy', () => {
    const report = renderAutoplayReport(runs, { runstamp: '2026-07-27' });

    expect(report).toContain('# Autoplay report');
    expect(report).toContain('2026-07-27');
    expect(report).toContain('## Endings');
    // One row per policy, one column per observed ending, counts in cells.
    const frontierRow = report
      .split('\n')
      .find((line) => line.startsWith('| frontier |'));
    expect(frontierRow).toBeDefined();
    expect(frontierRow).toMatch(/\|\s*2\s*\|/); // two runs
    const endingsHeader = report
      .split('\n')
      .find((line) => line.includes('frontierLab') && line.includes('alsoRan'));
    expect(endingsHeader).toBeDefined();
    expect(report).toContain('marketIrrelevance');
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
});

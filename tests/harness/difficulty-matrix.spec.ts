import { describe, expect, it } from 'vitest';
import {
  CURRENT_RULESET_ID,
  type DifficultyId,
} from '../../src/engine/core/rules';
import {
  renderAutoplayReport,
  runAutoplay,
} from '../../src/harness/autoplay';
import { policyById } from '../../src/harness/policies';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';

const DIFFICULTIES = [
  'founder',
  'challenger',
  'frontier',
] as const satisfies readonly DifficultyId[];

describe('autoplay difficulty matrix identity', () => {
  it('records the selected ruleset and difficulty on every run', () => {
    for (const difficultyId of DIFFICULTIES) {
      const run = runAutoplay({
        seed: 23,
        policyId: 'do-nothing',
        days: 1,
        difficultyId,
      });

      expect(run.config).toMatchObject({
        days: 1,
        eventsEnabled: false,
        rulesetId: CURRENT_RULESET_ID,
        difficultyId,
      });
    }
  });

  it('defaults omitted identity to the current Challenger ruleset', () => {
    const run = runAutoplay({ seed: 23, policyId: 'do-nothing', days: 1 });

    expect(run.config).toMatchObject({
      rulesetId: CURRENT_RULESET_ID,
      difficultyId: 'challenger',
    });
  });

  it('starts each matrix cell from its distinct compute opening', () => {
    const runs = DIFFICULTIES.map((difficultyId) =>
      runAutoplay({
        seed: 23,
        policyId: 'do-nothing',
        days: 1,
        difficultyId,
      }),
    );

    expect(runs.map((run) => run.compute.productionStart)).toEqual([137.5, 110, 88]);
    expect(runs.map((run) => run.compute.hyperscalerFleetStart)).toEqual([
      384,
      320,
      273,
    ]);
    expect(new Set(runs.map((run) => JSON.stringify(run.config))).size).toBe(3);
  });

  it('keeps difficulty cells separate in the aggregate report', () => {
    const runs = DIFFICULTIES.map((difficultyId) =>
      runAutoplay({
        seed: 23,
        policyId: 'do-nothing',
        days: 1,
        difficultyId,
      }),
    );
    const report = renderAutoplayReport(runs, { runstamp: 'v0.4-probe' });

    expect(report).toContain('3 difficulties x 1 policy x 1 seed');
    for (const difficultyId of DIFFICULTIES) {
      expect(report).toContain(`${difficultyId}/do-nothing`);
    }
  });

  it('lets an active Frontier lab survive, lose the benchmark lead, and regain it', () => {
    let contestedRuns = 0;
    for (const seed of Array.from({ length: 20 }, (_, index) => index + 1)) {
      const run = runAutoplay({
        seed,
        policyId: 'frontier',
        difficultyId: 'frontier',
      });
      const ranks = run.quarters.map((quarter) => quarter.benchmarkRank);
      const firstLead = ranks.indexOf(1);
      const laterLoss = ranks.findIndex(
        (rank, index) => index > firstLead && rank > 1,
      );
      const regained = ranks.findIndex(
        (rank, index) => index > laterLoss && rank === 1,
      );

      expect(run.ending?.primary).not.toBe('bankrupt');
      expect(run.endingDay).toBe(1080);
      expect(firstLead).toBeGreaterThanOrEqual(0);
      if (laterLoss > firstLead) {
        contestedRuns += 1;
        expect(regained).toBeGreaterThan(laterLoss);
      }
    }
    expect(contestedRuns).toBeGreaterThanOrEqual(15);
  });

  it('rents only the Frontier successor shortfall after protecting the settled serving book', () => {
    let state = createInitialState(1, {
      experimentalEvents: false,
      difficultyId: 'frontier',
    });
    const policy = policyById('frontier');
    let lastDay;

    while (state.quarter < 5) {
      const actions =
        state.dayOfQuarter === 1
          ? policy(state, state.quarter, lastDay)
          : [];
      const result = runDay(state, actions);
      state = result.state;
      lastDay = result.dayStats;
    }

    const successor = policy(state, state.quarter, lastDay).find(
      (action) => action.type === 'startPretrain' && action.name === 'Titan-2',
    );
    expect(successor?.type).toBe('startPretrain');
    if (successor?.type !== 'startPretrain') return;

    const servingNeed = Math.ceil(
      lastDay.gpusServing / Math.max(0.05, 1 - lastDay.degradation),
    );
    const expectedShortfall = Math.max(
      0,
      150 +
        servingNeed -
        state.company.gpus -
        state.company.rentedGpus,
    );
    expect(successor.rentGpusForRun).toBe(expectedShortfall);
    expect(successor.rentGpusForRun).toBeLessThan(150);
  });

  it('gives Founder enough room to recover from the weak opening model', () => {
    const run = runAutoplay({
      seed: 1,
      policyId: 'frontier',
      difficultyId: 'founder',
    });

    expect(run.quarters.slice(0, 3).map((quarter) => quarter.benchmarkRank)).toEqual([
      5, 5, 5,
    ]);
    expect(run.quarters.slice(3).some((quarter) => quarter.benchmarkRank === 1)).toBe(
      true,
    );
    expect(run.ending?.primary).toBe('frontierLab');
  });

  it('turns a long idle opening into financial failure only on Frontier', () => {
    const [founder, challenger, frontier] = DIFFICULTIES.map((difficultyId) =>
      runAutoplay({
        seed: 1,
        policyId: 'do-nothing',
        difficultyId,
      }),
    );

    expect(founder.ending?.primary).toBe('marketIrrelevance');
    expect(challenger.ending?.primary).toBe('marketIrrelevance');
    expect(frontier.ending?.primary).toBe('bankrupt');
    expect(frontier.endingDay).toBeLessThan(1080);
  });
});

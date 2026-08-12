import { describe, expect, it } from 'vitest';
import {
  CURRENT_RULESET_ID,
  type DifficultyId,
} from '../../src/engine/core/rules';
import { isBoardEligible } from '../../src/engine/_market';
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

  it('lets every active Frontier lab survive and regain every observed benchmark loss', () => {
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
        expect(regained).toBeGreaterThan(laterLoss);
      }
    }
  });

  it('backs a Frontier recovery with a later accepted canonical deploy', () => {
    let state = createInitialState(4, {
      experimentalEvents: false,
      difficultyId: 'frontier',
    });
    const policy = policyById('frontier');
    const quarterRanks: Array<{ day: number; rank: number }> = [];
    const acceptedDeploys: Array<{ day: number; modelId: string }> = [];
    let lastDay;

    for (let day = 0; day < 1_080; day += 1) {
      const actions =
        state.dayOfQuarter === 1
          ? policy(state, state.quarter, lastDay)
          : [];
      const result = runDay(state, actions);
      for (const entry of result.actorActions) {
        if (
          entry.actorId === 'player' &&
          entry.outcome === 'accepted' &&
          entry.action.type === 'deploy'
        ) {
          acceptedDeploys.push({
            day: result.dayStats.day,
            modelId: entry.action.modelId,
          });
        }
      }
      if (result.quarterReport) {
        quarterRanks.push({
          day: result.dayStats.day,
          rank: result.quarterReport.benchmarkRank,
        });
      }
      state = result.state;
      lastDay = result.dayStats;
    }

    const firstLead = quarterRanks.findIndex((entry) => entry.rank === 1);
    const recoveryDeploy = acceptedDeploys.find((deploy) =>
      quarterRanks.some(
        (entry, index) =>
          index > firstLead && entry.day < deploy.day && entry.rank > 1,
      ),
    );
    const laterLoss = quarterRanks.reduce(
      (found, entry, index) =>
        index > firstLead &&
        recoveryDeploy !== undefined &&
        entry.day < recoveryDeploy.day &&
        entry.rank > 1
          ? index
          : found,
      -1,
    );
    const regained = quarterRanks.findIndex(
      (entry) =>
        recoveryDeploy !== undefined &&
        entry.day >= recoveryDeploy.day &&
        entry.rank === 1,
    );
    const deployedModel = state.models.find(
      (model) => model.id === recoveryDeploy?.modelId,
    );

    expect(firstLead).toBeGreaterThanOrEqual(0);
    expect(laterLoss).toBeGreaterThan(firstLead);
    expect(recoveryDeploy).toBeDefined();
    expect(deployedModel && isBoardEligible(deployedModel)).toBe(true);
    expect(regained).toBeGreaterThan(laterLoss);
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

import { describe, expect, it } from 'vitest';
import {
  CURRENT_RULESET_ID,
  LEGACY_V06_RULESET_ID,
  type DifficultyId,
} from '../../src/engine/core/rules';
import { DAYS_PER_QUARTER } from '../../src/engine/constants';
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

  it(
    'lets every active Frontier lab survive and regain every observed benchmark loss',
    () => {
      for (const seed of Array.from({ length: 20 }, (_, index) => index + 1)) {
        const run = runAutoplay({
          seed,
          policyId: 'frontier',
          difficultyId: 'frontier',
          rulesetId: LEGACY_V06_RULESET_ID,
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
    },
    450_000,
  );

  it('regains the Frontier benchmark lead after a canonical retirement and successor deploy', () => {
    let state = createInitialState(1, {
      experimentalEvents: false,
      difficultyId: 'frontier',
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const policy = policyById('frontier');
    const quarterRanks: Array<{ day: number; rank: number }> = [];
    const acceptedDeploys: Array<{ day: number; modelId: string }> = [];
    const acceptedDeprecations: Array<{ day: number; modelId: string }> = [];
    let retiredLeaderId: string | undefined;
    let successorModelId: string | undefined;
    let lastDay;

    for (let day = 0; day < 10 * DAYS_PER_QUARTER; day += 1) {
      const modelIdsBefore = new Set(state.models.map((model) => model.id));
      let actions =
        state.dayOfQuarter === 1
          ? policy(state, state.quarter, lastDay)
          : [];
      const absoluteDay =
        (state.quarter - 1) * DAYS_PER_QUARTER + state.dayOfQuarter;
      if (absoluteDay === 4 * DAYS_PER_QUARTER + 1) {
        const leader = state.models
          .filter(
            (model) =>
              model.status === 'serving' || model.status === 'openWeights',
          )
          .sort(
            (left, right) =>
              right.stats.capability - left.stats.capability ||
              left.id.localeCompare(right.id),
          )[0];
        expect(leader).toBeDefined();
        if (leader) {
          retiredLeaderId = leader.id;
          actions = [
            ...actions,
            { type: 'deprecate' as const, modelId: leader.id },
          ];
        }
      }
      const result = runDay(state, actions);
      if (absoluteDay === 4 * DAYS_PER_QUARTER + 1) {
        const successor = result.state.models.find(
          (model) => !modelIdsBefore.has(model.id),
        );
        expect(successor).toBeDefined();
        successorModelId = successor?.id;
      }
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
        if (
          entry.actorId === 'player' &&
          entry.outcome === 'accepted' &&
          entry.action.type === 'deprecate'
        ) {
          acceptedDeprecations.push({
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
    const laterLoss = quarterRanks.findIndex(
      (entry, index) => index > firstLead && entry.rank > 1,
    );
    const regained = quarterRanks.findIndex(
      (entry, index) => index > laterLoss && entry.rank === 1,
    );
    const lossQuarter = quarterRanks[laterLoss];
    const regainQuarter = quarterRanks[regained];
    const retirement = acceptedDeprecations.find(
      (entry) => entry.modelId === retiredLeaderId,
    );
    const recoveryDeploy = acceptedDeploys.find(
      (deploy) =>
        deploy.modelId === successorModelId &&
        lossQuarter !== undefined &&
        regainQuarter !== undefined &&
        deploy.day > lossQuarter.day &&
        deploy.day <= regainQuarter.day,
    );
    const deployedModel = state.models.find(
      (model) => model.id === recoveryDeploy?.modelId,
    );

    expect(firstLead).toBeGreaterThanOrEqual(0);
    expect(retiredLeaderId).toBeDefined();
    expect(successorModelId).toBeDefined();
    expect(retirement?.day).toBe(4 * DAYS_PER_QUARTER + 1);
    expect(laterLoss).toBeGreaterThan(firstLead);
    expect(recoveryDeploy).toBeDefined();
    expect(deployedModel && isBoardEligible(deployedModel)).toBe(true);
    expect(regained).toBeGreaterThan(laterLoss);
    expect(quarterRanks[firstLead]?.day ?? Number.POSITIVE_INFINITY).toBeLessThan(
      retirement?.day ?? Number.NEGATIVE_INFINITY,
    );
    expect(retirement?.day ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(
      lossQuarter?.day ?? Number.NEGATIVE_INFINITY,
    );
    expect(lossQuarter?.day ?? Number.POSITIVE_INFINITY).toBeLessThan(
      recoveryDeploy?.day ?? Number.NEGATIVE_INFINITY,
    );
    expect(recoveryDeploy?.day ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(
      regainQuarter?.day ?? Number.NEGATIVE_INFINITY,
    );
  }, 45_000);

  it('rents only the Frontier successor shortfall after protecting the settled serving book', () => {
    let state = createInitialState(1, {
      experimentalEvents: false,
      difficultyId: 'frontier',
      rulesetId: LEGACY_V06_RULESET_ID,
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

  it('lets the Frontier policy recover from a non-leading Founder opening into a solvent frontier crown', () => {
    const run = runAutoplay({
      seed: 1,
      policyId: 'frontier',
      difficultyId: 'founder',
      rulesetId: LEGACY_V06_RULESET_ID,
    });

    expect(
      run.quarters
        .slice(0, 3)
        .every((quarter) => quarter.benchmarkRank > 1),
    ).toBe(true);
    expect(run.quarters.slice(3).some((quarter) => quarter.benchmarkRank === 1)).toBe(
      true,
    );
    expect(run.endingDay).toBe(1_080);
    expect(run.final.cash).toBeGreaterThan(0);
    expect(run.ending?.achieved).toContain('frontierLab');
  });

  it('keeps idle Founder and Challenger runs solvent but crownless, while Frontier goes bankrupt', () => {
    const [founder, challenger, frontier] = DIFFICULTIES.map((difficultyId) =>
      runAutoplay({
        seed: 1,
        policyId: 'do-nothing',
        difficultyId,
        rulesetId: LEGACY_V06_RULESET_ID,
      }),
    );

    for (const run of [founder, challenger]) {
      expect(run.endingDay).toBe(1_080);
      expect(run.final.cash).toBeGreaterThanOrEqual(0);
      expect(run.ending?.achieved).toEqual([]);
      expect(['alsoRan', 'marketIrrelevance']).toContain(run.ending?.primary);
    }
    expect(frontier.ending?.primary).toBe('bankrupt');
    expect(frontier.endingDay).toBeLessThan(1_080);
    expect(frontier.final.cash).toBeLessThan(0);
    expect(frontier.ending?.achieved).toEqual([]);
  }, 60_000);
});

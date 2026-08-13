import { describe, expect, it } from 'vitest';
import { capabilityFromCompute } from '../../src/engine/_scaling';
import {
  CURRENT_RULESET_ID,
  resolveRuleset,
} from '../../src/engine/core/rules';
import {
  completeModelLabRun,
  explainRichModelDemand,
  prepareModelLabRun,
  recordModelLabProgress,
} from '../../src/engine/modelLab/ModelLaboratory';
import type { ModelSegment } from '../../src/engine/models/contracts';
import type {
  BenchmarkId,
  TrainingPlan,
} from '../../src/engine/training/contracts';

const BENCHMARKS = [
  'knowledge',
  'reasoning',
  'coding',
  'alignment',
] as const satisfies readonly BenchmarkId[];

const PLAN_CASES = [
  {
    expectedSegment: 'developers',
    acquiredSourceId: 'codeArchive',
    plan: {
      id: 'developer-code-plan',
      architectureId: 'developer-transformer',
      parameterCountB: 10,
      tokenBudgetB: 200,
      computeBudgetGpuDays: 1_000,
      dataset: {
        slices: [{ corpusId: 'licensed-code', tokensB: 200 }],
        totalTokensB: 200,
        syntheticShare: 0,
      },
      objectiveWeights: {
        knowledge: 0.2,
        reasoning: 0.25,
        coding: 0.45,
        alignment: 0.1,
      },
      allocationPolicyId: 'weighted-idle',
    },
  },
  {
    expectedSegment: 'enterprise',
    acquiredSourceId: 'publisherDeal',
    plan: {
      id: 'enterprise-trust-plan',
      architectureId: 'audited-dense',
      parameterCountB: 10,
      tokenBudgetB: 200,
      computeBudgetGpuDays: 1_000,
      dataset: {
        slices: [{ corpusId: 'publisher-text', tokensB: 200 }],
        totalTokensB: 200,
        syntheticShare: 0,
      },
      objectiveWeights: {
        knowledge: 0.25,
        reasoning: 0.2,
        coding: 0.1,
        alignment: 0.45,
      },
      allocationPolicyId: 'weighted-idle',
    },
  },
  {
    expectedSegment: 'massMarket',
    acquiredSourceId: 'interactionLogs',
    plan: {
      id: 'mass-market-efficiency-plan',
      architectureId: 'efficient-moe',
      parameterCountB: 10,
      tokenBudgetB: 200,
      computeBudgetGpuDays: 1_000,
      dataset: {
        slices: [{ corpusId: 'conversation-mix', tokensB: 200 }],
        totalTokensB: 200,
        syntheticShare: 0,
      },
      objectiveWeights: {
        knowledge: 0.25,
        reasoning: 0.25,
        coding: 0.2,
        alignment: 0.3,
      },
      allocationPolicyId: 'weighted-idle',
    },
  },
] as const satisfies readonly {
  expectedSegment: ModelSegment;
  acquiredSourceId: string;
  plan: TrainingPlan;
}[];

const rules = resolveRuleset({
  rulesetId: CURRENT_RULESET_ID,
  difficultyId: 'challenger',
});

const compatibilityScalingLaw = {
  estimate(input: {
    computeBudgetGpuDays: number;
    algorithmicEfficiency: number;
    dataQuality: number;
    parameterCountB: number;
  }) {
    return capabilityFromCompute(
      input.computeBudgetGpuDays,
      input.algorithmicEfficiency,
      input.dataQuality,
      input.parameterCountB,
      rules.training,
    );
  },
};

function preparedCase(index: number) {
  const sample = PLAN_CASES[index]!;
  const prepared = prepareModelLabRun({
    actorId: 'player',
    runSequence: index + 1,
    plan: sample.plan,
    acquiredCorpusIds: [sample.acquiredSourceId],
    actorOwnedCorpusEnabled: false,
    algorithmicEfficiency: 1,
    rulesetId: CURRENT_RULESET_ID,
    seed: 1,
    rules: rules.modelLab,
    compatibilityScalingLaw,
  });
  if (!prepared.ok) {
    throw new Error(prepared.messages.join(' '));
  }
  return {
    sample,
    prepared,
    record: recordModelLabProgress(
      prepared.checkpointRecord,
      sample.plan.computeBudgetGpuDays,
      rules.modelLab,
    ),
  };
}

describe('v0.5 production model-laboratory calibration', () => {
  it('makes three production plans rational for three different segments', () => {
    for (const [index, sample] of PLAN_CASES.entries()) {
      const { prepared, record } = preparedCase(index);
      const identity = completeModelLabRun({
        record,
        seed: 42,
        plan: prepared.plan,
        datasetEvidence: prepared.datasetEvidence,
        rulesetId: CURRENT_RULESET_ID,
        rules: rules.modelLab,
      }).identity;
      const explanation = explainRichModelDemand(identity, rules.modelLab);
      const strongest = [...explanation.segments].sort(
        (left, right) => right.strength - left.strength,
      )[0]!;

      expect(strongest.segment).toBe(sample.expectedSegment);
      for (const segment of explanation.segments) {
        expect(segment.strength).toBeCloseTo(
          segment.terms.reduce(
            (product, term) => product * term.multiplier,
            1,
          ),
          10,
        );
      }
    }
  });

  it('covers about 80 percent of a 200-seed headless result set with p10-p90', () => {
    const seedCount = 200;
    const coverage: number[] = [];

    for (const index of PLAN_CASES.keys()) {
      const { prepared, record } = preparedCase(index);
      for (const benchmark of BENCHMARKS) {
        let covered = 0;
        for (let seed = 1; seed <= seedCount; seed += 1) {
          const realized = completeModelLabRun({
            record,
            seed,
            plan: prepared.plan,
            datasetEvidence: prepared.datasetEvidence,
            rulesetId: CURRENT_RULESET_ID,
            rules: rules.modelLab,
          }).identity.benchmarks[benchmark];
          if (
            realized >= prepared.projection.p10[benchmark] &&
            realized <= prepared.projection.p90[benchmark]
          ) {
            covered += 1;
          }
        }
        const ratio = covered / seedCount;
        coverage.push(ratio);
        expect(ratio).toBeGreaterThanOrEqual(0.7);
        expect(ratio).toBeLessThanOrEqual(0.9);
      }
    }

    const meanCoverage =
      coverage.reduce((sum, ratio) => sum + ratio, 0) / coverage.length;
    expect(meanCoverage).toBeCloseTo(rules.modelLab.estimator.range.confidence, 1);
  });
});

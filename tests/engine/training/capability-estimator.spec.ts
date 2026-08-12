import { describe, expect, it } from 'vitest';
import {
  computeOptimalGuidance,
  createCapabilityEstimator,
} from '../../../src/engine/training/CapabilityEstimator';
import { capabilityFromCompute } from '../../../src/engine/_scaling';
import { CURRENT_BASE_RULESET } from '../../../src/engine/core/rules';
import type {
  BenchmarkId,
  BenchmarkVector,
  CompatibilityScalingLaw,
} from '../../../src/engine/training/contracts';
import {
  BENCHMARK_IDS,
  deepFreeze,
  ESTIMATOR_RULES,
  expectDeepFrozen,
  LAB_CAPABILITIES,
  validPlan,
} from './fixtures';

function expectOrderedRange(
  p10: BenchmarkVector,
  p50: BenchmarkVector,
  p90: BenchmarkVector,
): void {
  for (const benchmark of BENCHMARK_IDS satisfies readonly BenchmarkId[]) {
    expect(Number.isFinite(p10[benchmark])).toBe(true);
    expect(Number.isFinite(p50[benchmark])).toBe(true);
    expect(Number.isFinite(p90[benchmark])).toBe(true);
    expect(p10[benchmark]).toBeLessThanOrEqual(p50[benchmark]);
    expect(p50[benchmark]).toBeLessThanOrEqual(p90[benchmark]);
  }
}

describe('v0.5 CapabilityEstimator contract', () => {
  it('returns the same ordered p10, p50, and p90 vectors for the same inputs', () => {
    const estimator = createCapabilityEstimator(ESTIMATOR_RULES);
    const plan = validPlan();

    const first = estimator.estimate(plan, LAB_CAPABILITIES);
    const second = estimator.estimate(plan, LAB_CAPABILITIES);

    expect(second).toEqual(first);
    expectOrderedRange(first.p10, first.p50, first.p90);
    expect(first.confidence).toBeGreaterThan(0);
    expect(first.confidence).toBeLessThanOrEqual(1);
    expect(first.reasons.length).toBeGreaterThan(0);
    for (const reason of first.reasons) {
      expect(reason.code).not.toBe('');
      expect(reason.message.trim().length).toBeGreaterThan(0);
    }
  });

  it('gives inspectable parameter and token guidance for the selected compute budget', () => {
    const plan = validPlan({ parameterCountB: 40, tokenBudgetB: 80 });

    const guidance = computeOptimalGuidance(
      plan,
      ESTIMATOR_RULES.computeOptimal,
    );

    expect(guidance).toMatchObject({
      recommendedParameterCountB: 10,
      recommendedTokenBudgetB: 200,
      parameterStatus: 'high',
      tokenStatus: 'low',
    });
    const explanation = guidance.reasons
      .map((reason) => reason.message.toLowerCase())
      .join(' ');
    expect(explanation).toContain('parameter');
    expect(explanation).toContain('token');
    expect(guidance.reasons.map((reason) => reason.code)).toEqual(
      expect.arrayContaining(['parameter-balance', 'token-balance']),
    );
  });

  it('identifies a plan at the injected compute-optimal reference as balanced', () => {
    const guidance = computeOptimalGuidance(
      validPlan(),
      ESTIMATOR_RULES.computeOptimal,
    );

    expect(guidance).toMatchObject({
      recommendedParameterCountB: 10,
      recommendedTokenBudgetB: 200,
      parameterStatus: 'balanced',
      tokenStatus: 'balanced',
    });
  });

  it('injects the live compatibility scaling law and calibrates the 80% interval inside realization bounds', () => {
    const scalingLaw: CompatibilityScalingLaw = {
      estimate(input) {
        return capabilityFromCompute(
          input.computeBudgetGpuDays,
          input.algorithmicEfficiency,
          input.dataQuality,
          input.parameterCountB,
          CURRENT_BASE_RULESET.training,
        );
      },
    };
    const plan = validPlan({
      objectiveWeights: {
        knowledge: 0.25,
        reasoning: 0.25,
        coding: 0.25,
        alignment: 0.25,
      },
    });
    const lab = { algorithmicEfficiency: 1, dataQuality: 1 };
    const expected = capabilityFromCompute(
      plan.computeBudgetGpuDays,
      lab.algorithmicEfficiency,
      lab.dataQuality,
      plan.parameterCountB,
      CURRENT_BASE_RULESET.training,
    );

    const range = createCapabilityEstimator(
      {
        ...ESTIMATOR_RULES,
        range: { relativeWidth: 0.04, confidence: 0.8 },
      },
      scalingLaw,
    ).estimate(plan, lab);
    const compatibility = (vector: BenchmarkVector) =>
      (vector.knowledge + vector.alignment) / 2;

    expect(compatibility(range.p50)).toBeCloseTo(expected, 6);
    expect(compatibility(range.p10)).toBeCloseTo(expected * 0.96, 6);
    expect(compatibility(range.p90)).toBeCloseTo(expected * 1.04, 6);
    expect(range.confidence).toBe(0.8);
    expect(
      (compatibility(range.p90) - compatibility(range.p10)) / expected,
    ).toBeLessThan(0.1);
  });

  it('discounts useful compute before the logarithmic law for an imbalanced plan', () => {
    const scalingLaw: CompatibilityScalingLaw = {
      estimate(input) {
        return capabilityFromCompute(
          input.computeBudgetGpuDays,
          input.algorithmicEfficiency,
          input.dataQuality,
          input.parameterCountB,
          CURRENT_BASE_RULESET.training,
        );
      },
    };
    const plan = validPlan({
      parameterCountB: 2.5,
      tokenBudgetB: 200,
      objectiveWeights: {
        knowledge: 0.25,
        reasoning: 0.25,
        coding: 0.25,
        alignment: 0.25,
      },
    });
    // Parameter balance is 2.5 / 10 and token balance is one. The geometric
    // balance discount is therefore 0.5. It reduces useful GPU-days before
    // the logarithm; it must not multiply the resulting capability score.
    const expected = capabilityFromCompute(
      plan.computeBudgetGpuDays * 0.5,
      1,
      1,
      plan.parameterCountB,
      CURRENT_BASE_RULESET.training,
    );

    const range = createCapabilityEstimator(
      ESTIMATOR_RULES,
      scalingLaw,
    ).estimate(plan, { algorithmicEfficiency: 1, dataQuality: 1 });
    const compatibility =
      (range.p50.knowledge + range.p50.alignment) / 2;

    expect(compatibility).toBeCloseTo(expected, 6);
    expect(compatibility).toBeGreaterThan(expected * 0.99);
  });

  it('does not mutate inputs and returns deeply immutable evidence', () => {
    const rules = deepFreeze(structuredClone(ESTIMATOR_RULES));
    const plan = deepFreeze(validPlan({ parameterCountB: 20, tokenBudgetB: 120 }));
    const lab = deepFreeze(structuredClone(LAB_CAPABILITIES));
    const before = structuredClone({ rules, plan, lab });
    const estimator = createCapabilityEstimator(rules);

    const range = estimator.estimate(plan, lab);
    const guidance = computeOptimalGuidance(plan, rules.computeOptimal);

    expect({ rules, plan, lab }).toEqual(before);
    expectDeepFrozen(range);
    expectDeepFrozen(guidance);
  });
});

import { describe, expect, it } from 'vitest';
import { createTrainingPlanValidator } from '../../../src/engine/training/TrainingPlanValidator';
import type { TrainingPlan } from '../../../src/engine/training/contracts';
import {
  deepFreeze,
  expectDeepFrozen,
  validPlan,
  validationContext,
} from './fixtures';

describe('v0.5 TrainingPlanValidator contract', () => {
  it('accepts one complete immutable training plan and dataset selection', () => {
    const plan = deepFreeze(validPlan());
    const context = deepFreeze(validationContext('player'));
    const before = structuredClone({ plan, context });

    const result = createTrainingPlanValidator().validate(plan, context);

    expect(result).toEqual({ valid: true, issues: [] });
    expect({ plan, context }).toEqual(before);
    expectDeepFrozen(result);
  });

  it('uses the same validation law for a player and a rival', () => {
    const validator = createTrainingPlanValidator();
    const plans = [
      validPlan(),
      validPlan({
        architectureId: 'unavailable-architecture',
        dataset: {
          slices: [{ corpusId: 'unowned-private-corpus', tokensB: 200 }],
          totalTokensB: 200,
          syntheticShare: 0,
        },
      }),
    ];

    for (const plan of plans) {
      const playerResult = validator.validate(
        plan,
        validationContext('player'),
      );
      const rivalResult = validator.validate(
        plan,
        validationContext('cheapmind'),
      );
      expect(rivalResult).toEqual(playerResult);
    }
  });

  it('rejects a token budget that claims more training data than the selected corpora contain', () => {
    const plan = deepFreeze(
      validPlan({
        tokenBudgetB: 200,
        dataset: {
          slices: [{ corpusId: 'licensed-code', tokensB: 20 }],
          totalTokensB: 20,
          syntheticShare: 0,
        },
      }),
    );
    const before = structuredClone(plan);

    const result = createTrainingPlanValidator().validate(
      plan,
      validationContext('player'),
    );

    expect(result).toEqual({
      valid: false,
      issues: [
        {
          code: 'token-budget-selection-mismatch',
          path: 'tokenBudgetB',
          message:
            'The token budget must equal the selected dataset token total.',
        },
      ],
    });
    expect(plan).toEqual(before);
    expectDeepFrozen(result);
  });

  it('reports every invalid structural or ownership input with stable issue codes', () => {
    const invalid = validPlan({
      architectureId: 'unavailable-architecture',
      parameterCountB: 0,
      tokenBudgetB: -1,
      computeBudgetGpuDays: Number.NaN,
      dataset: {
        slices: [
          { corpusId: 'licensed-code', tokensB: 50 },
          { corpusId: 'licensed-code', tokensB: 20 },
          { corpusId: 'unowned-private-corpus', tokensB: 30 },
        ],
        totalTokensB: 140,
        syntheticShare: 1.2,
      },
      objectiveWeights: {
        knowledge: 0.5,
        reasoning: 0.5,
        coding: 0.5,
        alignment: 0,
      },
      allocationPolicyId: 'unavailable-allocation-policy',
    } satisfies Partial<TrainingPlan>);

    const result = createTrainingPlanValidator().validate(
      invalid,
      validationContext('player'),
    );
    const codes = result.issues.map((issue) => issue.code);

    expect(result.valid).toBe(false);
    expect(codes).toEqual(
      expect.arrayContaining([
        'unknown-architecture',
        'invalid-parameter-count',
        'invalid-token-budget',
        'invalid-compute-budget',
        'duplicate-corpus',
        'unowned-corpus',
        'dataset-total-mismatch',
        'invalid-synthetic-share',
        'objective-weights-not-normalized',
        'unknown-allocation-policy',
      ]),
    );
    expect(new Set(codes).size).toBe(codes.length);
    for (const issue of result.issues) {
      expect(issue.path).not.toBe('');
      expect(issue.message.trim().length).toBeGreaterThan(0);
    }
    expectDeepFrozen(result);
  });
});

import { describe, expect, it } from 'vitest';
import {
  createTrainingCostModel,
  type TrainingCostMarketSnapshot,
  type TrainingCostModel,
} from '../../../src/engine/training/TrainingCostModel';
import {
  deepFreeze,
  expectDeepFrozen,
  validPlan,
} from './fixtures';

const MARKET = {
  opportunityCostPerGpuDayUsd: 125,
  replacementCostPerGpuDayUsd: 25,
} as const satisfies TrainingCostMarketSnapshot;

function quoteForActor(
  model: TrainingCostModel,
  actorId: string,
) {
  return model.quote(validPlan({ id: `${actorId}-plan` }), MARKET);
}

describe('v0.5 TrainingCostModel contract', () => {
  it('quotes inspectable opportunity and replacement costs from the injected market snapshot', () => {
    const model = createTrainingCostModel();
    const plan = deepFreeze(validPlan());
    const market = deepFreeze({ ...MARKET });
    const before = structuredClone({ plan, market });

    const quote = model.quote(plan, market);

    expect(quote).toEqual({
      computeBudgetGpuDays: 1_000,
      opportunityCostUsd: 125_000,
      replacementCostUsd: 25_000,
      totalEconomicCostUsd: 150_000,
    });
    expect({ plan, market }).toEqual(before);
    expectDeepFrozen(quote);
    expect(Object.isFrozen(model)).toBe(true);
  });

  it('uses the same quote law for player and rival plans', () => {
    const model = createTrainingCostModel();

    expect(quoteForActor(model, 'player')).toEqual(
      quoteForActor(model, 'frontiermax'),
    );
  });

  it('returns only finite nonnegative values for invalid or extreme numeric inputs', () => {
    const model = createTrainingCostModel();
    const snapshots: readonly TrainingCostMarketSnapshot[] = [
      {
        opportunityCostPerGpuDayUsd: Number.NaN,
        replacementCostPerGpuDayUsd: Number.POSITIVE_INFINITY,
      },
      {
        opportunityCostPerGpuDayUsd: -10,
        replacementCostPerGpuDayUsd: -20,
      },
      {
        opportunityCostPerGpuDayUsd: Number.MAX_VALUE,
        replacementCostPerGpuDayUsd: Number.MAX_VALUE,
      },
    ];
    const plans = [
      validPlan({ computeBudgetGpuDays: Number.NaN }),
      validPlan({ computeBudgetGpuDays: -1 }),
      validPlan({ computeBudgetGpuDays: Number.MAX_VALUE }),
    ];

    for (const plan of plans) {
      for (const market of snapshots) {
        const quote = model.quote(plan, market);
        for (const value of Object.values(quote)) {
          expect(Number.isFinite(value)).toBe(true);
          expect(value).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });
});

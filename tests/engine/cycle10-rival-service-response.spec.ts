import { describe, expect, it } from 'vitest';
import { DAYS_PER_QUARTER, GPU_RENT_PER_QUARTER } from '../../src/engine/constants';
import {
  RIVAL_SERVICE_DOCTRINES,
  selectRivalServiceResponse,
  type RivalServiceEvidence,
  type RivalServiceResponseInput,
} from '../../src/engine/ai/RivalServiceResponse';
import type { RivalStrategy } from '../../src/engine/types';

function evidence(
  overrides: Partial<RivalServiceEvidence> = {},
): RivalServiceEvidence {
  return {
    day: 20,
    demandTokens: 12_500,
    degradation: 0.2,
    revenueToday: 20_000,
    freeGpus: 100,
    gpusServing: 100,
    ...overrides,
  };
}

function input(
  overrides: Partial<RivalServiceResponseInput> = {},
): RivalServiceResponseInput {
  return {
    day: 21,
    strategy: 'cheap',
    currentRentedGpus: 16,
    servingModel: { id: 'cheap-serving', price: 1.5 },
    trainingRuns: [],
    eligibleResearchNodeIds: [],
    evidence: evidence(),
    ...overrides,
  };
}

describe('Cycle 10 rival service response', () => {
  it('uses only causal prior-day evidence', () => {
    expect(
      selectRivalServiceResponse(input({ evidence: evidence({ day: 21 }) })),
    ).toMatchObject({
      actions: [],
      ruleId: 'no-causal-evidence',
    });
    expect(
      selectRivalServiceResponse(input({ evidence: evidence({ day: 22 }) })),
    ).toMatchObject({
      actions: [],
      ruleId: 'no-causal-evidence',
    });
    expect(
      selectRivalServiceResponse(input({ evidence: undefined })),
    ).toMatchObject({
      actions: [],
      ruleId: 'no-causal-evidence',
    });
  });

  it('does nothing while service is healthy or an apparent outage is not capacity-saturated', () => {
    expect(
      selectRivalServiceResponse(
        input({ evidence: evidence({ degradation: 0.049 }) }),
      ),
    ).toMatchObject({
      actions: [],
      ruleId: 'healthy-service',
    });
    expect(
      selectRivalServiceResponse(
        input({
          evidence: evidence({
            degradation: 0.2,
            freeGpus: 100,
            gpusServing: 70,
          }),
        }),
      ),
    ).toMatchObject({
      actions: [],
      ruleId: 'outage-not-saturated',
    });
  });

  it('includes the 5% outage and 98% saturation boundaries', () => {
    const dailyRent = GPU_RENT_PER_QUARTER / DAYS_PER_QUARTER;
    const response = selectRivalServiceResponse(
      input({
        evidence: evidence({
          degradation: 0.05,
          freeGpus: 100,
          gpusServing: 98,
          revenueToday: 98 * dailyRent * 1.1,
        }),
      }),
    );

    expect(response).toMatchObject({
      actions: [{ type: 'setRentedGpus', count: 20 }],
      ruleId: 'profitable-capacity-recovery',
    });
    expect(
      selectRivalServiceResponse(
        input({
          evidence: evidence({
            degradation: 0.05,
            freeGpus: 100,
            gpusServing: 97.9,
            revenueToday: 30_000,
          }),
        }),
      ),
    ).toMatchObject({
      actions: [],
      ruleId: 'outage-not-saturated',
    });
  });

  it('treats revenue per serving GPU at 1.10x daily rent as profitable capacity', () => {
    const dailyRent = GPU_RENT_PER_QUARTER / DAYS_PER_QUARTER;
    const response = selectRivalServiceResponse(
      input({
        strategy: 'enterprise',
        currentRentedGpus: 24,
        evidence: evidence({
          degradation: 0.2,
          revenueToday: 100 * dailyRent * 1.1,
          gpusServing: 100,
          freeGpus: 100,
        }),
        trainingRuns: [{ id: 'run-1', autoReserve: false }],
        eligibleResearchNodeIds: ['quantization'],
      }),
    );

    expect(response).toMatchObject({
      ruleId: 'profitable-capacity-recovery',
      evidenceDay: 20,
    });
    expect(response.actions).toHaveLength(1);
    expect(response.actions[0]).toEqual({
      type: 'setRentedGpus',
      count: 48,
    });
  });

  it('uses distinct doctrine caps instead of one universal profitable-outage script', () => {
    const strategies: RivalStrategy[] = [
      'frontier',
      'cheap',
      'open',
      'enterprise',
    ];
    const rentalTargets = strategies.map((strategy) => {
      const response = selectRivalServiceResponse(
        input({
          strategy,
          currentRentedGpus: 10,
          evidence: evidence({
            degradation: 0.5,
            revenueToday: 30_000,
          }),
        }),
      );
      return {
        strategy,
        target:
          response.actions[0]?.type === 'setRentedGpus'
            ? response.actions[0].count
            : undefined,
      };
    });

    expect(rentalTargets).toEqual([
      { strategy: 'frontier', target: 42 },
      { strategy: 'cheap', target: 18 },
      { strategy: 'open', target: 22 },
      { strategy: 'enterprise', target: 34 },
    ]);
    expect(Object.keys(RIVAL_SERVICE_DOCTRINES).sort()).toEqual(
      [...strategies].sort(),
    );
  });

  it('repairs an unprofitable Cheap outage without renting more', () => {
    const frozen = Object.freeze(
      input({
        trainingRuns: Object.freeze([
          Object.freeze({ id: 'manual-run', autoReserve: false }),
          Object.freeze({ id: 'already-auto', autoReserve: true }),
        ]),
        eligibleResearchNodeIds: Object.freeze([
          'quantization',
          'speculativeDecoding',
        ]),
        evidence: Object.freeze(
          evidence({
            revenueToday: 5_000,
          }),
        ),
      }),
    );

    const response = selectRivalServiceResponse(frozen);

    expect(response).toMatchObject({
      ruleId: 'unprofitable-service-repair',
      evidenceDay: 20,
    });
    expect(
      response.actions.some((action) => action.type === 'setRentedGpus'),
    ).toBe(false);
    expect(response.actions).toContainEqual({
      type: 'setTrainingAutoReserve',
      runId: 'manual-run',
      autoReserve: true,
    });
    expect(response.actions).not.toContainEqual({
      type: 'setTrainingAutoReserve',
      runId: 'already-auto',
      autoReserve: true,
    });
    expect(response.actions).toContainEqual({
      type: 'setResearchFocus',
      nodeId: 'quantization',
    });

    const priceAction = response.actions.find(
      (action) => action.type === 'setPrice',
    );
    expect(priceAction).toBeDefined();
    if (priceAction?.type === 'setPrice') {
      expect(priceAction.modelId).toBe('cheap-serving');
      expect(priceAction.price).toBeGreaterThan(1.5);
      expect(priceAction.price / 1.5 - 1).toBeLessThanOrEqual(0.15 + 1e-12);
    }

    expect(frozen).toEqual(input({
      trainingRuns: [
        { id: 'manual-run', autoReserve: false },
        { id: 'already-auto', autoReserve: true },
      ],
      eligibleResearchNodeIds: [
        'quantization',
        'speculativeDecoding',
      ],
      evidence: evidence({ revenueToday: 5_000 }),
    }));
  });

  it('does not repeat an already-active inference focus', () => {
    const response = selectRivalServiceResponse(
      input({
        currentResearchFocusNodeId: 'quantization',
        eligibleResearchNodeIds: ['quantization', 'speculativeDecoding'],
        evidence: evidence({ revenueToday: 5_000 }),
      }),
    );

    expect(response.actions).not.toContainEqual({
      type: 'setResearchFocus',
      nodeId: 'quantization',
    });
    expect(response.actions).toContainEqual({
      type: 'setResearchFocus',
      nodeId: 'speculativeDecoding',
    });
  });
});

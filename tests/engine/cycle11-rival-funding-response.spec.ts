import { describe, expect, it } from 'vitest';
import {
  DISTRESSED_RUNWAY_QUARTERS,
  selectRivalFundingResponse,
  type RivalFundingQuarterEvidence,
  type RivalFundingResponseInput,
} from '../../src/engine/ai/RivalFundingResponse';
import type {
  FundingOffer,
  RivalStrategy,
} from '../../src/engine/types';

const OFFER: FundingOffer = {
  amount: 6_000_000,
  equityFraction: 0.15,
  valuation: 40_000_000,
  downRound: false,
};

function evidence(
  overrides: Partial<RivalFundingQuarterEvidence> = {},
): RivalFundingQuarterEvidence {
  return {
    quarter: 2,
    closedDay: 180,
    realizedNet: -2_000_000,
    netBurn: 2_000_000,
    runwayQuarters: 2.5,
    ...overrides,
  };
}

function input(
  overrides: Partial<RivalFundingResponseInput> = {},
): RivalFundingResponseInput {
  return {
    day: 181,
    quarter: 3,
    strategy: 'cheap',
    cash: 5_000_000,
    pendingOffer: OFFER,
    priorQuarter: evidence(),
    ...overrides,
  };
}

describe('Cycle 11 rival funding response', () => {
  it('holds when no pending offer can be accepted', () => {
    expect(
      selectRivalFundingResponse(input({ pendingOffer: undefined })),
    ).toMatchObject({
      actions: [],
      ruleId: 'no-pending-offer',
    });
  });

  it('never uses same-day, current-quarter, stale, or future evidence', () => {
    const invalidEvidence = [
      evidence({ closedDay: 181 }),
      evidence({ quarter: 3, closedDay: 180 }),
      evidence({ quarter: 1, closedDay: 90 }),
      evidence({ quarter: 4, closedDay: 270 }),
    ];

    for (const priorQuarter of invalidEvidence) {
      expect(
        selectRivalFundingResponse(input({ priorQuarter })),
      ).toMatchObject({
        actions: [],
        ruleId: 'no-causal-quarter-evidence',
      });
    }
  });

  it('accepts only the canonical funding action below three quarters of runway', () => {
    const response = selectRivalFundingResponse(input());

    expect(response).toMatchObject({
      actions: [{ type: 'acceptFunding' }],
      ruleId: 'runway-distress-accept',
      evidenceDay: 180,
      evidenceQuarter: 2,
      runwayQuarters: 2.5,
    });
    expect(response.actions).toHaveLength(1);
  });

  it('holds an offer at the exact three-quarter boundary or with higher runway', () => {
    expect(DISTRESSED_RUNWAY_QUARTERS).toBe(3);
    for (const runwayQuarters of [3, 8]) {
      expect(
        selectRivalFundingResponse(
          input({
            priorQuarter: evidence({ runwayQuarters }),
          }),
        ),
      ).toMatchObject({
        actions: [],
        ruleId: 'adequate-runway-hold',
        runwayQuarters,
      });
    }
  });

  it('holds a profitable prior-quarter offer while cash remains positive', () => {
    expect(
      selectRivalFundingResponse(
        input({
          priorQuarter: evidence({
            realizedNet: 1_000_000,
            netBurn: 0,
            runwayQuarters: null,
          }),
        }),
      ),
    ).toMatchObject({
      actions: [],
      ruleId: 'profitable-quarter-hold',
      runwayQuarters: null,
    });
  });

  it('accepts when starting cash is exhausted even without a usable quarter book', () => {
    const response = selectRivalFundingResponse(
      input({
        cash: 0,
        priorQuarter: undefined,
      }),
    );

    expect(response).toMatchObject({
      actions: [{ type: 'acceptFunding' }],
      ruleId: 'cash-distress-accept',
    });
  });

  it('does not invent different survival thresholds for rival strategies', () => {
    const strategies: RivalStrategy[] = [
      'frontier',
      'cheap',
      'open',
      'enterprise',
    ];

    for (const strategy of strategies) {
      const response = selectRivalFundingResponse(
        input({
          strategy,
          priorQuarter: evidence({ runwayQuarters: 2.99 }),
        }),
      );
      expect(response.actions).toEqual([{ type: 'acceptFunding' }]);
      expect(response.ruleId).toBe('runway-distress-accept');
      expect(response.rationale).toContain(strategy);
    }
  });

  it('is deterministic and does not mutate frozen evidence or offers', () => {
    const frozen = Object.freeze(
      input({
        pendingOffer: Object.freeze({ ...OFFER }),
        priorQuarter: Object.freeze(evidence()),
      }),
    );
    const before = structuredClone(frozen);

    const first = selectRivalFundingResponse(frozen);
    const second = selectRivalFundingResponse(frozen);

    expect(first).toEqual(second);
    expect(frozen).toEqual(before);
    expect(first.actions).not.toBe(second.actions);
  });
});

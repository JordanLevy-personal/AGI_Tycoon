import { describe, expect, it } from 'vitest';
import { REFERENCE_PARAMS_B } from '../../src/engine/constants';
import { applyActions } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import {
  buildGuidanceBriefModel,
} from '../../src/ui/guidanceBriefModel';

describe('Cycle 12 shared guidance brief model', () => {
  it('uses the concrete opening move only for a truly fresh no-focus run', () => {
    const state = createInitialState(12);

    const model = buildGuidanceBriefModel({ state });

    expect(model).toMatchObject({
      focus: undefined,
      guide: undefined,
      decision: {
        id: 'opening-start-pretrain',
        signals: { training: 'idle' },
      },
    });
  });

  it('recognizes active training in a progressed no-focus run', () => {
    const state = applyActions(createInitialState(12), [
      {
        type: 'startPretrain',
        name: 'Atlas',
        targetGpuDays: 1_000,
        reservedGpus: 50,
        paramsB: REFERENCE_PARAMS_B,
      },
    ]).state;

    const model = buildGuidanceBriefModel({ state });

    expect(model).toMatchObject({
      focus: undefined,
      guide: undefined,
      decision: {
        id: 'monitor-active-training',
        signals: { training: 'active' },
      },
    });
    expect(model.decision.instruction).toContain('Atlas');
  });

  it('does not resurrect opening guidance for a progressed legacy save', () => {
    const state = createInitialState(12);
    state.quarter = 4;
    state.dayOfQuarter = 45;

    const model = buildGuidanceBriefModel({ state });

    expect(model.decision).toMatchObject({
      id: 'review-position',
      signals: { training: 'idle' },
    });
  });

  it('returns the selected guide and its context-sensitive decision together', () => {
    const state = createInitialState(12);

    const model = buildGuidanceBriefModel({
      state,
      focus: 'enterprise',
    });

    expect(model.focus).toBe('enterprise');
    expect(model.guide).toMatchObject({
      focus: 'enterprise',
      label: 'Trusted Enterprise',
    });
    expect(model.decision).toMatchObject({
      id: 'enterprise-provenance',
      target: { tab: 'research', control: 'publisherDeal' },
    });
  });
});

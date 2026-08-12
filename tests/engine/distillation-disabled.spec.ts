import { afterEach, describe, expect, it } from 'vitest';
import {
  DISTILLATION_ENABLED,
  REFERENCE_PARAMS_B,
} from '../../src/engine/constants';
import { buildQuarterDecision } from '../../src/engine/guidance/decisionAdvisor';
import { buildFocusGuide } from '../../src/engine/guidance/focusGuide';
import type { GuidanceContext } from '../../src/engine/guidance/types';
import { createInitialState } from '../../src/engine/state';
import {
  __setDistillationEnabled,
  __resetFeatureFlags,
  isDistillationEnabled,
} from '../../src/engine/featureFlags';
import { advanceResearchBy, canFocus } from '../../src/engine/_research';
import { applyActions, applyRivalActions } from '../../src/engine/simulation';
import type { PlayerAction, ResearchState } from '../../src/engine/types';
import { makeCompany, makeModel, makeRival, makeState } from './fixtures';

// Jordan, 2026-07-28: a distilled student reaches ~90-95% of its teacher at a
// quarter of the serving cost once the RL upgrades land, which puts it on the
// price/performance frontier for free and turns every other identity into a
// worse version of the cheap one. Distillation is OFF this build until the
// espionage rework lands (docs/ideas.md, "Distillation rework: espionage
// distillation"). The mechanic stays in the engine, unreachable — these are the
// contracts for "unreachable", and for the flag flip that brings it back.

const REJECTION = /distillation is disabled pending rework/i;

function stateWithTeacher() {
  return makeState({
    models: [makeModel({ id: 'm1', status: 'serving', investedPretrainCompute: 3_000 })],
    research: {
      focusNodeId: undefined,
      queue: [],
      budgetPerQuarter: 0,
      progress: {},
      unlocked: ['rlhfStack', 'distillation'],
      multipliers: {
        algoEfficiency: 1,
        inferenceThroughput: 1,
        dataQuality: 1,
        postTrainHeadroom: 0.25,
      },
    },
  });
}

const DISTILL: PlayerAction = {
  type: 'distill',
  sourceModelId: 'm1',
  name: 'Mini',
};

afterEach(() => {
  __resetFeatureFlags();
});

describe('the build flag', () => {
  it('ships with distillation off', () => {
    expect(DISTILLATION_ENABLED).toBe(false);
    expect(isDistillationEnabled()).toBe(false);
  });
});

describe('the distill action while disabled', () => {
  it('is rejected even for a lab that already holds the unlock', () => {
    const result = applyActions(stateWithTeacher(), [DISTILL]);

    expect(result.warnings.some((warning) => REJECTION.test(warning))).toBe(true);
    expect(result.state.models.map((model) => model.name)).toEqual(['Nova-1']);
    expect(result.state.trainingRuns).toEqual([]);
    expect(result.actorActions[0]?.outcome).toBe('rejected');
  });

  it('is rejected for a rival on exactly the same terms', () => {
    const research: ResearchState = {
      focusNodeId: undefined,
      queue: [],
      budgetPerQuarter: 0,
      progress: {},
      unlocked: ['rlhfStack', 'distillation'],
      multipliers: {
        algoEfficiency: 1,
        inferenceThroughput: 1,
        dataQuality: 1,
        postTrainHeadroom: 0.25,
      },
    };
    const rival = makeRival({
      id: 'cheap-rival',
      company: makeCompany({ cash: 20_000_000, gpus: 100 }),
      models: [makeModel({ id: 'm1', status: 'serving', investedPretrainCompute: 3_000 })],
      research,
    });
    const state = makeState({ rivals: [rival] });

    const result = applyRivalActions(state, rival.id, [DISTILL]);
    const updated = result.state.rivals.find((entry) => entry.id === rival.id);

    expect(result.actorActions[0]?.outcome).toBe('rejected');
    expect(result.actorActions[0]?.reason).toMatch(REJECTION);
    expect(updated?.trainingRuns).toEqual([]);
    expect(updated?.models).toHaveLength(1);
  });

  it('runs again the moment the flag flips — the mechanic is parked, not deleted', () => {
    __setDistillationEnabled(true);
    const result = applyActions(stateWithTeacher(), [DISTILL]);

    expect(result.warnings).toEqual([]);
    expect(result.actorActions[0]?.outcome).toBe('accepted');
    expect(result.state.trainingRuns.map((run) => run.kind)).toEqual(['distill']);
    expect(result.state.models.map((model) => model.name)).toEqual(['Nova-1', 'Mini']);
  });
});

describe('guidance while disabled', () => {
  function efficiencyContext(state = createInitialState(17)): GuidanceContext {
    return {
      focus: 'efficiency',
      state,
      latestReport: undefined,
      runwayQuarters: 8,
    };
  }

  it('never sends the efficiency player at the parked mechanic', () => {
    const state = createInitialState(17);
    state.research.unlocked = ['rlhfStack', 'quantization', 'distillation'];
    state.models.push({ ...state.models[0]!, id: 'm2', name: 'Second' });

    const decision = buildQuarterDecision(efficiencyContext(state));

    expect(decision.action?.type).not.toBe('distill');
    expect(decision.target.section).not.toBe('distill');
    expect(decision.instruction.toLowerCase()).not.toContain('distill');
  });

  it('gives the efficiency guide milestones that can actually be finished', () => {
    const guide = buildFocusGuide(efficiencyContext());

    for (const guidepost of guide.guideposts) {
      expect(guidepost.label.toLowerCase()).not.toContain('distill');
      expect(guidepost.target.section).not.toBe('distill');
    }
    // The route the identity actually has now: serve a model smaller than the
    // reference size, so every GPU carries more of the volume a low price buys.
    expect(guide.guideposts.map((guidepost) => guidepost.id)).toContain(
      'efficiency-right-sized',
    );
  });

  it('marks the right-sized milestone from a small model that is actually trading', () => {
    const state = createInitialState(17);
    state.models[0]!.paramsB = REFERENCE_PARAMS_B / 4;
    state.models[0]!.status = 'serving';

    const guide = buildFocusGuide(efficiencyContext(state));

    expect(
      guide.guideposts.find(
        (guidepost) => guidepost.id === 'efficiency-right-sized',
      )?.status,
    ).toBe('observed');
  });
});

describe('the research node while disabled', () => {
  const OTHERS = ['rlhfStack'];

  it('cannot be focused, so nobody pays 90 points for nothing', () => {
    const blocked = canFocus('distillation', OTHERS);
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toMatch(REJECTION);
  });

  it('stays in the tree, focusable again when the flag flips', () => {
    __setDistillationEnabled(true);
    expect(canFocus('distillation', OTHERS).ok).toBe(true);
  });

  it('is dropped from a research queue instead of stalling it', () => {
    const result = applyActions(makeState({}), [
      { type: 'setResearchQueue', nodeIds: ['quantization', 'distillation', 'syntheticData'] },
    ]);

    expect(result.state.research.queue).toEqual(['quantization', 'syntheticData']);
    expect(result.warnings.some((warning) => REJECTION.test(warning))).toBe(true);
  });

  it('grants nothing if a stale save resumes it mid-focus', () => {
    // A save written before the flag could still carry focusNodeId
    // 'distillation'. Completing it must not hand back the feature.
    const research: ResearchState = {
      focusNodeId: 'distillation',
      queue: [],
      budgetPerQuarter: 0,
      progress: { distillation: 89 },
      unlocked: ['rlhfStack'],
      multipliers: {
        algoEfficiency: 1,
        inferenceThroughput: 1,
        dataQuality: 1,
        postTrainHeadroom: 0.25,
      },
    };

    const { research: after } = advanceResearchBy(research, 10);
    expect(after.unlocked).not.toContain('distillation');
  });
});

import { describe, expect, it } from 'vitest';
import {
  CURRENT_RULESET_ID,
  LEGACY_V04_RULESET_ID,
} from '../../src/engine/core/rules';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { GameState, PlayerAction } from '../../src/engine/types';
import { policyById } from '../../src/harness/policies';

const CURRENT_TRAINING_POLICIES = Object.freeze([
  ['frontier', 'balanced-dense'],
  ['cheap', 'efficient-moe'],
  ['open', 'developer-transformer'],
  ['enterprise', 'audited-dense'],
  ['mediocre', 'balanced-dense'],
] as const);

function firstTrainingAction(
  state: GameState,
  policyId: string,
): Extract<PlayerAction, { type: 'startPretrain' }> | undefined {
  return policyById(policyId)(state, 1).find(
    (action): action is Extract<PlayerAction, { type: 'startPretrain' }> =>
      action.type === 'startPretrain',
  );
}

describe('v0.5 scripted model-laboratory policies', () => {
  it.each(CURRENT_TRAINING_POLICIES)(
    '%s starts through one rich plan with its strategic architecture',
    (policyId, architectureId) => {
      const state = createInitialState(505500, {
        rulesetId: CURRENT_RULESET_ID,
      });
      const action = firstTrainingAction(state, policyId);

      expect(action).toBeDefined();
      expect(action && 'plan' in action).toBe(true);
      if (!action || !('plan' in action)) return;
      expect(action.plan.architectureId).toBe(architectureId);
      expect(action.plan.computeBudgetGpuDays).toBeGreaterThan(0);
      expect(action.plan.dataset.slices).toHaveLength(1);
      expect(action.plan.dataset.slices[0]?.corpusId).toBe('public-web');
      expect(action.plan.dataset.totalTokensB).toBe(
        action.plan.dataset.slices[0]?.tokensB,
      );
      expect(action.allocationSharePercent).toBeGreaterThan(0);
      expect(action.allocationSharePercent).toBeLessThanOrEqual(100);
      expect('targetGpuDays' in action).toBe(false);
    },
  );

  it('keeps the v0.4 policy action exact and legacy-shaped', () => {
    const state = createInitialState(505501, {
      rulesetId: LEGACY_V04_RULESET_ID,
    });
    const action = firstTrainingAction(state, 'frontier');

    expect(action).toMatchObject({
      type: 'startPretrain',
      name: 'Titan',
      targetGpuDays: 34_000,
      reservedGpus: 145,
    });
    expect(action && 'plan' in action).toBe(false);
  });

  it('calibrates the rich frontier and cheap plans without changing legacy policy inputs', () => {
    const state = createInitialState(505502, {
      rulesetId: CURRENT_RULESET_ID,
    });
    const frontier = firstTrainingAction(state, 'frontier');
    const cheap = firstTrainingAction(state, 'cheap');

    expect(frontier && 'plan' in frontier && frontier.plan.parameterCountB).toBe(
      53.851648,
    );
    expect(
      frontier && 'plan' in frontier && frontier.plan.computeBudgetGpuDays,
    ).toBe(29_000);
    expect(frontier && 'plan' in frontier && frontier.allocationSharePercent).toBe(
      100,
    );
    expect(cheap && 'plan' in cheap && cheap.plan.parameterCountB).toBe(5);
    expect(cheap && 'plan' in cheap && cheap.allocationSharePercent).toBe(100);
    const enterprise = firstTrainingAction(state, 'enterprise');
    expect(
      enterprise &&
        'plan' in enterprise &&
        enterprise.plan.parameterCountB,
    ).toBe(8);
  });

  it('keeps starve-inference legacy-shaped under v0.5', () => {
    const state = createInitialState(505503, {
      rulesetId: CURRENT_RULESET_ID,
    });
    const action = firstTrainingAction(state, 'starve-inference');

    // This deliberate failure control needs an absolute reservation. A rich
    // allocation protects serving first, so adapting it would remove the
    // operating-collapse behavior that the control exists to exercise.
    expect(action).toMatchObject({
      type: 'startPretrain',
      name: 'Moloch',
      targetGpuDays: 1_000_000,
      reservedGpus: state.company.gpus + state.company.rentedGpus,
    });
    expect(action && 'plan' in action).toBe(false);
  });

  it('lets a current scripted plan complete into rich model identity', () => {
    let state = createInitialState(505504, {
      experimentalEvents: false,
      rulesetId: CURRENT_RULESET_ID,
    });
    const action = firstTrainingAction(state, 'mediocre');
    expect(action && 'plan' in action).toBe(true);
    if (!action) return;

    let result = runDay(state, [action]);
    state = result.state;
    for (let day = 0; day < 60; day += 1) {
      const model = state.models.find((entry) => entry.name === 'Adequate');
      if (model?.status === 'ready') break;
      result = runDay(state, []);
      state = result.state;
    }

    const completed = state.models.find((entry) => entry.name === 'Adequate');
    expect(completed?.status).toBe('ready');
    expect(completed?.identity).toMatchObject({
      provenance: {
        actorId: 'player',
        runSequence: 1,
        rulesetId: CURRENT_RULESET_ID,
      },
    });
    expect(completed?.demandExplanation).toBeDefined();
  });
});

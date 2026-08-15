import { describe, expect, it } from 'vitest';

import {
  LEGACY_V06_RULESET_ID,
  V07_RULESET_ID,
} from '../../src/engine/core/rules';
import { runAutoplay } from '../../src/harness/autoplay';

describe('v0.7 current autoplay driver', () => {
  it('uses v0.7 and its daily resource planner when ruleset identity is omitted', () => {
    const run = runAutoplay({
      seed: 70_700,
      policyId: 'frontier',
      days: 1,
      eventsEnabled: false,
    });

    expect(run.config.rulesetId).toBe(V07_RULESET_ID);
    expect(run.releaseEvidence).toBeDefined();
    expect(
      run.releaseEvidence?.actions.byActor.player.byType.startResearchProgram,
    ).toBe(1);
    expect(
      run.releaseEvidence?.actions.byActor.player.byType.startFundingRound,
    ).toBe(1);
  });

  it('keeps an explicit v0.6 autoplay sparse and legacy-compatible', () => {
    const run = runAutoplay({
      seed: 60_700,
      policyId: 'frontier',
      rulesetId: LEGACY_V06_RULESET_ID,
      days: 1,
      eventsEnabled: false,
    });

    expect(run.config.rulesetId).toBe(LEGACY_V06_RULESET_ID);
    expect(run.releaseEvidence).toBeUndefined();
  });
});

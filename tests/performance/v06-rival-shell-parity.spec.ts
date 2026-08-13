import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { LEGACY_V06_RULESET_ID } from '../../src/engine/core/rules';
import { applyActions, runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { DayStats, GameState } from '../../src/engine/types';
import { decidesDaily, policyById } from '../../src/harness/policies';
import { measureV06Performance } from '../../src/performance/v06Performance';

const DAYS = 1_080;
const SEED = 60_602;
const POLICY_ID = 'consumer-flywheel';

/**
 * Reference from the pre-optimization implementation, where every rival shell
 * received a full structured clone of the global data-economy registry.
 * Length prefixes make the sequential JSON frames unambiguous.
 */
const FULL_REGISTRY_DAY_RESULTS_SHA256 =
  '4623bdf95e28d286b924dbcd9b874939e6e1988c3bbc1c6687e8569747e54049';
const FULL_REGISTRY_FINAL_STATE_SHA256 =
  '175e98b43c02b8561e0725c12987a1bc64f9ae9a05e63a7ea35685ca6c2f8aef';

function playerRetention(state: GameState): string {
  const actor = state.dataEconomy.actors.find(
    (candidate) => candidate.actorId === 'player',
  );
  if (!actor) throw new Error('Missing player data-economy actor');
  return actor.corpus.policy.retention;
}

describe('v0.6 rival-shell semantic parity', () => {
  it('pins the named v0.6 performance path to the frozen v0.6 identity', () => {
    expect(measureV06Performance.toString()).toMatch(
      /rulesetId:\s*[^,\n]*LEGACY_V06_RULESET_ID/,
    );
  });

  it(
    'keeps every 1,080-day DayResult and state byte-exact with the full-registry reference',
    { timeout: 45_000 },
    () => {
      const policy = policyById(POLICY_ID);
      const daily = decidesDaily(POLICY_ID);
      const dayResultsDigest = createHash('sha256');
      let state = createInitialState(SEED, {
        rulesetId: LEGACY_V06_RULESET_ID,
        difficultyId: 'challenger',
        experimentalEvents: false,
      });
      let lastDay: DayStats | undefined;

      for (let index = 0; index < DAYS; index += 1) {
        if (index === DAYS - 1) {
          const retention =
            playerRetention(state) === 'zero-retention'
              ? 'opt-in-retention'
              : 'zero-retention';
          state = applyActions(state, [
            { type: 'setDataPolicy', retention },
          ]).state;
        }
        const actions =
          daily || state.dayOfQuarter === 1
            ? policy(state, state.quarter, lastDay)
            : [];
        const result = runDay(state, actions);
        const frame = JSON.stringify(result);
        dayResultsDigest.update(String(frame.length));
        dayResultsDigest.update(':');
        dayResultsDigest.update(frame);
        dayResultsDigest.update('\n');
        state = result.state;
        lastDay = result.dayStats;
      }

      const finalState = JSON.stringify(state);
      expect(dayResultsDigest.digest('hex')).toBe(
        FULL_REGISTRY_DAY_RESULTS_SHA256,
      );
      expect(createHash('sha256').update(finalState).digest('hex')).toBe(
        FULL_REGISTRY_FINAL_STATE_SHA256,
      );
      expect(lastDay?.day).toBe(DAYS);
    },
  );
});

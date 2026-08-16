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

interface FullRegistryReference {
  readonly powerBackendId: 'node26-std-math-pow' | 'v8-custom-math-pow';
  readonly powerCanary: number;
  readonly dayResultsSha256: string;
  readonly finalStateSha256: string;
}

/**
 * Reference from the pre-optimization implementation, where every rival shell
 * received a full structured clone of the global data-economy registry.
 * Length prefixes make the sequential JSON frames unambiguous.
 *
 * V8 has two observed power backends whose last-bit results differ. Node 26's
 * standard-math backend produced the original frozen reference. Node 22 and
 * Node 26 with `--no-use-std-math-pow` share the V8 custom-math reference.
 * Select by the exact numerical canary, never by a Node version label.
 */
const FULL_REGISTRY_REFERENCES = [
  {
    powerBackendId: 'node26-std-math-pow',
    powerCanary: 0.3471438620808935,
    dayResultsSha256:
      '4623bdf95e28d286b924dbcd9b874939e6e1988c3bbc1c6687e8569747e54049',
    finalStateSha256:
      '175e98b43c02b8561e0725c12987a1bc64f9ae9a05e63a7ea35685ca6c2f8aef',
  },
  {
    powerBackendId: 'v8-custom-math-pow',
    powerCanary: 0.34714386208089343,
    dayResultsSha256:
      'a5d6ee299a4eb495a8dee8e6ac85964c52b3ce3675d5054ca41689d9db2ea60c',
    finalStateSha256:
      'aae6fe5833c15d94dd86dfcf470fc3bc4bf204c7b404b7d3adee31511a752ccb',
  },
] as const satisfies readonly FullRegistryReference[];

function fullRegistryReferenceForPowerCanary(
  powerCanary: number,
): FullRegistryReference {
  const reference = FULL_REGISTRY_REFERENCES.find((candidate) =>
    Object.is(candidate.powerCanary, powerCanary),
  );
  if (!reference) {
    throw new Error(
      `Unknown JavaScript power backend: (10 / 18) ** 1.8 = ${powerCanary}`,
    );
  }
  return reference;
}

const ACTIVE_POWER_CANARY = (10 / 18) ** 1.8;
const ACTIVE_FULL_REGISTRY_REFERENCE =
  fullRegistryReferenceForPowerCanary(ACTIVE_POWER_CANARY);

function playerRetention(state: GameState): string {
  const actor = state.dataEconomy.actors.find(
    (candidate) => candidate.actorId === 'player',
  );
  if (!actor) throw new Error('Missing player data-economy actor');
  return actor.corpus.policy.retention;
}

describe('v0.6 rival-shell semantic parity', () => {
  it('fails closed unless the runtime uses one of the two proven power backends', () => {
    expect(FULL_REGISTRY_REFERENCES).toHaveLength(2);
    expect(ACTIVE_FULL_REGISTRY_REFERENCE.powerCanary).toBe(
      ACTIVE_POWER_CANARY,
    );
    expect(() => fullRegistryReferenceForPowerCanary(0)).toThrow(
      'Unknown JavaScript power backend',
    );
  });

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
        ACTIVE_FULL_REGISTRY_REFERENCE.dayResultsSha256,
      );
      expect(createHash('sha256').update(finalState).digest('hex')).toBe(
        ACTIVE_FULL_REGISTRY_REFERENCE.finalStateSha256,
      );
      expect(lastDay?.day).toBe(DAYS);
    },
  );
});

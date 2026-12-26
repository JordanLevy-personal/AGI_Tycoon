import { expect } from 'vitest';
import { DAYS_PER_QUARTER, GAME_LENGTH_QUARTERS } from '../../src/engine/constants';
import { LEGACY_V06_RULESET_ID, V07_RULESET_ID } from '../../src/engine/core/rules';
import {
  runAutoplay,
  type AutoplayOptions,
  type AutoplayRun,
} from '../../src/harness/autoplay';

export const FULL_RUN = GAME_LENGTH_QUARTERS * DAYS_PER_QUARTER;
export const SEEDS = [1, 2, 3];

/** The four scripted identities, each of which has a crown of its own. */
export const IDENTITY_POLICIES = ['frontier', 'cheap', 'open', 'enterprise'] as const;

/** Policies that differ in what they do with user data. */
export const USER_DATA_POLICIES = ['privacy-enterprise', 'consumer-flywheel'] as const;

const played = new Map<string, AutoplayRun>();

/**
 * One full twelve-quarter campaign, played at most once per spec file.
 *
 * A campaign takes several seconds and always replays identically, so every
 * test that asks about the same one shares it. Treat the result as read-only.
 *
 * Vitest runs spec files side by side but the tests inside one file in turn.
 * Keep each file to about a dozen campaigns, or it sets the length of the suite.
 */
export function campaign(options: Omit<AutoplayOptions, 'days'>): AutoplayRun {
  const key = JSON.stringify(Object.entries(options).sort());
  const run = played.get(key) ?? runAutoplay({ ...options, days: FULL_RUN });
  played.set(key, run);
  return run;
}

/** No detector may fire anywhere in the policy's current-rules campaigns. */
export function expectNoAnomalies(policyId: string): void {
  for (const seed of SEEDS) {
    const run = campaign({ seed, policyId, rulesetId: V07_RULESET_ID });
    expect(
      run.anomalies.map(
        (entry) => `${entry.detector} d${entry.day} ${entry.lab} ${entry.summary}`,
      ),
      `${policyId} seed ${seed}`,
    ).toEqual([]);
  }
}

/** On Frontier difficulty the frontier identity must survive, take the
 * benchmark lead, and win it back if it ever loses it. */
export function expectFrontierSurvivesAndRegainsLead(seed: number): void {
  const run = campaign({
    seed,
    policyId: 'frontier',
    difficultyId: 'frontier',
    rulesetId: LEGACY_V06_RULESET_ID,
  });
  const ranks = run.quarters.map((quarter) => quarter.benchmarkRank);
  const firstLead = ranks.indexOf(1);
  const laterLoss = ranks.findIndex((rank, index) => index > firstLead && rank > 1);
  const regained = ranks.findIndex((rank, index) => index > laterLoss && rank === 1);

  expect(run.ending?.primary).not.toBe('bankrupt');
  expect(run.endingDay).toBe(FULL_RUN);
  expect(firstLead).toBeGreaterThanOrEqual(0);
  if (laterLoss > firstLead) {
    expect(regained).toBeGreaterThan(laterLoss);
  }
}

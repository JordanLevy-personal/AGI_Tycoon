import { describe, expect, it } from 'vitest';
import {
  MEANINGFUL_ADOPTION_SHARE,
  OPERATING_COLLAPSE_TRUST_THRESHOLD,
} from '../../src/engine/constants';
import { LEGACY_V06_RULESET_ID } from '../../src/engine/core/rules';
import { evaluateEnding } from '../../src/engine/endings';
import {
  cheapPolicy,
  doNothingPolicy,
  enterprisePolicy,
  frontierPolicy,
  openPolicy,
  playGame,
  starveInferencePolicy,
} from './policies';

// The design gate for the whole MVP: all four strategic identities must be
// winnable by a scripted, human-plausible policy, and degenerate play must
// lose. If these fail, tune constants.ts — not the policies.

const DEBUG = process.env.DEBUG_BALANCE === '1';

function endingFor(run: ReturnType<typeof playGame>) {
  return evaluateEnding(run.state, {
    marketShare: run.log.at(-1)?.marketShare ?? 0,
  });
}

/**
 * A winning identity holds a material share of the market without owning it.
 * Share is delivered tokens, so the cheap identity legitimately runs highest
 * (about 65% on this seed) while earning the least per day. The ceiling is
 * there to catch outright dominance, not to rank the identities.
 */
function expectMaterialShare(run: ReturnType<typeof playGame>) {
  const share = run.log.at(-1)?.marketShare;
  expect(share).toBeGreaterThanOrEqual(MEANINGFUL_ADOPTION_SHARE);
  expect(share).toBeLessThanOrEqual(0.7);
}

function report(name: string, run: ReturnType<typeof playGame>) {
  if (!DEBUG) return;
  console.log(`\n=== ${name} ===`);
  for (const q of run.log) {
    console.log(
      `Q${q.quarter}: cash=${(q.cash / 1e6).toFixed(1)}M rev=${(q.revenue / 1e6).toFixed(2)}M ` +
        `trust=${q.trust.toFixed(0)} hype=${q.hype.toFixed(0)} eco=${q.ecosystem.toFixed(0)} ` +
        `share=${(q.marketShare * 100).toFixed(1)}% bench#${q.benchmarkRank} perf#${q.pricePerfRank}`,
    );
  }
  console.log('ending:', JSON.stringify(endingFor(run)));
}

it('keeps this historical strategy regression harness on explicit v0.6 laws', () => {
  expect(playGame(doNothingPolicy, 0).state.rulesetId).toBe(
    LEGACY_V06_RULESET_ID,
  );
});

describe('all four strategies are viable', () => {
  it('frontier: ends at benchmark rank 1', () => {
    const run = playGame(frontierPolicy);
    report('frontier', run);
    expect(run.state.company.cash).toBeGreaterThan(0);
    expect(endingFor(run).achieved).toContain('frontierLab');
    expectMaterialShare(run);
  });

  it('cheap: ends at price/performance rank 1 without being SOTA', () => {
    const run = playGame(cheapPolicy);
    report('cheap', run);
    expect(run.state.company.cash).toBeGreaterThan(0);
    const evaluation = endingFor(run);
    expect(evaluation.achieved).toContain('efficientUtility');
    expect(evaluation.achieved).not.toContain('frontierLab');
    expectMaterialShare(run);
  });

  it('open source: reaches the ecosystem adoption threshold', () => {
    const run = playGame(openPolicy);
    report('open', run);
    expect(run.state.company.cash).toBeGreaterThan(0);
    expect(endingFor(run).achieved).toContain('openEcosystem');
    expectMaterialShare(run);
  });

  it('enterprise: high trust and a profitable run rate', () => {
    const run = playGame(enterprisePolicy);
    report('enterprise', run);
    expect(run.state.company.cash).toBeGreaterThan(0);
    expect(endingFor(run).achieved).toContain('trustedEnterprise');
    expectMaterialShare(run);
  });
});

describe('degenerate strategies lose', () => {
  it('starving inference collapses trust and demand', () => {
    const run = playGame(starveInferencePolicy);
    report('starve', run);
    // Trust has to end up under the collapse bar, not at some historical
    // number: Cycle 1 lets the market walk away before the outage can push
    // trust into the twenties, and the bar moved with it.
    expect(run.state.company.trust).toBeLessThan(
      OPERATING_COLLAPSE_TRUST_THRESHOLD,
    );
    expect(endingFor(run).achieved).toEqual([]);
  });

  it('doing nothing ends market-irrelevant at the bottom of the leaderboard', () => {
    const run = playGame(doNothingPolicy);
    report('nothing', run);
    const evaluation = endingFor(run);
    expect(evaluation.primary).toBe('marketIrrelevance');
    expect(run.log.at(-1)!.benchmarkRank).toBe(5); // behind all four rivals
  });
});

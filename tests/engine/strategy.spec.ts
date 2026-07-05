import { describe, expect, it } from 'vitest';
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

function report(name: string, run: ReturnType<typeof playGame>) {
  if (!DEBUG) return;
  console.log(`\n=== ${name} ===`);
  for (const q of run.log) {
    console.log(
      `Q${q.quarter}: cash=${(q.cash / 1e6).toFixed(1)}M rev=${(q.revenue / 1e6).toFixed(2)}M ` +
        `trust=${q.trust.toFixed(0)} hype=${q.hype.toFixed(0)} eco=${q.ecosystem.toFixed(0)} ` +
        `bench#${q.benchmarkRank} perf#${q.pricePerfRank}`,
    );
  }
  console.log('ending:', JSON.stringify(evaluateEnding(run.state)));
}

describe('all four strategies are viable', () => {
  it('frontier: ends at benchmark rank 1', () => {
    const run = playGame(frontierPolicy);
    report('frontier', run);
    expect(run.state.company.cash).toBeGreaterThan(0);
    expect(evaluateEnding(run.state).achieved).toContain('frontierLab');
  });

  it('cheap: ends at price/performance rank 1 without being SOTA', () => {
    const run = playGame(cheapPolicy);
    report('cheap', run);
    expect(run.state.company.cash).toBeGreaterThan(0);
    const evaluation = evaluateEnding(run.state);
    expect(evaluation.achieved).toContain('efficientUtility');
    expect(evaluation.achieved).not.toContain('frontierLab');
  });

  it('open source: reaches the ecosystem adoption threshold', () => {
    const run = playGame(openPolicy);
    report('open', run);
    expect(run.state.company.cash).toBeGreaterThan(0);
    expect(evaluateEnding(run.state).achieved).toContain('openEcosystem');
  });

  it('enterprise: high trust and a profitable run rate', () => {
    const run = playGame(enterprisePolicy);
    report('enterprise', run);
    expect(run.state.company.cash).toBeGreaterThan(0);
    expect(evaluateEnding(run.state).achieved).toContain('trustedEnterprise');
  });
});

describe('degenerate strategies lose', () => {
  it('starving inference collapses trust and demand', () => {
    const run = playGame(starveInferencePolicy);
    report('starve', run);
    expect(run.state.company.trust).toBeLessThan(30);
    expect(evaluateEnding(run.state).achieved).toEqual([]);
  });

  it('doing nothing ends as an also-ran at the bottom of the leaderboard', () => {
    const run = playGame(doNothingPolicy);
    report('nothing', run);
    const evaluation = evaluateEnding(run.state);
    expect(evaluation.primary).toBe('alsoRan');
    expect(run.log.at(-1)!.benchmarkRank).toBe(4); // behind all three rivals
  });
});

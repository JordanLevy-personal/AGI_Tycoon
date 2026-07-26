import { describe, expect, it } from 'vitest';
import {
  ECOSYSTEM_WIN_THRESHOLD,
  TRUST_RECOVERY_NO_OUTAGE,
  TRUST_WIN_THRESHOLD,
} from '../../src/engine/constants';
import { evaluateEnding } from '../../src/engine/endings';
import { runQuarter } from '../../src/engine/simulation';
import { makeModel, makeRival, makeState } from './fixtures';

const ADOPTED = { marketShare: 0.08 };

describe('trust recovery', () => {
  it('rebuilds trust after a flawless serving quarter', () => {
    const state = makeState();
    state.company.trust = 40;
    const { state: next } = runQuarter(state, []);
    expect(next.company.trust).toBeCloseTo(40 + TRUST_RECOVERY_NO_OUTAGE, 6);
  });

  it('does not recover trust in a quarter with unserved demand', () => {
    const state = makeState({
      trainingRuns: [
        {
          id: 'run-1',
          kind: 'pretrain',
          modelId: 'mt',
          reservedGpus: 85,
          targetGpuDays: 1_000_000,
          investedGpuDays: 0,
        },
      ],
      models: [
        makeModel(),
        makeModel({ id: 'mt', name: 'Big', status: 'training', demandBase: 0 }),
      ],
    });
    state.company.trust = 40;
    const { state: next } = runQuarter(state, []);
    expect(next.company.trust).toBeLessThan(40);
  });

  it('caps trust at 100', () => {
    const state = makeState();
    state.company.trust = 99.5;
    const { state: next } = runQuarter(state, []);
    expect(next.company.trust).toBeLessThanOrEqual(100);
  });
});

describe('evaluateEnding', () => {
  it('bankruptcy trumps everything', () => {
    const state = makeState();
    state.company.cash = -1;
    expect(evaluateEnding(state, { marketShare: 0 }).primary).toBe('bankrupt');
  });

  it('crowns the frontier lab at benchmark rank 1', () => {
    const state = makeState({ rivals: [makeRival({ capability: 40 })] });
    const evaluation = evaluateEnding(state, ADOPTED); // player capability 50 beats 40
    expect(evaluation.achieved).toContain('frontierLab');
  });

  it('crowns the efficient utility at price/perf rank 1 even when behind on benchmarks', () => {
    const state = makeState({
      models: [makeModel({ price: 2 })], // 50/2 = 25
      rivals: [makeRival({ capability: 80, price: 25 })], // 3.2
    });
    const evaluation = evaluateEnding(state, ADOPTED);
    expect(evaluation.achieved).toContain('efficientUtility');
    expect(evaluation.achieved).not.toContain('frontierLab');
  });

  it('crowns the open ecosystem on adoption', () => {
    const state = makeState({ rivals: [makeRival({ capability: 99 })] });
    state.company.ecosystem = ECOSYSTEM_WIN_THRESHOLD;
    expect(evaluateEnding(state, ADOPTED).achieved).toContain('openEcosystem');
  });

  it('crowns an emergent trusted enterprise without requiring a prescribed build chain', () => {
    const state = makeState({
      models: [makeModel({ demandBase: 300_000 })],
      rivals: [makeRival({ capability: 99 })],
      // Licensed provenance is a useful enterprise lever, not an ending key.
      dataSources: [],
    });
    state.company.trust = TRUST_WIN_THRESHOLD;
    // run rate 300,000 * $10 = $3M > opex ($1.5M + 100 * $6k = $2.1M)
    expect(evaluateEnding(state, ADOPTED).achieved).toContain('trustedEnterprise');
  });

  it('denies the enterprise crown to an unprofitable high-trust lab', () => {
    const state = makeState({ rivals: [makeRival({ capability: 99 })] });
    state.company.trust = 90;
    // run rate 50,000 * $10 = $500k < $2.1M opex
    expect(evaluateEnding(state, ADOPTED).achieved).not.toContain('trustedEnterprise');
  });

  it('labels a surviving lab with no crown an also-ran', () => {
    // Rival must lead BOTH boards: capability 99 at $5 = 19.8 capability/$
    const state = makeState({ rivals: [makeRival({ capability: 99, price: 5 })] });
    const evaluation = evaluateEnding(state, ADOPTED);
    expect(evaluation.primary).toBe('alsoRan');
    expect(evaluation.achieved).toEqual([]);
  });
});

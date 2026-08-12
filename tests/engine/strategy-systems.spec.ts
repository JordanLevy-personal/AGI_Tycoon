import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { computeValuation } from '../../src/engine/_funding';
import {
  __resetFeatureFlags,
  __setDistillationEnabled,
} from '../../src/engine/featureFlags';
import { EVENT_DECK } from '../../src/engine/data/events';
import { findTechNode } from '../../src/engine/data/techTree';
import {
  DEMAND_GROWTH_PER_TRUST,
  DISTILL_CAPABILITY_FACTOR,
  DISTILL_COMPUTE_FRACTION,
  DISTILL_EFFICIENCY,
  OFFER_EQUITY_FRACTION,
  RESEARCH_DOLLARS_PER_POINT,
  REVENUE_MULTIPLE,
} from '../../src/engine/constants';
import { runQuarter } from '../../src/engine/simulation';
import { makeModel, makeState } from './fixtures';

// Phase 4: the strategy systems. Research reshapes the economy through real
// techniques, distillation powers the price/perf path, trust drives demand
// growth (the enterprise lever), and funding is real math with dilution.

describe('research', () => {
  it('rejects negative research budgets without changing the budget', () => {
    const { state: next, report } = runQuarter(makeState(), [
      { type: 'setResearchBudget', dollarsPerQuarter: -1 },
    ]);
    expect(next.research.budgetPerQuarter).toBe(0);
    expect(report.warnings.length).toBeGreaterThan(0);
  });

  it('accrues focus progress and completes nodes, applying their effects', () => {
    const quantization = findTechNode('quantization')!;
    let state = makeState();
    let result = runQuarter(state, [
      { type: 'setResearchFocus', nodeId: 'quantization' },
      { type: 'setResearchBudget', dollarsPerQuarter: 25 * RESEARCH_DOLLARS_PER_POINT },
    ]);
    expect(result.state.research.progress.quantization).toBeCloseTo(25, 1);
    expect(result.state.research.unlocked).not.toContain('quantization');

    result = runQuarter(result.state, []);
    expect(result.state.research.unlocked).toContain('quantization');
    expect(result.state.research.multipliers.inferenceThroughput).toBeCloseTo(1.35, 6);
    expect(result.state.research.focusNodeId).toBeUndefined();
    expect(result.report.headlines.some((h) => h.includes(quantization.name))).toBe(true);
  });

  it('rejects focusing a node whose prerequisites are not unlocked', () => {
    const { state: next, report } = runQuarter(makeState(), [
      { type: 'setResearchFocus', nodeId: 'moe' },
    ]);
    expect(next.research.focusNodeId).toBeUndefined();
    expect(report.warnings.some((w) => w.includes('moe'))).toBe(true);
  });

  it('additive effects stack onto multipliers', () => {
    const state = makeState();
    state.research.focusNodeId = 'rlhfStack';
    state.research.budgetPerQuarter = 30 * RESEARCH_DOLLARS_PER_POINT;
    state.research.progress = { rlhfStack: 59 };
    const { state: next } = runQuarter(state, []);
    expect(next.research.unlocked).toContain('rlhfStack');
    expect(next.research.multipliers.postTrainHeadroom).toBeCloseTo(0.25, 6);
  });
});

// Parked in this build (constants.ts DISTILLATION_ENABLED); the flag goes back
// on here so these keep pinning the mechanic's laws rather than re-testing the
// build gate, which has its own suite in distillation-disabled.spec.ts.
describe('distillation', () => {
  beforeEach(() => __setDistillationEnabled(true));
  afterEach(() => __resetFeatureFlags());

  it('requires the distillation unlock', () => {
    const { report } = runQuarter(makeState(), [
      { type: 'distill', sourceModelId: 'm1', name: 'Mini-1' },
    ]);
    expect(report.warnings.some((w) => w.toLowerCase().includes('distill'))).toBe(true);
  });

  it('spawns a cheap model at a fraction of source compute and capability', () => {
    const state = makeState();
    state.research.unlocked = ['rlhfStack', 'distillation'];
    let result = runQuarter(state, [{ type: 'distill', sourceModelId: 'm1', name: 'Mini-1' }]);
    // Distill run: target = 10% of source pretrain compute, done in one quarter.
    const mini = result.state.models.find((m) => m.name === 'Mini-1');
    expect(mini?.status).toBe('ready');
    expect(mini?.stats.capability).toBeCloseTo(50 * DISTILL_CAPABILITY_FACTOR, 6);
    expect(mini?.stats.efficiency).toBe(DISTILL_EFFICIENCY);
    expect(mini?.investedPretrainCompute).toBeCloseTo(316 * DISTILL_COMPUTE_FRACTION, 3);
  });
});

describe('trust-driven demand growth (enterprise lever)', () => {
  it('grows demand when trust is high even with everything else neutral', () => {
    const state = makeState();
    state.company.trust = 80;
    const { state: next } = runQuarter(state, []);
    const expected = 50_000 * (1 + DEMAND_GROWTH_PER_TRUST * 30);
    expect(next.models[0].demandBase).toBeGreaterThan(expected * 0.985);
    expect(next.models[0].demandBase).toBeLessThan(expected * 1.015);
  });

  it('bleeds demand when trust is low', () => {
    const state = makeState();
    state.company.trust = 30;
    const { state: next } = runQuarter(state, []);
    const expected = 50_000 * (1 - DEMAND_GROWTH_PER_TRUST * 20);
    expect(next.models[0].demandBase).toBeGreaterThan(expected * 0.985);
    expect(next.models[0].demandBase).toBeLessThan(expected * 1.015);
  });
});

describe('funding', () => {
  it('recomputes valuation from annualized revenue and hype, with a trace', () => {
    const { state: next, report } = runQuarter(makeState(), []);
    // Quiet fixture: revenue ~500k/qtr (live-trust recovery adds <0.5%),
    // end hype 0 => ~4 * 500k * 8 * 1.0
    const baseline = 4 * 500_000 * REVENUE_MULTIPLE;
    expect(next.company.valuation).toBeGreaterThanOrEqual(baseline);
    expect(next.company.valuation).toBeLessThan(baseline * 1.005);
    const trace = report.traces.find((t) => t.metric === 'valuation');
    expect(trace?.before).toBe(25_000_000);
    expect(trace?.after).toBeCloseTo(next.company.valuation, 6);
  });

  it('generates a standing offer when hype is high, priced off actual revenue', () => {
    const state = makeState();
    state.company.hype = 80;
    const { state: next, report } = runQuarter(state, []);
    expect(next.pendingOffer).toBeDefined();
    const cash = report.traces.find((t) => t.metric === 'cash');
    const actualRevenue =
      cash?.contributions
        .filter((c) => c.source.startsWith('serving:'))
        .reduce((a, c) => a + c.amount, 0) ?? 0;
    const endHype = next.company.hype;
    const expectedValuation = computeValuation(actualRevenue, endHype);
    expect(next.pendingOffer!.valuation).toBeCloseTo(expectedValuation, 0);
    expect(next.pendingOffer!.amount).toBeCloseTo(expectedValuation * OFFER_EQUITY_FRACTION, 0);
    expect(next.pendingOffer!.equityFraction).toBe(OFFER_EQUITY_FRACTION);
  });

  it('accepting an offer books cash, dilutes ownership, and clears the offer', () => {
    const state = makeState();
    state.pendingOffer = { amount: 6_000_000, equityFraction: 0.15, valuation: 40_000_000, downRound: false };
    const { state: next, report } = runQuarter(state, [{ type: 'acceptFunding' }]);
    expect(next.company.ownershipFraction).toBeCloseTo(0.85, 6);
    expect(next.lastRoundValuation).toBe(40_000_000);
    expect(next.pendingOffer).toBeUndefined();
    const cash = report.traces.find((t) => t.metric === 'cash');
    expect(cash?.contributions.find((c) => c.source === 'funding')?.amount).toBe(6_000_000);
  });

  it('warns when accepting with no offer on the table', () => {
    const { report } = runQuarter(makeState(), [{ type: 'acceptFunding' }]);
    expect(report.warnings.length).toBeGreaterThan(0);
  });

  it('flags down rounds against the last accepted valuation', () => {
    const state = makeState();
    state.company.hype = 80;
    state.lastRoundValuation = 500_000_000;
    const { state: next } = runQuarter(state, []);
    expect(next.pendingOffer?.downRound).toBe(true);
  });
});

describe('events', () => {
  it('fires one deterministic event card per quarter when enabled, fully traced', () => {
    const state = makeState({ eventsEnabled: true });
    const a = runQuarter(state, []);
    const b = runQuarter(makeState({ eventsEnabled: true }), []);
    expect(a.report).toEqual(b.report); // deterministic by seed

    const eventHeadlines = EVENT_DECK.map((c) => c.headline);
    expect(a.report.headlines.some((h) => eventHeadlines.includes(h))).toBe(true);
    const hasEventContribution = a.report.traces.some((t) =>
      t.contributions.some((c) => c.source.startsWith('event:')),
    );
    expect(hasEventContribution).toBe(true);
    for (const trace of a.report.traces) {
      const sum = trace.contributions.reduce((acc, c) => acc + c.amount, 0);
      expect(trace.before + sum, `trace ${trace.metric}`).toBeCloseTo(trace.after, 6);
    }
  });

  it('fires no events when disabled', () => {
    const { report } = runQuarter(makeState(), []);
    const eventHeadlines = EVENT_DECK.map((c) => c.headline);
    expect(report.headlines.some((h) => eventHeadlines.includes(h))).toBe(false);
  });
});

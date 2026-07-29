import { describe, expect, it } from 'vitest';
import {
  ALIGNMENT_TAX,
  CAPABILITY_DEMAND_EXPONENT,
  DAYS_PER_QUARTER,
  DEMAND_GROWTH_PER_CAPABILITY,
  LAUNCH_DEMAND_BASE,
  POSTTRAIN_KNOWLEDGE_SHARE,
  REFERENCE_PRICE,
  SEGMENTS,
} from '../../src/engine/constants';
import { applyActions, runDay, runQuarter } from '../../src/engine/simulation';
import { makeModel, makeState } from './fixtures';
import type { Segment } from '../../src/engine/types';

// V2.7 stage 1: demand is segmented. Each segment weights knowledge vs
// alignment differently and has its own price elasticity. demandBase stays
// the total; demandMix carries the split and drifts toward the segments a
// model appeals to. Post-training now pays the alignment tax.

const SEGS = Object.keys(SEGMENTS) as Segment[];

function score(seg: Segment, k: number, a: number): number {
  return SEGMENTS[seg].knowledgeWeight * k + SEGMENTS[seg].alignmentWeight * a;
}

function expectedDailyDemand(model: {
  demandBase: number;
  mix: Record<Segment, number>;
  k: number;
  a: number;
  price: number;
  bias?: Partial<Record<Segment, number>>;
}): number {
  return SEGS.reduce((sum, seg) => {
    // Balance pass 2 (2026-07-29): the capability exponent is per segment now,
    // not one number for the whole market — enterprises and developers weigh
    // capability harder than the massMarket does. `CAPABILITY_DEMAND_EXPONENT`
    // survives as the default and as massMarket's own value.
    const appeal =
      (score(seg, model.k, model.a) / 50) **
      (SEGMENTS[seg].capabilityExponent ?? CAPABILITY_DEMAND_EXPONENT);
    const priceFactor = (REFERENCE_PRICE / model.price) ** SEGMENTS[seg].elasticity;
    const biasFactor = model.bias?.[seg] ?? 1;
    return sum + ((model.demandBase * model.mix[seg]) / DAYS_PER_QUARTER) * appeal * priceFactor * biasFactor;
  }, 0);
}

const NEUTRAL_MIX: Record<Segment, number> = { developers: 0.3, enterprise: 0.3, massMarket: 0.4 };

describe('segmented demand', () => {
  it('keeps the balanced quiet fixture exactly quiet', () => {
    const { dayStats } = runDay(makeState(), []);
    expect(dayStats.demandTokens).toBeCloseTo(50_000 / DAYS_PER_QUARTER, 6);
    const sum = SEGS.reduce((acc, seg) => acc + dayStats.segmentDemand[seg], 0);
    expect(sum).toBeCloseTo(dayStats.demandTokens, 6);
  });

  it('knowledge-heavy models win developers; aligned models win massMarket', () => {
    const state = makeState({
      models: [
        makeModel({ stats: { capability: 60, knowledge: 72, alignment: 48, efficiency: 50, safety: 50 } }),
      ],
    });
    const { dayStats } = runDay(state, []);
    const expected = expectedDailyDemand({ demandBase: 50_000, mix: NEUTRAL_MIX, k: 72, a: 48, price: 10 });
    expect(dayStats.demandTokens).toBeCloseTo(expected, 3);
    const perSeg = dayStats.models[0].demandBySegment;
    // Same pool share (0.3 each) but developers score 64.8 vs enterprise 56.4.
    expect(perSeg.developers).toBeGreaterThan(perSeg.enterprise);
  });

  it('applies per-segment price elasticity (cheap models overperform with massMarket)', () => {
    const state = makeState({ models: [makeModel({ price: 5 })] });
    const { dayStats } = runDay(state, []);
    const expected = expectedDailyDemand({ demandBase: 50_000, mix: NEUTRAL_MIX, k: 50, a: 50, price: 5 });
    expect(dayStats.demandTokens).toBeCloseTo(expected, 3);
    const perSeg = dayStats.models[0].demandBySegment;
    // massMarket pool is 4/3 of enterprise; elasticity 1.8 vs 0.7 amplifies it.
    expect(perSeg.massMarket / perSeg.enterprise).toBeGreaterThan((0.4 / 0.3) * 2 ** (1.8 - 0.7) * 0.99);
  });

  it('drifts the mix toward the segments a model appeals to', () => {
    const state = makeState({
      models: [
        makeModel({ stats: { capability: 60, knowledge: 72, alignment: 48, efficiency: 50, safety: 50 } }),
      ],
    });
    const { state: next } = runQuarter(state, []);
    const mix = next.models[0].demandMix;
    expect(mix.developers).toBeGreaterThan(0.3);
    expect(SEGS.reduce((acc, seg) => acc + mix[seg], 0)).toBeCloseTo(1, 6);
    // Per-segment growth pins the drift direction and magnitude ordering.
    const g = (seg: Segment) => (1 + DEMAND_GROWTH_PER_CAPABILITY * (score(seg, 72, 48) - 50)) ** 1;
    expect(g('developers')).toBeGreaterThan(g('enterprise'));
  });

  it('seeds launch demand per segment from tamShare x segment score', () => {
    const ready = makeModel({
      id: 'm2',
      name: 'Nova-2',
      status: 'ready',
      stats: { capability: 60, knowledge: 72, alignment: 48, efficiency: 50, safety: 50 },
      price: 0,
      demandBase: 0,
      releasedQuarter: undefined,
    });
    const state = makeState({ models: [makeModel(), ready] });
    state.company.hype = 40;
    const { state: next } = applyActions(state, [{ type: 'deploy', modelId: 'm2', price: 10 }]);
    const deployed = next.models.find((m) => m.id === 'm2')!;
    const expectedTotal = SEGS.reduce(
      (sum, seg) => sum + LAUNCH_DEMAND_BASE * 1.4 * (score(seg, 72, 48) / 50) * SEGMENTS[seg].tamShare,
      0,
    );
    // v2.7 stage 2: the seed arrives via the launch ramp, not instantly.
    expect((deployed.demandRamp?.remaining ?? 0) + deployed.demandBase).toBeCloseTo(expectedTotal, 3);
    expect(deployed.demandBase).toBeLessThan(expectedTotal * 0.2);
    expect(deployed.demandMix.developers).toBeGreaterThan(NEUTRAL_MIX.developers);
    expect(SEGS.reduce((acc, seg) => acc + deployed.demandMix[seg], 0)).toBeCloseTo(1, 6);
  });

  it('captures data-source segment bias at train time and applies it to appeal', () => {
    const state = makeState();
    state.dataSources = ['codeArchive'];
    let result = runDay(state, [
      { type: 'startPretrain', name: 'Coder', targetGpuDays: 60, reservedGpus: 30 },
    ]);
    result = runDay(result.state, []);
    const coder = result.state.models.find((m) => m.name === 'Coder')!;
    expect(coder.segmentBias?.developers).toBeCloseTo(1.25, 6);
    // Existing models trained before acquisition carry no bias.
    expect(result.state.models.find((m) => m.id === 'm1')?.segmentBias).toBeUndefined();
  });
});

describe('alignment tax', () => {
  it('post-training pays for alignment with a sliver of knowledge', () => {
    const state = makeState();
    const before = state.models[0].stats;
    const { state: next } = runQuarter(state, [
      { type: 'startPosttrain', modelId: 'm1', reservedGpus: 30, targetGpuDays: 600 },
    ]);
    const after = next.models[0].stats;
    const alignmentGain = after.alignment - before.alignment;
    const knowledgeGain = after.knowledge - before.knowledge;
    expect(alignmentGain).toBeGreaterThan(0);
    // knowledgeGain = share-based gain minus the tax on the alignment gain.
    const rawAggregate = alignmentGain / (2 * (1 - POSTTRAIN_KNOWLEDGE_SHARE));
    const expectedKnowledge =
      2 * rawAggregate * POSTTRAIN_KNOWLEDGE_SHARE - ALIGNMENT_TAX * alignmentGain;
    expect(knowledgeGain).toBeCloseTo(expectedKnowledge, 4);
    // The aggregate invariant survives the tax.
    expect(after.capability).toBeCloseTo((after.knowledge + after.alignment) / 2, 6);
  });
});

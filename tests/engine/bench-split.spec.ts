import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  __resetFeatureFlags,
  __setDistillationEnabled,
} from '../../src/engine/featureFlags';
import {
  alignmentLeaderboard,
  knowledgeLeaderboard,
  rivalAlignment,
  rivalKnowledge,
} from '../../src/engine/_market';
import { capabilityFromCompute, posttrainCapability } from '../../src/engine/_scaling';
import {
  ALIGNMENT_TAX,
  BASE_POST_TRAIN_HEADROOM,
  DISTILL_CAPABILITY_FACTOR,
  POSTTRAIN_KNOWLEDGE_SHARE,
  PRETRAIN_ALIGNMENT_RATIO,
} from '../../src/engine/constants';
import { runQuarter } from '../../src/engine/simulation';
import type { GameState, ModelEntity } from '../../src/engine/types';
import { makeModel, makeRival, makeState } from './fixtures';

// Knowledge vs alignment benchmark split. The overarching capability bench
// is ALWAYS the aggregate: capability = (knowledge + alignment) / 2. Raw
// pretrains know a lot and behave badly (knowledge-heavy); RL post-training
// mostly buys alignment. Everything downstream of stats.capability (demand,
// endings, saturation, the balance harness) must be numerically untouched.

function expectAggregate(model: ModelEntity): void {
  expect(model.stats.capability).toBeCloseTo(
    (model.stats.knowledge + model.stats.alignment) / 2,
    6,
  );
}

describe('bench split: pretrain completion', () => {
  function pretrainedState(): { state: GameState; model: ModelEntity; aggregate: number } {
    const { state } = runQuarter(makeState(), [
      { type: 'startPretrain', name: 'Nova-2', targetGpuDays: 90, reservedGpus: 30 },
    ]);
    const model = state.models.find((candidate) => candidate.name === 'Nova-2');
    if (!model) {
      throw new Error('pretrain did not produce Nova-2');
    }
    return { state, model, aggregate: capabilityFromCompute(90, 1, 1) };
  }

  it('splits the scaling-law capability into knowledge-heavy, alignment-light benches', () => {
    const { model, aggregate } = pretrainedState();
    expect(model.stats.knowledge).toBeCloseTo(aggregate * (2 - PRETRAIN_ALIGNMENT_RATIO), 6);
    expect(model.stats.alignment).toBeCloseTo(aggregate * PRETRAIN_ALIGNMENT_RATIO, 6);
  });

  it('preserves capability exactly as the aggregate of the two benches', () => {
    const { model, aggregate } = pretrainedState();
    expect(model.stats.capability).toBeCloseTo(aggregate, 6);
    expectAggregate(model);
  });
});

describe('bench split: posttrain completion', () => {
  // Fixture model: capability 50 (knowledge 50 / alignment 50), base 50.
  function posttrainedState(): { model: ModelEntity; delta: number } {
    const { state } = runQuarter(makeState(), [
      { type: 'startPosttrain', modelId: 'm1', reservedGpus: 30, targetGpuDays: 90 },
    ]);
    const model = state.models[0];
    const newCapability = posttrainCapability(50, BASE_POST_TRAIN_HEADROOM, 90);
    return { model, delta: newCapability - 50 };
  }

  it('applies the curve minus the alignment tax to the aggregate', () => {
    const { model, delta } = posttrainedState();
    expect(delta).toBeGreaterThan(0);
    const taxed = delta * (1 - ALIGNMENT_TAX * (1 - POSTTRAIN_KNOWLEDGE_SHARE));
    expect(model.stats.capability).toBeCloseTo(50 + taxed, 6);
  });

  it('routes the gain mostly to alignment; knowledge pays the tax', () => {
    const { model, delta } = posttrainedState();
    const alignmentGain = 2 * delta * (1 - POSTTRAIN_KNOWLEDGE_SHARE);
    const knowledgeGain = 2 * delta * POSTTRAIN_KNOWLEDGE_SHARE - ALIGNMENT_TAX * alignmentGain;
    expect(model.stats.knowledge).toBeCloseTo(50 + knowledgeGain, 6);
    expect(model.stats.alignment).toBeCloseTo(50 + alignmentGain, 6);
  });

  it('preserves the aggregate invariant after posttraining', () => {
    const { model } = posttrainedState();
    expectAggregate(model);
  });
});

// Distillation is parked in this build (constants.ts DISTILLATION_ENABLED),
// so reaching the mechanic at all now takes the flag. The bench-inheritance
// law is unchanged and still pinned — that is the point of parking a mechanic
// rather than deleting it: when the espionage rework lands, these are the
// contracts it has to keep.
describe('bench split: distillation', () => {
  beforeEach(() => __setDistillationEnabled(true));
  afterEach(() => __resetFeatureFlags());

  function distilledState(): ModelEntity {
    const state = makeState();
    state.research.unlocked = ['distillation'];
    const { state: next } = runQuarter(state, [
      { type: 'distill', sourceModelId: 'm1', name: 'Distill-1' },
    ]);
    const student = next.models.find((candidate) => candidate.name === 'Distill-1');
    if (!student || student.status !== 'ready') {
      throw new Error('distill did not complete within the quarter');
    }
    return student;
  }

  it('inherits the teacher benches scaled by the distill factor', () => {
    const student = distilledState();
    expect(student.stats.knowledge).toBeCloseTo(50 * DISTILL_CAPABILITY_FACTOR, 6);
    expect(student.stats.alignment).toBeCloseTo(50 * DISTILL_CAPABILITY_FACTOR, 6);
  });

  it('keeps the aggregate identical to the stored distill capability', () => {
    const student = distilledState();
    expect(student.stats.capability).toBeCloseTo(50 * DISTILL_CAPABILITY_FACTOR, 6);
    expectAggregate(student);
  });
});

describe('pre-allocated post-training (chained pretrain -> posttrain)', () => {
  it('auto-starts a posttrain run with the pretrain reservation when the pretrain lands', () => {
    const { state, report } = runQuarter(makeState(), [
      {
        type: 'startPretrain',
        name: 'Nova-2',
        targetGpuDays: 90,
        reservedGpus: 30,
        posttrainGpuDays: 6_000,
      },
    ]);
    // Pretrain finishes on day 3; the chained 6,000 GPU-day posttrain at 30
    // GPUs is still running at quarter end.
    const model = state.models.find((candidate) => candidate.name === 'Nova-2');
    expect(model?.status).toBe('ready');
    const chained = state.trainingRuns.find(
      (run) => run.kind === 'posttrain' && run.modelId === model?.id,
    );
    expect(chained).toBeDefined();
    expect(chained?.targetGpuDays).toBe(6_000);
    expect(chained?.reservedGpus).toBe(30);
    expect(report.headlines).toContain('Nova-2 moved to post-training');
  });

  it('carries the pretrain autoReserve mode onto the chained run', () => {
    const { state } = runQuarter(makeState(), [
      {
        type: 'startPretrain',
        name: 'Nova-2',
        targetGpuDays: 90,
        reservedGpus: 30,
        autoReserve: true,
        posttrainGpuDays: 1_000_000,
      },
    ]);
    const chained = state.trainingRuns.find((run) => run.kind === 'posttrain');
    expect(chained?.autoReserve).toBe(true);
  });

  it('does not chain when posttrainGpuDays is omitted', () => {
    const { state } = runQuarter(makeState(), [
      { type: 'startPretrain', name: 'Nova-2', targetGpuDays: 90, reservedGpus: 30 },
    ]);
    expect(state.trainingRuns).toHaveLength(0);
  });

  it('completes the chain with alignment rising far more than knowledge', () => {
    const { state } = runQuarter(makeState(), [
      {
        type: 'startPretrain',
        name: 'Nova-2',
        targetGpuDays: 90,
        reservedGpus: 30,
        posttrainGpuDays: 60,
      },
    ]);
    const model = state.models.find((candidate) => candidate.name === 'Nova-2');
    if (!model) {
      throw new Error('missing Nova-2');
    }
    expect(state.trainingRuns).toHaveLength(0);

    const base = capabilityFromCompute(90, 1, 1);
    const delta = posttrainCapability(base, BASE_POST_TRAIN_HEADROOM, 60) - base;
    const knowledgeGain = model.stats.knowledge - base * (2 - PRETRAIN_ALIGNMENT_RATIO);
    const alignmentGain = model.stats.alignment - base * PRETRAIN_ALIGNMENT_RATIO;
    const expectedAlignment = 2 * delta * (1 - POSTTRAIN_KNOWLEDGE_SHARE);
    expect(alignmentGain).toBeCloseTo(expectedAlignment, 6);
    expect(knowledgeGain).toBeCloseTo(
      2 * delta * POSTTRAIN_KNOWLEDGE_SHARE - ALIGNMENT_TAX * expectedAlignment,
      6,
    );
    expect(alignmentGain).toBeGreaterThan(knowledgeGain);
    expectAggregate(model);
  });
});

describe('rival bench derivation', () => {
  it('derives knowledge slightly above and alignment slightly below capability', () => {
    const rival = makeRival({ capability: 60 });
    expect(rivalKnowledge(rival)).toBeCloseTo(63, 6);
    expect(rivalAlignment(rival)).toBeCloseTo(57, 6);
    expect((rivalKnowledge(rival) + rivalAlignment(rival)) / 2).toBeCloseTo(60, 6);
  });
});

describe('knowledge and alignment leaderboards', () => {
  // A heavily post-trained player model: capability 65 = (55 + 75) / 2.
  function splitState(): GameState {
    return makeState({
      models: [
        makeModel({
          id: 'm1',
          name: 'Nova-1',
          stats: { capability: 65, knowledge: 55, alignment: 75, efficiency: 50, safety: 50 },
        }),
      ],
      rivals: [makeRival({ capability: 60 })],
    });
  }

  it('lets a post-trained model lead alignment while trailing knowledge', () => {
    const state = splitState();
    const knowledge = knowledgeLeaderboard(state);
    const alignment = alignmentLeaderboard(state);
    // Rival knowledge 63 beats player 55; player alignment 75 beats rival 57.
    expect(knowledge[0]?.isPlayer).toBe(false);
    expect(knowledge[1]?.isPlayer).toBe(true);
    expect(alignment[0]?.isPlayer).toBe(true);
    expect(alignment[0]?.model).toBe('Nova-1');
    expect(alignment[1]?.isPlayer).toBe(false);
  });

  it('scores players on the raw bench values and rivals on the derivation', () => {
    const state = splitState();
    const knowledge = knowledgeLeaderboard(state);
    const alignment = alignmentLeaderboard(state);
    expect(knowledge.find((entry) => entry.isPlayer)?.score).toBeCloseTo(55, 6);
    expect(knowledge.find((entry) => !entry.isPlayer)?.score).toBeCloseTo(63, 6);
    expect(alignment.find((entry) => entry.isPlayer)?.score).toBeCloseTo(75, 6);
    expect(alignment.find((entry) => !entry.isPlayer)?.score).toBeCloseTo(57, 6);
  });

  it('excludes training and deprecated models like the overall board does', () => {
    const state = makeState({
      models: [
        makeModel({
          id: 'mt',
          name: 'Hidden',
          status: 'training',
          stats: { capability: 0, knowledge: 0, alignment: 0, efficiency: 50, safety: 50 },
        }),
      ],
      rivals: [makeRival()],
    });
    expect(knowledgeLeaderboard(state).some((entry) => entry.isPlayer)).toBe(false);
    expect(alignmentLeaderboard(state).some((entry) => entry.isPlayer)).toBe(false);
  });
});

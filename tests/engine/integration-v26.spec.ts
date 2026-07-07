import { describe, expect, it } from 'vitest';
import { runDay } from '../../src/engine/simulation';
import { makeState } from './fixtures';
import type { GameState } from '../../src/engine/types';

// v2.6 integration pin: rent-for-run and the chained post-train budget
// compose. The rental belongs to the PRETRAIN run — it releases the moment
// pretraining completes; the auto-chained post-train starts on the owned
// fleet (rent again explicitly if you want the burst to continue).

function runDays(state: GameState, days: number) {
  let result = runDay(state, []);
  for (let i = 1; i < days; i++) result = runDay(result.state, []);
  return result;
}

describe('rent-for-run + chained post-train', () => {
  it('releases the rental at pretrain completion and still chains the post-train', () => {
    const day1 = runDay(makeState(), [
      {
        type: 'startPretrain',
        name: 'Both',
        targetGpuDays: 60,
        reservedGpus: 30,
        rentGpusForRun: 30,
        posttrainGpuDays: 90,
      },
    ]);
    expect(day1.state.company.rentedGpus).toBe(30);
    expect(day1.state.trainingRuns[0]?.kind).toBe('pretrain');

    // 60 GPU-days at 30 reserved => completes on day 2.
    const day2 = runDay(day1.state, []);
    expect(day2.state.company.rentedGpus).toBe(0); // rental released
    const chained = day2.state.trainingRuns.find((run) => run.kind === 'posttrain');
    expect(chained).toBeDefined();
    expect(chained?.targetGpuDays).toBe(90);

    // The chained run finishes on the owned fleet and splits its gain
    // toward alignment.
    const model = day2.state.models.find((m) => m.name === 'Both');
    const knowledgeBefore = model!.stats.knowledge;
    const alignmentBefore = model!.stats.alignment;
    const done = runDays(day2.state, 5);
    const after = done.state.models.find((m) => m.name === 'Both')!;
    expect(done.state.trainingRuns).toHaveLength(0);
    const knowledgeGain = after.stats.knowledge - knowledgeBefore;
    const alignmentGain = after.stats.alignment - alignmentBefore;
    expect(alignmentGain).toBeGreaterThan(knowledgeGain * 3);
    expect(after.stats.capability).toBeCloseTo((after.stats.knowledge + after.stats.alignment) / 2, 6);
  });
});

import { describe, expect, it } from 'vitest';
import {
  compactRivalMarketMemory,
  completedQuarterEvidence,
  recordRivalMarketEvidence,
  visibleRivalMarketEvidence,
  type RivalMarketEvidence,
  type RivalMarketMemory,
} from '../../src/engine/ai/RivalMarketMemory';

function evidence(
  day: number,
  marketShare: number,
  quarter = Math.ceil(day / 90),
): RivalMarketEvidence {
  return { day, quarter, marketShare };
}

describe('Cycle 8 rival market memory', () => {
  it('never exposes same-day or future market outcomes to a Dn decision', () => {
    const memory: RivalMarketMemory = [
      evidence(8, 0.24),
      evidence(9, 0.22),
      evidence(10, 0.18),
      evidence(11, 0.15),
    ];

    expect(visibleRivalMarketEvidence(memory, 10)).toEqual([
      evidence(8, 0.24),
      evidence(9, 0.22),
    ]);
  });

  it('makes quarter-close evidence available only on the following day', () => {
    const memory: RivalMarketMemory = [
      evidence(1, 0.3),
      evidence(89, 0.27),
      evidence(90, 0.25),
      evidence(91, 0.24),
    ];

    expect(visibleRivalMarketEvidence(memory, 1)).toEqual([]);
    expect(completedQuarterEvidence(memory, 90)).toEqual([]);
    expect(completedQuarterEvidence(memory, 91)).toEqual([
      evidence(90, 0.25),
    ]);
  });

  it('returns every completed quarter visible at the decision point in order', () => {
    const memory: RivalMarketMemory = [
      evidence(270, 0.13),
      evidence(90, 0.25),
      evidence(180, 0.19),
      evidence(181, 0.18),
    ];

    expect(completedQuarterEvidence(memory, 271)).toEqual([
      evidence(90, 0.25),
      evidence(180, 0.19),
      evidence(270, 0.13),
    ]);
  });

  it('records by copy without mutating either the prior memory or evidence', () => {
    const first = Object.freeze(evidence(1, 0.3));
    const prior = Object.freeze([first]) as RivalMarketMemory;
    const nextEvidence = Object.freeze(evidence(2, 0.28));

    const next = recordRivalMarketEvidence(prior, nextEvidence);

    expect(next).toEqual([first, nextEvidence]);
    expect(next).not.toBe(prior);
    expect(next[1]).not.toBe(nextEvidence);
    expect(prior).toEqual([evidence(1, 0.3)]);
    expect(nextEvidence).toEqual(evidence(2, 0.28));
  });

  it('compacts daily samples to quarter openings, closes, and the global latest day', () => {
    const memory: RivalMarketMemory = [
      evidence(1, 0.3),
      evidence(2, 0.29),
      evidence(89, 0.26),
      evidence(90, 0.25),
      evidence(91, 0.24),
      evidence(92, 0.23),
      evidence(179, 0.21),
      evidence(180, 0.2),
      evidence(181, 0.19),
      evidence(182, 0.18),
    ];

    const compacted = compactRivalMarketMemory(memory);

    expect(compacted.map((entry) => entry.day)).toEqual([
      1,
      90,
      91,
      180,
      181,
      182,
    ]);
    expect(compacted[0]).not.toBe(memory[0]);
    expect(memory).toHaveLength(10);
  });
});

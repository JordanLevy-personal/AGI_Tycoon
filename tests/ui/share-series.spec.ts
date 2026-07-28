import { describe, expect, it } from 'vitest';
import { SHARE_SEGMENT_VIEWS, buildShareSeries } from '../../src/ui/shareSeries';
import { makeDayStats, makeShare } from './fixtures';

function day(
  dayIndex: number,
  entries: Array<{ actorId: string; lab: string; share: number; segment?: number }>,
) {
  return makeDayStats({
    day: dayIndex,
    shares: entries.map((entry) =>
      makeShare({
        actorId: entry.actorId,
        lab: entry.lab,
        share: entry.share,
        servedTokens: entry.share * 1_000,
        isPlayer: entry.actorId === 'player',
        segmentShares: {
          developers: entry.segment ?? entry.share,
          enterprise: entry.segment ?? entry.share,
          massMarket: entry.segment ?? entry.share,
        },
      }),
    ),
  });
}

describe('stacked share series', () => {
  it('emits one percentage column per lab, keyed by actor id', () => {
    const series = buildShareSeries([
      day(1, [
        { actorId: 'player', lab: 'You', share: 0.2 },
        { actorId: 'r1', lab: 'CheapMind', share: 0.8 },
      ]),
      day(2, [
        { actorId: 'player', lab: 'You', share: 0.35 },
        { actorId: 'r1', lab: 'CheapMind', share: 0.65 },
      ]),
    ]);

    expect(series.labs.map((lab) => lab.actorId)).toEqual(['player', 'r1']);
    expect(series.points).toEqual([
      { day: 1, player: 20, r1: 80 },
      { day: 2, player: 35, r1: 65 },
    ]);
  });

  it('stacks to 100% on every day, filling in labs that were absent', () => {
    const series = buildShareSeries([
      day(1, [{ actorId: 'player', lab: 'You', share: 1 }]),
      day(2, [
        { actorId: 'player', lab: 'You', share: 0.6 },
        { actorId: 'r1', lab: 'CheapMind', share: 0.4 },
      ]),
    ]);

    expect(series.labs).toHaveLength(2);
    // Day 1 predates CheapMind's first served token: an explicit zero, not a
    // gap, or recharts breaks the stack.
    expect(series.points[0].r1).toBe(0);
    for (const point of series.points) {
      const total = series.labs.reduce(
        (sum, lab) => sum + (point[lab.actorId] as number),
        0,
      );
      expect(total).toBeCloseTo(100, 6);
    }
  });

  it('keeps a lab’s colour stable when another lab leaves the board', () => {
    const full = buildShareSeries([
      day(1, [
        { actorId: 'player', lab: 'You', share: 0.25 },
        { actorId: 'r1', lab: 'A', share: 0.25 },
        { actorId: 'r2', lab: 'B', share: 0.25 },
        { actorId: 'r3', lab: 'C', share: 0.25 },
      ]),
    ]);
    const afterExit = buildShareSeries([
      day(1, [
        { actorId: 'player', lab: 'You', share: 0.4 },
        { actorId: 'r1', lab: 'A', share: 0.3 },
        { actorId: 'r3', lab: 'C', share: 0.3 },
      ]),
    ]);

    const colourOf = (
      series: ReturnType<typeof buildShareSeries>,
      actorId: string,
    ) => series.labs.find((lab) => lab.actorId === actorId)?.color;

    expect(colourOf(afterExit, 'r3')).toBe(colourOf(full, 'r3'));
    expect(colourOf(full, 'player')).not.toBe(colourOf(full, 'r1'));
  });

  it('always draws the player first so their band sits on the baseline', () => {
    const series = buildShareSeries([
      day(1, [
        { actorId: 'r1', lab: 'CheapMind', share: 0.7 },
        { actorId: 'player', lab: 'You', share: 0.3 },
      ]),
    ]);
    expect(series.labs[0].actorId).toBe('player');
    expect(series.labs[0].isPlayer).toBe(true);
  });

  it('reads a single segment’s contested share when asked for one', () => {
    const series = buildShareSeries(
      [
        day(1, [
          { actorId: 'player', lab: 'You', share: 0.2, segment: 0.5 },
          { actorId: 'r1', lab: 'CheapMind', share: 0.8, segment: 0.5 },
        ]),
      ],
      'enterprise',
    );
    expect(series.points[0]).toEqual({ day: 1, player: 50, r1: 50 });
  });

  it('reports empty rather than throwing before the first tick', () => {
    const series = buildShareSeries([]);
    expect(series.points).toEqual([]);
    expect(series.labs).toEqual([]);
  });

  it('tolerates a persisted day from a build that had no share breakdown', () => {
    const legacy = makeDayStats({ day: 1 });
    delete (legacy as { shares?: unknown }).shares;
    const series = buildShareSeries([
      legacy,
      day(2, [{ actorId: 'player', lab: 'You', share: 1 }]),
    ]);
    expect(series.points).toEqual([{ day: 2, player: 100 }]);
  });

  it('names the views the UI offers, overall first', () => {
    expect(SHARE_SEGMENT_VIEWS.map((view) => view.id)).toEqual([
      'all',
      'developers',
      'enterprise',
      'massMarket',
    ]);
  });
});

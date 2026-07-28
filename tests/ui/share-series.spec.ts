import { describe, expect, it } from 'vitest';
import {
  SHARE_AXIS_HEADROOM,
  SHARE_SEGMENT_VIEWS,
  buildShareSeries,
} from '../../src/ui/shareSeries';
import { makeActorDay, makeDayStats, makeShare } from './fixtures';

function day(
  dayIndex: number,
  entries: Array<{
    actorId: string;
    lab: string;
    share: number;
    segment?: number;
    servedTokens?: number;
  }>,
) {
  return makeDayStats({
    day: dayIndex,
    shares: entries.map((entry) =>
      makeShare({
        actorId: entry.actorId,
        lab: entry.lab,
        share: entry.share,
        servedTokens: entry.servedTokens ?? entry.share * 1_000,
        isPlayer: entry.actorId === 'player',
        segmentShares: {
          developers: entry.segment ?? entry.share,
          enterprise: entry.segment ?? entry.share,
          massMarket: entry.segment ?? entry.share,
        },
      }),
    ),
    actorStats: entries.map((entry) =>
      makeActorDay({
        actorId: entry.actorId,
        actorKind: entry.actorId === 'player' ? 'player' : 'rival',
        labName: entry.lab,
        servedTokens: entry.servedTokens ?? entry.share * 1_000,
        segmentServed: {
          developers: (entry.servedTokens ?? entry.share * 1_000) / 2,
          enterprise: (entry.servedTokens ?? entry.share * 1_000) / 4,
          massMarket: (entry.servedTokens ?? entry.share * 1_000) / 4,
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

describe('one ordered array for bands and legend', () => {
  // The legend drifted out of step with the bands because each was derived
  // separately. There is still exactly one ordered list — but the legend reads
  // it top-down, the way the eye reads the stack, which is the REVERSE of the
  // order the bands are drawn in (bands stack bottom-up from `labs[0]`).
  const stack = () =>
    buildShareSeries([
      day(1, [
        { actorId: 'r2', lab: 'Second', share: 0.3 },
        { actorId: 'player', lab: 'You', share: 0.4 },
        { actorId: 'r1', lab: 'First', share: 0.3 },
      ]),
    ]);

  it('lists the legend in the stack’s visual top-to-bottom order', () => {
    const series = stack();

    expect(series.legendOrder.map((lab) => lab.actorId)).toEqual(
      series.labs.map((lab) => lab.actorId).reverse(),
    );
    // The player draws on the baseline, so the player reads LAST in the legend.
    expect(series.labs[0].isPlayer).toBe(true);
    expect(series.legendOrder.at(-1)?.isPlayer).toBe(true);
  });

  it('still agrees with the bands about every lab’s colour', () => {
    const series = stack();
    const bandColor = new Map(series.labs.map((lab) => [lab.actorId, lab.color]));

    for (const lab of series.legendOrder) {
      expect(lab.color).toBe(bandColor.get(lab.actorId));
    }
  });

  it('keeps the draw order stable regardless of who is winning today', () => {
    const early = buildShareSeries([
      day(1, [
        { actorId: 'player', lab: 'You', share: 0.7 },
        { actorId: 'r1', lab: 'First', share: 0.3 },
      ]),
    ]);
    const late = buildShareSeries([
      day(1, [
        { actorId: 'player', lab: 'You', share: 0.7 },
        { actorId: 'r1', lab: 'First', share: 0.3 },
      ]),
      day(2, [
        { actorId: 'player', lab: 'You', share: 0.1 },
        { actorId: 'r1', lab: 'First', share: 0.9 },
      ]),
    ]);

    expect(late.labs.map((lab) => lab.actorId)).toEqual(
      early.labs.map((lab) => lab.actorId),
    );
  });
});

describe('hiding a lab’s series', () => {
  const window = [
    day(1, [
      { actorId: 'player', lab: 'You', share: 0.25, servedTokens: 100 },
      { actorId: 'r1', lab: 'CheapMind', share: 0.75, servedTokens: 300 },
    ]),
  ];

  it('keeps a hidden lab in the legend but off the stack', () => {
    const series = buildShareSeries(window, undefined, 'percent', ['r1']);

    expect(series.legendOrder.map((lab) => lab.actorId)).toContain('r1');
    expect(series.legendOrder.find((lab) => lab.actorId === 'r1')?.visible).toBe(
      false,
    );
    expect(series.bands.map((lab) => lab.actorId)).toEqual(['player']);
  });

  it('does not restate a visible lab’s share once a neighbour is hidden', () => {
    const full = buildShareSeries(window);
    const partial = buildShareSeries(window, undefined, 'percent', ['r1']);

    // The player still holds a quarter of the WHOLE market; hiding a rival is
    // a viewing choice, not a redefinition of the denominator.
    expect(partial.points[0].player).toBe(full.points[0].player);
    expect(partial.axisMax).toBe(100);
  });
});

describe('one axis across the three segment views', () => {
  // The fixture splits each lab's tokens 1/2 developers, 1/4 enterprise,
  // 1/4 massMarket — so developers is twice either of the others.
  const window = [
    day(1, [
      { actorId: 'player', lab: 'You', share: 0.25, servedTokens: 400 },
      { actorId: 'r1', lab: 'CheapMind', share: 0.75, servedTokens: 400 },
    ]),
  ];

  it('scales every segment to the tallest one, so a small segment looks small', () => {
    const developers = buildShareSeries(window, 'developers', 'tokens');
    const enterprise = buildShareSeries(window, 'enterprise', 'tokens');
    const massMarket = buildShareSeries(window, 'massMarket', 'tokens');

    // Tallest segment stack is developers: 200 + 200.
    const shared = 400 / SHARE_AXIS_HEADROOM;
    expect(developers.axisMax).toBeCloseTo(shared, 6);
    expect(enterprise.axisMax).toBeCloseTo(shared, 6);
    expect(massMarket.axisMax).toBeCloseTo(shared, 6);
  });

  it('leaves the all-labs total on its own axis, because it is a different scale', () => {
    expect(buildShareSeries(window, undefined, 'tokens').axisMax).toBeCloseTo(
      800 / SHARE_AXIS_HEADROOM,
      6,
    );
  });
});

describe('absolute tokens mode', () => {
  const window = [
    day(1, [
      { actorId: 'player', lab: 'You', share: 0.25, servedTokens: 100 },
      { actorId: 'r1', lab: 'CheapMind', share: 0.75, servedTokens: 300 },
    ]),
    day(2, [
      { actorId: 'player', lab: 'You', share: 0.2, servedTokens: 160 },
      { actorId: 'r1', lab: 'CheapMind', share: 0.8, servedTokens: 640 },
    ]),
  ];

  it('stacks served tokens instead of percentages', () => {
    const series = buildShareSeries(window, undefined, 'tokens');

    expect(series.mode).toBe('tokens');
    expect(series.points).toEqual([
      { day: 1, player: 100, r1: 300 },
      { day: 2, player: 160, r1: 640 },
    ]);
  });

  it('makes every day’s bands sum to that day’s total delivered tokens', () => {
    const series = buildShareSeries(window, undefined, 'tokens');

    for (const [index, point] of series.points.entries()) {
      const stacked = series.labs.reduce(
        (sum, lab) => sum + ((point[lab.actorId] as number) ?? 0),
        0,
      );
      const delivered = window[index].shares.reduce(
        (sum, entry) => sum + entry.servedTokens,
        0,
      );
      expect(stacked).toBeCloseTo(delivered, 6);
    }
  });

  it('leaves a quarter of the axis clear above the tallest stack', () => {
    const series = buildShareSeries(window, undefined, 'tokens');
    // Peak stack is day 2's 800 tokens.
    expect(series.axisMax).toBeCloseTo(800 / SHARE_AXIS_HEADROOM, 6);
    expect(SHARE_AXIS_HEADROOM).toBe(0.75);
  });

  it('keeps the axis at a full hundred percent in percentage mode', () => {
    expect(buildShareSeries(window).axisMax).toBe(100);
    expect(buildShareSeries(window).mode).toBe('percent');
  });

  it('reads a segment’s delivered tokens from the operating rows', () => {
    const series = buildShareSeries(window, 'developers', 'tokens');
    // The fixture delivers half of each lab's tokens to developers.
    expect(series.points[1]).toEqual({ day: 2, player: 80, r1: 320 });
  });

  it('keeps lab order and colour identical across the toggle', () => {
    const percent = buildShareSeries(window);
    const absolute = buildShareSeries(window, undefined, 'tokens');

    expect(absolute.labs).toEqual(percent.labs);
  });

  it('holds an axis above zero on a day nobody delivered anything', () => {
    const series = buildShareSeries(
      [day(1, [{ actorId: 'player', lab: 'You', share: 0, servedTokens: 0 }])],
      undefined,
      'tokens',
    );
    expect(series.axisMax).toBeGreaterThan(0);
  });
});

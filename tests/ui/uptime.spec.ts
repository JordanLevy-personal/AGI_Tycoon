import { describe, expect, it } from 'vitest';
import { UPTIME_WINDOW_DAYS, buildUptime } from '../../src/ui/uptime';
import { makeActorDay, makeDayStats } from './fixtures';

function day(
  dayIndex: number,
  rows: Array<{ actorId: string; demand: number; served: number }>,
) {
  return makeDayStats({
    day: dayIndex,
    actorStats: rows.map((row) =>
      makeActorDay({
        actorId: row.actorId,
        actorKind: row.actorId === 'player' ? 'player' : 'rival',
        labName: row.actorId === 'player' ? 'You' : row.actorId,
        demandTokens: row.demand,
        servedTokens: row.served,
      }),
    ),
  });
}

describe('trailing uptime', () => {
  it('is delivered over requested across the whole window, not a mean of ratios', () => {
    // A tiny perfect day must not paper over a huge failed one.
    const uptime = buildUptime([
      day(1, [{ actorId: 'player', demand: 10, served: 10 }]),
      day(2, [{ actorId: 'player', demand: 990, served: 495 }]),
    ]);

    expect(uptime.player).toBeCloseTo(505 / 1_000, 9);
  });

  it('looks back exactly the window and no further', () => {
    const days = [
      // Day 1 is a total outage, and falls out of a two-day window.
      day(1, [{ actorId: 'player', demand: 100, served: 0 }]),
      day(2, [{ actorId: 'player', demand: 100, served: 100 }]),
      day(3, [{ actorId: 'player', demand: 100, served: 100 }]),
    ];

    expect(buildUptime(days, 2).player).toBe(1);
    expect(buildUptime(days, 3).player).toBeCloseTo(200 / 300, 9);
  });

  it('clamps to the history it has early in a run', () => {
    const uptime = buildUptime(
      [day(1, [{ actorId: 'player', demand: 200, served: 150 }])],
      UPTIME_WINDOW_DAYS,
    );
    expect(uptime.player).toBeCloseTo(0.75, 9);
  });

  it('reads a lab nobody has asked for anything as perfect, not as zero', () => {
    const uptime = buildUptime([
      day(1, [{ actorId: 'player', demand: 0, served: 0 }]),
    ]);
    expect(uptime.player).toBe(1);
  });

  it('scores every lab on the board independently', () => {
    const uptime = buildUptime([
      day(1, [
        { actorId: 'player', demand: 100, served: 100 },
        { actorId: 'cheapmind', demand: 1_000, served: 600 },
      ]),
    ]);

    expect(uptime.player).toBe(1);
    expect(uptime.cheapmind).toBeCloseTo(0.6, 9);
  });

  it('never reports more than perfect', () => {
    const uptime = buildUptime([
      day(1, [{ actorId: 'player', demand: 100, served: 140 }]),
    ]);
    expect(uptime.player).toBe(1);
  });

  it('returns nothing at all before the first tick', () => {
    expect(buildUptime([])).toEqual({});
  });

  it('skips days from a build that never recorded operating rows', () => {
    const legacy = makeDayStats({ day: 1 });
    delete (legacy as { actorStats?: unknown }).actorStats;

    expect(
      buildUptime([legacy, day(2, [{ actorId: 'player', demand: 100, served: 50 }])])
        .player,
    ).toBeCloseTo(0.5, 9);
  });

  it('uses a thirty-day window by default', () => {
    expect(UPTIME_WINDOW_DAYS).toBe(30);
  });
});

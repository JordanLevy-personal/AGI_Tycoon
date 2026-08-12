import { describe, expect, it } from 'vitest';
import {
  buildEventLog,
  eventLogFilter,
  toggleEventLogCategory,
  toggleEventLogLab,
  type EventLogFilter,
} from '../../src/ui/eventLog';
import type { LabEvent } from '../../src/ui/labEvents';
import { makeModel, makeRival, makeState } from '../engine/fixtures';

/**
 * The Wire is a ticker: thirty rows, newest last, gone by the next quarter.
 * This is the record — every event every lab has ever produced, grouped the way
 * a player thinks about time (which quarter, then which day), newest first,
 * filterable down to one lab and one kind of happening.
 */

function event(overrides: Partial<LabEvent> = {}): LabEvent {
  const day = overrides.day ?? 12;
  const actorId = overrides.actorId ?? 'player';
  const type = overrides.type ?? 'release';
  return {
    id: `${day}:${actorId}:${type}`,
    day,
    actorId,
    lab: 'Aurora Labs',
    isPlayer: actorId === 'player',
    type,
    category: 'releases',
    title: 'Aurora Labs released Nova-2',
    detail: 'capability 62 · $9/1M tok',
    ...overrides,
  };
}

const STATE = makeState({
  rivals: [
    makeRival({ id: 'cheapmind', strategy: 'cheap' }),
    makeRival({ id: 'frontiermax', strategy: 'frontier' }),
  ],
});

function filterFor(events: readonly LabEvent[]): EventLogFilter {
  return eventLogFilter(events, STATE);
}

describe('the event log groups time the way a player reads it', () => {
  it('puts the newest quarter first and the newest day first inside it', () => {
    const events = [
      event({ day: 4 }),
      event({ day: 88 }),
      event({ day: 91 }),
      event({ day: 180 }),
    ];

    const log = buildEventLog({ events, state: STATE, filter: filterFor(events) });

    expect(log.quarters.map((quarter) => quarter.quarter)).toEqual([2, 1]);
    expect(log.quarters[0].days.map((day) => day.day)).toEqual([180, 91]);
    expect(log.quarters[1].days.map((day) => day.day)).toEqual([88, 4]);
  });

  it('files day zero under the opening quarter and says what day zero was', () => {
    const events = [event({ day: 0, title: 'Aurora Labs released Nova-1' })];

    const log = buildEventLog({ events, state: STATE, filter: filterFor(events) });

    expect(log.quarters[0].quarter).toBe(1);
    expect(log.quarters[0].days[0].dayLabel).toBe('AT LAUNCH');
  });

  it('counts what is on the record and what is on screen', () => {
    const events = [
      event({ day: 4 }),
      event({ day: 9, actorId: 'cheapmind', category: 'pricing', type: 'price' }),
    ];
    const filter = toggleEventLogLab(filterFor(events), 'cheapmind');

    const log = buildEventLog({ events, state: STATE, filter });

    expect(log.total).toBe(2);
    expect(log.shown).toBe(1);
    expect(log.quarters[0].count).toBe(1);
  });

  it('has an empty state for a run that has not happened yet', () => {
    const log = buildEventLog({ events: [], state: STATE, filter: filterFor([]) });

    expect(log.empty).toBe(true);
    expect(log.quarters).toEqual([]);
  });

  it('is empty-because-filtered, not empty-because-new, when the filters hid everything', () => {
    const events = [event({ day: 4 })];
    const filter = toggleEventLogCategory(filterFor(events), 'releases');

    const log = buildEventLog({ events, state: STATE, filter });

    expect(log.empty).toBe(false);
    expect(log.shown).toBe(0);
    expect(log.quarters).toEqual([]);
  });
});

describe('every row is a door', () => {
  it('carries the lab, its colour, and whether the name opens a profile', () => {
    const events = [
      event({ day: 20, actorId: 'cheapmind', lab: 'CheapMind' }),
      event({ day: 21, actorId: 'nimbus', lab: 'Nimbus Spot', noProfile: true }),
    ];

    const log = buildEventLog({ events, state: STATE, filter: filterFor(events) });
    const rows = log.quarters[0].days.flatMap((day) => day.rows);

    const rival = rows.find((row) => row.actorId === 'cheapmind')!;
    expect(rival.hasProfile).toBe(true);
    // Doctrine colour, the same one the charts and the profile use.
    expect(rival.color).toBe('#ffb454');

    const pool = rows.find((row) => row.actorId === 'nimbus')!;
    expect(pool.hasProfile).toBe(false);
  });

  it('names the kind of happening and keeps the model it was about', () => {
    const events = [event({ day: 20, type: 'price', category: 'pricing', modelId: 'm2' })];

    const [row] = buildEventLog({
      events,
      state: STATE,
      filter: filterFor(events),
    }).quarters[0].days[0].rows;

    expect(row.typeLabel).toBe('PRICE');
    expect(row.modelId).toBe('m2');
    expect(row.dayLabel).toBe('D20');
  });

  it('resolves the model’s name off the lab that owns it, not off the whole market', () => {
    // Model ids are numbered PER LAB: `model-2` is a different model at every
    // lab in the game. Resolving one against the wrong catalogue is the bug
    // batch 2 fixed for The Wire's links.
    const state = makeState({
      models: [makeModel({ id: 'model-2', name: 'Nova-2' })],
      rivals: [
        makeRival({
          id: 'cheapmind',
          strategy: 'cheap',
          models: [makeModel({ id: 'model-2', name: 'CM-2' })],
        }),
      ],
    });
    const events = [
      event({ day: 20, modelId: 'model-2' }),
      event({ day: 21, actorId: 'cheapmind', lab: 'CheapMind', modelId: 'model-2' }),
      event({ day: 22, modelId: 'gone' }),
    ];

    const rows = buildEventLog({
      events,
      state,
      filter: eventLogFilter(events, state),
    }).quarters[0].days.flatMap((day) => day.rows);

    expect(rows.find((row) => row.day === 20)!.modelName).toBe('Nova-2');
    expect(rows.find((row) => row.day === 21)!.modelName).toBe('CM-2');
    // A model that is no longer on anybody's books is named by the copy alone.
    expect(rows.find((row) => row.day === 22)!.modelName).toBeUndefined();
  });
});

describe('the filters', () => {
  it('offers every lab that has ever done anything, player first', () => {
    const events = [
      event({ day: 3, actorId: 'frontiermax', lab: 'FrontierMax' }),
      event({ day: 4, actorId: 'player' }),
      event({ day: 5, actorId: 'nimbus', lab: 'Nimbus Spot', noProfile: true }),
    ];

    const filter = filterFor(events);

    expect(filter.labs.map((lab) => lab.actorId)).toEqual([
      'player',
      'frontiermax',
      'nimbus',
    ]);
    expect(filter.labs.every((lab) => lab.on)).toBe(true);
    expect(filter.labs[0].isPlayer).toBe(true);
  });

  it('keeps a lab that has left the market on the roster — it still has a record', () => {
    const state = makeState({
      rivals: [
        makeRival({
          id: 'cheapmind',
          strategy: 'cheap',
          solvency: { status: 'exited', distressedRaises: 2, exitDay: 240, legacy: 'shelved' },
        }),
      ],
    });
    const events = [event({ day: 240, actorId: 'cheapmind', lab: 'CheapMind', type: 'exit', category: 'exits' })];

    const filter = eventLogFilter(events, state);

    expect(filter.labs.map((lab) => lab.actorId)).toContain('cheapmind');
  });

  it('filters to one lab and one type at once', () => {
    const events = [
      event({ day: 10, actorId: 'cheapmind', lab: 'CheapMind', type: 'price', category: 'pricing' }),
      event({ day: 11, actorId: 'cheapmind', lab: 'CheapMind' }),
      event({ day: 12, actorId: 'frontiermax', lab: 'FrontierMax', type: 'price', category: 'pricing' }),
    ];
    let filter = toggleEventLogLab(filterFor(events), 'frontiermax');
    filter = toggleEventLogLab(filter, 'player');
    filter = toggleEventLogCategory(filter, 'releases');

    const log = buildEventLog({ events, state: STATE, filter });
    const rows = log.quarters.flatMap((quarter) => quarter.days.flatMap((day) => day.rows));

    expect(rows.map((row) => row.id)).toEqual(['10:cheapmind:price']);
  });

  it('toggling a lab leaves every other switch alone', () => {
    const events = [event({ day: 3, actorId: 'cheapmind', lab: 'CheapMind' })];
    const before = filterFor(events);
    const after = toggleEventLogLab(before, 'cheapmind');

    expect(before.labs.find((lab) => lab.actorId === 'cheapmind')!.on).toBe(true);
    expect(after.labs.find((lab) => lab.actorId === 'cheapmind')!.on).toBe(false);
    expect(after.categories).toEqual(before.categories);
    expect(toggleEventLogLab(after, 'cheapmind').labs).toEqual(before.labs);
  });

  it('survives a lab appearing on the record after the filters were set', () => {
    const opening = [event({ day: 3 })];
    const filter = toggleEventLogCategory(filterFor(opening), 'pricing');
    const later = [...opening, event({ day: 9, actorId: 'cheapmind', lab: 'CheapMind' })];

    const synced = eventLogFilter(later, STATE, filter);

    expect(synced.labs.map((lab) => lab.actorId)).toEqual(['player', 'cheapmind']);
    // The player's own choices are not forgotten because the roster grew.
    expect(synced.categories.pricing).toBe(false);
  });
});

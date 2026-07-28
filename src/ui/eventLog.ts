import { DAYS_PER_QUARTER } from '../engine/constants';
import type { GameState } from '../engine/types';
import {
  LAB_EVENT_CATEGORIES,
  LAB_EVENT_TYPE_LABELS,
  type LabEvent,
  type LabEventCategory,
} from './labEvents';
import { labColor } from './shareSeries';

/**
 * The record, as opposed to the ticker.
 *
 * The Wire keeps thirty rows and forgets; it answers "what just happened".
 * This answers "when did CheapMind start undercutting me", which is a question
 * about a quarter you played two hours ago. Same spine, no second source of
 * truth — `labEvents.ts` is the timeline, this is a reading of it.
 *
 * **Its filter state is deliberately its own.** The charts' `ChartFilter`
 * carries a per-chart default and a `series` switch, because hiding a rival's
 * BAND while keeping its flags is a real thing to want on a chart. Neither
 * concept exists here, and sharing the state would mean that switching a lab
 * off in the Market tab silently deleted it from the searchable record — a
 * filter quietly editing the archive. The shared things are the ones that
 * should be shared: the event types, their labels, and `labColor`.
 */

export interface EventLogLab {
  actorId: string;
  lab: string;
  color: string;
  isPlayer: boolean;
  /** Clicking the name opens a profile. A hyperscaler pool has none. */
  hasProfile: boolean;
  on: boolean;
}

export interface EventLogFilter {
  labs: EventLogLab[];
  categories: Record<LabEventCategory, boolean>;
}

export interface EventLogRow {
  id: string;
  day: number;
  dayLabel: string;
  actorId: string;
  lab: string;
  color: string;
  isPlayer: boolean;
  hasProfile: boolean;
  category: LabEventCategory;
  typeLabel: string;
  title: string;
  detail: string;
  /** The model the happening was about; its catalogue entry lives on the
   * event's own lab, so one id is enough to open the right page. */
  modelId?: string;
  /** Resolved against THAT LAB's catalogue only — model ids are numbered per
   * lab, so `model-2` names a different model at every lab in the game.
   * Undefined once a model has left the books; the copy still names it. */
  modelName?: string;
}

export interface EventLogDay {
  key: string;
  day: number;
  dayLabel: string;
  rows: EventLogRow[];
}

export interface EventLogQuarter {
  key: string;
  quarter: number;
  label: string;
  days: EventLogDay[];
  count: number;
}

export interface EventLog {
  quarters: EventLogQuarter[];
  /** Everything on the record, filters ignored. */
  total: number;
  /** What survived the filters. */
  shown: number;
  /** Nothing has happened yet — distinct from "the filters hid it all", which
   * is a different sentence to put on the screen. */
  empty: boolean;
}

export interface EventLogInput {
  events: readonly LabEvent[];
  state: GameState;
  filter: EventLogFilter;
}

/**
 * The roster, rebuilt from the record and reconciled with what the player
 * already switched.
 *
 * A lab reaches the filters by having DONE something, not by still trading: a
 * lab that went bankrupt in Q3 still has a Q1 worth reading. Passing the
 * previous filter keeps every choice through a rebuild, because a rival's first
 * price cut is not a reason to forget that you had turned pricing off.
 */
export function eventLogFilter(
  events: readonly LabEvent[],
  state: GameState,
  previous?: EventLogFilter,
): EventLogFilter {
  const known = new Map((previous?.labs ?? []).map((lab) => [lab.actorId, lab]));
  const seen = new Map<string, LabEvent>();
  for (const event of events) {
    if (!seen.has(event.actorId)) seen.set(event.actorId, event);
  }

  const labs = [...seen.values()]
    .sort((a, b) => _rosterRank(a, state) - _rosterRank(b, state))
    .map((event) => ({
      actorId: event.actorId,
      lab: event.lab,
      color: _color(event, state),
      isPlayer: event.isPlayer,
      hasProfile: event.noProfile !== true,
      on: known.get(event.actorId)?.on ?? true,
    }));

  return {
    labs,
    categories:
      previous?.categories ??
      Object.fromEntries(
        LAB_EVENT_CATEGORIES.map((category) => [category.id, true]),
      ) as Record<LabEventCategory, boolean>,
  };
}

/** The player first, then the rivals in the roster's own order, then everyone
 * else — the pools, which are buyers rather than competitors. */
function _rosterRank(event: LabEvent, state: GameState): number {
  if (event.isPlayer || event.actorId === 'player') return -1;
  const index = state.rivals.findIndex((rival) => rival.id === event.actorId);
  return index >= 0 ? index : state.rivals.length + 1;
}

function _color(event: LabEvent, state: GameState): string {
  const rival = state.rivals.find((candidate) => candidate.id === event.actorId);
  return labColor(event.actorId, event.isPlayer, rival?.strategy);
}

export function toggleEventLogLab(
  filter: EventLogFilter,
  actorId: string,
): EventLogFilter {
  return {
    ...filter,
    labs: filter.labs.map((lab) =>
      lab.actorId === actorId ? { ...lab, on: !lab.on } : lab,
    ),
  };
}

export function toggleEventLogCategory(
  filter: EventLogFilter,
  category: LabEventCategory,
): EventLogFilter {
  return {
    ...filter,
    categories: { ...filter.categories, [category]: !filter.categories[category] },
  };
}

export function buildEventLog(input: EventLogInput): EventLog {
  const { events, state, filter } = input;
  const showing = new Set(filter.labs.filter((lab) => lab.on).map((lab) => lab.actorId));
  const rows = events
    .filter((event) => showing.has(event.actorId) && filter.categories[event.category])
    .map((event) => _row(event, state));

  return {
    quarters: _quarters(rows),
    total: events.length,
    shown: rows.length,
    empty: events.length === 0,
  };
}

function _row(event: LabEvent, state: GameState): EventLogRow {
  return {
    id: event.id,
    day: event.day,
    dayLabel: dayLabel(event.day),
    actorId: event.actorId,
    lab: event.lab,
    color: _color(event, state),
    isPlayer: event.isPlayer,
    hasProfile: event.noProfile !== true,
    category: event.category,
    typeLabel: LAB_EVENT_TYPE_LABELS[event.type] ?? event.type.toUpperCase(),
    title: event.title,
    detail: event.detail,
    modelId: event.modelId,
    modelName: _modelName(event, state),
  };
}

function _modelName(event: LabEvent, state: GameState): string | undefined {
  if (!event.modelId) return undefined;
  const catalogue =
    event.actorId === 'player'
      ? state.models
      : state.rivals.find((rival) => rival.id === event.actorId)?.models ?? [];
  return catalogue.find((model) => model.id === event.modelId)?.name;
}

/** Day 0 is the world as the run found it, not a day anybody played. */
export function dayLabel(day: number): string {
  return day <= 0 ? 'AT LAUNCH' : `D${day}`;
}

export function quarterOfDay(day: number): number {
  return Math.max(1, Math.ceil(day / DAYS_PER_QUARTER));
}

/** Newest first, at both levels: the record is read backwards from now. */
function _quarters(rows: readonly EventLogRow[]): EventLogQuarter[] {
  const byQuarter = new Map<number, Map<number, EventLogRow[]>>();
  for (const row of rows) {
    const quarter = quarterOfDay(row.day);
    const days = byQuarter.get(quarter) ?? new Map<number, EventLogRow[]>();
    byQuarter.set(quarter, days);
    days.set(row.day, [...(days.get(row.day) ?? []), row]);
  }

  return [...byQuarter.entries()]
    .sort(([a], [b]) => b - a)
    .map(([quarter, days]) => ({
      key: `q${quarter}`,
      quarter,
      label: `Q${quarter}`,
      days: [...days.entries()]
        .sort(([a], [b]) => b - a)
        .map(([day, dayRows]) => ({
          key: `d${day}`,
          day,
          dayLabel: dayLabel(day),
          rows: dayRows,
        })),
      count: [...days.values()].reduce((sum, dayRows) => sum + dayRows.length, 0),
    }));
}

import { describe, expect, it } from 'vitest';
import {
  buildEventMarkers,
  defaultChartFilter,
  hiddenSeriesActorIds,
  toggleChartCategory,
  markerTooltip,
  toggleChartLab,
  type ChartFilter,
} from '../../src/ui/eventMarkers';
import { labEventCategory, type LabEvent, type LabEventType } from '../../src/ui/labEvents';

const LABS = [
  { actorId: 'player', lab: 'Aurora Labs', color: '#3ddc84', isPlayer: true },
  { actorId: 'cheapmind', lab: 'CheapMind', color: '#ffb454', isPlayer: false },
  { actorId: 'openforge', lab: 'OpenForge', color: '#5ccfe6', isPlayer: false },
];

function event(
  day: number,
  actorId: string,
  type: LabEventType = 'release',
): LabEvent {
  const category = labEventCategory(type);
  return {
    id: `${day}:${actorId}:${type}`,
    day,
    actorId,
    lab: LABS.find((entry) => entry.actorId === actorId)?.lab ?? actorId,
    isPlayer: actorId === 'player',
    type,
    category,
    title: `${actorId} ${type}`,
    detail: '',
  };
}

describe('default filters per chart', () => {
  it('keeps price moves off the share chart and on the value chart', () => {
    expect(defaultChartFilter(LABS, 'share').categories.pricing).toBe(false);
    expect(defaultChartFilter(LABS, 'pricePerf').categories.pricing).toBe(true);
  });

  it('marks releases and exits everywhere they change the story', () => {
    for (const chart of ['share', 'pricePerf'] as const) {
      expect(defaultChartFilter(LABS, chart).categories.releases).toBe(true);
      expect(defaultChartFilter(LABS, chart).categories.exits).toBe(true);
    }
    // A release does not move the GPU shelf; a lab dying and a lab raising do.
    const gpu = defaultChartFilter(LABS, 'gpuMarket').categories;
    expect(gpu.releases).toBe(false);
    expect(gpu.exits).toBe(true);
    expect(gpu.funding).toBe(true);
  });

  it('starts with every lab’s series and markers switched on', () => {
    const filter = defaultChartFilter(LABS, 'share');
    expect(filter.labs).toHaveLength(3);
    expect(filter.labs.every((lab) => lab.series && lab.events)).toBe(true);
  });
});

describe('per-lab toggles', () => {
  it('turns a lab’s series and its markers independently', () => {
    const start = defaultChartFilter(LABS, 'share');

    const noSeries = toggleChartLab(start, 'cheapmind', 'series');
    expect(noSeries.labs.find((lab) => lab.actorId === 'cheapmind')).toMatchObject({
      series: false,
      events: true,
    });

    const neither = toggleChartLab(noSeries, 'cheapmind', 'events');
    expect(neither.labs.find((lab) => lab.actorId === 'cheapmind')).toMatchObject({
      series: false,
      events: false,
    });
  });

  it('turns both together when the whole lab is toggled', () => {
    const off = toggleChartLab(defaultChartFilter(LABS, 'share'), 'openforge', 'both');
    expect(off.labs.find((lab) => lab.actorId === 'openforge')).toMatchObject({
      series: false,
      events: false,
    });

    // Toggling "both" on a half-off lab turns everything back on rather than
    // flipping each half into the other's state.
    const half = toggleChartLab(defaultChartFilter(LABS, 'share'), 'openforge', 'series');
    const back = toggleChartLab(half, 'openforge', 'both');
    expect(back.labs.find((lab) => lab.actorId === 'openforge')).toMatchObject({
      series: true,
      events: true,
    });
  });

  it('leaves every other lab exactly as it was', () => {
    const filter = toggleChartLab(defaultChartFilter(LABS, 'share'), 'cheapmind', 'both');
    expect(filter.labs.filter((lab) => lab.actorId !== 'cheapmind')).toEqual(
      defaultChartFilter(LABS, 'share').labs.filter(
        (lab) => lab.actorId !== 'cheapmind',
      ),
    );
  });

  it('reports the hidden series for the chart to skip', () => {
    const filter = toggleChartLab(defaultChartFilter(LABS, 'share'), 'cheapmind', 'series');
    expect(hiddenSeriesActorIds(filter)).toEqual(['cheapmind']);
  });
});

describe('markers', () => {
  const filter = (): ChartFilter =>
    toggleChartCategory(defaultChartFilter(LABS, 'share'), 'pricing');

  it('composes the lab toggle with the type toggle', () => {
    const events = [
      event(10, 'player', 'release'),
      event(10, 'cheapmind', 'price'),
      event(20, 'cheapmind', 'release'),
    ];

    // Pricing on, CheapMind's markers off: only the player's release survives.
    const both = toggleChartLab(filter(), 'cheapmind', 'events');
    expect(buildEventMarkers(events, both).map((marker) => marker.day)).toEqual([10]);
    expect(buildEventMarkers(events, both)[0].events[0].actorId).toBe('player');

    // Everyone's markers on, pricing off again: the price move drops out.
    const noPricing = toggleChartCategory(filter(), 'pricing');
    expect(buildEventMarkers(events, noPricing).map((marker) => marker.day)).toEqual([
      10, 20,
    ]);
  });

  it('clusters a day into one marker carrying its count', () => {
    const events = [
      event(30, 'player', 'release'),
      event(30, 'cheapmind', 'release'),
      event(30, 'openforge', 'exit'),
      event(31, 'player', 'release'),
    ];

    const markers = buildEventMarkers(events, defaultChartFilter(LABS, 'share'));

    expect(markers).toHaveLength(2);
    expect(markers[0].day).toBe(30);
    expect(markers[0].count).toBe(3);
    expect(markers[0].labs).toEqual(['Aurora Labs', 'CheapMind', 'OpenForge']);
    expect(markers[1].count).toBe(1);
  });

  it('takes a lab’s colour when the day is one lab’s, and stays neutral when it is not', () => {
    const solo = buildEventMarkers(
      [event(30, 'cheapmind'), event(30, 'cheapmind', 'price')],
      { ...filter(), categories: { ...filter().categories, pricing: true } },
    );
    expect(solo[0].color).toBe('#ffb454');

    const shared = buildEventMarkers(
      [event(30, 'cheapmind'), event(30, 'player')],
      defaultChartFilter(LABS, 'share'),
    );
    expect(shared[0].color).not.toBe('#ffb454');
    expect(shared[0].color).not.toBe('#3ddc84');
  });

  it('drops markers that fall outside the plotted window', () => {
    const events = [event(5, 'player'), event(40, 'player'), event(90, 'player')];

    const markers = buildEventMarkers(events, defaultChartFilter(LABS, 'share'), {
      from: 10,
      to: 60,
    });

    expect(markers.map((marker) => marker.day)).toEqual([40]);
  });

  it('reports nothing rather than throwing when nothing is on', () => {
    let filtered = defaultChartFilter(LABS, 'share');
    for (const category of ['releases', 'exits', 'funding'] as const) {
      filtered = toggleChartCategory(filtered, category);
    }
    expect(buildEventMarkers([event(30, 'player')], filtered)).toEqual([]);
  });
});

describe('marker tooltips', () => {
  it('summarizes one event as day, lab and what happened', () => {
    const [marker] = buildEventMarkers(
      [event(30, 'cheapmind', 'release')],
      defaultChartFilter(LABS, 'share'),
    );

    expect(markerTooltip(marker)).toEqual([
      'DAY 30',
      'CheapMind · release — cheapmind release',
    ]);
  });

  it('lists every event of a clustered day in the one tooltip', () => {
    const [marker] = buildEventMarkers(
      [
        event(30, 'cheapmind', 'release'),
        event(30, 'player', 'openWeights'),
        event(30, 'openforge', 'exit'),
      ],
      defaultChartFilter(LABS, 'share'),
    );

    expect(markerTooltip(marker)).toEqual([
      'DAY 30 · 3 events',
      'CheapMind · release — cheapmind release',
      'Aurora Labs · open weights — player openWeights',
      'OpenForge · exit — openforge exit',
    ]);
  });

  it('reads a post-train as the training event it is', () => {
    // Post-trains are marked on the value chart by default and left off the
    // share stack, which is the filter this asserts through.
    const [marker] = buildEventMarkers(
      [event(44, 'cheapmind', 'posttrain')],
      defaultChartFilter(LABS, 'pricePerf'),
    );

    expect(markerTooltip(marker)[1]).toContain('post-train');
  });
});

describe('the flag gutter', () => {
  it('staggers flags that would collide, and never uses a third row', () => {
    const events = [
      event(10, 'player'),
      event(11, 'cheapmind'),
      event(12, 'openforge'),
      event(80, 'player', 'exit'),
    ];

    const markers = buildEventMarkers(events, defaultChartFilter(LABS, 'share'), {
      from: 1,
      to: 100,
    });

    expect(markers.map((marker) => marker.row)).toEqual([0, 1, 0, 0]);
  });

  it('leaves well-separated flags all on the front row', () => {
    const markers = buildEventMarkers(
      [event(10, 'player'), event(60, 'player', 'exit')],
      defaultChartFilter(LABS, 'share'),
      { from: 1, to: 100 },
    );

    expect(markers.every((marker) => marker.row === 0)).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import {
  BASE_OPEX,
  DAYS_PER_QUARTER,
  HYPE_VALUATION_WEIGHT,
  REVENUE_MULTIPLE,
} from '../../src/engine/constants';
import {
  VITAL_IDS,
  buildVitalDrilldown,
  type DrilldownInput,
  type VitalId,
} from '../../src/ui/vitalsDrilldown';
import { makeModel, makeRival, makeState } from '../engine/fixtures';
import {
  makeActorDay,
  makeDayModel,
  makeDayStats,
  makeShare,
} from './fixtures';

function rowsOf(id: VitalId, input: DrilldownInput) {
  return buildVitalDrilldown(id, input).sections.flatMap(
    (section) => section.rows,
  );
}

describe('vital drill-downs: shape', () => {
  it('builds one for every clickable vital, even before the first tick', () => {
    const input = { state: makeState(), lastDay: undefined };
    for (const id of VITAL_IDS) {
      const drilldown = buildVitalDrilldown(id, input);
      expect(drilldown.id).toBe(id);
      expect(drilldown.title.length).toBeGreaterThan(0);
      // No tick yet: say so rather than rendering an empty frame.
      expect(drilldown.sections.every((section) => section.rows.length === 0)).toBe(true);
      expect(drilldown.empty).toBeTruthy();
    }
  });
});

describe('vital drill-downs: days from an older build', () => {
  // A run saved before the drill-down pass carries a DayStats with no
  // `costBreakdown`, `valuation` or `revenueQuarterToDate`. Fabricating them
  // would put invented numbers in the one panel whose whole job is honesty, so
  // the affected vitals say what is missing and heal on the next tick.
  it('declines the vitals whose evidence the day predates', () => {
    const legacy = makeDayStats();
    delete (legacy as { costBreakdown?: unknown }).costBreakdown;
    delete (legacy as { valuation?: unknown }).valuation;
    delete (legacy as { revenueQuarterToDate?: unknown }).revenueQuarterToDate;
    const input = { state: makeState(), lastDay: legacy };

    for (const id of ['cost', 'valuation'] as const) {
      const drilldown = buildVitalDrilldown(id, input);
      expect(drilldown.sections).toEqual([]);
      expect(drilldown.empty).toMatch(/older build/i);
    }
  });

  it('still serves the vitals that only need fields the day already has', () => {
    const legacy = makeDayStats();
    delete (legacy as { costBreakdown?: unknown }).costBreakdown;
    delete (legacy as { valuation?: unknown }).valuation;

    for (const id of ['demand', 'gpus', 'revenue', 'share'] as const) {
      const drilldown = buildVitalDrilldown(id, { state: makeState(), lastDay: legacy });
      expect(drilldown.empty).toBeUndefined();
      expect(drilldown.sections.length).toBeGreaterThan(0);
    }
  });
});

describe('demand drill-down', () => {
  it('lists requested against served for every serving model', () => {
    const state = makeState({
      models: [
        makeModel({ id: 'm1', name: 'Nova-1' }),
        makeModel({ id: 'm2', name: 'Nova-2' }),
      ],
    });
    const lastDay = makeDayStats({
      demandTokens: 900,
      servedTokens: 700,
      models: [
        makeDayModel({ modelId: 'm1', demandTokens: 600, servedTokens: 500 }),
        makeDayModel({ modelId: 'm2', demandTokens: 300, servedTokens: 200 }),
      ],
    });

    const drilldown = buildVitalDrilldown('demand', { state, lastDay });
    const models = drilldown.sections[0];

    expect(models.rows.map((row) => row.label)).toEqual(['Nova-1', 'Nova-2']);
    expect(models.rows[0].raw).toBe(600);
    expect(models.rows[0].secondaryRaw).toBe(500);
    expect(models.rows[0].ratio).toBeCloseTo(500 / 600, 9);
    expect(models.total?.raw).toBe(900);
    expect(models.total?.secondaryRaw).toBe(700);
  });

  it('sorts the biggest book first and flags a starved model', () => {
    const state = makeState({
      models: [
        makeModel({ id: 'small', name: 'Small' }),
        makeModel({ id: 'big', name: 'Big' }),
      ],
    });
    const lastDay = makeDayStats({
      models: [
        makeDayModel({ modelId: 'small', demandTokens: 100, servedTokens: 100 }),
        makeDayModel({ modelId: 'big', demandTokens: 900, servedTokens: 300 }),
      ],
    });

    const rows = buildVitalDrilldown('demand', { state, lastDay }).sections[0].rows;
    expect(rows.map((row) => row.label)).toEqual(['Big', 'Small']);
    expect(rows[0].tone).toBe('neg');
    expect(rows[1].tone).toBe('pos');
  });

  it('puts the rest of the field in a second section for context', () => {
    const lastDay = makeDayStats({
      actorStats: [
        makeActorDay({ demandTokens: 900, servedTokens: 700 }),
        makeActorDay({
          actorId: 'r1',
          actorKind: 'rival',
          labName: 'CheapMind',
          demandTokens: 2_000,
          servedTokens: 1_800,
        }),
      ],
    });

    const sections = buildVitalDrilldown('demand', {
      state: makeState(),
      lastDay,
    }).sections;
    expect(sections).toHaveLength(2);
    expect(sections[1].rows.map((row) => row.label)).toEqual([
      'CheapMind',
      'You',
    ]);
    expect(sections[1].rows[1].emphasis).toBe(true);
  });
});

describe('GPU drill-down', () => {
  it('accounts for every GPU: serving, reserved for training, and idle', () => {
    const state = makeState({
      models: [makeModel({ id: 'm1', name: 'Nova-1' })],
      trainingRuns: [
        {
          id: 'run-1',
          kind: 'pretrain',
          modelId: 'm2',
          reservedGpus: 30,
          targetGpuDays: 900,
          investedGpuDays: 100,
        },
      ],
    });
    state.company.gpus = 100;
    state.company.rentedGpus = 50;
    const lastDay = makeDayStats({
      gpusServing: 40,
      reservedGpus: 30,
      freeGpus: 120,
      rentedGpus: 50,
      models: [makeDayModel({ modelId: 'm1', gpusUsed: 40 })],
    });

    const drilldown = buildVitalDrilldown('gpus', { state, lastDay });
    const allocation = drilldown.sections[0];

    expect(allocation.rows.map((row) => [row.label, row.raw])).toEqual([
      ['Nova-1', 40],
      ['pretrain · run-1', 30],
      ['Idle', 80],
    ]);
    expect(allocation.total?.raw).toBe(150);

    const fleet = drilldown.sections[1];
    expect(fleet.rows.map((row) => [row.label, row.raw])).toEqual([
      ['Owned', 100],
      ['Rented', 50],
    ]);
  });

  it('names the model a training run is building when it already exists', () => {
    const state = makeState({
      models: [makeModel({ id: 'm2', name: 'Nova-2', status: 'training' })],
      trainingRuns: [
        {
          id: 'run-1',
          kind: 'posttrain',
          modelId: 'm2',
          reservedGpus: 10,
          targetGpuDays: 90,
          investedGpuDays: 0,
        },
      ],
    });
    const rows = buildVitalDrilldown('gpus', {
      state,
      lastDay: makeDayStats({ gpusServing: 0, reservedGpus: 10, models: [] }),
    }).sections[0].rows;

    expect(rows[0].label).toBe('posttrain · Nova-2');
  });

  // The allocation must reconcile to the day the engine actually simulated,
  // not to the nominal numbers sitting on the runs. An auto-reserving run
  // soaks idle GPUs without ever writing the total back, and a run that
  // finished today held its GPUs for that day and is already gone from state.
  // Deriving idle from the run records alone invented 248 idle GPUs on a day
  // the fleet was fully committed.
  it('credits an auto-reserving run with the GPUs it actually soaked', () => {
    const state = makeState({
      models: [makeModel({ id: 'm1', name: 'Nova-1' })],
      trainingRuns: [
        {
          id: 'run-1',
          kind: 'pretrain',
          modelId: 'm2',
          reservedGpus: 0,
          autoReserve: true,
          targetGpuDays: 900,
          investedGpuDays: 100,
        },
      ],
    });
    state.company.gpus = 250;
    const rows = buildVitalDrilldown('gpus', {
      state,
      lastDay: makeDayStats({
        gpusServing: 2,
        reservedGpus: 248,
        models: [makeDayModel({ modelId: 'm1', gpusUsed: 2 })],
      }),
    }).sections[0].rows;

    expect(rows.map((row) => [row.label, row.raw])).toEqual([
      ['Nova-1', 2],
      ['pretrain · run-1', 248],
      ['Idle', 0],
    ]);
  });

  it('still accounts for a run that held its GPUs and then finished today', () => {
    const state = makeState({
      models: [makeModel({ id: 'm1', name: 'Nova-1' })],
      trainingRuns: [],
    });
    state.company.gpus = 250;
    const rows = buildVitalDrilldown('gpus', {
      state,
      lastDay: makeDayStats({
        gpusServing: 2,
        reservedGpus: 248,
        models: [makeDayModel({ modelId: 'm1', gpusUsed: 2 })],
      }),
    }).sections[0].rows;

    expect(rows.map((row) => [row.label, row.raw])).toEqual([
      ['Nova-1', 2],
      ['Training runs', 248],
      ['Idle', 0],
    ]);
  });

  it('splits the day’s reservation across several runs by their weight', () => {
    const state = makeState({
      models: [],
      trainingRuns: [
        {
          id: 'a',
          kind: 'pretrain',
          modelId: 'x',
          reservedGpus: 30,
          targetGpuDays: 900,
          investedGpuDays: 0,
        },
        {
          id: 'b',
          kind: 'posttrain',
          modelId: 'y',
          reservedGpus: 10,
          targetGpuDays: 90,
          investedGpuDays: 0,
        },
      ],
    });
    state.company.gpus = 100;
    const rows = buildVitalDrilldown('gpus', {
      state,
      lastDay: makeDayStats({ gpusServing: 0, reservedGpus: 80, models: [] }),
    }).sections[0].rows;

    expect(rows.map((row) => row.raw)).toEqual([60, 20, 20]);
  });

  it('lists GPUs in transit when an order has been paid for', () => {
    const state = makeState({
      pendingGpuDeliveries: [{ count: 25, arrivesOnDay: 40 }],
    });
    const fleet = buildVitalDrilldown('gpus', {
      state,
      lastDay: makeDayStats(),
    }).sections[1];

    expect(fleet.rows.at(-1)?.label).toBe('In transit');
    expect(fleet.rows.at(-1)?.raw).toBe(25);
  });
});

describe('revenue drill-down', () => {
  it('ranks models by revenue per day and carries each one’s share', () => {
    const state = makeState({
      models: [
        makeModel({ id: 'm1', name: 'Nova-1', price: 10 }),
        makeModel({ id: 'm2', name: 'Nova-2', price: 30 }),
      ],
    });
    const lastDay = makeDayStats({
      revenueToday: 4_000,
      models: [
        makeDayModel({ modelId: 'm1', revenue: 1_000 }),
        makeDayModel({ modelId: 'm2', revenue: 3_000 }),
      ],
    });

    const section = buildVitalDrilldown('revenue', { state, lastDay }).sections[0];
    expect(section.rows.map((row) => row.label)).toEqual(['Nova-2', 'Nova-1']);
    expect(section.rows[0].ratio).toBeCloseTo(0.75, 9);
    expect(section.rows[0].note).toContain('$30');
    expect(section.total?.raw).toBe(4_000);
  });
});

describe('cost drill-down', () => {
  it('itemizes the day’s expenses so they reconcile to costToday', () => {
    const lastDay = makeDayStats({
      costToday: 30_000,
      revenueToday: 12_000,
      netToday: -18_000,
      costBreakdown: {
        opex: 20_000,
        rent: 6_000,
        research: 3_000,
        dataLicenses: 1_000,
      },
    });

    const expenses = buildVitalDrilldown('cost', {
      state: makeState(),
      lastDay,
    }).sections[0];

    expect(expenses.rows.map((row) => [row.label, row.raw])).toEqual([
      ['Base opex', BASE_OPEX / DAYS_PER_QUARTER],
      ['GPU opex (owned)', 20_000 - BASE_OPEX / DAYS_PER_QUARTER],
      ['Hyperscaler rent', 6_000],
      ['R&D', 3_000],
      ['Data licences', 1_000],
    ]);
    expect(expenses.total?.raw).toBe(30_000);
    expect(
      expenses.rows.reduce((sum, row) => sum + row.raw, 0),
    ).toBeCloseTo(30_000, 9);
  });

  it('allocates compute cost across the models that burned it', () => {
    const state = makeState({
      models: [
        makeModel({ id: 'm1', name: 'Nova-1' }),
        makeModel({ id: 'm2', name: 'Nova-2' }),
      ],
    });
    const lastDay = makeDayStats({
      models: [
        makeDayModel({ modelId: 'm1', cost: 400, revenue: 1_000 }),
        makeDayModel({ modelId: 'm2', cost: 1_600, revenue: 800 }),
      ],
    });

    const serving = buildVitalDrilldown('cost', { state, lastDay }).sections[1];
    expect(serving.rows.map((row) => [row.label, row.raw])).toEqual([
      ['Nova-2', 1_600],
      ['Nova-1', 400],
    ]);
    // A model that costs more to serve than it earns is the point of the list.
    expect(serving.rows[0].tone).toBe('neg');
    expect(serving.rows[1].tone).toBe('pos');
  });
});

describe('net drill-down: the day’s income statement', () => {
  function tradingDay() {
    return makeDayStats({
      revenueToday: 4_000,
      costToday: 30_000,
      netToday: -26_000,
      costBreakdown: {
        opex: 20_000,
        rent: 6_000,
        research: 3_000,
        dataLicenses: 1_000,
      },
      models: [
        makeDayModel({ modelId: 'm1', revenue: 1_000, cost: 400, gpusUsed: 6 }),
        makeDayModel({ modelId: 'm2', revenue: 3_000, cost: 1_600, gpusUsed: 24 }),
      ],
    });
  }

  const state = makeState({
    models: [
      makeModel({ id: 'm1', name: 'Nova-1' }),
      makeModel({ id: 'm2', name: 'Nova-2' }),
    ],
  });

  it('shows both sides converging on the number on the card', () => {
    const drilldown = buildVitalDrilldown('net', { state, lastDay: tradingDay() });
    const [revenue, expenses] = drilldown.sections;

    expect(revenue.title).toBe('REVENUE IN');
    expect(revenue.rows.map((row) => row.label)).toEqual(['Nova-2', 'Nova-1']);
    expect(revenue.total?.raw).toBe(4_000);

    expect(expenses.title).toBe('COSTS OUT');
    expect(expenses.total?.raw).toBe(30_000);
  });

  it('reconciles exactly: revenue in minus costs out is the net on the card', () => {
    const lastDay = tradingDay();
    const drilldown = buildVitalDrilldown('net', { state, lastDay });
    const [revenue, expenses] = drilldown.sections;

    const revenueIn = revenue.rows.reduce((sum, row) => sum + row.raw, 0);
    const costsOut = expenses.rows.reduce((sum, row) => sum + row.raw, 0);

    expect(revenueIn).toBeCloseTo(lastDay.revenueToday, 9);
    expect(costsOut).toBeCloseTo(lastDay.costToday, 9);
    expect(revenueIn - costsOut).toBeCloseTo(lastDay.netToday, 9);
    expect(drilldown.bottomLine?.raw).toBeCloseTo(lastDay.netToday, 9);
    expect(drilldown.bottomLine?.tone).toBe('neg');
  });

  it('reports a profitable day as such', () => {
    const lastDay = makeDayStats({
      revenueToday: 90_000,
      costToday: 30_000,
      netToday: 60_000,
      costBreakdown: { opex: 20_000, rent: 6_000, research: 3_000, dataLicenses: 1_000 },
      models: [makeDayModel({ modelId: 'm1', revenue: 90_000, cost: 400 })],
    });
    const drilldown = buildVitalDrilldown('net', { state, lastDay });

    expect(drilldown.bottomLine?.raw).toBe(60_000);
    expect(drilldown.bottomLine?.tone).toBe('pos');
  });

  it('shows where the compute bill went without double-counting it', () => {
    const training = makeState({
      models: [makeModel({ id: 'm1', name: 'Nova-1' })],
      trainingRuns: [
        {
          id: 'run-1',
          kind: 'pretrain',
          modelId: 'm2',
          reservedGpus: 60,
          targetGpuDays: 900,
          investedGpuDays: 0,
        },
      ],
    });
    training.company.gpus = 100;
    const lastDay = makeDayStats({
      revenueToday: 1_000,
      costToday: 30_000,
      netToday: -29_000,
      costBreakdown: { opex: 20_000, rent: 6_000, research: 3_000, dataLicenses: 1_000 },
      gpusServing: 20,
      reservedGpus: 60,
      models: [makeDayModel({ modelId: 'm1', revenue: 1_000, cost: 1_200, gpusUsed: 20 })],
    });

    const compute = buildVitalDrilldown('net', {
      state: training,
      lastDay,
    }).sections[2];

    expect(compute.title).toBe('WHERE THE COMPUTE BILL WENT');
    expect(compute.rows.map((row) => row.label)).toEqual([
      'Serving · Nova-1',
      'Training · pretrain · run-1',
      'Idle',
    ]);
    // An allocation of the GPU-opex line already counted above, so the slices
    // sum to that line and never to more than it.
    const gpuOpex = 20_000 - BASE_OPEX / DAYS_PER_QUARTER;
    expect(
      compute.rows.reduce((sum, row) => sum + row.raw, 0),
    ).toBeCloseTo(gpuOpex, 6);
  });

  it('is offered as a clickable vital', () => {
    expect(VITAL_IDS).toContain('net');
  });
});

describe('share drill-down', () => {
  it('ranks the field on served share and marks the player', () => {
    const lastDay = makeDayStats({
      marketShare: 0.2,
      shares: [
        makeShare({ actorId: 'player', lab: 'You', share: 0.2, servedTokens: 200 }),
        makeShare({
          actorId: 'r1',
          lab: 'CheapMind',
          share: 0.5,
          servedTokens: 500,
          isPlayer: false,
        }),
        makeShare({
          actorId: 'r2',
          lab: 'OpenForge',
          share: 0.3,
          servedTokens: 300,
          isPlayer: false,
        }),
      ],
    });

    const section = buildVitalDrilldown('share', {
      state: makeState(),
      lastDay,
    }).sections[0];

    expect(section.rows.map((row) => row.label)).toEqual([
      'CheapMind',
      'OpenForge',
      'You',
    ]);
    expect(section.rows[2].emphasis).toBe(true);
    expect(section.rows[0].ratio).toBeCloseTo(0.5, 9);
  });
});

describe('valuation drill-down', () => {
  it('shows the basis of today’s mark, step by step', () => {
    const state = makeState();
    state.company.hype = 60;
    state.company.valuation = 40_000_000;
    state.lastRoundValuation = 30_000_000;
    const lastDay = makeDayStats({
      day: 30,
      hype: 60,
      valuation: 96_000_000,
      revenueQuarterToDate: 3_000_000,
    });

    const drilldown = buildVitalDrilldown('valuation', { state, lastDay });
    const basis = drilldown.sections[0];
    const runRate = (3_000_000 / 30) * DAYS_PER_QUARTER;

    expect(basis.rows.map((row) => row.label)).toEqual([
      'Revenue run-rate (qtr)',
      'Annualized',
      `× ${REVENUE_MULTIPLE} revenue multiple`,
      'Hype factor',
    ]);
    expect(basis.rows[0].raw).toBeCloseTo(runRate, 6);
    expect(basis.rows[1].raw).toBeCloseTo(runRate * 4, 6);
    expect(basis.rows[2].raw).toBeCloseTo(runRate * 4 * REVENUE_MULTIPLE, 6);
    expect(basis.rows[3].raw).toBeCloseTo(1 + (60 / 100) * HYPE_VALUATION_WEIGHT, 9);
    expect(basis.total?.raw).toBe(96_000_000);
  });

  it('compares the live mark against the last close and the last round', () => {
    const state = makeState();
    state.company.valuation = 40_000_000;
    state.company.ownershipFraction = 0.8;
    state.lastRoundValuation = 30_000_000;
    const marks = buildVitalDrilldown('valuation', {
      state,
      lastDay: makeDayStats({ valuation: 50_000_000 }),
    }).sections[1];

    expect(marks.rows.map((row) => [row.label, row.raw])).toEqual([
      ['Last quarter close', 40_000_000],
      ['Since close', 10_000_000],
      ['Last round', 30_000_000],
      ['Since round', 20_000_000],
      ['Your stake (80%)', 40_000_000],
    ]);
    expect(marks.rows[1].tone).toBe('pos');
  });

  it('says so when the valuation floor is what is holding the number up', () => {
    const drilldown = buildVitalDrilldown('valuation', {
      state: makeState(),
      lastDay: makeDayStats({ valuation: 5_000_000, revenueQuarterToDate: 0 }),
    });
    expect(drilldown.note).toMatch(/floor/i);
  });
});

describe('drill-downs against a real rival field', () => {
  it('reads a state carrying autonomous rivals without special cases', () => {
    const state = makeState({ rivals: [makeRival()] });
    const lastDay = makeDayStats({
      actorStats: [
        makeActorDay(),
        makeActorDay({
          actorId: 'r1',
          actorKind: 'rival',
          labName: 'FrontierMax',
          servedTokens: 4_000,
        }),
      ],
    });
    expect(
      rowsOf('demand', { state, lastDay }).some((row) => row.label === 'FrontierMax'),
    ).toBe(true);
  });
});

describe('drill-down rows that are labs', () => {
  it('carries the actor id on every row that names a lab, so the name is a door', () => {
    const day = makeDayStats({
      shares: [
        makeShare({ actorId: 'player', lab: 'Aurora Labs', share: 0.4 }),
        makeShare({
          actorId: 'cheapmind',
          lab: 'CheapMind',
          share: 0.6,
          isPlayer: false,
        }),
      ],
      actorStats: [
        makeActorDay({ actorId: 'player', labName: 'Aurora Labs' }),
        makeActorDay({
          actorId: 'cheapmind',
          actorKind: 'rival',
          labName: 'CheapMind',
        }),
      ],
    });

    const standings = buildVitalDrilldown('share', { state: makeState(), lastDay: day })
      .sections[0].rows;
    expect(standings.map((row) => row.actorId)).toEqual(['cheapmind', 'player']);

    const field = buildVitalDrilldown('demand', { state: makeState(), lastDay: day })
      .sections.find((section) => section.title === 'THE FIELD')!.rows;
    expect(field.every((row) => row.actorId !== undefined)).toBe(true);
  });

  it('leaves rows that are models, not labs, without one', () => {
    const rows = buildVitalDrilldown('revenue', {
      state: makeState(),
      lastDay: makeDayStats(),
    }).sections[0].rows;

    expect(rows.every((row) => row.actorId === undefined)).toBe(true);
  });
});

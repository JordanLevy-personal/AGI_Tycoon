import {
  BASE_OPEX,
  DAYS_PER_QUARTER,
  HYPE_VALUATION_WEIGHT,
  MIN_VALUATION,
  REVENUE_MULTIPLE,
} from '../engine/constants';
import type {
  ActorDayStats,
  DayModelStats,
  DayStats,
  GameState,
  ModelEntity,
} from '../engine/types';
import { money, num, pct, tokens } from './format';

/**
 * Every headline vital, opened up.
 *
 * A dashboard number that cannot be interrogated is a number the player has to
 * take on faith, and this game asks them to bet a quarter on it. Each builder
 * below turns state the engine already computed into rows a dumb component
 * renders — no recomputation of simulation results, no formatting decisions
 * left to the view, and no DOM in the tests.
 */

export type VitalId =
  | 'demand'
  | 'gpus'
  | 'revenue'
  | 'cost'
  | 'net'
  | 'share'
  | 'valuation';

export const VITAL_IDS: readonly VitalId[] = [
  'demand',
  'gpus',
  'revenue',
  'cost',
  'net',
  'share',
  'valuation',
];

/**
 * Dashboard figures that are not vitals of their own but are doors into one
 * that already answers them.
 *
 * "Served" and "degraded" are both questions about delivery against demand,
 * which the demand drill-down answers per model; giving them their own panels
 * would be a second implementation of the same breakdown, free to disagree
 * with the first.
 */
export const VITAL_FOR_FIGURE = {
  served: 'demand',
  degradation: 'demand',
  servingGpus: 'gpus',
} as const satisfies Record<string, VitalId>;

export type RowTone = 'pos' | 'neg' | 'warn' | 'dim';

export interface DrilldownRow {
  key: string;
  label: string;
  /** The number behind `value`, for tests and for sorting. */
  raw: number;
  value: string;
  /** A paired number where the row is a comparison (served against asked). */
  secondaryRaw?: number;
  secondary?: string;
  /** 0..1 bar fill, when the row has an honest ratio to draw. */
  ratio?: number;
  note?: string;
  tone?: RowTone;
  /** The player's own row, or a roll-up: rendered brighter. */
  emphasis?: boolean;
  /** Set when the row IS a lab, so the component can make its name a door
   * into that lab's profile rather than re-deriving who the row is about. */
  actorId?: string;
}

export interface DrilldownSection {
  title: string;
  /** One line under the title explaining what the rows are. */
  caption?: string;
  rows: DrilldownRow[];
  /** Rendered under a rule. */
  total?: DrilldownRow;
}

export interface VitalDrilldown {
  id: VitalId;
  title: string;
  sections: DrilldownSection[];
  /** Shown instead of the sections when there is nothing to show yet. */
  empty?: string;
  /** A caveat worth saying out loud, e.g. the valuation floor binding. */
  note?: string;
  /** The one number the whole panel adds up to, under every section. */
  bottomLine?: DrilldownRow;
}

export interface DrilldownInput {
  state: GameState;
  lastDay?: DayStats;
}

const TITLES: Record<VitalId, string> = {
  demand: 'DEMAND — who is asking',
  gpus: 'COMPUTE — where the fleet went',
  revenue: 'REVENUE — what pays for it',
  cost: "COST — today's expenses",
  net: "TODAY — the day's income statement",
  share: 'SHARE — the contested market',
  valuation: 'VALUATION — the live mark',
};

const BUILDERS: Record<
  VitalId,
  (input: DrilldownInput, lastDay: DayStats) => Omit<VitalDrilldown, 'id' | 'title'>
> = {
  demand: _demand,
  gpus: _gpus,
  revenue: _revenue,
  cost: _cost,
  net: _net,
  share: _share,
  valuation: _valuation,
};

/**
 * Fields a vital cannot be honest without. A run saved before the drill-down
 * pass has a `lastDay` that predates them, and inventing the numbers would put
 * fiction in the one panel whose entire job is showing the player the truth —
 * so the vital says what is missing and heals on the next tick.
 */
const REQUIRES: Partial<Record<VitalId, ReadonlyArray<keyof DayStats>>> = {
  cost: ['costBreakdown'],
  net: ['costBreakdown'],
  valuation: ['valuation', 'revenueQuarterToDate'],
};

export function buildVitalDrilldown(
  id: VitalId,
  input: DrilldownInput,
): VitalDrilldown {
  const title = TITLES[id];
  const { lastDay } = input;
  if (!lastDay) {
    return {
      id,
      title,
      sections: [],
      empty: 'No simulated day yet — press play to open the books.',
    };
  }
  if ((REQUIRES[id] ?? []).some((field) => lastDay[field] === undefined)) {
    return {
      id,
      title,
      sections: [],
      empty:
        'This day came from an older build and never recorded these numbers — one more simulated day fills them in.',
    };
  }
  return { id, title, ...BUILDERS[id](input, lastDay) };
}

// --- Demand ----------------------------------------------------------------

function _demand(
  input: DrilldownInput,
  lastDay: DayStats,
): Omit<VitalDrilldown, 'id' | 'title'> {
  const rows = _sortedModelRows(input.state, lastDay.models, (model) => model.demandTokens)
    .map(({ model, stats }) => {
      const fill = stats.demandTokens > 0 ? stats.servedTokens / stats.demandTokens : 1;
      return {
        key: stats.modelId,
        label: model?.name ?? stats.modelId,
        raw: stats.demandTokens,
        value: `${tokens(stats.demandTokens)}/day`,
        secondaryRaw: stats.servedTokens,
        secondary: `${tokens(stats.servedTokens)} served`,
        ratio: fill,
        note: `${pct(fill)} filled`,
        tone: _fillTone(fill),
      } satisfies DrilldownRow;
    });

  const sections: DrilldownSection[] = [
    {
      title: 'YOUR MODELS',
      caption: 'requested against delivered, today',
      rows,
      total: {
        key: 'total',
        label: 'TOTAL',
        raw: lastDay.demandTokens,
        value: `${tokens(lastDay.demandTokens)}/day`,
        secondaryRaw: lastDay.servedTokens,
        secondary: `${tokens(lastDay.servedTokens)} served`,
        ratio: 1 - lastDay.degradation,
        emphasis: true,
      },
    },
  ];

  const field = _fieldRows(lastDay, (actor) => actor.demandTokens, (actor) =>
    `${tokens(actor.servedTokens)} served`);
  if (field.length > 1) {
    sections.push({
      title: 'THE FIELD',
      caption: 'demand every lab was asked for today',
      rows: field,
    });
  }

  return { sections };
}

// --- Compute ---------------------------------------------------------------

function _gpus(
  input: DrilldownInput,
  lastDay: DayStats,
): Omit<VitalDrilldown, 'id' | 'title'> {
  const { state } = input;
  const fleet = state.company.gpus + state.company.rentedGpus;
  const serving = _sortedModelRows(state, lastDay.models, (model) => model.gpusUsed)
    .filter(({ stats }) => stats.gpusUsed > 0)
    .map(({ model, stats }) => ({
      key: `serving:${stats.modelId}`,
      label: model?.name ?? stats.modelId,
      raw: stats.gpusUsed,
      value: `${num(stats.gpusUsed)} GPUs`,
      ratio: fleet > 0 ? stats.gpusUsed / fleet : 0,
      note: 'serving',
      tone: 'pos' as const,
    }));

  const training = _trainingRows(state, lastDay.reservedGpus, fleet);
  const idle = Math.max(
    0,
    fleet - serving.reduce((sum, row) => sum + row.raw, 0) - lastDay.reservedGpus,
  );

  const fleetRows: DrilldownRow[] = [
    {
      key: 'owned',
      label: 'Owned',
      raw: state.company.gpus,
      value: `${num(state.company.gpus)} GPUs`,
      note: 'capex paid · carries opex',
      ratio: fleet > 0 ? state.company.gpus / fleet : 0,
    },
    {
      key: 'rented',
      label: 'Rented',
      raw: state.company.rentedGpus,
      value: `${num(state.company.rentedGpus)} GPUs`,
      note: `${money(state.gpuMarket.rentPerQuarter)}/GPU/qtr`,
      ratio: fleet > 0 ? state.company.rentedGpus / fleet : 0,
    },
  ];
  const inTransit = state.pendingGpuDeliveries.reduce(
    (sum, delivery) => sum + delivery.count,
    0,
  );
  if (inTransit > 0) {
    fleetRows.push({
      key: 'inTransit',
      label: 'In transit',
      raw: inTransit,
      value: `${num(inTransit)} GPUs`,
      note: `lead time ${state.gpuMarket.leadTimeDays}d`,
      tone: 'dim',
    });
  }

  return {
    sections: [
      {
        title: 'ALLOCATION',
        caption: 'every GPU in the fleet, and what it did today',
        rows: [
          ...serving,
          ...training,
          {
            key: 'idle',
            label: 'Idle',
            raw: idle,
            value: `${num(idle)} GPUs`,
            ratio: fleet > 0 ? idle / fleet : 0,
            note: idle > 0 ? 'paid for, doing nothing' : 'fully committed',
            tone: idle > fleet * 0.25 ? 'warn' : 'dim',
          },
        ],
        total: {
          key: 'fleet',
          label: 'FLEET',
          raw: fleet,
          value: `${num(fleet)} GPUs`,
          emphasis: true,
        },
      },
      {
        title: 'OWNED VS RENTED',
        rows: fleetRows,
      },
    ],
  };
}

// --- Revenue ---------------------------------------------------------------

/** Per-model revenue, biggest book first. Shared by the Revenue vital and the
 * income statement, so the two can never disagree about a day. */
function _revenueRows(state: GameState, lastDay: DayStats): DrilldownRow[] {
  const total = lastDay.revenueToday;
  return _sortedModelRows(state, lastDay.models, (model) => model.revenue).map(
    ({ model, stats }) => ({
      key: stats.modelId,
      label: model?.name ?? stats.modelId,
      raw: stats.revenue,
      value: `${money(stats.revenue)}/day`,
      ratio: total > 0 ? stats.revenue / total : 0,
      note: model
        ? `${money(model.price)}/1M tok · ${tokens(stats.servedTokens)} served`
        : `${tokens(stats.servedTokens)} served`,
      tone: 'pos' as const,
    }),
  );
}

function _revenue(
  input: DrilldownInput,
  lastDay: DayStats,
): Omit<VitalDrilldown, 'id' | 'title'> {
  const total = lastDay.revenueToday;
  const rows = _revenueRows(input.state, lastDay);

  return {
    sections: [
      {
        title: 'REVENUE BY MODEL',
        caption: 'booked today, biggest book first',
        rows,
        total: {
          key: 'total',
          label: 'TOTAL',
          raw: total,
          value: `${money(total)}/day`,
          emphasis: true,
        },
      },
    ],
  };
}

// --- Cost ------------------------------------------------------------------

/** Today's expense items. Named individually — including the ones a lab is not
 * using — and summing exactly to `costToday`. */
function _expenseRows(state: GameState, lastDay: DayStats): DrilldownRow[] {
  const { costBreakdown } = lastDay;
  const baseOpex = BASE_OPEX / DAYS_PER_QUARTER;
  return [
    _expense('baseOpex', 'Base opex', baseOpex, lastDay.costToday, 'salaries and overhead'),
    _expense(
      'gpuOpex',
      'GPU opex (owned)',
      costBreakdown.opex - baseOpex,
      lastDay.costToday,
      `${num(state.company.gpus)} owned GPUs`,
    ),
    _expense(
      'rent',
      'Hyperscaler rent',
      costBreakdown.rent,
      lastDay.costToday,
      `${num(state.company.rentedGpus)} rented GPUs`,
    ),
    _expense('research', 'R&D', costBreakdown.research, lastDay.costToday, 'budget actually spent'),
    ...(costBreakdown.talent === undefined
      ? []
      : [
          _expense(
            'talent',
            'Talent salaries',
            costBreakdown.talent,
            lastDay.costToday,
            'settled aggregate talent',
          ),
        ]),
    _expense(
      'dataLicenses',
      'Data licences',
      costBreakdown.dataLicenses,
      lastDay.costToday,
      `${state.dataSources.length} sources`,
    ),
  ];
}

function _cost(
  input: DrilldownInput,
  lastDay: DayStats,
): Omit<VitalDrilldown, 'id' | 'title'> {
  const expenses = _expenseRows(input.state, lastDay);

  const serving = _sortedModelRows(input.state, lastDay.models, (model) => model.cost)
    .filter(({ stats }) => stats.cost > 0)
    .map(({ model, stats }) => ({
      key: `serve:${stats.modelId}`,
      label: model?.name ?? stats.modelId,
      raw: stats.cost,
      value: `${money(stats.cost)}/day`,
      ratio: lastDay.costToday > 0 ? stats.cost / lastDay.costToday : 0,
      note: `${money(stats.revenue - stats.cost)} gross/day`,
      tone: (stats.revenue >= stats.cost ? 'pos' : 'neg') as RowTone,
    }));

  const sections: DrilldownSection[] = [
    {
      title: 'EXPENSES',
      caption: 'every stream booked today; capex and funding are not costs',
      rows: expenses,
      total: {
        key: 'total',
        label: 'TOTAL',
        raw: lastDay.costToday,
        value: `${money(lastDay.costToday)}/day`,
        secondaryRaw: lastDay.netToday,
        secondary: `net ${money(lastDay.netToday)}/day`,
        tone: lastDay.netToday >= 0 ? 'pos' : 'neg',
        emphasis: true,
      },
    },
  ];

  if (serving.length > 0) {
    sections.push({
      title: 'COMPUTE COST BY MODEL',
      caption: 'the GPU-opex slice each model burned serving',
      rows: serving,
    });
  }

  return { sections };
}

/**
 * Training rows that reconcile to the day the engine simulated.
 *
 * `run.reservedGpus` is a request, not a fact: an auto-reserving run soaks
 * whatever serving did not need and never writes the total back, and a run
 * that completed today held its GPUs all day and has already left state.
 * `dayReserved` is what actually happened, so the rows are scaled to it and
 * a reservation with no surviving run still gets a line.
 */
function _trainingRows(
  state: GameState,
  dayReserved: number,
  fleet: number,
): DrilldownRow[] {
  const runs = state.trainingRuns;
  if (dayReserved <= 0) return [];
  if (runs.length === 0) {
    return [_trainingRow('runs', 'Training runs', dayReserved, fleet, 'reserved')];
  }

  const nominal = runs.reduce((sum, run) => sum + Math.max(0, run.reservedGpus), 0);
  return runs.map((run, index) => {
    const model = state.models.find((candidate) => candidate.id === run.modelId);
    const weight =
      nominal > 0 ? Math.max(0, run.reservedGpus) / nominal : 1 / runs.length;
    return _trainingRow(
      run.id,
      `${run.kind} · ${model?.name ?? run.id}`,
      dayReserved * weight,
      fleet,
      run.autoReserve ? 'reserved · auto' : 'reserved',
      index,
    );
  });
}

function _trainingRow(
  id: string,
  label: string,
  amount: number,
  fleet: number,
  note: string,
  index = 0,
): DrilldownRow {
  return {
    key: `run:${id}:${index}`,
    label,
    raw: amount,
    value: `${num(amount)} GPUs`,
    ratio: fleet > 0 ? amount / fleet : 0,
    note,
    tone: 'warn',
  };
}

function _expense(
  key: string,
  label: string,
  amount: number,
  total: number,
  note: string,
): DrilldownRow {
  return {
    key,
    label,
    raw: amount,
    value: `${money(amount)}/day`,
    ratio: total > 0 ? amount / total : 0,
    note,
    tone: amount > 0 ? 'neg' : 'dim',
  };
}

// --- Net: the day's income statement ---------------------------------------

/**
 * Both sides of the day, converging on the number on the card.
 *
 * Revenue and Cost each answer half a question; a player deciding whether to
 * cut price or buy compute is asking the whole one. The identity is exact by
 * construction — the same attribution the engine books — so the panel can be
 * read as an arithmetic proof rather than a set of related figures.
 */
function _net(
  input: DrilldownInput,
  lastDay: DayStats,
): Omit<VitalDrilldown, 'id' | 'title'> {
  const revenue = _revenueRows(input.state, lastDay);
  const expenses = _expenseRows(input.state, lastDay);

  return {
    bottomLine: {
      key: 'net',
      label: 'NET TODAY',
      raw: lastDay.netToday,
      value: `${money(lastDay.netToday)}/day`,
      note: `${money(lastDay.revenueToday)} in − ${money(lastDay.costToday)} out`,
      tone: lastDay.netToday >= 0 ? 'pos' : 'neg',
      emphasis: true,
    },
    sections: [
      {
        title: 'REVENUE IN',
        caption: 'serving revenue booked today, per model',
        rows: revenue,
        total: {
          key: 'revenueTotal',
          label: 'TOTAL IN',
          raw: lastDay.revenueToday,
          value: `${money(lastDay.revenueToday)}/day`,
          tone: 'pos',
          emphasis: true,
        },
      },
      {
        title: 'COSTS OUT',
        caption: 'every stream booked today; capex and funding are not costs',
        rows: expenses,
        total: {
          key: 'costTotal',
          label: 'TOTAL OUT',
          raw: lastDay.costToday,
          value: `${money(lastDay.costToday)}/day`,
          tone: 'neg',
          emphasis: true,
        },
      },
      _computeAllocation(input.state, lastDay),
    ],
  };
}

/**
 * Where the GPU-opex line above actually went. An allocation, not an addition:
 * these slices sum to that one line, which is why training compute can be made
 * visible without being counted twice.
 */
function _computeAllocation(
  state: GameState,
  lastDay: DayStats,
): DrilldownSection {
  const gpuOpex = lastDay.costBreakdown.opex - BASE_OPEX / DAYS_PER_QUARTER;
  const fleet = Math.max(1, state.company.gpus + state.company.rentedGpus);
  const perGpu = gpuOpex / fleet;
  const serving = _sortedModelRows(state, lastDay.models, (model) => model.gpusUsed)
    .filter(({ stats }) => stats.gpusUsed > 0)
    .map(({ model, stats }) => ({
      key: `alloc:${stats.modelId}`,
      label: `Serving · ${model?.name ?? stats.modelId}`,
      raw: stats.gpusUsed * perGpu,
      value: `${money(stats.gpusUsed * perGpu)}/day`,
      ratio: gpuOpex > 0 ? (stats.gpusUsed * perGpu) / gpuOpex : 0,
      note: `${num(stats.gpusUsed)} GPUs`,
      tone: 'pos' as const,
    }));

  const training = _trainingRows(state, lastDay.reservedGpus, fleet).map((row) => ({
    ...row,
    key: `alloc:${row.key}`,
    label: `Training · ${row.label}`,
    raw: row.raw * perGpu,
    value: `${money(row.raw * perGpu)}/day`,
    ratio: gpuOpex > 0 ? (row.raw * perGpu) / gpuOpex : 0,
    note: `${num(row.raw)} GPUs`,
  }));

  const allocated =
    serving.reduce((sum, row) => sum + row.raw, 0) +
    training.reduce((sum, row) => sum + row.raw, 0);

  return {
    title: 'WHERE THE COMPUTE BILL WENT',
    caption: 'a split of the GPU-opex line above, not an addition to it',
    rows: [
      ...serving,
      ...training,
      {
        key: 'alloc:idle',
        label: 'Idle',
        raw: Math.max(0, gpuOpex - allocated),
        value: `${money(Math.max(0, gpuOpex - allocated))}/day`,
        ratio: gpuOpex > 0 ? Math.max(0, gpuOpex - allocated) / gpuOpex : 0,
        note: 'paid for, doing nothing',
        tone: 'warn',
      },
    ],
  };
}

// --- Share -----------------------------------------------------------------

function _share(
  _input: DrilldownInput,
  lastDay: DayStats,
): Omit<VitalDrilldown, 'id' | 'title'> {
  const rows = [...(lastDay.shares ?? [])]
    .sort((a, b) => b.share - a.share)
    .map((entry) => ({
      key: entry.actorId,
      actorId: entry.actorId,
      label: entry.lab,
      raw: entry.share,
      value: `${(entry.share * 100).toFixed(1)}%`,
      secondaryRaw: entry.servedTokens,
      secondary: `${tokens(entry.servedTokens)} served`,
      ratio: entry.share,
      note: `${tokens(entry.demandTokens)} asked`,
      emphasis: entry.isPlayer || entry.lab === 'You',
      tone: (entry.isPlayer ? 'pos' : undefined) as RowTone | undefined,
    }));

  return {
    sections: [
      {
        title: 'STANDINGS',
        caption: 'share of tokens actually delivered today',
        rows,
      },
    ],
  };
}

// --- Valuation -------------------------------------------------------------

function _valuation(
  input: DrilldownInput,
  lastDay: DayStats,
): Omit<VitalDrilldown, 'id' | 'title'> {
  const { state } = input;
  const daysElapsed = ((lastDay.day - 1) % DAYS_PER_QUARTER) + 1;
  const runRate = (lastDay.revenueQuarterToDate / daysElapsed) * DAYS_PER_QUARTER;
  const annualized = runRate * 4;
  const beforeHype = annualized * REVENUE_MULTIPLE;
  const hypeFactor = 1 + (lastDay.hype / 100) * HYPE_VALUATION_WEIGHT;
  const stake = lastDay.valuation * state.company.ownershipFraction;
  const sinceClose = lastDay.valuation - state.company.valuation;
  const lastRound = state.lastRoundValuation;

  const marks: DrilldownRow[] = [
    {
      key: 'close',
      label: 'Last quarter close',
      raw: state.company.valuation,
      value: money(state.company.valuation),
      note: 'the frozen mark the books settled on',
    },
    {
      key: 'sinceClose',
      label: 'Since close',
      raw: sinceClose,
      value: money(sinceClose),
      tone: sinceClose >= 0 ? 'pos' : 'neg',
    },
  ];
  if (lastRound !== undefined) {
    marks.push(
      {
        key: 'round',
        label: 'Last round',
        raw: lastRound,
        value: money(lastRound),
        note: 'what investors priced you at',
      },
      {
        key: 'sinceRound',
        label: 'Since round',
        raw: lastDay.valuation - lastRound,
        value: money(lastDay.valuation - lastRound),
        tone: lastDay.valuation >= lastRound ? 'pos' : 'neg',
      },
    );
  }
  marks.push({
    key: 'stake',
    label: `Your stake (${pct(state.company.ownershipFraction)})`,
    raw: stake,
    value: money(stake),
    emphasis: true,
  });

  return {
    note:
      lastDay.valuation <= MIN_VALUATION
        ? `Revenue is not carrying the mark — the ${money(MIN_VALUATION)} floor is.`
        : undefined,
    sections: [
      {
        title: 'BASIS',
        caption: `marked every day off the quarter book so far (day ${daysElapsed} of ${DAYS_PER_QUARTER})`,
        rows: [
          {
            key: 'runRate',
            label: 'Revenue run-rate (qtr)',
            raw: runRate,
            value: money(runRate),
            note: `${money(lastDay.revenueQuarterToDate)} booked over ${daysElapsed}d`,
          },
          {
            key: 'annualized',
            label: 'Annualized',
            raw: annualized,
            value: money(annualized),
          },
          {
            key: 'multiple',
            label: `× ${REVENUE_MULTIPLE} revenue multiple`,
            raw: beforeHype,
            value: money(beforeHype),
          },
          {
            key: 'hype',
            label: 'Hype factor',
            raw: hypeFactor,
            value: `×${hypeFactor.toFixed(2)}`,
            note: `hype ${Math.round(lastDay.hype)}`,
            tone: hypeFactor > 1 ? 'pos' : 'dim',
          },
        ],
        total: {
          key: 'mark',
          label: "TODAY'S MARK",
          raw: lastDay.valuation,
          value: money(lastDay.valuation),
          emphasis: true,
        },
      },
      {
        title: 'AGAINST THE RECORD',
        rows: marks,
      },
    ],
  };
}

// --- Shared helpers --------------------------------------------------------

/** Join a day's per-model stats to the portfolio, biggest first. */
function _sortedModelRows(
  state: GameState,
  models: readonly DayModelStats[],
  weight: (stats: DayModelStats) => number,
): Array<{ model?: ModelEntity; stats: DayModelStats }> {
  return [...models]
    .sort((a, b) => weight(b) - weight(a))
    .map((stats) => ({
      model: state.models.find((candidate) => candidate.id === stats.modelId),
      stats,
    }));
}

/** Every lab's row for the same measure, biggest first, player flagged. */
function _fieldRows(
  lastDay: DayStats,
  weight: (actor: ActorDayStats) => number,
  note: (actor: ActorDayStats) => string,
): DrilldownRow[] {
  return [...(lastDay.actorStats ?? [])]
    .sort((a, b) => weight(b) - weight(a))
    .map((actor) => ({
      key: actor.actorId,
      actorId: actor.actorId,
      label: actor.labName,
      raw: weight(actor),
      value: `${tokens(weight(actor))}/day`,
      note: note(actor),
      emphasis: actor.actorKind === 'player',
    }));
}

function _fillTone(fill: number): RowTone {
  if (fill >= 0.99) return 'pos';
  if (fill >= 0.9) return 'warn';
  return 'neg';
}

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
  | 'share'
  | 'valuation';

export const VITAL_IDS: readonly VitalId[] = [
  'demand',
  'gpus',
  'revenue',
  'cost',
  'share',
  'valuation',
];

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

  const training = state.trainingRuns.map((run) => {
    const model = state.models.find((candidate) => candidate.id === run.modelId);
    return {
      key: `run:${run.id}`,
      label: `${run.kind} · ${model?.name ?? run.id}`,
      raw: run.reservedGpus,
      value: `${num(run.reservedGpus)} GPUs`,
      ratio: fleet > 0 ? run.reservedGpus / fleet : 0,
      note: run.autoReserve ? 'reserved · auto' : 'reserved',
      tone: 'warn' as const,
    } satisfies DrilldownRow;
  });

  const allocated =
    serving.reduce((sum, row) => sum + row.raw, 0) +
    training.reduce((sum, row) => sum + row.raw, 0);
  const idle = Math.max(0, fleet - allocated);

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

function _revenue(
  input: DrilldownInput,
  lastDay: DayStats,
): Omit<VitalDrilldown, 'id' | 'title'> {
  const total = lastDay.revenueToday;
  const rows = _sortedModelRows(input.state, lastDay.models, (model) => model.revenue)
    .map(({ model, stats }) => ({
      key: stats.modelId,
      label: model?.name ?? stats.modelId,
      raw: stats.revenue,
      value: `${money(stats.revenue)}/day`,
      ratio: total > 0 ? stats.revenue / total : 0,
      note: model
        ? `${money(model.price)}/1M tok · ${tokens(stats.servedTokens)} served`
        : `${tokens(stats.servedTokens)} served`,
      tone: 'pos' as const,
    }));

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

function _cost(
  input: DrilldownInput,
  lastDay: DayStats,
): Omit<VitalDrilldown, 'id' | 'title'> {
  const { costBreakdown } = lastDay;
  const baseOpex = BASE_OPEX / DAYS_PER_QUARTER;
  const gpuOpex = costBreakdown.opex - baseOpex;
  const expenses: DrilldownRow[] = [
    _expense('baseOpex', 'Base opex', baseOpex, lastDay.costToday, 'salaries and overhead'),
    _expense(
      'gpuOpex',
      'GPU opex (owned)',
      gpuOpex,
      lastDay.costToday,
      `${num(input.state.company.gpus)} owned GPUs`,
    ),
    _expense(
      'rent',
      'Hyperscaler rent',
      costBreakdown.rent,
      lastDay.costToday,
      `${num(input.state.company.rentedGpus)} rented GPUs`,
    ),
    _expense('research', 'R&D', costBreakdown.research, lastDay.costToday, 'budget actually spent'),
    _expense(
      'dataLicenses',
      'Data licences',
      costBreakdown.dataLicenses,
      lastDay.costToday,
      `${input.state.dataSources.length} sources`,
    ),
  ];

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

// --- Share -----------------------------------------------------------------

function _share(
  _input: DrilldownInput,
  lastDay: DayStats,
): Omit<VitalDrilldown, 'id' | 'title'> {
  const rows = [...(lastDay.shares ?? [])]
    .sort((a, b) => b.share - a.share)
    .map((entry) => ({
      key: entry.actorId,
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

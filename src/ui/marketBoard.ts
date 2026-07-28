import type {
  DayStats,
  GameState,
  ModelEntity,
  Rival,
  RivalLifecycleStatus,
  RivalStrategy,
} from '../engine/types';
import { labColor } from './shareSeries';
import { buildUptime, type UptimeByActor } from './uptime';
import { playerLabName } from '../engine/state';

/**
 * You and the field, lined up on the same columns.
 *
 * The Market tab already showed each rival in loving detail on its own card,
 * which is exactly the wrong shape for the only question that matters day to
 * day: am I winning? One row per lab, one column per measure, player row
 * distinguished — a table you can read across.
 */
export interface MarketBoardRow {
  actorId: string;
  lab: string;
  isPlayer: boolean;
  strategy?: RivalStrategy;
  status: RivalLifecycleStatus;
  color: string;
  /** The lab's flagship: its highest-capability model that is for sale. */
  model: string;
  capability: number;
  price: number;
  /** Capability per dollar of list price — the old price/perf board's score. */
  capabilityPerDollar: number;
  servedTokens: number;
  share: number;
  revenuePerDay: number;
  /** Owned + rented + paid-for and in transit. */
  gpus: number;
  trust: number;
  /** Trailing delivered-over-requested, 0..1. Trust says whether a lab is
   * liked; this says whether it served. */
  uptime: number;
}

const SELLABLE = new Set<ModelEntity['status']>(['serving', 'openWeights']);

export function buildMarketBoard(
  state: GameState,
  lastDay?: DayStats,
  dailySeries: readonly DayStats[] = [],
): MarketBoardRow[] {
  // Before the store has a window, today's own book is the whole history.
  const uptime = buildUptime(
    dailySeries.length > 0 ? dailySeries : lastDay ? [lastDay] : [],
  );
  const rows = [
    _playerRow(state, lastDay, uptime),
    ...state.rivals.map((rival) => _rivalRow(rival, lastDay, uptime)),
  ];

  // Before the first tick nobody has a share, so rank on the only claim
  // anyone has actually made: what they shipped.
  return rows.sort((a, b) =>
    b.share !== a.share ? b.share - a.share : b.capability - a.capability,
  );
}

function _playerRow(
  state: GameState,
  lastDay: DayStats | undefined,
  uptime: UptimeByActor,
): MarketBoardRow {
  const flagship = _flagship(state.models);
  const actor = lastDay?.actorStats?.find((row) => row.actorId === 'player');
  const share = lastDay?.shares?.find((entry) => entry.actorId === 'player');

  return {
    actorId: 'player',
    lab: playerLabName(state),
    isPlayer: true,
    status: 'active',
    color: labColor('player', true),
    model: flagship?.name ?? '—',
    capability: flagship?.stats.capability ?? 0,
    price: flagship?.price ?? 0,
    capabilityPerDollar: _perDollar(
      flagship?.stats.capability ?? 0,
      flagship?.price ?? 0,
    ),
    servedTokens: actor?.servedTokens ?? 0,
    share: share?.share ?? 0,
    revenuePerDay: actor?.revenueToday ?? 0,
    gpus: _fleet(state.company.gpus, state.company.rentedGpus, state.pendingGpuDeliveries),
    trust: actor?.trust ?? state.company.trust,
    uptime: uptime.player ?? 1,
  };
}

function _rivalRow(
  rival: Rival,
  lastDay: DayStats | undefined,
  uptime: UptimeByActor,
): MarketBoardRow {
  const actor = lastDay?.actorStats?.find((row) => row.actorId === rival.id);
  const share = lastDay?.shares?.find((entry) => entry.actorId === rival.id);

  return {
    actorId: rival.id,
    lab: rival.name,
    isPlayer: false,
    strategy: rival.strategy,
    status: rival.solvency?.status ?? 'active',
    color: labColor(rival.id, false, rival.strategy),
    // A rival publishes one headline model; its portfolio is the engine's
    // business, and the summary scalars are what the market can see.
    model: rival.modelName,
    capability: rival.capability,
    price: rival.price,
    capabilityPerDollar: _perDollar(rival.capability, rival.price),
    servedTokens: actor?.servedTokens ?? 0,
    share: share?.share ?? 0,
    revenuePerDay: actor?.revenueToday ?? 0,
    gpus: _fleet(
      rival.company.gpus,
      rival.company.rentedGpus,
      rival.pendingGpuDeliveries,
    ),
    trust: actor?.trust ?? rival.company.trust,
    uptime: uptime[rival.id] ?? 1,
  };
}

function _flagship(models: readonly ModelEntity[]): ModelEntity | undefined {
  return models
    .filter((model) => SELLABLE.has(model.status))
    .reduce<ModelEntity | undefined>(
      (best, model) =>
        !best || model.stats.capability > best.stats.capability ? model : best,
      undefined,
    );
}

function _perDollar(capability: number, price: number): number {
  return price > 0 ? capability / price : 0;
}

function _fleet(
  owned: number,
  rented: number,
  pending: readonly { count: number }[] = [],
): number {
  return (
    owned + rented + pending.reduce((sum, delivery) => sum + delivery.count, 0)
  );
}

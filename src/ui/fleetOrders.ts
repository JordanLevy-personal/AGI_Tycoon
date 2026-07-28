import { playerLabName } from '../engine/state';
import type { GameState, GpuDelivery } from '../engine/types';
import { labColor } from './shareSeries';

/**
 * Compute in transit, for the whole market.
 *
 * The engine has always known this and only the player's own share of it was
 * ever visible, as a single "in transit" number inside a drill-down. Every lab
 * buys off the same shelf, so who has ordered what and when it lands is the
 * clearest forward-looking signal in the game: a rival with three hundred GPUs
 * arriving in a fortnight is a rival about to serve a great deal more than they
 * serve today, and the supply/demand chart underneath is the reason the price
 * moved when they bought them.
 */

export interface PendingOrderRow {
  key: string;
  actorId: string;
  lab: string;
  isPlayer: boolean;
  color: string;
  count: number;
  /** Absolute day the order was placed; undefined on pre-record orders. */
  orderedOnDay?: number;
  orderedLabel: string;
  arrivesOnDay: number;
  /** Days from `today` until it lands; never negative. */
  daysRemaining: number;
  etaLabel: string;
}

export function buildPendingOrders(
  state: GameState,
  today: number,
): PendingOrderRow[] {
  const rows = [
    ..._rows(state.pendingGpuDeliveries, 'player', playerLabName(state), true, today),
    ...state.rivals.flatMap((rival) =>
      _rows(
        rival.pendingGpuDeliveries,
        rival.id,
        rival.name,
        false,
        today,
        rival.strategy,
      ),
    ),
  ];

  return rows.sort((a, b) => a.arrivesOnDay - b.arrivesOnDay);
}

function _rows(
  deliveries: readonly GpuDelivery[] | undefined,
  actorId: string,
  lab: string,
  isPlayer: boolean,
  today: number,
  strategy?: Parameters<typeof labColor>[2],
): PendingOrderRow[] {
  return (deliveries ?? []).map((delivery, index) => {
    const daysRemaining = Math.max(0, delivery.arrivesOnDay - today);
    return {
      key: `${actorId}:${index}:${delivery.arrivesOnDay}`,
      actorId,
      lab,
      isPlayer,
      color: labColor(actorId, isPlayer, strategy),
      count: delivery.count,
      orderedOnDay: delivery.orderedOnDay,
      orderedLabel:
        delivery.orderedOnDay === undefined ? '—' : `D${delivery.orderedOnDay}`,
      arrivesOnDay: delivery.arrivesOnDay,
      daysRemaining,
      etaLabel:
        daysRemaining === 0
          ? 'landing today'
          : `D${delivery.arrivesOnDay} · ${daysRemaining}d`,
    };
  });
}

import { openOrderFor, quotedEtaDays } from '../engine/_producer';
import { playerLabName } from '../engine/state';
import type { GameState, GpuDelivery, GpuOrder } from '../engine/types';
import { labColor } from './shareSeries';

/**
 * The producer's order book, as the player sees it.
 *
 * Compute market v2 put every buyer in the game — the player, four rivals and
 * three hyperscaler pools — into one FIFO queue at one manufacturer, and the
 * Compute tab showed a strip of the player's own racks already on the road.
 * That is the *end* of the story. The queue itself is where the decision lives:
 * who is in front of you, how many units they committed to, what they paid on
 * the day they signed, and how long the fabs say it will take to reach you.
 *
 * It replaces `fleetOrders.ts`, which read `pendingGpuDeliveries` — the shipped
 * tail — and called it "compute in transit". The shipped tail is still here,
 * under `inTransit`, because racks on a lorry are a real thing to watch; it is
 * just not the market.
 */

export interface OrderQueueRow {
  key: string;
  orderId: string;
  /** 1-based place in the line. */
  position: number;
  buyerId: string;
  buyerName: string;
  kind: GpuOrder['buyerKind'];
  isPlayer: boolean;
  /** True when clicking the name opens a lab profile. Pools have none. */
  hasProfile: boolean;
  color: string;
  units: number;
  orderedOnDay: number;
  orderedLabel: string;
  /** Spot price locked on the day it was signed. */
  pricePerUnit: number;
  etaDays: number;
  estimatedArrivalDay: number;
  etaLabel: string;
}

export interface InTransitRow {
  key: string;
  buyerId: string;
  buyerName: string;
  isPlayer: boolean;
  color: string;
  units: number;
  orderedOnDay?: number;
  orderedLabel: string;
  arrivesOnDay: number;
  daysRemaining: number;
  etaLabel: string;
}

/** Where the player stands, when they are standing anywhere. */
export interface PlayerQueuePlace {
  orderId: string;
  position: number;
  units: number;
  /** Units committed ahead of you — the wait you bought into. */
  unitsAhead: number;
  etaDays: number;
  estimatedArrivalDay: number;
}

export interface OrderQueueModel {
  rows: OrderQueueRow[];
  inTransit: InTransitRow[];
  /** Every unit committed and unbuilt, across the whole book. */
  totalUnits: number;
  productionPerQuarter: number;
  playerOrder?: PlayerQueuePlace;
}

export function buildOrderQueue(state: GameState, today: number): OrderQueueModel {
  const producer = state.gpuMarket.producer;
  const rows = producer.queue.map((order, index) =>
    _queueRow(state, order, index, today),
  );
  const mine = rows.find((row) => row.isPlayer);

  return {
    rows,
    inTransit: _inTransitRows(state, today),
    totalUnits: rows.reduce((sum, row) => sum + row.units, 0),
    productionPerQuarter: producer.productionPerQuarter,
    playerOrder: mine
      ? {
          orderId: mine.orderId,
          position: mine.position,
          units: mine.units,
          unitsAhead: rows
            .slice(0, mine.position - 1)
            .reduce((sum, row) => sum + row.units, 0),
          etaDays: mine.etaDays,
          estimatedArrivalDay: mine.estimatedArrivalDay,
        }
      : undefined,
  };
}

/** What the ORDER GPUS control may do today, and why not when it may not. */
export interface GpuOrderControlModel {
  canOrder: boolean;
  /** Present exactly when `canOrder` is false. */
  reason?: string;
  /** The player's own unfulfilled order, when there is one. */
  openOrder?: PlayerQueuePlace;
  /** The wait a fresh order of `units` would be quoted right now. */
  quotedEtaDays: number;
  pricePerGpu: number;
  costForUnits: number;
}

export function buildGpuOrderControl(
  state: GameState,
  units: number,
): GpuOrderControlModel {
  const producer = state.gpuMarket.producer;
  const wanted = Number.isFinite(units) ? Math.max(0, units) : 0;
  const open = openOrderFor(producer, 'player');
  const base = {
    quotedEtaDays: quotedEtaDays(producer, wanted),
    pricePerGpu: state.gpuMarket.pricePerGpu,
    costForUnits: wanted * state.gpuMarket.pricePerGpu,
  };
  if (!open) {
    return { canOrder: true, ...base };
  }
  const unitsAhead = producer.queue
    .slice(0, open.index)
    .reduce((sum, order) => sum + order.units, 0);
  return {
    canOrder: false,
    // The same sentence the engine's own rejection warning tells, said before
    // the click rather than after it.
    reason:
      `One open order per lab — your ${open.order.units.toLocaleString()} ` +
      `GPUs are ${open.index + 1} of ${producer.queue.length} in the queue, ` +
      `about ${open.order.etaDays} days out. You can order again the day they ship.`,
    openOrder: {
      orderId: open.order.id,
      position: open.index + 1,
      units: open.order.units,
      unitsAhead,
      etaDays: open.order.etaDays,
      estimatedArrivalDay: open.order.estimatedArrivalDay,
    },
    ...base,
  };
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

function _queueRow(
  state: GameState,
  order: GpuOrder,
  index: number,
  today: number,
): OrderQueueRow {
  const buyer = _buyer(state, order.buyerId, order.buyerKind);
  const daysRemaining = Math.max(0, order.estimatedArrivalDay - today);
  return {
    key: order.id,
    orderId: order.id,
    position: index + 1,
    buyerId: order.buyerId,
    buyerName: buyer.name,
    kind: order.buyerKind,
    isPlayer: buyer.isPlayer,
    hasProfile: buyer.hasProfile,
    color: buyer.color,
    units: order.units,
    orderedOnDay: order.orderedOnDay,
    orderedLabel: `D${order.orderedOnDay}`,
    pricePerUnit: order.pricePerUnit,
    etaDays: order.etaDays,
    estimatedArrivalDay: order.estimatedArrivalDay,
    etaLabel:
      daysRemaining === 0
        ? 'shipping now'
        : `~${order.etaDays}d · D${order.estimatedArrivalDay}`,
  };
}

function _inTransitRows(state: GameState, today: number): InTransitRow[] {
  const rows = [
    ..._deliveries(state, state.pendingGpuDeliveries, 'player', today),
    ...state.rivals.flatMap((rival) =>
      _deliveries(state, rival.pendingGpuDeliveries, rival.id, today),
    ),
    ...state.hyperscalers.flatMap((host) =>
      _deliveries(state, host.pendingDeliveries, host.id, today),
    ),
  ];
  return rows.sort((left, right) => left.arrivesOnDay - right.arrivesOnDay);
}

function _deliveries(
  state: GameState,
  deliveries: readonly GpuDelivery[] | undefined,
  buyerId: string,
  today: number,
): InTransitRow[] {
  const buyer = _buyer(state, buyerId);
  return (deliveries ?? []).map((delivery, index) => {
    const daysRemaining = Math.max(0, delivery.arrivesOnDay - today);
    return {
      key: `${buyerId}:${index}:${delivery.arrivesOnDay}`,
      buyerId,
      buyerName: buyer.name,
      isPlayer: buyer.isPlayer,
      color: buyer.color,
      units: delivery.count,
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

interface QueueBuyer {
  name: string;
  isPlayer: boolean;
  hasProfile: boolean;
  color: string;
}

/**
 * Who a buyer id belongs to. Pools are named like anybody else but they are
 * not doors: there is no hyperscaler profile to open, and a name that looks
 * clickable and is not is worse than a name that does not.
 */
function _buyer(
  state: GameState,
  buyerId: string,
  kind?: GpuOrder['buyerKind'],
): QueueBuyer {
  if (buyerId === 'player') {
    return {
      name: playerLabName(state),
      isPlayer: true,
      hasProfile: true,
      color: labColor('player', true),
    };
  }
  const rival = state.rivals.find((candidate) => candidate.id === buyerId);
  if (rival && kind !== 'hyperscaler') {
    return {
      name: rival.name,
      isPlayer: false,
      hasProfile: true,
      color: labColor(rival.id, false, rival.strategy),
    };
  }
  const host = state.hyperscalers.find((candidate) => candidate.id === buyerId);
  return {
    name: host?.name ?? buyerId,
    isPlayer: false,
    hasProfile: false,
    color: HYPERSCALER_COLOR,
  };
}

/** One colour for every pool: they are the market's furniture, not rivals, and
 * five lab colours plus three more would make the queue unreadable. */
export const HYPERSCALER_COLOR = '#8aa0bd';

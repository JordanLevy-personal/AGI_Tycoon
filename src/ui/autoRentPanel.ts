import {
  AUTO_RENT_DEFAULT_MAX_GPUS,
  AUTO_RENT_DEFAULT_MAX_RATE,
} from '../engine/constants';
import type { GameState } from '../engine/types';

/**
 * Auto-rent, with a switch on it at last.
 *
 * The engine has run this pass daily for the player and every rival since
 * compute market v2 — rent the shortfall between the fleet and the book, never
 * above a rate you named, never past a unit cap — and the only way to turn it
 * on was to dispatch the canonical action by hand.
 *
 * The defaults shown before the player has ever touched it are the engine's
 * own, so switching it on does exactly what the panel was already saying it
 * would. `poolsInReach` is the honest read on the rate cap: a cap below every
 * pool's quote is a switch that will never fire, and the panel should say so
 * before the player waits a quarter to find out.
 */

export interface AutoRentPanelModel {
  enabled: boolean;
  maxRatePerQuarter: number;
  maxGpus: number;
  /** GPUs auto-rent itself is holding right now. */
  autoRentedGpus: number;
  /** Everything the lab rents, auto-rented or not. */
  rentedGpus: number;
  /** Pools quoting at or below the cap today. */
  poolsInReach: number;
  poolsTotal: number;
  /** The cheapest live quote, so a cap can be set against something real. */
  cheapestQuotePerQuarter: number;
}

export function buildAutoRentPanel(state: GameState): AutoRentPanelModel {
  const settings = state.company.autoRent;
  const maxRatePerQuarter = settings?.maxRatePerQuarter ?? AUTO_RENT_DEFAULT_MAX_RATE;
  const quotes = state.hyperscalers.map((host) => host.quotePerQuarter);

  return {
    enabled: settings?.enabled ?? false,
    maxRatePerQuarter,
    maxGpus: settings?.maxGpus ?? AUTO_RENT_DEFAULT_MAX_GPUS,
    autoRentedGpus: state.company.autoRentedGpus ?? 0,
    rentedGpus: state.company.rentedGpus,
    poolsInReach: quotes.filter((quote) => quote <= maxRatePerQuarter + 1e-9).length,
    poolsTotal: state.hyperscalers.length,
    cheapestQuotePerQuarter: quotes.length > 0 ? Math.min(...quotes) : 0,
  };
}

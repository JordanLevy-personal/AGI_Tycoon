import { EVENT_DECK, type EventCard } from './data/events';
import type { Rng } from './types';

export function drawEvent(rng: Rng): EventCard {
  const index = Math.min(Math.floor(rng() * EVENT_DECK.length), EVENT_DECK.length - 1);
  return EVENT_DECK[index];
}

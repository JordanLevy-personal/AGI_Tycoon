import {
  EVENT_DECK,
  type EventCard,
  type EventEffects,
} from './data/events';
import type { Rng } from './types';

export interface ResolvedEvent {
  headline: string;
  effects: EventEffects;
}

export function drawEvent(rng: Rng): EventCard {
  const index = Math.min(Math.floor(rng() * EVENT_DECK.length), EVENT_DECK.length - 1);
  return EVENT_DECK[index];
}

/** Resolve an experimental event through owned strategic assets, without
 * coupling the simulation executor to individual card ids. */
export function resolveEvent(
  card: EventCard,
  acquiredSourceIds: readonly string[],
): ResolvedEvent {
  const mitigation = card.mitigation;
  if (
    !mitigation ||
    !acquiredSourceIds.includes(mitigation.requiresSourceId)
  ) {
    return {
      headline: card.headline,
      effects: { ...card.effects },
    };
  }
  return {
    headline: mitigation.headline,
    effects: {
      ...card.effects,
      ...mitigation.effects,
    },
  };
}

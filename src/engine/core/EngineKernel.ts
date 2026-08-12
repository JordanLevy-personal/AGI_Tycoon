import type {
  EngineContext,
  SimulationPhase,
  SimulationSystem,
  SystemResult,
} from './contracts';
import type { StateInvariant } from './invariants';
import type { GameState } from '../types';

const PHASE_ORDER: readonly SimulationPhase[] = [
  'opening',
  'planning',
  'market',
  'operations',
  'finance',
  'research',
  'resolution',
];

export class EngineKernel {
  readonly #systems: readonly SimulationSystem[];
  readonly #invariants: readonly StateInvariant[];

  constructor(
    systems: readonly SimulationSystem[],
    invariants: readonly StateInvariant[] = [],
  ) {
    const identifiers = new Set<string>();
    for (const system of systems) {
      if (identifiers.has(system.id)) {
        throw new Error(`duplicate simulation system identifier: ${system.id}`);
      }
      identifiers.add(system.id);
    }

    this.#systems = systems
      .map((system, registrationOrder) => ({ system, registrationOrder }))
      .sort(
        (left, right) =>
          PHASE_ORDER.indexOf(left.system.phase) -
            PHASE_ORDER.indexOf(right.system.phase) ||
          left.registrationOrder - right.registrationOrder,
      )
      .map(({ system }) => system);
    this.#invariants = [...invariants];
  }

  advance(state: Readonly<GameState>, context: EngineContext): SystemResult {
    let next = state as GameState;
    const events: SystemResult['events'][number][] = [];
    const contributions: SystemResult['contributions'][number][] = [];

    for (const system of this.#systems) {
      const result = system.advance(next, context);
      next = result.state;
      events.push(...result.events);
      contributions.push(...result.contributions);
      for (const invariant of this.#invariants) {
        invariant(next);
      }
    }

    return { state: next, events, contributions };
  }
}

import type {
  Contribution,
  GameEvent,
  GameState,
  PlayerAction,
  Rng,
} from '../types';
import type { Ruleset } from './rules';

export type SimulationPhase =
  | 'opening'
  | 'planning'
  | 'market'
  | 'operations'
  | 'finance'
  | 'research'
  | 'resolution';

export interface TraceBooker {
  book(metric: string, contribution: Contribution): void;
}

export interface EngineContext {
  readonly rules: Ruleset;
  readonly rng: Rng;
  readonly trace: TraceBooker;
}

export interface SystemResult {
  readonly state: GameState;
  readonly events: readonly GameEvent[];
  readonly contributions: readonly Contribution[];
}

export interface SimulationSystem {
  readonly id: string;
  readonly phase: SimulationPhase;
  advance(state: Readonly<GameState>, context: EngineContext): SystemResult;
}

export interface ActionValidation {
  readonly ok: boolean;
  readonly reason?: string;
}

export interface ActionHandler<TAction extends PlayerAction> {
  validate(state: Readonly<GameState>, action: TAction): ActionValidation;
  apply(
    state: Readonly<GameState>,
    action: TAction,
    context: EngineContext,
  ): SystemResult;
}

import { GAME_LENGTH_QUARTERS } from '../engine/constants';
import { evaluateEnding } from '../engine/endings';
import { runDay } from '../engine/simulation';
import type {
  DayResult,
  EndingEvaluation,
  GameState,
} from '../engine/types';

export interface TickBatch {
  /** Every canonical daily result, retained for telemetry and event feeds. */
  results: DayResult[];
  final: DayResult;
  ending?: EndingEvaluation;
}

/**
 * Advances the pure daily engine several times while stopping at every point
 * where the player must see or decide something. High UI speeds can therefore
 * render once per batch without skipping simulation, telemetry, attention, or
 * quarter boundaries.
 */
export function advanceTickBatch(
  initialState: GameState,
  maxDays: number,
): TickBatch {
  if (!Number.isInteger(maxDays) || maxDays < 1) {
    throw new Error('advanceTickBatch maxDays must be a positive integer');
  }

  const results: DayResult[] = [];
  let state = initialState;
  let ending: EndingEvaluation | undefined;

  for (let index = 0; index < maxDays; index += 1) {
    const result = runDay(state, []);
    results.push(result);

    const candidate = evaluateEnding(result.state, {
      marketShare: result.dayStats.marketShare,
    });
    const gameOver =
      result.state.company.cash < 0 ||
      result.state.quarter > GAME_LENGTH_QUARTERS ||
      (result.quarterReport !== undefined &&
        candidate.primary === 'operatingCollapse');
    ending = gameOver ? candidate : undefined;

    const needsAttention = result.events.some(
      (event) => event.kind === 'modelReady',
    );
    if (ending || result.quarterReport || needsAttention) {
      break;
    }

    state = result.state;
  }

  const final = results.at(-1);
  if (!final) {
    throw new Error('advanceTickBatch produced no daily results');
  }

  return { results, final, ending };
}

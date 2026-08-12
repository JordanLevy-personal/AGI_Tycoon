import { DISTILLATION_ENABLED } from './constants';

/**
 * Build flags for mechanics that are parked rather than removed.
 *
 * A parked mechanic keeps its engine code — the action, its laws, its research
 * node, its tests — and loses only its reachability. That is what makes the
 * decision reversible: flipping the constant in `constants.ts` restores the
 * behaviour, and the contract suite proves it by exercising both states.
 *
 * The live read goes through `isDistillationEnabled()` rather than the constant
 * so a test can pin either state without a module mock. Nothing in `src/`
 * outside this module writes it; the setters are named for what they are.
 */

let _distillationEnabled: boolean = DISTILLATION_ENABLED;

export function isDistillationEnabled(): boolean {
  return _distillationEnabled;
}

/** Test-only. Production code reads the flag; only a contract test sets it. */
export function __setDistillationEnabled(enabled: boolean): void {
  _distillationEnabled = enabled;
}

/** Test-only. Restores every flag to what this build actually ships. */
export function __resetFeatureFlags(): void {
  _distillationEnabled = DISTILLATION_ENABLED;
}

/**
 * Is a research node's unlock live in this build? A node whose only effect is
 * unlocking a parked feature is unfocusable — a 90-point purchase of nothing is
 * a trap, not a choice.
 */
export function isFeatureEnabled(feature: 'distillation'): boolean {
  return feature === 'distillation' ? isDistillationEnabled() : true;
}

/** The one sentence every rejection, panel and card uses, so the player reads
 * the same explanation wherever they meet the parked mechanic. */
export const DISTILLATION_DISABLED_REASON =
  'distillation is disabled pending rework';

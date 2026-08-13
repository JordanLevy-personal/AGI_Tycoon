import { isDistillationEnabled } from '../engine/featureFlags';
import type { ModelEntity, ModelStatus } from '../engine/types';

/**
 * What the DISTILL panel is allowed to be right now.
 *
 * Distillation is parked this build (constants.ts DISTILLATION_ENABLED). The
 * panel does not disappear — a mechanic that silently vanishes between builds
 * reads as a bug, and this one is coming back — it states the situation and
 * renders no controls. A form the player can fill in and never submit is worse
 * than no form.
 */

export type DistillPanelMode = 'disabled' | 'hidden' | 'form';

export interface DistillPanelInput {
  models: ModelEntity[];
  /** `state.research.unlocked`. */
  unlocked: string[];
  /** Completed funded-program authority for explicit v0.7 games. */
  fundedDistillationUnlocked?: boolean;
}

export interface DistillPanelView {
  mode: DistillPanelMode;
  /** Teachers on offer. Always empty unless the form is live. */
  sources: ModelEntity[];
  /** True when the form is live but the lab has nothing to distill from. */
  empty: boolean;
  /** The one sentence shown in place of the form. */
  note?: string;
}

export const DISTILL_DISABLED_NOTE =
  'Distillation is being reworked — disabled this build';

/** A teacher has to be a finished model somebody could already be using. */
const TEACHER_STATUSES: readonly ModelStatus[] = [
  'serving',
  'openWeights',
  'ready',
];

export function distillPanelView(input: DistillPanelInput): DistillPanelView {
  if (!isDistillationEnabled() && !input.fundedDistillationUnlocked) {
    return {
      mode: 'disabled',
      sources: [],
      empty: true,
      note: DISTILL_DISABLED_NOTE,
    };
  }

  if (
    !input.fundedDistillationUnlocked &&
    !input.unlocked.includes('distillation')
  ) {
    return { mode: 'hidden', sources: [], empty: true };
  }

  const sources = input.models.filter((model) =>
    TEACHER_STATUSES.includes(model.status),
  );
  return { mode: 'form', sources, empty: sources.length === 0 };
}

import { findTechNode, isTechNodeEnabled } from './data/techTree';
import {
  DISTILLATION_DISABLED_REASON,
  isFeatureEnabled,
} from './featureFlags';
import type { EconomyMultipliers, ResearchState, TechNode } from './types';

export function canFocus(nodeId: string, unlocked: string[]): { ok: boolean; reason?: string } {
  const node = findTechNode(nodeId);
  if (!node) {
    return { ok: false, reason: `Unknown research node: ${nodeId}` };
  }

  // A parked mechanic's node is refused to the player and to every rival off
  // the same call, which is the only reason rival research needs no gate of
  // its own: both roadmap readers already filter through `canFocus`.
  if (!isTechNodeEnabled(nodeId)) {
    return {
      ok: false,
      reason: `Research node ${nodeId} is unavailable: ${DISTILLATION_DISABLED_REASON}`,
    };
  }

  if (unlocked.includes(nodeId)) {
    return { ok: false, reason: `Research node already unlocked: ${nodeId}` };
  }

  const missingPrereqs = node.requires.filter((requiredId) => !unlocked.includes(requiredId));
  if (missingPrereqs.length > 0) {
    return {
      ok: false,
      reason: `Research node ${nodeId} requires: ${missingPrereqs.join(', ')}`,
    };
  }

  return { ok: true };
}

export function advanceResearchBy(
  research: ResearchState,
  points: number,
): {
  research: ResearchState;
  completedNode?: TechNode;
} {
  if (!research.focusNodeId || points <= 0) {
    return { research };
  }

  const node = findTechNode(research.focusNodeId);
  if (!node) {
    return { research };
  }

  const progress = {
    ...research.progress,
    [node.id]: (research.progress[node.id] ?? 0) + points,
  };

  if (progress[node.id] < node.cost) {
    return { research: { ...research, progress } };
  }

  const multipliers: EconomyMultipliers = { ...research.multipliers };
  // Unlock effects for parked mechanics are inert. A save written before the
  // flag can still carry `focusNodeId: 'distillation'` with the points nearly
  // paid; completing it must not hand back a feature this build has disabled.
  const inert = node.effects.every(
    (effect) => effect.kind === 'unlock' && !isFeatureEnabled(effect.feature),
  );
  for (const effect of node.effects) {
    if (effect.kind === 'multiply') {
      multipliers[effect.target] *= effect.factor;
    } else if (effect.kind === 'add') {
      multipliers[effect.target] += effect.amount;
    }
  }

  const unlocked =
    inert || research.unlocked.includes(node.id)
      ? [...research.unlocked]
      : [...research.unlocked, node.id];

  return {
    research: {
      ...research,
      focusNodeId: undefined,
      progress,
      unlocked,
      multipliers,
    },
    completedNode: node,
  };
}

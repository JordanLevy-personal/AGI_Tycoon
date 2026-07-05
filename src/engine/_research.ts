import { RESEARCH_POINTS_PER_UNIT } from './constants';
import { findTechNode } from './data/techTree';
import type { EconomyMultipliers, ResearchState, TechNode } from './types';

export function canFocus(nodeId: string, unlocked: string[]): { ok: boolean; reason?: string } {
  const node = findTechNode(nodeId);
  if (!node) {
    return { ok: false, reason: `Unknown research node: ${nodeId}` };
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

export function advanceResearch(research: ResearchState): {
  research: ResearchState;
  completedNode?: TechNode;
} {
  if (!research.focusNodeId || research.computePerQuarter <= 0) {
    return { research };
  }

  const node = findTechNode(research.focusNodeId);
  if (!node) {
    return { research };
  }

  const progress = {
    ...research.progress,
    [node.id]:
      (research.progress[node.id] ?? 0) + research.computePerQuarter * RESEARCH_POINTS_PER_UNIT,
  };

  if (progress[node.id] < node.cost) {
    return {
      research: {
        ...research,
        progress,
      },
    };
  }

  const multipliers: EconomyMultipliers = { ...research.multipliers };
  for (const effect of node.effects) {
    if (effect.kind === 'multiply') {
      multipliers[effect.target] *= effect.factor;
    } else if (effect.kind === 'add') {
      multipliers[effect.target] += effect.amount;
    }
  }

  return {
    research: {
      ...research,
      focusNodeId: undefined,
      progress,
      unlocked: research.unlocked.includes(node.id)
        ? [...research.unlocked]
        : [...research.unlocked, node.id],
      multipliers,
    },
    completedNode: node,
  };
}

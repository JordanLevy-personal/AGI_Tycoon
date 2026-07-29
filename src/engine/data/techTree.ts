import { isFeatureEnabled } from '../featureFlags';
import type { TechNode } from '../types';

// Realistic techniques only: every node changes how the economy works, and its
// description states the real-world tradeoff the numbers implement.

export const TECH_TREE: TechNode[] = [
  {
    id: 'scalingRecipes',
    name: 'Scaling Recipes',
    cost: 40,
    requires: [],
    effects: [{ kind: 'multiply', target: 'algoEfficiency', factor: 1.25 }],
    description:
      'Chinchilla-optimal token/parameter ratios: every training FLOP buys more capability.',
  },
  {
    id: 'moe',
    name: 'Mixture of Experts',
    cost: 80,
    requires: ['scalingRecipes'],
    effects: [
      { kind: 'multiply', target: 'algoEfficiency', factor: 1.15 },
      { kind: 'multiply', target: 'inferenceThroughput', factor: 1.25 },
    ],
    description:
      'Sparse activation: frontier-scale capability without frontier-scale serving cost.',
  },
  {
    id: 'quantization',
    name: 'Quantization',
    cost: 50,
    requires: [],
    effects: [{ kind: 'multiply', target: 'inferenceThroughput', factor: 1.35 }],
    description: 'INT8/INT4 serving: much cheaper inference, negligible quality loss at scale.',
  },
  {
    id: 'speculativeDecoding',
    name: 'Speculative Decoding & Batching',
    cost: 60,
    requires: ['quantization'],
    effects: [{ kind: 'multiply', target: 'inferenceThroughput', factor: 1.2 }],
    description: 'Draft models and continuous batching squeeze more tokens from every GPU.',
  },
  {
    id: 'syntheticData',
    name: 'Synthetic Data Pipeline',
    cost: 70,
    requires: [],
    effects: [{ kind: 'multiply', target: 'dataQuality', factor: 1.4 }],
    description: 'Model-generated curricula lift the data-quality ceiling on the scaling law.',
  },
  {
    id: 'rlhfStack',
    name: 'Post-training Stack',
    cost: 60,
    requires: [],
    effects: [{ kind: 'add', target: 'postTrainHeadroom', amount: 0.1 }],
    description: 'RLHF and finetuning infrastructure raises how far post-training can push a base model.',
  },
  {
    id: 'distillation',
    name: 'Distillation',
    cost: 90,
    requires: ['rlhfStack'],
    effects: [{ kind: 'unlock', feature: 'distillation' }],
    description:
      'Teacher-student training: spawn a cheap model from any frontier one at ~10% of the compute.',
  },
  {
    id: 'longContext',
    name: 'Long Context',
    cost: 70,
    requires: ['moe'],
    effects: [{ kind: 'multiply', target: 'inferenceThroughput', factor: 1.1 }],
    description: 'Million-token contexts open document-heavy enterprise workloads.',
  },
];

export function findTechNode(id: string): TechNode | undefined {
  return TECH_TREE.find((node) => node.id === id);
}

/**
 * Does this node still do anything in this build?
 *
 * A node whose only effect unlocks a parked mechanic stays in the tree — the
 * shape of the tree is part of how the game reads — but it is not purchasable,
 * because 90 research points for a feature that cannot be reached is a trap.
 * Nodes with any live effect stay live.
 */
export function isTechNodeEnabled(id: string): boolean {
  const node = findTechNode(id);
  if (!node) return false;
  return node.effects.some(
    (effect) => effect.kind !== 'unlock' || isFeatureEnabled(effect.feature),
  );
}

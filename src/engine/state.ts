import { BASE_POST_TRAIN_HEADROOM, REFERENCE_PRICE, SCALING_K } from './constants';
import type { GameState } from './types';

export function createInitialState(seed: number): GameState {
  return {
    quarter: 1,
    seed,
    company: {
      cash: 25_000_000,
      computeCapacity: 100,
      hype: 20,
      trust: 50,
      ownershipFraction: 1,
      valuation: 25_000_000,
      ecosystem: 0,
    },
    models: [
      {
        id: 'nova-1',
        name: 'Nova-1',
        status: 'serving',
        stats: { capability: 30, efficiency: 50, safety: 50 },
        baseCapability: 30,
        investedPretrainCompute: 10 ** (30 / SCALING_K),
        investedPosttrainCompute: 0,
        dataQuality: 1,
        algoEfficiency: 1,
        price: REFERENCE_PRICE,
        allocatedCompute: 40,
        demandBase: 100_000,
        releasedQuarter: 0,
        lifetime: { revenue: 0, cost: 0 },
      },
    ],
    trainingRuns: [],
    research: {
      focusNodeId: undefined,
      progress: {},
      unlocked: [],
      multipliers: {
        algoEfficiency: 1,
        inferenceThroughput: 1,
        dataQuality: 1,
        postTrainHeadroom: BASE_POST_TRAIN_HEADROOM,
      },
    },
    rivals: [],
  };
}

import {
  ALIGNMENT_TAX,
  POST_TRAIN_RATE,
  POSTTRAIN_KNOWLEDGE_SHARE,
  PRETRAIN_ALIGNMENT_RATIO,
  REFERENCE_PARAMS_B,
  SCALING_K,
} from './constants';
import { CURRENT_BASE_RULESET, type TrainingRules } from './core/rules';

export interface BenchSplit {
  knowledge: number;
  alignment: number;
}

export function capabilityFromCompute(
  investedCompute: number,
  algoEfficiency: number,
  dataQuality: number,
  paramsB = REFERENCE_PARAMS_B,
  trainingRules: TrainingRules = CURRENT_BASE_RULESET.training,
): number {
  if (investedCompute <= 0) {
    return 0;
  }

  const referenceParamsB = Math.max(0.01, trainingRules.referenceParamsB);
  const paramsFactor =
    (Math.max(0.01, paramsB) / referenceParamsB) **
    trainingRules.paramsCapabilityExponent;
  const effectiveCompute = investedCompute * algoEfficiency * dataQuality * paramsFactor;
  return Math.max(0, SCALING_K * Math.log10(effectiveCompute));
}

/** Split a pretrain's aggregate capability into the two benches so that
 * (knowledge + alignment) / 2 equals the aggregate exactly. */
export function pretrainBenchSplit(capability: number): BenchSplit {
  return {
    knowledge: capability * (2 - PRETRAIN_ALIGNMENT_RATIO),
    alignment: capability * PRETRAIN_ALIGNMENT_RATIO,
  };
}

/** Distribute a posttrain's aggregate capability gain across the benches;
 * the per-bench gains sum to 2x the aggregate delta, preserving it exactly. */
export function posttrainBenchGains(capabilityGain: number): BenchSplit {
  const alignmentGain = 2 * capabilityGain * (1 - POSTTRAIN_KNOWLEDGE_SHARE);
  return {
    knowledge: 2 * capabilityGain * POSTTRAIN_KNOWLEDGE_SHARE - ALIGNMENT_TAX * alignmentGain,
    alignment: alignmentGain,
  };
}

export function posttrainCeiling(baseCapability: number, headroom: number): number {
  return baseCapability * (1 + headroom);
}

export function posttrainCapability(
  baseCapability: number,
  headroom: number,
  investedPosttrainCompute: number,
): number {
  const ceiling = posttrainCeiling(baseCapability, headroom);
  const gain = (ceiling - baseCapability) * (1 - Math.exp(-POST_TRAIN_RATE * investedPosttrainCompute));
  return Math.min(ceiling, baseCapability + gain);
}

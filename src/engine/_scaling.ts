import {
  PARAMS_CAPABILITY_EXPONENT,
  POST_TRAIN_RATE,
  REFERENCE_PARAMS_B,
  SCALING_K,
} from './constants';

export function capabilityFromCompute(
  investedCompute: number,
  algoEfficiency: number,
  dataQuality: number,
  paramsB = REFERENCE_PARAMS_B,
): number {
  if (investedCompute <= 0) {
    return 0;
  }

  const paramsFactor = (paramsB / REFERENCE_PARAMS_B) ** PARAMS_CAPABILITY_EXPONENT;
  const effectiveCompute = investedCompute * algoEfficiency * dataQuality * paramsFactor;
  return Math.max(0, SCALING_K * Math.log10(effectiveCompute));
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

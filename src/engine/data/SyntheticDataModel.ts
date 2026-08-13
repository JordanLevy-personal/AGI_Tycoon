import type {
  SyntheticDataInput,
  SyntheticDataModel,
  SyntheticDataOutcome,
  SyntheticDataReason,
} from './contracts.js';
import { boundResearchEffectTrace } from '../research/ResearchEffectReader.js';

export type { SyntheticDataOutcome } from './contracts.js';

function finiteNonnegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function clamp(value: number, minimum: number, maximum: number): number {
  if (!Number.isFinite(value)) {
    return minimum;
  }
  return Math.min(maximum, Math.max(minimum, value));
}

function cappedProduct(left: number, right: number): number {
  if (left === 0 || right === 0) {
    return 0;
  }
  return left > Number.MAX_VALUE / right
    ? Number.MAX_VALUE
    : left * right;
}

function resourceCapacity(cash: number, cashPerCompute: number): number {
  if (cashPerCompute === 0) {
    return Number.MAX_VALUE;
  }
  return cash / cashPerCompute;
}

function reason(
  code: SyntheticDataReason['code'],
  message: string,
  appliedFactor: number,
): SyntheticDataReason {
  return Object.freeze({ code, message, appliedFactor });
}

function settle(input: SyntheticDataInput): SyntheticDataOutcome {
  const requestedCompute = finiteNonnegative(input.program.computePerDay);
  const cashRequested = finiteNonnegative(input.program.cashPerDay);
  const deliveredCompute = finiteNonnegative(input.deliveredCompute);
  const availableCash = finiteNonnegative(input.availableCash);
  const cashPerCompute = finiteNonnegative(input.rules.cashPerCompute);
  const maximumGeneratorQuality =
    finiteNonnegative(input.rules.maximumGeneratorQuality) || 1;
  const maximumCurationStrength =
    finiteNonnegative(input.rules.maximumCurationStrength) || 1;
  const generatorAvailable =
    input.generator?.available === true &&
    input.generator.modelId === input.program.generatorModelId;
  const computeConsumed = generatorAvailable
    ? finiteNonnegative(
        Math.min(
          requestedCompute,
          deliveredCompute,
          resourceCapacity(cashRequested, cashPerCompute),
          resourceCapacity(availableCash, cashPerCompute),
        ),
      )
    : 0;
  const cashConsumed = Math.min(
    cappedProduct(computeConsumed, cashPerCompute),
    cashRequested,
    availableCash,
  );
  const baseOutputTokensB = cappedProduct(
    computeConsumed,
    finiteNonnegative(input.rules.outputTokensBPerCompute),
  );
  const generatorQuality = generatorAvailable
    ? clamp(input.generator?.quality ?? 0, 0, maximumGeneratorQuality)
    : 0;
  const generatorFactor = generatorQuality / maximumGeneratorQuality;
  const rawResearchEffectTrace = input.researchEffects?.read(
    'data.synthetic-curation',
    clamp(input.curationStrength, 0, maximumCurationStrength),
  );
  const researchEffectTrace = rawResearchEffectTrace
    ? boundResearchEffectTrace(
        rawResearchEffectTrace,
        0,
        maximumCurationStrength,
      )
    : undefined;
  const curationStrength = clamp(
    researchEffectTrace?.after ?? input.curationStrength,
    0,
    maximumCurationStrength,
  );
  const curationFactor =
    0.25 + 0.75 * (curationStrength / maximumCurationStrength);
  const reasons = Object.freeze([
    reason(
      'generator-quality',
      'Generator quality limits the useful synthetic signal.',
      generatorFactor,
    ),
    reason(
      'curation-strength',
      'Curation removes low-value generated examples.',
      curationFactor,
    ),
  ]);
  const outputTokensB = reasons.reduce(
    (tokensB, currentReason) =>
      cappedProduct(tokensB, currentReason.appliedFactor),
    baseOutputTokensB,
  );
  const outputQuality = cappedProduct(
    generatorQuality,
    curationFactor,
  );

  return Object.freeze({
    actorId: input.actorId,
    programId: input.program.id,
    generatorModelId: input.program.generatorModelId,
    requestedCompute,
    computeConsumed,
    cashRequested,
    cashConsumed,
    baseOutputTokensB,
    outputTokensB,
    outputQuality,
    reasons,
    ...(researchEffectTrace?.contributions.length
      ? { researchEffectTraces: Object.freeze([researchEffectTrace]) }
      : {}),
  });
}

export function createSyntheticDataModel(): SyntheticDataModel {
  return Object.freeze({ settle });
}

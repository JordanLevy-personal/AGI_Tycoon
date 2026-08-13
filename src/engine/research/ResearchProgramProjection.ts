import type {
  ResearchProgramDefinition,
  ResearchProgramRules,
} from './contracts.js';

const RESOURCE_RATIO_EPSILON = 1e-12;

export interface ResearchResourceRatios {
  readonly cash: number;
  readonly compute: number;
  readonly talent: number;
}

export interface ResearchDailyWorkInput {
  readonly resourceRatios: ResearchResourceRatios;
  readonly talentQuality: number;
  readonly baseDailyWork: number;
  readonly minimumTalentQualityFactor: number;
  readonly maximumTalentQualityFactor: number;
}

export interface ResearchDailyWorkTrace {
  readonly throughputRatio: number;
  readonly talentQualityFactor: number;
  readonly dailyWork: number;
}

export interface ResearchProgramCompletionProjectionInput {
  readonly definition: Readonly<ResearchProgramDefinition>;
  readonly progress: number;
  readonly cashPerDay: number;
  readonly computePerDay: number;
  readonly requestedTalentCapacity: number;
  readonly talentQuality: number;
  readonly rules: Readonly<ResearchProgramRules>;
  readonly researchAutomationMultiplier: number;
  readonly startDay: number;
  readonly finalDay: number;
}

export interface ResearchProgramCompletionProjection {
  readonly definitionId: string;
  readonly startDay: number;
  readonly finalDay: number;
  readonly availableDays: number;
  readonly progressBefore: number;
  readonly remainingWork: number;
  readonly resourceRatios: ResearchResourceRatios;
  readonly throughputRatio: number;
  readonly talentQualityFactor: number;
  readonly researchAutomationMultiplier: number;
  readonly effectiveBaseDailyWork: number;
  readonly dailyWork: number;
  readonly projectedWork: number;
  readonly completionDay?: number;
  readonly canComplete: boolean;
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) {
    return value;
  }
  for (const child of Object.values(value as Record<string, unknown>)) {
    deepFreeze(child);
  }
  return Object.freeze(value);
}

function requireFiniteNonnegative(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be finite and non-negative.`);
  }
}

function requireFinitePositive(value: number, label: string): void {
  requireFiniteNonnegative(value, label);
  if (value === 0) {
    throw new RangeError(`${label} must be greater than zero.`);
  }
}

function requirePositiveSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`${label} must be a positive safe integer.`);
  }
}

/** The canonical minimum/useful resource law shared with daily settlement. */
export function researchResourceRatio(
  delivered: number,
  minimum: number,
  useful: number,
): number {
  requireFiniteNonnegative(delivered, 'Delivered research resource');
  requireFiniteNonnegative(minimum, 'Minimum research resource');
  requireFinitePositive(useful, 'Useful research resource');
  if (minimum > useful) {
    throw new RangeError(
      'Minimum research resource cannot exceed useful research resource.',
    );
  }
  return delivered + RESOURCE_RATIO_EPSILON < minimum
    ? 0
    : Math.min(1, delivered / useful);
}

/** The canonical throughput, quality, and work law shared with settlement. */
export function calculateResearchDailyWork(
  input: ResearchDailyWorkInput,
): ResearchDailyWorkTrace {
  const ratios = Object.values(input.resourceRatios);
  for (const ratio of ratios) {
    requireFiniteNonnegative(ratio, 'Research resource ratio');
    if (ratio > 1) {
      throw new RangeError('Research resource ratio cannot exceed one.');
    }
  }
  requireFiniteNonnegative(input.talentQuality, 'Research talent quality');
  requireFinitePositive(input.baseDailyWork, 'Research base daily work');
  requireFiniteNonnegative(
    input.minimumTalentQualityFactor,
    'Minimum research talent quality factor',
  );
  requireFinitePositive(
    input.maximumTalentQualityFactor,
    'Maximum research talent quality factor',
  );
  if (
    input.minimumTalentQualityFactor > input.maximumTalentQualityFactor
  ) {
    throw new RangeError(
      'Minimum research talent quality factor cannot exceed the maximum.',
    );
  }

  const throughputRatio = Math.min(...ratios);
  const talentQualityFactor = Math.min(
    input.maximumTalentQualityFactor,
    Math.max(input.minimumTalentQualityFactor, input.talentQuality),
  );
  const dailyWork =
    input.baseDailyWork * throughputRatio * talentQualityFactor;
  requireFiniteNonnegative(dailyWork, 'Research daily work');
  return deepFreeze({ throughputRatio, talentQualityFactor, dailyWork });
}

/**
 * Project one configured program against an explicit inclusive calendar.
 * This is advisory only. It does not allocate resources or mutate a portfolio.
 */
export function projectResearchProgramCompletion(
  input: ResearchProgramCompletionProjectionInput,
): ResearchProgramCompletionProjection {
  if (input.definition.id.trim().length === 0) {
    throw new Error('Research projection requires a definition ID.');
  }
  requireFinitePositive(
    input.definition.requiredWork,
    'Research required work',
  );
  requireFiniteNonnegative(input.progress, 'Research progress');
  if (input.progress > input.definition.requiredWork) {
    throw new RangeError('Research progress cannot exceed required work.');
  }
  requireFiniteNonnegative(input.cashPerDay, 'Research cash per day');
  requireFiniteNonnegative(input.computePerDay, 'Research compute per day');
  requireFiniteNonnegative(
    input.requestedTalentCapacity,
    'Requested research talent capacity',
  );
  requireFinitePositive(
    input.researchAutomationMultiplier,
    'Research automation multiplier',
  );
  requirePositiveSafeInteger(input.startDay, 'Research projection start day');
  requirePositiveSafeInteger(input.finalDay, 'Research projection final day');

  const resourceRatios = {
    cash: researchResourceRatio(
      input.cashPerDay,
      input.definition.minimumCashPerDay,
      input.definition.usefulCashPerDay,
    ),
    compute: researchResourceRatio(
      input.computePerDay,
      input.definition.minimumComputePerDay,
      input.definition.usefulComputePerDay,
    ),
    talent: researchResourceRatio(
      input.requestedTalentCapacity,
      input.definition.talent.minimumCapacity,
      input.definition.talent.usefulCapacity,
    ),
  };
  const effectiveBaseDailyWork =
    input.rules.baseDailyWork * input.researchAutomationMultiplier;
  const work = calculateResearchDailyWork({
    resourceRatios,
    talentQuality: input.talentQuality,
    baseDailyWork: effectiveBaseDailyWork,
    minimumTalentQualityFactor: input.rules.minimumTalentQualityFactor,
    maximumTalentQualityFactor: input.rules.maximumTalentQualityFactor,
  });
  const availableDays = Math.max(0, input.finalDay - input.startDay + 1);
  const remainingWork = input.definition.requiredWork - input.progress;
  const projectedWork = work.dailyWork * availableDays;
  const daysRequired =
    remainingWork === 0
      ? 0
      : work.dailyWork === 0
        ? Number.POSITIVE_INFINITY
        : Math.ceil(remainingWork / work.dailyWork);
  const canComplete = daysRequired <= availableDays;
  const completionDay = canComplete
    ? input.startDay + Math.max(0, daysRequired - 1)
    : undefined;

  return deepFreeze({
    definitionId: input.definition.id,
    startDay: input.startDay,
    finalDay: input.finalDay,
    availableDays,
    progressBefore: input.progress,
    remainingWork,
    resourceRatios,
    throughputRatio: work.throughputRatio,
    talentQualityFactor: work.talentQualityFactor,
    researchAutomationMultiplier: input.researchAutomationMultiplier,
    effectiveBaseDailyWork,
    dailyWork: work.dailyWork,
    projectedWork,
    ...(completionDay === undefined ? {} : { completionDay }),
    canComplete,
  });
}

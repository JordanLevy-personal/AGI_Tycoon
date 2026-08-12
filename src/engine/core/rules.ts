import {
  DAYS_PER_QUARTER,
  LEGACY_V031_PARAMS_CAPABILITY_EXPONENT,
  MARKET_CONTEST_SHARPNESS,
  MARKET_LEADER_SHARE_MULTIPLIER,
  REFERENCE_PARAMS_B,
  RESEARCH_DOLLARS_PER_POINT,
  SEGMENTS,
  TRUSTED_LAB_SHARE_MULTIPLIER,
  TRUST_WIN_THRESHOLD,
} from '../constants.js';
import type {
  CapabilityEstimatorRules,
} from '../training/contracts.js';
import type { TrainingCheckpointRecorderRules } from '../training/TrainingCheckpointRecorder.js';
import type { TrainingRealizationRules } from '../training/TrainingRealizer.js';
import type {
  ModelDemandRules,
  ModelIdentityGeneratorRules,
} from '../models/contracts.js';
import type { EarnedPerceptionRules } from '../models/EarnedPerceptionUpdater.js';

export type DifficultyId = 'founder' | 'challenger' | 'frontier';
export type RulesetId = 'v0.3.1' | 'v0.4.0' | 'v0.5.0';

export const LEGACY_V031_RULESET_ID: RulesetId = 'v0.3.1';
export const LEGACY_V04_RULESET_ID: RulesetId = 'v0.4.0';
export const CURRENT_RULESET_ID: RulesetId = 'v0.5.0';
export const DEFAULT_DIFFICULTY_ID: DifficultyId = 'challenger';

export interface MarketRules {
  readonly contestSharpness: number;
  /** Maximum preference multiplier at the public benchmark frontier. */
  readonly benchmarkHaloMax: number;
  /** Capability points across which the benchmark preference fades to one. */
  readonly benchmarkHaloRange: number;
  /** Maximum reliability preference multiplier. */
  readonly trustHaloMax: number;
  /** Midpoint of the reliability preference band. */
  readonly trustHaloCenter: number;
  /** Trust points across which the reliability preference ramps. */
  readonly trustHaloRange: number;
}

export interface TrainingRules {
  readonly referenceParamsB: number;
  readonly paramsCapabilityExponent: number;
}

export interface RivalRules {
  /** Capability points added to every strategy's player-relative target. */
  readonly ambitionOffset: number;
  /** Values below one make decisions more frequent. */
  readonly decisionCadenceMultiplier: number;
  /** Use settled per-model contribution margin for CheapMind price reviews. */
  readonly modelMarginPricingEnabled: boolean;
}

export interface ComputeRules {
  readonly openingOwnedGpus: number;
  readonly producerCapacityMultiplier: number;
  readonly hyperscalerFleetMultiplier: number;
}

export interface FinanceRules {
  readonly openingCash: number;
}

export interface ResearchRules {
  readonly dollarsPerPoint: number;
  readonly daysPerQuarter: number;
}

/** Versioned model-laboratory rules. Legacy laws keep this slice disabled. */
export interface ModelLabRules {
  readonly enabled: boolean;
  readonly estimator: CapabilityEstimatorRules;
  readonly checkpoints: TrainingCheckpointRecorderRules;
  readonly realization: TrainingRealizationRules;
  readonly identity: ModelIdentityGeneratorRules;
  readonly demand: ModelDemandRules;
  readonly earnedPerceptions: EarnedPerceptionRules;
  readonly allocationPolicyIds: readonly string[];
}

/** AGI rules are introduced with the takeoff system. The typed record exists
 * now so later systems can extend the ruleset without changing its shape. */
export type AgiRules = Readonly<Record<string, never>>;

export interface Ruleset {
  readonly id: RulesetId;
  readonly difficulty: DifficultyId;
  readonly market: MarketRules;
  readonly training: TrainingRules;
  readonly rivals: RivalRules;
  readonly compute: ComputeRules;
  readonly finance: FinanceRules;
  readonly research: ResearchRules;
  readonly modelLab: ModelLabRules;
  readonly agi: AgiRules;
}

export interface RulesetIdentity {
  readonly rulesetId: RulesetId;
  readonly difficultyId: DifficultyId;
}

export interface DifficultyPreset {
  readonly id: DifficultyId;
  readonly label: string;
  readonly description: string;
  readonly summary: string;
  apply(base: Ruleset): Ruleset;
}

function freezeRuleset(rules: Ruleset): Ruleset {
  return Object.freeze({
    ...rules,
    market: Object.freeze({ ...rules.market }),
    training: Object.freeze({ ...rules.training }),
    rivals: Object.freeze({ ...rules.rivals }),
    compute: Object.freeze({ ...rules.compute }),
    finance: Object.freeze({ ...rules.finance }),
    research: Object.freeze({ ...rules.research }),
    modelLab: Object.freeze({
      ...rules.modelLab,
      estimator: Object.freeze({
        ...rules.modelLab.estimator,
        benchmarkIds: Object.freeze([
          ...rules.modelLab.estimator.benchmarkIds,
        ]),
        computeOptimal: Object.freeze({
          ...rules.modelLab.estimator.computeOptimal,
        }),
        range: Object.freeze({ ...rules.modelLab.estimator.range }),
      }),
      checkpoints: Object.freeze({
        ...rules.modelLab.checkpoints,
        progressThresholds: Object.freeze([
          ...rules.modelLab.checkpoints.progressThresholds,
        ]),
      }),
      realization: Object.freeze({ ...rules.modelLab.realization }),
      identity: Object.freeze({ ...rules.modelLab.identity }),
      earnedPerceptions: Object.freeze({
        bounds: Object.freeze({ ...rules.modelLab.earnedPerceptions.bounds }),
        reliability: Object.freeze({
          ...rules.modelLab.earnedPerceptions.reliability,
          deltaPerSignal: Object.freeze({
            ...rules.modelLab.earnedPerceptions.reliability.deltaPerSignal,
          }),
        }),
        usage: Object.freeze({
          ...rules.modelLab.earnedPerceptions.usage,
          deltaPerSignal: Object.freeze({
            ...rules.modelLab.earnedPerceptions.usage.deltaPerSignal,
          }),
        }),
        value: Object.freeze({
          ...rules.modelLab.earnedPerceptions.value,
          deltaPerSignal: Object.freeze({
            ...rules.modelLab.earnedPerceptions.value.deltaPerSignal,
          }),
        }),
        incidents: Object.freeze({
          ...rules.modelLab.earnedPerceptions.incidents,
          deltaPerSeverity: Object.freeze({
            ...rules.modelLab.earnedPerceptions.incidents.deltaPerSeverity,
          }),
        }),
      }),
      demand: Object.freeze({
        ...rules.modelLab.demand,
        segments: Object.freeze(
          Object.fromEntries(
            Object.entries(rules.modelLab.demand.segments).map(
              ([segment, rule]) => [
                segment,
                Object.freeze({
                  benchmarkWeights: Object.freeze({
                    ...rule.benchmarkWeights,
                  }),
                  capabilityExponent: rule.capabilityExponent,
                  perceptionWeights: Object.freeze({
                    ...rule.perceptionWeights,
                  }),
                }),
              ],
            ),
          ) as unknown as ModelDemandRules['segments'],
        ),
      }),
      allocationPolicyIds: Object.freeze([
        ...rules.modelLab.allocationPolicyIds,
      ]),
    }),
    agi: Object.freeze({ ...rules.agi }),
  });
}

const MODEL_LAB_RULES: ModelLabRules = {
  enabled: false,
  estimator: {
    benchmarkIds: ['knowledge', 'reasoning', 'coding', 'alignment'],
    computeOptimal: {
      referenceComputeBudgetGpuDays: 1_000,
      referenceParameterCountB: 10,
      referenceTokenBudgetB: 200,
      balanceToleranceFraction: 0.1,
    },
    range: { relativeWidth: 0.04, confidence: 0.8 },
  },
  checkpoints: {
    progressThresholds: [0.1, 0.25, 0.5, 0.75, 1],
    maximumCheckpoints: 5,
    lossDecay: 3,
  },
  realization: { maximumVariationFraction: 0.05 },
  identity: { maximumTraitVariationFraction: 0.05 },
  earnedPerceptions: {
    bounds: {
      minimum: -1,
      maximum: 1,
      maximumAbsoluteChangePerUpdate: 0.08,
    },
    reliability: {
      targetServiceRate: 0.98,
      deltaPerSignal: {
        reliability: 1,
        steerability: 0.1,
        priceFairness: 0,
      },
    },
    usage: {
      referenceActiveUsers: 1_000,
      maximumSignal: 1,
      deltaPerSignal: {
        reliability: 0.04,
        steerability: 0.06,
        priceFairness: 0.02,
      },
    },
    value: {
      neutralValuePerPrice: 10,
      maximumAbsoluteSignal: 1,
      deltaPerSignal: {
        reliability: 0,
        steerability: 0.05,
        priceFairness: 0.4,
      },
    },
    incidents: {
      maximumSeverityPerIncident: 1,
      deltaPerSeverity: {
        reliability: -0.8,
        steerability: -0.2,
        priceFairness: -0.05,
      },
    },
  },
  demand: {
    benchmarkReference: 50,
    segments: {
      developers: {
      benchmarkWeights: {
          knowledge: 0.1,
          reasoning: 0.2,
          coding: 0.8,
        alignment: 0.05,
      },
      capabilityExponent: SEGMENTS.developers.capabilityExponent,
      perceptionWeights: {
          reliability: 0.05,
          steerability: 0.15,
          priceFairness: 0.05,
        },
      },
      enterprise: {
      benchmarkWeights: {
          knowledge: 0.2,
          reasoning: 0.2,
          coding: 0.1,
        alignment: 0.8,
      },
      capabilityExponent: SEGMENTS.enterprise.capabilityExponent,
      perceptionWeights: {
          reliability: 0.25,
          steerability: 0.05,
          priceFairness: 0.1,
        },
      },
      massMarket: {
      benchmarkWeights: {
          knowledge: 0.1,
          reasoning: 0.1,
          coding: 0.1,
        alignment: 0.05,
      },
      capabilityExponent: SEGMENTS.massMarket.capabilityExponent,
      perceptionWeights: {
          reliability: 0.1,
          steerability: 0.1,
          priceFairness: 0.3,
        },
      },
    },
  },
  allocationPolicyIds: ['weighted-idle'],
};

/** Frozen Challenger laws from v0.3.1. This export remains the replay baseline. */
export const BASE_RULESET: Ruleset = freezeRuleset({
  id: LEGACY_V031_RULESET_ID,
  difficulty: DEFAULT_DIFFICULTY_ID,
  market: {
    contestSharpness: MARKET_CONTEST_SHARPNESS,
    benchmarkHaloMax: MARKET_LEADER_SHARE_MULTIPLIER,
    benchmarkHaloRange: 0,
    trustHaloMax: TRUSTED_LAB_SHARE_MULTIPLIER,
    trustHaloCenter: TRUST_WIN_THRESHOLD,
    trustHaloRange: 0,
  },
  training: {
    referenceParamsB: REFERENCE_PARAMS_B,
    paramsCapabilityExponent: LEGACY_V031_PARAMS_CAPABILITY_EXPONENT,
  },
  rivals: {
    ambitionOffset: 0,
    decisionCadenceMultiplier: 1,
    modelMarginPricingEnabled: false,
  },
  compute: {
    openingOwnedGpus: 100,
    producerCapacityMultiplier: 1,
    hyperscalerFleetMultiplier: 1,
  },
  finance: { openingCash: 25_000_000 },
  research: {
    dollarsPerPoint: RESEARCH_DOLLARS_PER_POINT,
    daysPerQuarter: DAYS_PER_QUARTER,
  },
  modelLab: MODEL_LAB_RULES,
  agi: {},
});

/** Frozen v0.4 laws remain available for exact save replay. */
export const LEGACY_V04_RULESET: Ruleset = freezeRuleset({
  ...BASE_RULESET,
  id: LEGACY_V04_RULESET_ID,
  training: {
    ...BASE_RULESET.training,
    paramsCapabilityExponent: 0.9,
  },
  market: {
    ...BASE_RULESET.market,
    benchmarkHaloRange: 12,
    trustHaloRange: 20,
  },
  rivals: {
    ...BASE_RULESET.rivals,
    modelMarginPricingEnabled: true,
  },
});

/** Current Challenger laws. v0.5 adds the model lab without retuning v0.4. */
export const CURRENT_BASE_RULESET: Ruleset = freezeRuleset({
  ...LEGACY_V04_RULESET,
  id: CURRENT_RULESET_ID,
  modelLab: { ...MODEL_LAB_RULES, enabled: true },
});

export const LEGACY_V031_RULESET = BASE_RULESET;

interface PresetOverlay {
  readonly market: Partial<MarketRules>;
  readonly rivals: Partial<RivalRules>;
  readonly compute: Partial<ComputeRules>;
  readonly finance: Partial<FinanceRules>;
}

function preset(
  id: DifficultyId,
  label: string,
  description: string,
  summary: string,
  overlay: PresetOverlay,
): DifficultyPreset {
  return Object.freeze({
    id,
    label,
    description,
    summary,
    apply(base: Ruleset): Ruleset {
      if (base.id === LEGACY_V031_RULESET_ID) {
        if (id !== DEFAULT_DIFFICULTY_ID) {
          throw new Error('The v0.3.1 ruleset supports Challenger only.');
        }
        return freezeRuleset({ ...base, difficulty: id });
      }
      return freezeRuleset({
        ...base,
        difficulty: id,
        market: { ...base.market, ...overlay.market },
        rivals: { ...base.rivals, ...overlay.rivals },
        compute: { ...base.compute, ...overlay.compute },
        finance: { ...base.finance, ...overlay.finance },
      });
    },
  });
}

export const DIFFICULTY_PRESETS: Readonly<
  Record<DifficultyId, DifficultyPreset>
> = Object.freeze({
  founder: preset(
    'founder',
    'Founder',
    'More runway and compute, with slower rivals and a softer market.',
    '$32M · 140 GPUs · supply 1.25x · cloud 1.20x · rival target -3 · decision interval 1.25x · contest 1.05',
    {
      finance: { openingCash: 32_000_000 },
      compute: {
        openingOwnedGpus: 140,
        producerCapacityMultiplier: 1.25,
        hyperscalerFleetMultiplier: 1.2,
      },
      rivals: { ambitionOffset: -3, decisionCadenceMultiplier: 1.25 },
      market: { contestSharpness: 1.05 },
    },
  ),
  challenger: preset(
    'challenger',
    'Challenger',
    'The measured baseline startup race.',
    '$25M · 100 GPUs · supply 1.00x · cloud 1.00x · rival target +0 · decision interval 1.00x · contest 1.15',
    {
      finance: { openingCash: 25_000_000 },
      compute: {
        openingOwnedGpus: 100,
        producerCapacityMultiplier: 1,
        hyperscalerFleetMultiplier: 1,
      },
      rivals: { ambitionOffset: 0, decisionCadenceMultiplier: 1 },
      market: { contestSharpness: 1.15 },
    },
  ),
  frontier: preset(
    'frontier',
    'Frontier',
    'Less runway and compute, with faster rivals and a sharper market.',
    '$20M · 70 GPUs · supply 0.80x · cloud 0.85x · rival target +3 · decision interval 0.80x · contest 1.25',
    {
      finance: { openingCash: 20_000_000 },
      compute: {
        openingOwnedGpus: 70,
        producerCapacityMultiplier: 0.8,
        hyperscalerFleetMultiplier: 0.85,
      },
      rivals: { ambitionOffset: 3, decisionCadenceMultiplier: 0.8 },
      market: { contestSharpness: 1.25 },
    },
  ),
});

function assertDifficulty(value: string): asserts value is DifficultyId {
  if (!Object.hasOwn(DIFFICULTY_PRESETS, value)) {
    throw new Error(`Unknown difficulty: ${value}.`);
  }
}

const RESOLVED_RULESET_CACHE = new Map<string, Ruleset>();

function resolvedPreset(
  base: Ruleset,
  difficultyId: DifficultyId,
): Ruleset {
  const key = `${base.id}:${difficultyId}`;
  const cached = RESOLVED_RULESET_CACHE.get(key);
  if (cached) return cached;

  const resolved = DIFFICULTY_PRESETS[difficultyId].apply(base);
  RESOLVED_RULESET_CACHE.set(key, resolved);
  return resolved;
}

/** Resolve one immutable rules record from the identity stored on a game. */
export function resolveRuleset(identity: RulesetIdentity): Ruleset;
export function resolveRuleset(
  rulesetId: RulesetId,
  difficultyId?: DifficultyId,
): Ruleset;
export function resolveRuleset(
  identityOrRulesetId: RulesetIdentity | RulesetId,
  requestedDifficulty: DifficultyId = DEFAULT_DIFFICULTY_ID,
): Ruleset {
  const rulesetId =
    typeof identityOrRulesetId === 'string'
      ? identityOrRulesetId
      : identityOrRulesetId.rulesetId;
  const difficultyId =
    typeof identityOrRulesetId === 'string'
      ? requestedDifficulty
      : identityOrRulesetId.difficultyId;
  assertDifficulty(difficultyId);

  if (rulesetId === LEGACY_V031_RULESET_ID) {
    if (difficultyId !== DEFAULT_DIFFICULTY_ID) {
      throw new Error('The v0.3.1 ruleset supports Challenger only.');
    }
    return LEGACY_V031_RULESET;
  }
  if (rulesetId === LEGACY_V04_RULESET_ID) {
    return resolvedPreset(LEGACY_V04_RULESET, difficultyId);
  }
  if (rulesetId === CURRENT_RULESET_ID) {
    return resolvedPreset(CURRENT_BASE_RULESET, difficultyId);
  }
  throw new Error(`Unknown ruleset: ${String(rulesetId)}.`);
}

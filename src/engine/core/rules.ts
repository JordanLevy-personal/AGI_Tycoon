import {
  DAYS_PER_QUARTER,
  LEGACY_V031_PARAMS_CAPABILITY_EXPONENT,
  MARKET_CONTEST_SHARPNESS,
  MARKET_LEADER_SHARE_MULTIPLIER,
  REFERENCE_PARAMS_B,
  RESEARCH_DOLLARS_PER_POINT,
  TRUSTED_LAB_SHARE_MULTIPLIER,
  TRUST_WIN_THRESHOLD,
} from '../constants.js';

export type DifficultyId = 'founder' | 'challenger' | 'frontier';
export type RulesetId = 'v0.3.1' | 'v0.4.0';

export const LEGACY_V031_RULESET_ID: RulesetId = 'v0.3.1';
export const CURRENT_RULESET_ID: RulesetId = 'v0.4.0';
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
    agi: Object.freeze({ ...rules.agi }),
  });
}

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
  agi: {},
});

/** Current Challenger laws. Presets are explicit overlays on this record. */
export const CURRENT_BASE_RULESET: Ruleset = freezeRuleset({
  ...BASE_RULESET,
  id: CURRENT_RULESET_ID,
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
  if (rulesetId === CURRENT_RULESET_ID) {
    return DIFFICULTY_PRESETS[difficultyId].apply(CURRENT_BASE_RULESET);
  }
  throw new Error(`Unknown ruleset: ${String(rulesetId)}.`);
}

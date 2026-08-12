import {
  DAYS_PER_QUARTER,
  MARKET_CONTEST_SHARPNESS,
  PARAMS_CAPABILITY_EXPONENT,
  REFERENCE_PARAMS_B,
  RESEARCH_DOLLARS_PER_POINT,
} from '../constants';

export type DifficultyId = 'founder' | 'challenger' | 'frontier';

export interface MarketRules {
  readonly contestSharpness: number;
}

export interface TrainingRules {
  readonly referenceParamsB: number;
  readonly paramsCapabilityExponent: number;
}

export interface ComputeRules {
  readonly openingOwnedGpus: number;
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
  readonly difficulty: DifficultyId;
  readonly market: MarketRules;
  readonly training: TrainingRules;
  readonly compute: ComputeRules;
  readonly finance: FinanceRules;
  readonly research: ResearchRules;
  readonly agi: AgiRules;
}

export interface DifficultyPreset {
  readonly id: DifficultyId;
  readonly label: string;
  readonly description: string;
  apply(base: Ruleset): Ruleset;
}

function freezeRuleset(rules: Ruleset): Ruleset {
  return Object.freeze({
    ...rules,
    market: Object.freeze({ ...rules.market }),
    training: Object.freeze({ ...rules.training }),
    compute: Object.freeze({ ...rules.compute }),
    finance: Object.freeze({ ...rules.finance }),
    research: Object.freeze({ ...rules.research }),
    agi: Object.freeze({ ...rules.agi }),
  });
}

export const BASE_RULESET: Ruleset = freezeRuleset({
  difficulty: 'challenger',
  market: { contestSharpness: MARKET_CONTEST_SHARPNESS },
  training: {
    referenceParamsB: REFERENCE_PARAMS_B,
    paramsCapabilityExponent: PARAMS_CAPABILITY_EXPONENT,
  },
  compute: { openingOwnedGpus: 100 },
  finance: { openingCash: 25_000_000 },
  research: {
    dollarsPerPoint: RESEARCH_DOLLARS_PER_POINT,
    daysPerQuarter: DAYS_PER_QUARTER,
  },
  agi: {},
});

function preset(
  id: DifficultyId,
  label: string,
  description: string,
): DifficultyPreset {
  return Object.freeze({
    id,
    label,
    description,
    apply(base: Ruleset): Ruleset {
      return freezeRuleset({ ...base, difficulty: id });
    },
  });
}

/** v0.3.1 names the extension points only. All three overlays retain the
 * v0.3.0 values until the measured v0.4 difficulty pass. */
export const DIFFICULTY_PRESETS: Readonly<
  Record<DifficultyId, DifficultyPreset>
> = Object.freeze({
  founder: preset('founder', 'Founder', 'A forgiving startup race.'),
  challenger: preset('challenger', 'Challenger', 'The baseline startup race.'),
  frontier: preset('frontier', 'Frontier', 'A high-pressure startup race.'),
});

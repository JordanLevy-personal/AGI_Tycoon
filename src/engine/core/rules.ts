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
import type { CohortDemandRules } from '../users/CohortDemandModel.js';
import type { DemandAllocatorRules } from '../users/DemandAllocator.js';
import type { LoyaltyRules } from '../users/LoyaltyModel.js';
import type { PopulationSeederRules } from '../users/PopulationSeeder.js';
import type { RetentionRules } from '../users/RetentionModel.js';
import type {
  DataDomain,
  DataEconomyRules,
  DataProvenance,
  DataRetention,
  SyntheticDataRules,
} from '../data/contracts.js';
import type { Segment } from '../types.js';
import type {
  FundingPolicyRules,
  FundingRoundRules,
  IncumbentFinanceRules,
  StartupValuationRules,
} from '../company/contracts.js';
import type { ResearchProgramRules } from '../research/contracts.js';
import type {
  AggregateTalentDomainState,
  TalentHiringRules,
} from '../talent/contracts.js';

export type DifficultyId = 'founder' | 'challenger' | 'frontier';
export type RulesetId =
  | 'v0.3.1'
  | 'v0.4.0'
  | 'v0.5.0'
  | 'v0.6.0'
  | 'v0.7.0';

export const LEGACY_V031_RULESET_ID: RulesetId = 'v0.3.1';
export const LEGACY_V04_RULESET_ID: RulesetId = 'v0.4.0';
export const LEGACY_V05_RULESET_ID: RulesetId = 'v0.5.0';
export const LEGACY_V06_RULESET_ID: RulesetId = 'v0.6.0';
export const V07_RULESET_ID: RulesetId = 'v0.7.0';
export const CURRENT_RULESET_ID: RulesetId = 'v0.6.0';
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
  readonly mode: 'legacy-offer' | 'startup-rounds';
  readonly userQuality?: {
    readonly valuePerMonthlyActiveUser: number;
    readonly relationshipQualityPremium: number;
    readonly maximumUserAssetValue: number;
  };
  readonly startupRounds: {
    readonly lifecycle: FundingRoundRules;
    readonly valuation: StartupValuationRules;
    readonly policy: FundingPolicyRules;
    readonly preparationDays: number;
    readonly roundWindowDays: number;
  };
  /** Present only when the ruleset gives a public incumbent its own authority. */
  readonly publicIncumbent?: IncumbentFinanceRules;
}

export interface ResearchRules {
  readonly dollarsPerPoint: number;
  readonly daysPerQuarter: number;
  readonly mode: 'legacy-nodes' | 'funded-programs';
  readonly fundedPrograms: {
    readonly settlement: ResearchProgramRules;
    readonly limits: {
      readonly maximumPrograms: number;
      readonly maximumActivePrograms: number;
      readonly maximumCashPerDay: number;
      readonly maximumComputePerDay: number;
      readonly maximumTalentCapacity: number;
    };
  };
}

export interface TalentRules {
  readonly mode: 'inert' | 'aggregate';
  readonly hiring: TalentHiringRules;
  readonly openingDomains: readonly AggregateTalentDomainState[];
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

/** Version gate for finite cohorts and cohort-derived token demand. */
export interface UserEconomyRules {
  readonly enabled: boolean;
  readonly population: PopulationSeederRules;
  readonly demand: CohortDemandRules;
  readonly allocation: DemandAllocatorRules;
  readonly retention: RetentionRules;
  readonly loyalty: LoyaltyRules;
  readonly initialAllocatedFraction: number;
  readonly initialWeeklyActiveFraction: number;
  readonly initialMonthlyActiveFraction: number;
  readonly daysPerMonth: number;
}

export interface DataRetentionLaw {
  readonly eligibleFraction: number;
  readonly consentRate: number;
  readonly consentQuality: number;
  readonly sourceQuality: number;
  readonly trustDelta: number;
  readonly relationshipHarmSeverity: number;
}

export type DurableLegacyDataSourceId =
  | 'refinedCrawl'
  | 'codeArchive'
  | 'publisherDeal'
  | 'scientificCorpus'
  | 'interactionLogs';

export interface AcquiredSourceCorpusProfile {
  readonly provenance: DataProvenance;
  readonly domain: DataDomain;
  readonly tokensB: number;
  readonly freshness: number;
  readonly consentQuality: number;
}

export type AcquiredSourceProfileRules = Readonly<
  Record<DurableLegacyDataSourceId, AcquiredSourceCorpusProfile>
>;

export type AcquiredSourceModelLabCorpusId =
  | 'refined-web'
  | 'licensed-code'
  | 'publisher-text'
  | 'scientific-literature'
  | 'conversation-mix';

export type AcquiredSourceModelLabCorpusIdRules = Readonly<
  Record<DurableLegacyDataSourceId, AcquiredSourceModelLabCorpusId>
>;

/** Versioned provenance, consent, curation, and synthetic-data law. */
export interface DataEconomyFeatureRules {
  readonly enabled: boolean;
  /** Durable per-lab work and history limits. These are replay laws, not UI limits. */
  readonly limits: {
    readonly maximumDataActors: number;
    readonly maximumActiveSyntheticPrograms: number;
    readonly maximumCorpusSlices: number;
    readonly maximumSyntheticCorpusSlices: number;
    readonly maximumSubscriptionPlans: number;
    readonly maximumSubscriptionPriceChanges: number;
  };
  /** Corpus meaning for durable acquisition IDs under this replay law. */
  readonly acquiredSourceProfiles: AcquiredSourceProfileRules;
  /** Canonical model-lab identity for each durable acquired source. */
  readonly acquiredSourceModelLabCorpusIds: AcquiredSourceModelLabCorpusIdRules;
  readonly userData: {
    /** The serving engine records millions of tokens; corpus assets use billions. */
    readonly engineTokenUnitsPerCorpusBillion: number;
    /** Privacy expectations differ by customer segment. */
    readonly segmentSensitivity: Readonly<
      Record<
        Segment,
        {
          readonly trustMultiplier: number;
          readonly relationshipMultiplier: number;
        }
      >
    >;
    readonly retention: Readonly<Record<DataRetention, DataRetentionLaw>>;
  };
  readonly corpusQuality: DataEconomyRules;
  readonly synthetic: SyntheticDataRules & {
    readonly sliceFreshness: number;
    readonly sliceConsentQuality: number;
  };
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
  readonly talent: TalentRules;
  readonly modelLab: ModelLabRules;
  readonly users: UserEconomyRules;
  readonly dataEconomy: DataEconomyFeatureRules;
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
    finance: Object.freeze({
      ...rules.finance,
      userQuality: rules.finance.userQuality
        ? Object.freeze({ ...rules.finance.userQuality })
        : undefined,
      startupRounds: Object.freeze({
        preparationDays: rules.finance.startupRounds.preparationDays,
        roundWindowDays: rules.finance.startupRounds.roundWindowDays,
        lifecycle: Object.freeze({
          ...rules.finance.startupRounds.lifecycle,
        }),
        valuation: Object.freeze({
          ...rules.finance.startupRounds.valuation,
          stageBaseValuations: Object.freeze({
            ...rules.finance.startupRounds.valuation.stageBaseValuations,
          }),
        }),
        policy: Object.freeze({
          ...rules.finance.startupRounds.policy,
        }),
      }),
      ...(rules.finance.publicIncumbent
        ? {
            publicIncumbent: Object.freeze({
              ...rules.finance.publicIncumbent,
              operatingCashFlows: Object.freeze(
                rules.finance.publicIncumbent.operatingCashFlows.map((flow) =>
                  Object.freeze({ ...flow }),
                ),
              ),
              openingObligations: Object.freeze(
                rules.finance.publicIncumbent.openingObligations.map(
                  (obligation) => Object.freeze({ ...obligation }),
                ),
              ),
            }),
          }
        : {}),
    }),
    research: Object.freeze({
      ...rules.research,
      fundedPrograms: Object.freeze({
        settlement: Object.freeze({
          ...rules.research.fundedPrograms.settlement,
        }),
        limits: Object.freeze({ ...rules.research.fundedPrograms.limits }),
      }),
    }),
    talent: Object.freeze({
      ...rules.talent,
      hiring: Object.freeze({ ...rules.talent.hiring }),
      openingDomains: Object.freeze(
        rules.talent.openingDomains.map((domain) => Object.freeze({ ...domain })),
      ),
    }),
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
    users: Object.freeze({
      ...rules.users,
      population: Object.freeze({
        ...rules.users.population,
        segments: Object.freeze(
          rules.users.population.segments.map((segment) =>
            Object.freeze({
              ...segment,
              initialRelationship: Object.freeze({
                ...segment.initialRelationship,
              }),
              usage: Object.freeze({ ...segment.usage }),
            }),
          ),
        ),
      }),
      demand: Object.freeze({ ...rules.users.demand }),
      allocation: Object.freeze({
        acquisition: Object.freeze({ ...rules.users.allocation.acquisition }),
        switching: Object.freeze({ ...rules.users.allocation.switching }),
        scoreWeights: Object.freeze({ ...rules.users.allocation.scoreWeights }),
      }),
      retention: Object.freeze({
        activity: Object.freeze({ ...rules.users.retention.activity }),
        churn: Object.freeze({ ...rules.users.retention.churn }),
      }),
      loyalty: Object.freeze({
        bounds: Object.freeze({ ...rules.users.loyalty.bounds }),
        reliability: Object.freeze({
          ...rules.users.loyalty.reliability,
          deltaPerSignal: Object.freeze({
            ...rules.users.loyalty.reliability.deltaPerSignal,
          }),
        }),
        value: Object.freeze({
          ...rules.users.loyalty.value,
          deltaPerSignal: Object.freeze({
            ...rules.users.loyalty.value.deltaPerSignal,
          }),
        }),
        trust: Object.freeze({
          ...rules.users.loyalty.trust,
          deltaPerSignal: Object.freeze({
            ...rules.users.loyalty.trust.deltaPerSignal,
          }),
        }),
        identity: Object.freeze({
          ...rules.users.loyalty.identity,
          deltaPerSignal: Object.freeze({
            ...rules.users.loyalty.identity.deltaPerSignal,
          }),
        }),
        incidents: Object.freeze({
          ...rules.users.loyalty.incidents,
          deltaPerSeverity: Object.freeze({
            ...rules.users.loyalty.incidents.deltaPerSeverity,
          }),
        }),
        abruptPriceIncrease: Object.freeze({
          ...rules.users.loyalty.abruptPriceIncrease,
          deltaPerExcessFraction: Object.freeze({
            ...rules.users.loyalty.abruptPriceIncrease.deltaPerExcessFraction,
          }),
        }),
        harmfulDataPolicy: Object.freeze({
          deltaPerSeverity: Object.freeze({
            ...rules.users.loyalty.harmfulDataPolicy.deltaPerSeverity,
          }),
        }),
        switching: Object.freeze({ ...rules.users.loyalty.switching }),
      }),
    }),
    dataEconomy: Object.freeze({
      ...rules.dataEconomy,
      limits: Object.freeze({ ...rules.dataEconomy.limits }),
      acquiredSourceProfiles: Object.freeze(
        Object.fromEntries(
          Object.entries(rules.dataEconomy.acquiredSourceProfiles).map(
            ([sourceId, profile]) => [sourceId, Object.freeze({ ...profile })],
          ),
        ),
      ) as unknown as AcquiredSourceProfileRules,
      acquiredSourceModelLabCorpusIds: Object.freeze({
        ...rules.dataEconomy.acquiredSourceModelLabCorpusIds,
      }),
      userData: Object.freeze({
        ...rules.dataEconomy.userData,
        segmentSensitivity: Object.freeze(
          Object.fromEntries(
            Object.entries(rules.dataEconomy.userData.segmentSensitivity).map(
              ([segment, sensitivity]) => [
                segment,
                Object.freeze({ ...sensitivity }),
              ],
            ),
          ) as unknown as DataEconomyFeatureRules['userData']['segmentSensitivity'],
        ),
        retention: Object.freeze(
          Object.fromEntries(
            Object.entries(rules.dataEconomy.userData.retention).map(
              ([retention, law]) => [retention, Object.freeze({ ...law })],
            ),
          ) as unknown as DataEconomyFeatureRules['userData']['retention'],
        ),
      }),
      corpusQuality: Object.freeze({ ...rules.dataEconomy.corpusQuality }),
      synthetic: Object.freeze({ ...rules.dataEconomy.synthetic }),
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

const USER_ECONOMY_RULES: UserEconomyRules = {
  enabled: false,
  population: {
    maximumCohorts: 256,
    segments: [
      {
        segmentId: 'developers',
        initialUsers: 15_000,
        initialVariationFraction: 0.08,
        maximumUsers: 30_000,
        organicUsersPerDay: 20,
        organicVariationFraction: 0.2,
        initialRelationship: {
          loyalty: 0.25,
          satisfaction: 0.6,
          switchingFriction: 0.2,
        },
        usage: {
          medianTokensPerActiveUser: 100_000,
          tailShape: 1,
          maximumTokensPerUser: 1_000_000,
        },
      },
      {
        segmentId: 'enterprise',
        initialUsers: 5_000,
        initialVariationFraction: 0.05,
        maximumUsers: 10_000,
        organicUsersPerDay: 5,
        organicVariationFraction: 0.15,
        initialRelationship: {
          loyalty: 0.4,
          satisfaction: 0.68,
          switchingFriction: 0.4,
        },
        usage: {
          medianTokensPerActiveUser: 300_000,
          tailShape: 0.5,
          maximumTokensPerUser: 3_000_000,
        },
      },
      {
        segmentId: 'massMarket',
        initialUsers: 50_000,
        initialVariationFraction: 0.1,
        maximumUsers: 120_000,
        organicUsersPerDay: 100,
        organicVariationFraction: 0.25,
        initialRelationship: {
          loyalty: 0.15,
          satisfaction: 0.52,
          switchingFriction: 0.12,
        },
        usage: {
          medianTokensPerActiveUser: 20_000,
          tailShape: 1.5,
          maximumTokensPerUser: 300_000,
        },
      },
    ],
  },
  demand: {
    activeWindowDays: 7,
    tokensPerEngineUnit: 1_000_000,
    tailShapeSaturation: 1,
    maximumTailShape: 4,
  },
  allocation: {
    acquisition: { maximumUnallocatedFractionPerDay: 0.025 },
    switching: {
      minimumMovableFraction: 0.001,
      maximumMovableFractionPerDay: 0.02,
      offerAdvantageForMaximumRate: 0.75,
    },
    scoreWeights: {
      awareness: 0.2,
      reliability: 0.2,
      offerValue: 0.25,
      trust: 0.15,
      identityFit: 0.2,
    },
  },
  retention: {
    activity: {
      weeklyWindowDays: 7,
      monthlyWindowDays: 30,
      maximumBuckets: 30,
      baseDailyRate: 0.1,
      reliabilityWeight: 0.03,
      satisfactionWeight: 0.02,
      offerValueWeight: 0.015,
      trustWeight: 0.015,
      incidentSeverityWeight: 0.08,
    },
    churn: {
      baseDailyRate: 0.0005,
      reliabilityWeight: 0.01,
      satisfactionWeight: 0.006,
      offerValueWeight: 0.004,
      trustWeight: 0.004,
      incidentSeverityWeight: 0.02,
      maximumDailyRate: 0.08,
    },
  },
  loyalty: {
    bounds: {
      minimum: 0,
      maximum: 1,
      maximumAbsoluteChangePerDay: 0.03,
    },
    reliability: {
      targetServiceRate: 0.98,
      deltaPerSignal: {
        loyalty: 0.01,
        satisfaction: 0.02,
        switchingFriction: 0.006,
      },
    },
    value: {
      neutralOfferValue: 1,
      maximumAbsoluteSignal: 1,
      deltaPerSignal: {
        loyalty: 0.008,
        satisfaction: 0.014,
        switchingFriction: 0.004,
      },
    },
    trust: {
      neutralTrust: 0.5,
      maximumAbsoluteSignal: 0.5,
      deltaPerSignal: {
        loyalty: 0.012,
        satisfaction: 0.008,
        switchingFriction: 0.006,
      },
    },
    identity: {
      neutralFit: 0.5,
      maximumAbsoluteSignal: 0.5,
      deltaPerSignal: {
        loyalty: 0.012,
        satisfaction: 0.008,
        switchingFriction: 0.008,
      },
    },
    incidents: {
      maximumSeverityPerIncident: 1,
      deltaPerSeverity: {
        loyalty: -0.05,
        satisfaction: -0.08,
        switchingFriction: -0.03,
      },
    },
    abruptPriceIncrease: {
      thresholdFraction: 0.1,
      deltaPerExcessFraction: {
        loyalty: -0.04,
        satisfaction: -0.06,
        switchingFriction: -0.03,
      },
    },
    harmfulDataPolicy: {
      deltaPerSeverity: {
        loyalty: -0.035,
        satisfaction: -0.03,
        switchingFriction: -0.025,
      },
    },
    switching: {
      minimumMovableFraction: 0.001,
      maximumDecisionDays: 30,
      offerAdvantageForMaximumRate: 0.75,
    },
  },
  initialAllocatedFraction: 0.9,
  initialWeeklyActiveFraction: 0.7,
  initialMonthlyActiveFraction: 0.9,
  daysPerMonth: 30,
};

const DATA_ECONOMY_RULES: DataEconomyFeatureRules = {
  enabled: false,
  limits: {
    maximumDataActors: 5,
    maximumActiveSyntheticPrograms: 4,
    maximumCorpusSlices: 80,
    maximumSyntheticCorpusSlices: 64,
    maximumSubscriptionPlans: 512,
    maximumSubscriptionPriceChanges: 256,
  },
  acquiredSourceProfiles: {
    refinedCrawl: {
      provenance: 'public',
      domain: 'general',
      tokensB: 20_000,
      freshness: 0.75,
      consentQuality: 0.55,
    },
    codeArchive: {
      provenance: 'licensed',
      domain: 'code',
      tokensB: 8_000,
      freshness: 0.8,
      consentQuality: 1,
    },
    publisherDeal: {
      provenance: 'licensed',
      domain: 'general',
      tokensB: 8_000,
      freshness: 0.9,
      consentQuality: 1,
    },
    scientificCorpus: {
      provenance: 'licensed',
      domain: 'reasoning',
      tokensB: 6_000,
      freshness: 0.8,
      consentQuality: 1,
    },
    interactionLogs: {
      provenance: 'user',
      domain: 'interaction',
      tokensB: 12_000,
      freshness: 0.9,
      consentQuality: 1,
    },
  },
  acquiredSourceModelLabCorpusIds: {
    refinedCrawl: 'refined-web',
    codeArchive: 'licensed-code',
    publisherDeal: 'publisher-text',
    scientificCorpus: 'scientific-literature',
    interactionLogs: 'conversation-mix',
  },
  userData: {
    engineTokenUnitsPerCorpusBillion: 1_000,
    segmentSensitivity: {
      developers: {
        trustMultiplier: 1,
        relationshipMultiplier: 1,
      },
      enterprise: {
        trustMultiplier: 1.5,
        relationshipMultiplier: 1.5,
      },
      massMarket: {
        trustMultiplier: 0.75,
        relationshipMultiplier: 0.75,
      },
    },
    retention: {
      'zero-retention': {
        eligibleFraction: 0,
        consentRate: 0,
        consentQuality: 1,
        sourceQuality: 1,
        trustDelta: 0.15,
        relationshipHarmSeverity: 0,
      },
      'opt-in-retention': {
        eligibleFraction: 1,
        consentRate: 0.25,
        consentQuality: 0.95,
        sourceQuality: 1.1,
        trustDelta: 0.05,
        relationshipHarmSeverity: 0.1,
      },
      'standard-retention': {
        eligibleFraction: 1,
        consentRate: 0.8,
        consentQuality: 0.65,
        sourceQuality: 0.9,
        trustDelta: -0.25,
        relationshipHarmSeverity: 0.5,
      },
    },
  },
  corpusQuality: {
    minimumQuality: 0,
    maximumQuality: 2,
    freshnessWeight: 0.25,
    consentWeight: 0.2,
    freshRealDataThreshold: 0.35,
    syntheticShareThreshold: 0.5,
    maximumCollapseRisk: 1,
  },
  synthetic: {
    outputTokensBPerCompute: 0.025,
    cashPerCompute: 400,
    maximumGeneratorQuality: 2,
    maximumCurationStrength: 1,
    sliceFreshness: 1,
    sliceConsentQuality: 1,
  },
};

const FUNDED_RESEARCH_RULES = {
  settlement: {
    baseDailyWork: 1,
    minimumTalentQualityFactor: 0.5,
    maximumTalentQualityFactor: 1.5,
    maximumPrograms: 8,
    maximumEffectFacts: 32,
    maximumProgramSequence: 1_000_000,
  },
  limits: {
    maximumPrograms: 8,
    maximumActivePrograms: 4,
    maximumCashPerDay: 500_000,
    maximumComputePerDay: 500,
    maximumTalentCapacity: 100,
  },
} as const satisfies ResearchRules['fundedPrograms'];

const STARTUP_ROUND_RULES = {
  preparationDays: 1,
  roundWindowDays: 30,
  lifecycle: {
    version: 'v0.7',
    maximumRounds: 3,
    maximumOffersPerRound: 4,
    maximumTranchesPerOffer: 4,
    maximumSecurityClasses: 8,
    maximumHoldings: 32,
    maximumAcceptedAgreements: 3,
    maximumRoundSequence: 9_999,
    maximumBoardSeats: 7,
  },
  valuation: {
    stageBaseValuations: {
      founder: 5_000_000,
      'series-a': 20_000_000,
      'series-b': 50_000_000,
      growth: 100_000_000,
    },
    maximumGrowth: 2,
    revenueRunRateMultiple: 2,
    grossMarginRevenueMultiple: 1,
    growthStageWeight: 0.5,
    weeklyActiveUserValue: 2,
    monthlyActiveUserValue: 1,
    retentionStageWeight: 0.2,
    researchAssetMultiple: 0.5,
    frontierStageWeight: 0.2,
    cashMultiple: 0.5,
    burnPenaltyDays: 30,
    riskStageWeight: 0.5,
    lowDiscount: 0.2,
    highPremium: 0.25,
    minimumValuation: 1_000_000,
    maximumValuation: 1_000_000_000,
  },
  policy: {
    version: 'v0.7',
    offerLifetimeDays: 20,
    minimumOnCloseInvestment: 2_000_000,
    maximumOnCloseInvestment: 8_000_000,
    milestoneInvestmentFraction: 0.5,
    minimumTotalInvestment: 4_000_000,
    maximumTotalInvestment: 15_000_000,
    founderFriendlyValuationFactor: 1,
    protectiveValuationFactor: 0.9,
    milestoneMonthlyActiveUserGrowthFactor: 1.25,
    milestoneDeadlineDays: 120,
  },
} as const satisfies FinanceRules['startupRounds'];

const V07_STARTUP_ROUND_RULES = {
  ...STARTUP_ROUND_RULES,
  lifecycle: {
    ...STARTUP_ROUND_RULES.lifecycle,
    maximumOptionPoolTargetPreMoneyOwnershipFraction: 0.2,
  },
  policy: {
    ...STARTUP_ROUND_RULES.policy,
    optionPoolTargetPreMoneyOwnershipFraction: 0.1,
  },
} as const satisfies FinanceRules['startupRounds'];

const V07_PUBLIC_INCUMBENT_RULES = {
  version: 'v0.7',
  approvalDecisionDelayDays: 30,
  maximumObligations: 8,
  maximumCommitments: 32,
  maximumCapitalBudget: 250_000_000,
  maximumBudgetRequestAmount: 100_000_000,
  maximumBudgetRequestSequence: 9_999,
  openingApprovedCapitalBudget: 15_000_000,
  operatingCashFlows: [
    {
      id: 'legacy-products',
      label: 'Legacy products operating cash',
      amountPerDay: 250_000,
    },
  ],
  openingObligations: [
    {
      id: 'legacy-products',
      label: 'Legacy product support',
      amountPerDay: 45_000,
    },
    {
      id: 'public-company-base',
      label: 'Public-company cost base',
      amountPerDay: 30_000,
    },
    {
      id: 'infrastructure-commitments',
      label: 'Infrastructure commitments',
      amountPerDay: 25_000,
    },
  ],
} as const satisfies IncumbentFinanceRules;

const INERT_TALENT_DOMAINS: AggregateTalentDomainState[] = ([
  'alignment',
  'architectures',
  'automation',
  'data',
  'efficiency',
  'systems',
] as const).map((domain) => ({
  domain,
  headcount: 0,
  quality: 1,
  capacityPerHead: 1,
  salaryPerHeadPerDay: 0,
}));

const V07_OPENING_TALENT_DOMAINS: AggregateTalentDomainState[] = [
  {
    domain: 'alignment',
    headcount: 3,
    quality: 1,
    capacityPerHead: 1,
    salaryPerHeadPerDay: 1_100,
  },
  {
    domain: 'architectures',
    headcount: 5,
    quality: 1.05,
    capacityPerHead: 1,
    salaryPerHeadPerDay: 1_400,
  },
  {
    domain: 'automation',
    headcount: 2,
    quality: 1,
    capacityPerHead: 1,
    salaryPerHeadPerDay: 1_200,
  },
  {
    domain: 'data',
    headcount: 4,
    quality: 1,
    capacityPerHead: 1,
    salaryPerHeadPerDay: 1_100,
  },
  {
    domain: 'efficiency',
    headcount: 3,
    quality: 1,
    capacityPerHead: 1,
    salaryPerHeadPerDay: 1_200,
  },
  {
    domain: 'systems',
    headcount: 4,
    quality: 1,
    capacityPerHead: 1,
    salaryPerHeadPerDay: 1_100,
  },
];

const TALENT_HIRING_RULES: TalentHiringRules = {
  maximumPendingHires: 12,
  maximumHeadcountPerDomain: 100,
  recruitingDelayDays: 30,
  recruitingCostPerHead: 250_000,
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
  finance: {
    openingCash: 25_000_000,
    mode: 'legacy-offer',
    startupRounds: STARTUP_ROUND_RULES,
  },
  research: {
    dollarsPerPoint: RESEARCH_DOLLARS_PER_POINT,
    daysPerQuarter: DAYS_PER_QUARTER,
    mode: 'legacy-nodes',
    fundedPrograms: FUNDED_RESEARCH_RULES,
  },
  talent: {
    mode: 'inert',
    hiring: TALENT_HIRING_RULES,
    openingDomains: INERT_TALENT_DOMAINS,
  },
  modelLab: MODEL_LAB_RULES,
  users: USER_ECONOMY_RULES,
  dataEconomy: DATA_ECONOMY_RULES,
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

/** Frozen v0.5 laws keep the model lab and abstract demand replay exact. */
export const LEGACY_V05_RULESET: Ruleset = freezeRuleset({
  ...LEGACY_V04_RULESET,
  id: LEGACY_V05_RULESET_ID,
  modelLab: { ...MODEL_LAB_RULES, enabled: true },
});

/** Frozen v0.6 laws enable users and data without retuning v0.5. */
export const LEGACY_V06_RULESET: Ruleset = freezeRuleset({
  ...LEGACY_V05_RULESET,
  id: LEGACY_V06_RULESET_ID,
  finance: {
    ...LEGACY_V05_RULESET.finance,
    userQuality: {
      valuePerMonthlyActiveUser: 30,
      relationshipQualityPremium: 0.5,
      maximumUserAssetValue: 15_000_000,
    },
  },
  users: { ...USER_ECONOMY_RULES, enabled: true },
  dataEconomy: { ...DATA_ECONOMY_RULES, enabled: true },
});

/** Selectable v0.7 laws. They are not the default until central wiring is Green. */
export const V07_BASE_RULESET: Ruleset = freezeRuleset({
  ...LEGACY_V06_RULESET,
  id: V07_RULESET_ID,
  finance: {
    ...LEGACY_V06_RULESET.finance,
    mode: 'startup-rounds',
    startupRounds: V07_STARTUP_ROUND_RULES,
    publicIncumbent: V07_PUBLIC_INCUMBENT_RULES,
  },
  research: {
    ...LEGACY_V06_RULESET.research,
    mode: 'funded-programs',
  },
  talent: {
    mode: 'aggregate',
    hiring: TALENT_HIRING_RULES,
    openingDomains: V07_OPENING_TALENT_DOMAINS,
  },
});

/** Compatibility name retained while v0.6 remains the new-game default. */
export const CURRENT_BASE_RULESET = LEGACY_V06_RULESET;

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
  if (rulesetId === LEGACY_V05_RULESET_ID) {
    return resolvedPreset(LEGACY_V05_RULESET, difficultyId);
  }
  if (rulesetId === LEGACY_V06_RULESET_ID) {
    return resolvedPreset(CURRENT_BASE_RULESET, difficultyId);
  }
  if (rulesetId === V07_RULESET_ID) {
    return resolvedPreset(V07_BASE_RULESET, difficultyId);
  }
  throw new Error(`Unknown ruleset: ${String(rulesetId)}.`);
}

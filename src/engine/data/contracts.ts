import type {
  ResearchEffectReadResult,
  ResearchEffectReader,
} from '../research/contracts.js';

export type DataProvenance =
  | 'licensed'
  | 'public'
  | 'user'
  | 'synthetic';

export type DataDomain =
  | 'general'
  | 'code'
  | 'interaction'
  | 'reasoning';

export type DataRetention =
  | 'zero-retention'
  | 'opt-in-retention'
  | 'standard-retention';

export interface DataPolicy {
  readonly id: string;
  readonly retention: DataRetention;
}

export interface CorpusSlice {
  readonly sourceId: string;
  readonly provenance: DataProvenance;
  readonly domain: DataDomain;
  readonly tokensB: number;
  readonly quality: number;
  readonly freshness: number;
  readonly consentQuality: number;
}

export interface DataCorpus {
  readonly labId: string;
  readonly slices: readonly CorpusSlice[];
  readonly policy: DataPolicy;
}

export interface DataEconomyRules {
  readonly minimumQuality: number;
  readonly maximumQuality: number;
  readonly freshnessWeight: number;
  readonly consentWeight: number;
  readonly freshRealDataThreshold: number;
  readonly syntheticShareThreshold: number;
  readonly maximumCollapseRisk: number;
}

export interface CorpusQualityInput {
  readonly corpus: DataCorpus;
  readonly selectedSourceIds: readonly string[];
  readonly curationStrength: number;
  readonly rules: DataEconomyRules;
}

export type CorpusQualityReasonCode =
  | 'freshness'
  | 'consent-quality'
  | 'curation'
  | 'synthetic-collapse-risk';

export interface CorpusQualityReason {
  readonly code: CorpusQualityReasonCode;
  readonly message: string;
  readonly appliedFactor: number;
}

export interface CorpusQualityOutcome {
  readonly labId: string;
  readonly selectedSourceIds: readonly string[];
  readonly totalTokensB: number;
  readonly realTokensB: number;
  readonly syntheticTokensB: number;
  readonly usableTokensB: number;
  readonly baseQuality: number;
  readonly usableQuality: number;
  readonly freshness: number;
  readonly consentQuality: number;
  readonly collapseRisk: number;
  readonly reasons: readonly CorpusQualityReason[];
}

export interface CorpusQualityModel {
  evaluate(input: CorpusQualityInput): CorpusQualityOutcome;
}

export interface SyntheticDataProgram {
  readonly id: string;
  readonly generatorModelId: string;
  readonly computePerDay: number;
  readonly cashPerDay: number;
  readonly curationProgramId?: string;
}

export interface SyntheticGenerator {
  readonly modelId: string;
  readonly available: boolean;
  readonly quality: number;
}

export interface SyntheticDataRules {
  readonly outputTokensBPerCompute: number;
  readonly cashPerCompute: number;
  readonly maximumGeneratorQuality: number;
  readonly maximumCurationStrength: number;
}

export interface SyntheticDataInput {
  readonly actorId: string;
  readonly program: SyntheticDataProgram;
  readonly generator?: SyntheticGenerator;
  readonly deliveredCompute: number;
  readonly availableCash: number;
  readonly curationStrength: number;
  readonly rules: SyntheticDataRules;
  /** Optional funded-program reader supplied by the actor adapter. */
  readonly researchEffects?: ResearchEffectReader;
}

export type SyntheticDataReasonCode =
  | 'generator-quality'
  | 'curation-strength';

export interface SyntheticDataReason {
  readonly code: SyntheticDataReasonCode;
  readonly message: string;
  readonly appliedFactor: number;
}

export interface SyntheticDataOutcome {
  readonly actorId: string;
  readonly programId: string;
  readonly generatorModelId: string;
  readonly requestedCompute: number;
  readonly computeConsumed: number;
  readonly cashRequested: number;
  readonly cashConsumed: number;
  readonly baseOutputTokensB: number;
  readonly outputTokensB: number;
  readonly outputQuality: number;
  readonly reasons: readonly SyntheticDataReason[];
  readonly researchEffectTraces?: readonly ResearchEffectReadResult[];
}

export interface SyntheticDataModel {
  settle(input: SyntheticDataInput): SyntheticDataOutcome;
}

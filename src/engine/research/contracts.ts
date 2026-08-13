import type { TalentDomain } from '../talent/contracts.js';

export interface TalentDemand {
  readonly domain: TalentDomain;
  readonly minimumCapacity: number;
  readonly usefulCapacity: number;
}

export type ResearchEffectId =
  | 'training.algorithmic-efficiency'
  | 'training.token-efficiency'
  | 'inference.throughput'
  | 'data.corpus-quality'
  | 'data.synthetic-curation'
  | 'models.architecture-quality'
  | 'evaluation.quality'
  | 'alignment.control-confidence'
  | 'automation.research-efficiency'
  | 'feature.distillation';

export type ResearchEffect =
  | {
      readonly id: ResearchEffectId;
      readonly operation: 'multiply';
      readonly value: number;
    }
  | {
      readonly id: ResearchEffectId;
      readonly operation: 'add';
      readonly value: number;
    }
  | {
      readonly id: ResearchEffectId;
      readonly operation: 'unlock';
      readonly value: true;
    };

export interface ResearchEffectFact {
  readonly sourceProgramId: string;
  readonly completedDay: number;
  readonly effect: ResearchEffect;
}

export type ResearchNumericEffectOperation = 'multiply' | 'add';

export interface ResearchEffectContribution {
  readonly source: string;
  readonly label: string;
  readonly operation: ResearchNumericEffectOperation;
  readonly configuredValue: number;
  readonly before: number;
  readonly amount: number;
  readonly after: number;
}

export interface ResearchEffectReadResult {
  readonly effectId: ResearchEffectId;
  readonly before: number;
  readonly contributions: readonly ResearchEffectContribution[];
  readonly after: number;
}

export interface ResearchUnlockContribution {
  readonly source: string;
  readonly label: string;
  readonly completedDay: number;
}

export interface ResearchUnlockReadResult {
  readonly effectId: ResearchEffectId;
  readonly unlocked: boolean;
  readonly contributions: readonly ResearchUnlockContribution[];
}

/** Consumers need one numeric projection and one feature query, independent of
 * whether legacy nodes or funded programs supplied the research. */
export interface ResearchEffectReader {
  read(effectId: ResearchEffectId, base: number): ResearchEffectReadResult;
  isUnlocked(effectId: ResearchEffectId): boolean;
  readUnlock(effectId: ResearchEffectId): ResearchUnlockReadResult;
}

/** Narrow structural view of the existing ResearchState. This avoids a
 * dependency from the reader to the central simulation or mutable game state. */
export interface LegacyResearchStateSnapshot {
  unlocked: string[];
  multipliers: Record<string, number>;
}

export interface LegacyNumericResearchEffectBinding {
  readonly effectId: ResearchEffectId;
  readonly multiplierKey: string;
  readonly operation: ResearchNumericEffectOperation;
  readonly baseline: number;
  readonly label: string;
}

export interface LegacyUnlockResearchEffectBinding {
  readonly effectId: ResearchEffectId;
  readonly nodeId: string;
}

/** The adapter mapping is injected so the pure reader does not guess how an
 * old node name maps to a current semantic effect. */
export interface LegacyResearchEffectBindings {
  readonly numeric: readonly LegacyNumericResearchEffectBinding[];
  readonly unlocks: readonly LegacyUnlockResearchEffectBinding[];
}

export interface ResearchProgramDefinition {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly domain: TalentDomain;
  readonly prerequisiteDefinitionIds: readonly string[];
  readonly requiredWork: number;
  readonly minimumCashPerDay: number;
  readonly usefulCashPerDay: number;
  readonly minimumComputePerDay: number;
  readonly usefulComputePerDay: number;
  readonly talent: TalentDemand;
  readonly effects: readonly ResearchEffect[];
}

export type ResearchProgramStatus =
  | 'planned'
  | 'active'
  | 'funding-limited'
  | 'compute-limited'
  | 'talent-limited'
  | 'complete';

export interface ResearchProgram {
  readonly id: string;
  readonly definitionId: string;
  readonly definitionVersion: number;
  readonly createdDay: number;
  cashBudgetPerDay: number;
  computeBudgetPerDay: number;
  requestedTalentCapacity: number;
  progress: number;
  active: boolean;
  status: ResearchProgramStatus;
  completedDay?: number;
}

export interface ResearchPortfolioState {
  programs: ResearchProgram[];
  effectFacts: ResearchEffectFact[];
  nextProgramSequence: number;
}

/** Resource delivery is external, so research does not know the talent provider
 * or compute allocator implementation that produced each grant. */
export interface ResearchProgramResourceGrant {
  readonly programId: string;
  readonly deliveredCompute: number;
  readonly assignedTalentCapacity: number;
  readonly talentQuality: number;
}

export interface ResearchProgramRules {
  readonly baseDailyWork: number;
  readonly minimumTalentQualityFactor: number;
  readonly maximumTalentQualityFactor: number;
  readonly maximumPrograms: number;
  readonly maximumEffectFacts: number;
  /** This value is exclusive. Reaching it means that the sequence is exhausted. */
  readonly maximumProgramSequence: number;
}

export interface ResearchProgramDayInput {
  readonly day: number;
  readonly portfolio: Readonly<ResearchPortfolioState>;
  readonly definitions: readonly ResearchProgramDefinition[];
  readonly availableCash: number;
  readonly resourceGrants: readonly ResearchProgramResourceGrant[];
  readonly rules: ResearchProgramRules;
}

export interface ResearchMetricContribution {
  readonly source: string;
  readonly label: string;
  readonly amount: number;
}

export interface ResearchMetricTrace {
  readonly before: number;
  readonly contributions: readonly ResearchMetricContribution[];
  readonly after: number;
}

export type ResearchResourceAllocationReason = 'compute-below-minimum';

export interface ResearchResourceSettlement {
  readonly requested: number;
  readonly available: number;
  readonly consumed: number;
  /** Present only when a daily allocation policy withheld this resource. */
  readonly allocationReason?: ResearchResourceAllocationReason;
  readonly minimum: number;
  readonly useful: number;
  readonly ratio: number;
  readonly idle: number;
  readonly overcommitted: number;
}

export type ResearchBottleneck = 'funding' | 'compute' | 'talent';

export interface ResearchProgramSettlement {
  readonly programId: string;
  readonly definitionId: string;
  readonly status: ResearchProgramStatus;
  readonly cash: ResearchResourceSettlement;
  readonly compute: ResearchResourceSettlement;
  readonly talent: ResearchResourceSettlement;
  readonly throughputRatio: number;
  readonly talentQualityFactor: number;
  readonly dailyWork: number;
  readonly limiting: readonly ResearchBottleneck[];
  readonly progressTrace: ResearchMetricTrace;
  readonly completedThisDay: boolean;
}

export interface ResearchProgramDayResult {
  readonly portfolio: ResearchPortfolioState;
  readonly settlements: readonly ResearchProgramSettlement[];
  readonly cashTrace: ResearchMetricTrace;
  readonly emittedEffectFacts: readonly ResearchEffectFact[];
}

/** Small simulation boundary. Central orchestration depends on this interface. */
export interface ResearchProgramSystem {
  settleDay(input: ResearchProgramDayInput): ResearchProgramDayResult;
}

/** Shared evidence required by every pure research-program transition. */
export interface ResearchProgramActionContext {
  readonly portfolio: Readonly<ResearchPortfolioState>;
  readonly definitions: readonly ResearchProgramDefinition[];
  /** Imported legacy completions can satisfy prerequisites without fake programs. */
  readonly completedDefinitionIds: readonly string[];
  readonly day: number;
  readonly rules: ResearchProgramRules;
}

export interface StartResearchProgramInput
  extends ResearchProgramActionContext {
  readonly actorId: string;
  readonly definitionId: string;
  readonly definitionVersion: number;
}

export interface SetResearchProgramCashBudgetInput
  extends ResearchProgramActionContext {
  readonly programId: string;
  readonly cashBudgetPerDay: number;
}

export interface SetResearchProgramComputeBudgetInput
  extends ResearchProgramActionContext {
  readonly programId: string;
  readonly computeBudgetPerDay: number;
}

export interface SetResearchProgramRequestedTalentInput
  extends ResearchProgramActionContext {
  readonly programId: string;
  readonly requestedTalentCapacity: number;
}

export interface SetResearchProgramActiveInput
  extends ResearchProgramActionContext {
  readonly programId: string;
  readonly active: boolean;
}

/** A daily compute request is separate from its durable program budget so a
 * caller can ask for less than the configured ceiling without changing state. */
export interface ResearchComputeRequest {
  readonly programId: string;
  readonly requestedCompute: number;
}

export interface ResearchComputeAllocationInput {
  /** GPUs left after training reservations and serving protection. */
  readonly availableGpus: number;
  /** The actor's program registry is the authority for identity and budget. */
  readonly programs: readonly ResearchProgram[];
  readonly requests: readonly ResearchComputeRequest[];
}

export interface ResearchComputeAssignment {
  readonly programId: string;
  readonly requestedCompute: number;
  readonly budgetedCompute: number;
  readonly budgetLimitedCompute: number;
  readonly assignedCompute: number;
}

export interface ResearchComputeAllocationResult {
  readonly assignments: readonly ResearchComputeAssignment[];
  readonly availableGpus: number;
  readonly requestedCompute: number;
  readonly budgetedCompute: number;
  readonly budgetLimitedCompute: number;
  readonly assignedCompute: number;
  readonly idleCompute: number;
  readonly overcommittedCompute: number;
}

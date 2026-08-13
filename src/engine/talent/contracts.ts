/** Stable code-point order for persistence, allocation, and presentation. */
export const TALENT_DOMAINS = Object.freeze([
  'alignment',
  'architectures',
  'automation',
  'data',
  'efficiency',
  'systems',
] as const);

export type TalentDomain = (typeof TALENT_DOMAINS)[number];

export interface TalentSupply {
  readonly domain: TalentDomain;
  readonly capacity: number;
  readonly quality: number;
}

/** Research consumes this normalized supply and does not know its source. */
export interface TalentProvider {
  getSupply(): readonly TalentSupply[];
}

export interface TalentRequest {
  readonly programId: string;
  readonly domain: TalentDomain;
  readonly requestedCapacity: number;
}

export interface TalentAssignment extends TalentRequest {
  readonly assignedCapacity: number;
  readonly quality: number;
}

export interface TalentDomainAllocation {
  readonly domain: TalentDomain;
  readonly availableCapacity: number;
  readonly requestedCapacity: number;
  readonly assignedCapacity: number;
  readonly idleCapacity: number;
  readonly overcommittedCapacity: number;
}

export interface TalentAllocationResult {
  readonly assignments: readonly TalentAssignment[];
  readonly domains: readonly TalentDomainAllocation[];
}

export interface AggregateTalentDomainState {
  readonly domain: TalentDomain;
  headcount: number;
  quality: number;
  capacityPerHead: number;
  salaryPerHeadPerDay: number;
}

export interface PendingAggregateHire {
  readonly id: string;
  readonly domain: TalentDomain;
  readonly headcount: number;
  readonly arrivesDay: number;
  readonly recruitingCost: number;
}

export interface AggregateTalentState {
  readonly providerId: 'aggregate-v1';
  domains: AggregateTalentDomainState[];
  pendingHires: PendingAggregateHire[];
  nextHireSequence: number;
}

export interface TalentHiringRules {
  readonly maximumPendingHires: number;
  readonly maximumHeadcountPerDomain: number;
  readonly recruitingDelayDays: number;
  readonly recruitingCostPerHead: number;
}

export interface StartAggregateHireInput {
  readonly state: Readonly<AggregateTalentState>;
  readonly day: number;
  readonly domain: TalentDomain;
  readonly headcount: number;
  readonly rules: TalentHiringRules;
}

export interface StartAggregateHireResult {
  readonly state: AggregateTalentState;
  /** Negative cash delta for the central attribution adapter to book. */
  readonly recruitingCashContribution: number;
}

export interface SettleTalentDayInput {
  readonly state: Readonly<AggregateTalentState>;
  readonly day: number;
  readonly rules: TalentHiringRules;
}

export interface SettleTalentDayResult {
  readonly state: AggregateTalentState;
  /** Negative cash delta for settled headcount only. */
  readonly salaryCashContribution: number;
}

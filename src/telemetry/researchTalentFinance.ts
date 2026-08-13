import { ownershipBreakdown } from '../engine/company/capTable.js';
import type {
  CompanyCapitalState,
  GovernanceTerms,
  IncumbentCapitalBudgetRequest,
  IncumbentFinanceMetricTrace,
  IncumbentFinanceState,
} from '../engine/company/contracts.js';
import type { IncumbentProgramSpendRejection } from '../engine/company/IncumbentFinanceSystem.js';
import type {
  ActorFundingDayResult,
  ActorFundingLifecycleEvent,
} from '../engine/company/ActorFundingDay.js';
import { ProgramResearchEffectReader } from '../engine/research/ResearchEffectReader.js';
import type { ActorResearchTalentDayResult } from '../engine/research/ActorResearchTalentDay.js';
import type {
  ResearchEffect,
  ResearchEffectReadResult,
  ResearchPortfolioState,
  ResearchProgramSettlement,
} from '../engine/research/contracts.js';
import type {
  ActorIncumbentFinanceDay,
  ActorIncumbentFinanceEvent,
} from '../engine/types.js';
import type {
  AggregateTalentState,
  PendingAggregateHire,
  TalentDomain,
  TalentDomainAllocation,
} from '../engine/talent/contracts.js';

export type TelemetryActorKind = 'player' | 'rival';

export interface TelemetryResearchProgramDay {
  readonly day: number;
  readonly actorId: string;
  readonly actorKind: TelemetryActorKind;
  readonly programId: string;
  readonly definitionId: string;
  readonly definitionVersion: number;
  readonly configuredCashPerDay: number;
  readonly configuredComputePerDay: number;
  readonly requestedTalentCapacity: number;
  readonly settlement: ResearchProgramSettlement;
}

export interface TelemetryResearchEffectApplication {
  readonly day: number;
  readonly actorId: string;
  readonly actorKind: TelemetryActorKind;
  readonly programId: string;
  readonly completedDay: number;
  readonly effect: ResearchEffect;
  readonly metricTrace?: ResearchEffectReadResult;
}

export interface TelemetryTalentDomainState {
  readonly day: number;
  readonly actorId: string;
  readonly actorKind: TelemetryActorKind;
  readonly domain: TalentDomain;
  readonly headcount: number;
  readonly quality: number;
  readonly capacityPerHead: number;
  readonly salaryPerHeadPerDay: number;
  readonly salaryCost: number;
  readonly allocation: TalentDomainAllocation;
  readonly pendingHires: readonly PendingAggregateHire[];
}

export type TelemetryFundingEventKind =
  | 'offer-published'
  | 'offer-accepted'
  | 'round-failed'
  | 'tranche-funded'
  | 'tranche-cancelled';

export interface TelemetryFundingEvent {
  readonly day: number;
  readonly actorId: string;
  readonly actorKind: TelemetryActorKind;
  readonly kind: TelemetryFundingEventKind;
  readonly roundId: string;
  readonly offerId?: string;
  readonly investorId?: string;
  readonly trancheId?: string;
  readonly cashProceeds: number;
  readonly issuedShares: number;
  readonly cashTrace?: NonNullable<ActorFundingLifecycleEvent['cashTrace']>;
  readonly milestone?: NonNullable<ActorFundingLifecycleEvent['milestone']>;
  readonly offer?: NonNullable<ActorFundingLifecycleEvent['offer']>;
  readonly snapshot?: NonNullable<ActorFundingLifecycleEvent['snapshot']>;
  readonly valuation?: NonNullable<ActorFundingLifecycleEvent['valuation']>;
}

export interface TelemetryCapitalSnapshot {
  readonly day: number;
  readonly actorId: string;
  readonly actorKind: TelemetryActorKind;
  readonly cash: number;
  readonly valuation: number;
  readonly ownershipFraction: number;
  readonly stage: CompanyCapitalState['stage'];
  readonly activeRoundId?: string;
  readonly capTable: CompanyCapitalState['capTable'];
  readonly totalAsConvertedShares: number;
  readonly ownership: ReturnType<typeof ownershipBreakdown>['positions'];
  readonly governance: GovernanceTerms;
  readonly rounds: CompanyCapitalState['rounds'];
  readonly acceptedAgreements: CompanyCapitalState['acceptedAgreements'];
}

/** Public-incumbent authority transitions are separate from startup funding.
 * Each row preserves the exact domain trace when the transition changes a
 * traced metric. */
export interface TelemetryIncumbentFinanceEvent {
  readonly day: number;
  readonly actorId: string;
  readonly actorKind: TelemetryActorKind;
  readonly kind: ActorIncumbentFinanceEvent['kind'];
  readonly amount: number;
  readonly request?: IncumbentCapitalBudgetRequest;
  readonly requestId?: string;
  readonly programId?: string;
  readonly reason?: IncumbentProgramSpendRejection;
  readonly operatingCashTrace?: IncumbentFinanceMetricTrace;
  readonly capitalBudgetTrace?: IncumbentFinanceMetricTrace;
  readonly committedCapitalTrace?: IncumbentFinanceMetricTrace;
}

/** Sparse durable authority state. Daily operating settlement stays in the
 * event stream; this snapshot opens the series or records a structural budget,
 * request, or program-commitment change. */
export interface TelemetryIncumbentFinanceSnapshot {
  readonly day: number;
  readonly actorId: string;
  readonly actorKind: TelemetryActorKind;
  readonly cash: number;
  readonly valuation: number;
  readonly stage: IncumbentFinanceState['stage'];
  readonly approvalDecisionDelayDays: number;
  readonly capitalBudget: IncumbentFinanceState['capitalBudget'];
  readonly availableCapitalBudget: number;
  readonly pendingBudgetRequest?: IncumbentFinanceState['pendingBudgetRequest'];
  readonly obligations: IncumbentFinanceState['obligations'];
  readonly obligationsPerDay: number;
  readonly commitments: IncumbentFinanceState['commitments'];
  readonly nextBudgetRequestSequence: number;
  readonly lastSettledDay: number;
}

export type SequencedTelemetryResearchProgramDay =
  TelemetryResearchProgramDay & { readonly seq: number };
export type SequencedTelemetryResearchEffectApplication =
  TelemetryResearchEffectApplication & { readonly seq: number };
export type SequencedTelemetryTalentDomainState = TelemetryTalentDomainState & {
  readonly seq: number;
};
export type SequencedTelemetryFundingEvent = TelemetryFundingEvent & {
  readonly seq: number;
};
export type SequencedTelemetryCapitalSnapshot = TelemetryCapitalSnapshot & {
  readonly seq: number;
};
export type SequencedTelemetryIncumbentFinanceEvent =
  TelemetryIncumbentFinanceEvent & { readonly seq: number };
export type SequencedTelemetryIncumbentFinanceSnapshot =
  TelemetryIncumbentFinanceSnapshot & { readonly seq: number };

export interface ResearchTalentFinanceTelemetry {
  readonly researchProgramDays: TelemetryResearchProgramDay[];
  readonly researchEffectApplications: TelemetryResearchEffectApplication[];
  readonly talentDomainStates: TelemetryTalentDomainState[];
  readonly fundingEvents: TelemetryFundingEvent[];
  readonly capitalSnapshots: TelemetryCapitalSnapshot[];
  readonly incumbentFinanceEvents: TelemetryIncumbentFinanceEvent[];
  readonly incumbentFinanceSnapshots: TelemetryIncumbentFinanceSnapshot[];
}

export interface ActorResearchTalentFinanceTelemetryInput {
  readonly day: number;
  readonly actorId: string;
  readonly actorKind: TelemetryActorKind;
  readonly cash: number;
  readonly valuation: number;
  readonly ownershipFraction: number;
  readonly research?: ActorResearchTalentDayResult;
  readonly researchBefore?: Readonly<ResearchPortfolioState>;
  readonly funding?: ActorFundingDayResult;
  readonly talent?: Readonly<AggregateTalentState>;
  readonly capital?: Readonly<CompanyCapitalState>;
  readonly incumbentFinance?: ActorIncumbentFinanceDay;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

export function createResearchTalentFinanceTelemetry(): ResearchTalentFinanceTelemetry {
  return {
    researchProgramDays: [],
    researchEffectApplications: [],
    talentDomainStates: [],
    fundingEvents: [],
    capitalSnapshots: [],
    incumbentFinanceEvents: [],
    incumbentFinanceSnapshots: [],
  };
}

function mapResearch(
  input: ActorResearchTalentFinanceTelemetryInput,
): Pick<
  ResearchTalentFinanceTelemetry,
  'researchProgramDays' | 'researchEffectApplications'
> {
  if (!input.research) {
    return { researchProgramDays: [], researchEffectApplications: [] };
  }
  const programById = new Map(
    input.research.portfolio.programs.map((program) => [program.id, program]),
  );
  const researchProgramDays = input.research.researchDay.settlements.map(
    (settlement) => {
      const program = programById.get(settlement.programId);
      if (!program) {
        throw new Error(
          `Telemetry research settlement references unknown program ${settlement.programId}.`,
        );
      }
      return {
        day: input.day,
        actorId: input.actorId,
        actorKind: input.actorKind,
        programId: settlement.programId,
        definitionId: settlement.definitionId,
        definitionVersion: program.definitionVersion,
        configuredCashPerDay: program.cashBudgetPerDay,
        configuredComputePerDay: program.computeBudgetPerDay,
        requestedTalentCapacity: program.requestedTalentCapacity,
        settlement: clone(settlement),
      } satisfies TelemetryResearchProgramDay;
    },
  );
  const nextReader = new ProgramResearchEffectReader(input.research.portfolio);
  const researchEffectApplications =
    input.research.researchDay.emittedEffectFacts.map((fact) => {
      const effect = clone(fact.effect);
      const metricTrace = (() => {
        if (effect.operation === 'unlock') return undefined;
        const contribution = nextReader
          .read(effect.id, 1)
          .contributions.find(
            (candidate) =>
              candidate.source === `research:${fact.sourceProgramId}`,
          );
        if (!contribution) {
          throw new Error(
            `Telemetry effect ${effect.id} has no contribution from ${fact.sourceProgramId}.`,
          );
        }
        return {
          effectId: effect.id,
          before: contribution.before,
          contributions: [clone(contribution)],
          after: contribution.after,
        } satisfies ResearchEffectReadResult;
      })();
      return {
        day: input.day,
        actorId: input.actorId,
        actorKind: input.actorKind,
        programId: fact.sourceProgramId,
        completedDay: fact.completedDay,
        effect,
        ...(metricTrace ? { metricTrace } : {}),
      } satisfies TelemetryResearchEffectApplication;
    });
  return { researchProgramDays, researchEffectApplications };
}

function mapTalent(
  input: ActorResearchTalentFinanceTelemetryInput,
): TelemetryTalentDomainState[] {
  const talent = input.research?.talent ?? input.talent;
  if (!talent) return [];
  const allocationByDomain = new Map(
    (input.research?.talentAllocation.domains ?? []).map(
      (row) => [row.domain, row] as const,
    ),
  );
  return talent.domains
    .toSorted((left, right) => compareText(left.domain, right.domain))
    .map((domain) => {
      const availableCapacity = domain.headcount * domain.capacityPerHead;
      const allocation = allocationByDomain.get(domain.domain) ?? {
        domain: domain.domain,
        availableCapacity,
        requestedCapacity: 0,
        assignedCapacity: 0,
        idleCapacity: availableCapacity,
        overcommittedCapacity: 0,
      };
      return {
        day: input.day,
        actorId: input.actorId,
        actorKind: input.actorKind,
        domain: domain.domain,
        headcount: domain.headcount,
        quality: domain.quality,
        capacityPerHead: domain.capacityPerHead,
        salaryPerHeadPerDay: domain.salaryPerHeadPerDay,
        salaryCost: domain.headcount * domain.salaryPerHeadPerDay,
        allocation: clone(allocation),
        pendingHires: talent.pendingHires
          .filter((hire) => hire.domain === domain.domain)
          .toSorted((left, right) => compareText(left.id, right.id))
          .map(clone),
      } satisfies TelemetryTalentDomainState;
    });
}

function mapFunding(
  input: ActorResearchTalentFinanceTelemetryInput,
): TelemetryFundingEvent[] {
  return (input.funding?.events ?? []).map((event) => ({
    day: input.day,
    actorId: input.actorId,
    actorKind: input.actorKind,
    kind: event.kind,
    roundId: event.roundId,
    ...(event.offerId ? { offerId: event.offerId } : {}),
    ...(event.investorId ? { investorId: event.investorId } : {}),
    ...(event.trancheId ? { trancheId: event.trancheId } : {}),
    cashProceeds: event.cashProceeds,
    issuedShares: event.issuedShares,
    ...(event.cashTrace ? { cashTrace: clone(event.cashTrace) } : {}),
    ...(event.milestone ? { milestone: clone(event.milestone) } : {}),
    ...(event.offer ? { offer: clone(event.offer) } : {}),
    ...(event.snapshot ? { snapshot: clone(event.snapshot) } : {}),
    ...(event.valuation ? { valuation: clone(event.valuation) } : {}),
  }));
}

function mapCapital(
  input: ActorResearchTalentFinanceTelemetryInput,
): TelemetryCapitalSnapshot[] {
  const capital = input.capital ?? input.funding?.capital;
  if (!capital) return [];
  const ownership = ownershipBreakdown(capital.capTable);
  return [
    {
      day: input.day,
      actorId: input.actorId,
      actorKind: input.actorKind,
      cash: input.cash,
      valuation: input.valuation,
      ownershipFraction: input.ownershipFraction,
      stage: capital.stage,
      ...(capital.activeRoundId
        ? { activeRoundId: capital.activeRoundId }
        : {}),
      capTable: clone(capital.capTable),
      totalAsConvertedShares: ownership.totalAsConvertedShares,
      ownership: clone(ownership.positions),
      governance: clone(capital.governance),
      rounds: clone(capital.rounds),
      acceptedAgreements: clone(capital.acceptedAgreements),
    },
  ];
}

function mapIncumbentFinanceEvent(
  input: ActorResearchTalentFinanceTelemetryInput,
  event: Readonly<ActorIncumbentFinanceEvent>,
): TelemetryIncumbentFinanceEvent {
  const identity = {
    day: input.day,
    actorId: input.actorId,
    actorKind: input.actorKind,
    kind: event.kind,
    amount: event.amount,
  } as const;
  switch (event.kind) {
    case 'budget-requested':
      return { ...identity, request: clone(event.request) };
    case 'budget-approved':
      return {
        ...identity,
        requestId: event.requestId,
        capitalBudgetTrace: clone(event.capitalBudgetTrace),
      };
    case 'obligations-settled':
      return {
        ...identity,
        operatingCashTrace: clone(event.operatingCashTrace),
      };
    case 'program-commitment-accepted':
      return {
        ...identity,
        programId: event.programId,
        committedCapitalTrace: clone(event.committedCapitalTrace),
      };
    case 'program-commitment-rejected':
      return {
        ...identity,
        programId: event.programId,
        reason: event.reason,
      };
  }
}

function isMaterialIncumbentSnapshot(
  input: ActorResearchTalentFinanceTelemetryInput,
): boolean {
  const finance = input.incumbentFinance;
  if (!finance) return false;
  if (
    input.day === 1 &&
    finance.events.some(({ kind }) => kind === 'obligations-settled')
  ) {
    return true;
  }
  return finance.events.some((event) => {
    if (event.kind === 'budget-requested' || event.kind === 'budget-approved') {
      return true;
    }
    if (event.kind !== 'program-commitment-accepted') return false;
    return finance.state.commitments.some(
      (commitment) =>
        commitment.programId === event.programId &&
        commitment.committedDay === input.day,
    );
  });
}

function mapIncumbentFinance(
  input: ActorResearchTalentFinanceTelemetryInput,
): Pick<
  ResearchTalentFinanceTelemetry,
  'incumbentFinanceEvents' | 'incumbentFinanceSnapshots'
> {
  const finance = input.incumbentFinance;
  if (!finance) {
    return { incumbentFinanceEvents: [], incumbentFinanceSnapshots: [] };
  }
  const incumbentFinanceEvents = finance.events.map((event) =>
    mapIncumbentFinanceEvent(input, event),
  );
  if (!isMaterialIncumbentSnapshot(input)) {
    return { incumbentFinanceEvents, incumbentFinanceSnapshots: [] };
  }
  const state = finance.state;
  return {
    incumbentFinanceEvents,
    incumbentFinanceSnapshots: [
      {
        day: input.day,
        actorId: input.actorId,
        actorKind: input.actorKind,
        cash: input.cash,
        valuation: input.valuation,
        stage: state.stage,
        approvalDecisionDelayDays: state.approvalDecisionDelayDays,
        capitalBudget: clone(state.capitalBudget),
        availableCapitalBudget: Math.max(
          0,
          state.capitalBudget.approvedAmount -
            state.capitalBudget.committedAmount,
        ),
        ...(state.pendingBudgetRequest
          ? { pendingBudgetRequest: clone(state.pendingBudgetRequest) }
          : {}),
        obligations: clone(state.obligations),
        obligationsPerDay: state.obligations.reduce(
          (sum, obligation) => sum + obligation.amountPerDay,
          0,
        ),
        commitments: clone(state.commitments),
        nextBudgetRequestSequence: state.nextBudgetRequestSequence,
        lastSettledDay: state.lastSettledDay,
      },
    ],
  };
}

export function mapActorResearchTalentFinanceDayToTelemetry(
  input: ActorResearchTalentFinanceTelemetryInput,
): ResearchTalentFinanceTelemetry {
  const research = mapResearch(input);
  const incumbentFinance = mapIncumbentFinance(input);
  return {
    ...research,
    talentDomainStates: mapTalent(input),
    fundingEvents: mapFunding(input),
    capitalSnapshots: mapCapital(input),
    ...incumbentFinance,
  };
}

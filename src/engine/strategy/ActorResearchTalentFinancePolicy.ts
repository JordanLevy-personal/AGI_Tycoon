import type {
  CompanyCapitalState,
  FundingRoundOffer,
  FundingStage,
  IncumbentFinanceState,
  StartupStage,
} from '../company/contracts.js';
import type {
  ResearchPortfolioState,
  ResearchProgramDefinition,
} from '../research/contracts.js';
import type {
  AggregateTalentState,
  TalentDomain,
} from '../talent/contracts.js';
import type { PlayerAction } from '../types.js';

export interface ActorProgramDoctrine {
  readonly definitionId: string;
  readonly cashBudgetPerDay: number;
  readonly computeBudgetPerDay: number;
  readonly requestedTalentCapacity: number;
}

export interface ActorTalentTarget {
  readonly domain: TalentDomain;
  readonly headcount: number;
}

export interface ActorFundingDoctrine {
  /** The first quarter in which a company at this stage may open its next round. */
  readonly earliestQuarterByStage: Readonly<
    Partial<Record<Exclude<StartupStage, 'growth'>, number>>
  >;
  /** Optional public-incumbent reserve law. Startup actors omit it. */
  readonly publicIncumbent?: {
    readonly reserveThreshold: number;
    readonly requestAmount: number;
  };
}

export interface ActorResearchTalentFinanceDoctrine {
  readonly id: string;
  readonly programs: readonly ActorProgramDoctrine[];
  readonly talentTargets: readonly ActorTalentTarget[];
  readonly funding: ActorFundingDoctrine;
}

export interface ActorResearchTalentFinanceObservation {
  readonly actorId: string;
  readonly day: number;
  readonly quarter: number;
  readonly cash: number;
  readonly portfolio: Readonly<ResearchPortfolioState>;
  readonly talent: Readonly<AggregateTalentState>;
  /** Startup actors supply a cap table. Public incumbents omit it. */
  readonly capital?: Readonly<CompanyCapitalState>;
  /** Public incumbents supply this authority instead of a startup cap table. */
  readonly incumbentFinance?: Readonly<IncumbentFinanceState>;
  readonly definitions: readonly ResearchProgramDefinition[];
  readonly limits: {
    readonly maximumPrograms: number;
    readonly maximumActivePrograms: number;
    readonly maximumCashPerDay?: number;
    readonly maximumComputePerDay?: number;
    readonly maximumTalentCapacity?: number;
    readonly maximumPendingHires?: number;
    readonly maximumHeadcountPerDomain: number;
    readonly publicIncumbent?: {
      readonly maximumCapitalBudget: number;
      readonly maximumBudgetRequestAmount: number;
    };
  };
}

export interface FundingOfferSelectionInput {
  readonly offers: readonly FundingRoundOffer[];
}

/** One substitutable judgment seam. Legal settlement remains in the round system. */
export interface FundingOfferSelector {
  select(input: FundingOfferSelectionInput): string | undefined;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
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

function onCloseInvestment(offer: FundingRoundOffer): number {
  return offer.tranches
    .filter(({ condition }) => condition.kind === 'on-close')
    .reduce((total, tranche) => total + tranche.investment, 0);
}

/** Prefer terms that preserve founder control, then the stronger valuation. */
export class FounderControlOfferSelector implements FundingOfferSelector {
  select(input: FundingOfferSelectionInput): string | undefined {
    return input.offers
      .toSorted(
        (left, right) =>
          left.governance.investorSeats - right.governance.investorSeats ||
          left.governance.protectedDecisions.length -
            right.governance.protectedDecisions.length ||
          left.governance.independentSeats -
            right.governance.independentSeats ||
          right.preMoneyValuation - left.preMoneyValuation ||
          compareText(left.id, right.id),
      )[0]?.id;
  }
}

/** Prefer the largest unconditional cash receipt, then the stronger valuation. */
export class ImmediateRunwayOfferSelector implements FundingOfferSelector {
  select(input: FundingOfferSelectionInput): string | undefined {
    return input.offers
      .toSorted(
        (left, right) =>
          onCloseInvestment(right) - onCloseInvestment(left) ||
          right.preMoneyValuation - left.preMoneyValuation ||
          compareText(left.id, right.id),
      )[0]?.id;
  }
}

/** The single startup-stage progression law used by every autonomous planner. */
export function nextStartupFundingStage(
  stage: StartupStage,
): FundingStage | undefined {
  switch (stage) {
    case 'founder':
      return 'series-a';
    case 'series-a':
      return 'series-b';
    case 'series-b':
      return 'growth';
    case 'growth':
      return undefined;
  }
}

function requireFiniteNonnegative(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be finite and non-negative.`);
  }
}

function validateInputs(
  observation: ActorResearchTalentFinanceObservation,
  doctrine: ActorResearchTalentFinanceDoctrine,
): void {
  if (observation.actorId.trim().length === 0) {
    throw new Error('Actor resource policy requires a non-empty actor id.');
  }
  if (!Number.isSafeInteger(observation.day) || observation.day < 1) {
    throw new RangeError('Actor resource policy day must be a positive integer.');
  }
  if (!Number.isSafeInteger(observation.quarter) || observation.quarter < 1) {
    throw new RangeError(
      'Actor resource policy quarter must be a positive integer.',
    );
  }
  if (!Number.isFinite(observation.cash)) {
    throw new RangeError('Actor cash must be finite.');
  }
  if (
    observation.capital !== undefined &&
    observation.incumbentFinance !== undefined
  ) {
    throw new Error(
      'Startup capital and public-incumbent finance are mutually exclusive.',
    );
  }
  if (doctrine.id.trim().length === 0) {
    throw new Error('Actor resource doctrine requires an id.');
  }
  const incumbentDoctrine = doctrine.funding.publicIncumbent;
  if (incumbentDoctrine !== undefined) {
    requireFiniteNonnegative(
      incumbentDoctrine.reserveThreshold,
      'Public-incumbent reserve threshold',
    );
    requireFiniteNonnegative(
      incumbentDoctrine.requestAmount,
      'Public-incumbent request amount',
    );
  }
  if (observation.incumbentFinance !== undefined) {
    const incumbentLimits = observation.limits.publicIncumbent;
    if (incumbentLimits === undefined) {
      throw new Error(
        'Public-incumbent finance requires injected capital-budget limits.',
      );
    }
    requireFiniteNonnegative(
      incumbentLimits.maximumCapitalBudget,
      'Public-incumbent capital-budget maximum',
    );
    requireFiniteNonnegative(
      incumbentLimits.maximumBudgetRequestAmount,
      'Public-incumbent budget-request maximum',
    );
  }
  const boundedProgramInputs = [
    ['cash budget', observation.limits.maximumCashPerDay],
    ['compute budget', observation.limits.maximumComputePerDay],
    ['talent request', observation.limits.maximumTalentCapacity],
  ] as const;
  for (const program of doctrine.programs) {
    requireFiniteNonnegative(program.cashBudgetPerDay, 'Program cash budget');
    requireFiniteNonnegative(
      program.computeBudgetPerDay,
      'Program compute budget',
    );
    requireFiniteNonnegative(
      program.requestedTalentCapacity,
      'Program talent request',
    );
    const programValues = [
      program.cashBudgetPerDay,
      program.computeBudgetPerDay,
      program.requestedTalentCapacity,
    ] as const;
    boundedProgramInputs.forEach(([label, maximum], index) => {
      if (maximum !== undefined && programValues[index]! > maximum) {
        throw new RangeError(`Program ${label} exceeds its injected maximum.`);
      }
    });
  }
  for (const target of doctrine.talentTargets) {
    if (!Number.isSafeInteger(target.headcount) || target.headcount < 0) {
      throw new RangeError(
        'Talent target must be a non-negative safe integer.',
      );
    }
  }
}

function activeRound(
  capital: Readonly<CompanyCapitalState>,
): CompanyCapitalState['rounds'][number] | undefined {
  return capital.activeRoundId
    ? capital.rounds.find(({ id }) => id === capital.activeRoundId)
    : undefined;
}

function fundingActions(
  observation: ActorResearchTalentFinanceObservation,
  doctrine: ActorResearchTalentFinanceDoctrine,
  selector: FundingOfferSelector,
): { readonly actions: PlayerAction[]; readonly openOfferHandled: boolean } {
  if (observation.incumbentFinance !== undefined) {
    const budgetDoctrine = doctrine.funding.publicIncumbent;
    const budgetLimits = observation.limits.publicIncumbent;
    if (
      budgetDoctrine === undefined ||
      budgetLimits === undefined ||
      observation.incumbentFinance.pendingBudgetRequest !== undefined
    ) {
      return { actions: [], openOfferHandled: false };
    }
    const budget = observation.incumbentFinance.capitalBudget;
    const available = budget.approvedAmount - budget.committedAmount;
    if (available >= budgetDoctrine.reserveThreshold) {
      return { actions: [], openOfferHandled: false };
    }
    const amount = Math.min(
      budgetDoctrine.requestAmount,
      budgetLimits.maximumBudgetRequestAmount,
      budgetLimits.maximumCapitalBudget - budget.approvedAmount,
    );
    return {
      actions:
        amount > 0
          ? [{ type: 'requestIncumbentCapitalBudget', amount }]
          : [],
      openOfferHandled: false,
    };
  }
  if (observation.capital === undefined) {
    return { actions: [], openOfferHandled: false };
  }
  const round = activeRound(observation.capital);
  if (round?.status === 'open') {
    const offerId = selector.select({ offers: round.offers });
    if (offerId === undefined) return { actions: [], openOfferHandled: true };
    if (!round.offers.some(({ id }) => id === offerId)) {
      throw new Error(`Funding selector returned an unknown offer: ${offerId}`);
    }
    return {
      actions: [{ type: 'acceptFunding', offerId }],
      openOfferHandled: true,
    };
  }
  if (round !== undefined) return { actions: [], openOfferHandled: false };

  const nextStage = nextStartupFundingStage(observation.capital.stage);
  const earliest =
    observation.capital.stage === 'growth'
      ? undefined
      : doctrine.funding.earliestQuarterByStage[observation.capital.stage];
  if (
    nextStage !== undefined &&
    earliest !== undefined &&
    observation.quarter >= earliest
  ) {
    return {
      actions: [{ type: 'startFundingRound', stage: nextStage }],
      openOfferHandled: false,
    };
  }
  return { actions: [], openOfferHandled: false };
}

function researchActions(
  observation: ActorResearchTalentFinanceObservation,
  doctrine: ActorResearchTalentFinanceDoctrine,
): PlayerAction[] {
  const actions: PlayerAction[] = [];
  const definitions = new Map(
    observation.definitions.map((definition) => [definition.id, definition]),
  );
  const completed = new Set(
    observation.portfolio.programs
      .filter(({ completedDay }) => completedDay !== undefined)
      .map(({ definitionId }) => definitionId),
  );
  const activeCount = observation.portfolio.programs.filter(
    (program) => program.active && program.completedDay === undefined,
  ).length;

  for (const desired of doctrine.programs) {
    const definition = definitions.get(desired.definitionId);
    if (!definition) {
      throw new Error(
        `Actor resource doctrine references unknown program ${desired.definitionId}.`,
      );
    }
    if (
      definition.prerequisiteDefinitionIds.some(
        (prerequisiteId) => !completed.has(prerequisiteId),
      )
    ) {
      continue;
    }
    const program = observation.portfolio.programs.find(
      ({ definitionId }) => definitionId === desired.definitionId,
    );
    if (!program) {
      if (
        observation.portfolio.programs.length <
          observation.limits.maximumPrograms &&
        activeCount < observation.limits.maximumActivePrograms
      ) {
        actions.push({
          type: 'startResearchProgram',
          definitionId: desired.definitionId,
          cashBudgetPerDay: desired.cashBudgetPerDay,
          computeBudgetPerDay: desired.computeBudgetPerDay,
          requestedTalentCapacity: desired.requestedTalentCapacity,
        });
      }
      break;
    }
    if (program.completedDay !== undefined) continue;
    if (
      program.cashBudgetPerDay !== desired.cashBudgetPerDay ||
      program.computeBudgetPerDay !== desired.computeBudgetPerDay
    ) {
      actions.push({
        type: 'setResearchProgramBudgets',
        programId: program.id,
        cashBudgetPerDay: desired.cashBudgetPerDay,
        computeBudgetPerDay: desired.computeBudgetPerDay,
      });
    }
    if (program.requestedTalentCapacity !== desired.requestedTalentCapacity) {
      actions.push({
        type: 'setResearchTalentAllocation',
        programId: program.id,
        requestedTalentCapacity: desired.requestedTalentCapacity,
      });
    }
    if (!program.active && activeCount < observation.limits.maximumActivePrograms) {
      actions.push({
        type: 'setResearchProgramActive',
        programId: program.id,
        active: true,
      });
    }
    break;
  }
  return actions;
}

function talentActions(
  observation: ActorResearchTalentFinanceObservation,
  doctrine: ActorResearchTalentFinanceDoctrine,
): PlayerAction[] {
  if (
    observation.limits.maximumPendingHires !== undefined &&
    observation.talent.pendingHires.length >=
      observation.limits.maximumPendingHires
  ) {
    return [];
  }
  for (const target of doctrine.talentTargets) {
    const arrived =
      observation.talent.domains.find(({ domain }) => domain === target.domain)
        ?.headcount ?? 0;
    const pending = observation.talent.pendingHires
      .filter(({ domain }) => domain === target.domain)
      .reduce((sum, hire) => sum + hire.headcount, 0);
    const shortfall = Math.min(
      Math.max(0, target.headcount - arrived - pending),
      Math.max(
        0,
        observation.limits.maximumHeadcountPerDomain - arrived - pending,
      ),
    );
    if (shortfall > 0) {
      return [
        {
          type: 'hireAggregateTalent',
          domain: target.domain,
          headcount: shortfall,
        },
      ];
    }
  }
  return [];
}

/**
 * Choose canonical v0.7 resource actions from public actor-owned state.
 * Validation and mutation stay in the canonical executor and pure domains.
 */
export function planV07ResearchTalentFinance(
  observation: ActorResearchTalentFinanceObservation,
  doctrine: ActorResearchTalentFinanceDoctrine,
  offerSelector: FundingOfferSelector,
): readonly PlayerAction[] {
  validateInputs(observation, doctrine);
  const funding = fundingActions(observation, doctrine, offerSelector);
  if (funding.openOfferHandled || observation.cash < 0) {
    return deepFreeze(funding.actions);
  }
  return deepFreeze([
    ...funding.actions,
    ...researchActions(observation, doctrine),
    ...talentActions(observation, doctrine),
  ]);
}

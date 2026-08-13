import type {
  CompanyCapitalState,
  FundingRoundOffer,
  FundingStage,
  IncumbentFinanceState,
  StartupStage,
} from '../company/contracts.js';
import type {
  ResearchPortfolioState,
  ResearchProgram,
  ResearchProgramDefinition,
  ResearchProgramRules,
} from '../research/contracts.js';
import { ProgramResearchEffectReader } from '../research/ResearchEffectReader.js';
import { projectResearchProgramCompletion } from '../research/ResearchProgramProjection.js';
import type {
  AggregateTalentState,
  TalentDomain,
} from '../talent/contracts.js';
import type { PlayerAction, QuarterFinanceSummary } from '../types.js';

export interface ActorProgramDoctrine {
  readonly definitionId: string;
  readonly cashBudgetPerDay: number;
  readonly computeBudgetPerDay: number;
  readonly requestedTalentCapacity: number;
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
  readonly funding: ActorFundingDoctrine;
}

export interface ActorResearchTalentFinanceObservation {
  readonly actorId: string;
  readonly day: number;
  readonly quarter: number;
  readonly cash: number;
  /** The latest immutable quarter book. It is optional before the first close. */
  readonly lastClosedFinance?: Readonly<
    Pick<QuarterFinanceSummary, 'quarter' | 'closedDay' | 'netBurn'>
  >;
  /** Injected calendar law for converting quarter burn into current runway. */
  readonly daysPerQuarter?: number;
  /** Days from opening a round until cash can conservatively be received. */
  readonly cashReceiptLeadDays?: number;
  readonly portfolio: Readonly<ResearchPortfolioState>;
  readonly talent: Readonly<AggregateTalentState>;
  /** Startup actors supply a cap table. Public incumbents omit it. */
  readonly capital?: Readonly<CompanyCapitalState>;
  /** Public incumbents supply this authority instead of a startup cap table. */
  readonly incumbentFinance?: Readonly<IncumbentFinanceState>;
  readonly definitions: readonly ResearchProgramDefinition[];
  /** Explicit run horizon and funded-program law. The planner never reads a
   * mutable current-rules alias. */
  readonly programHorizon: {
    readonly finalDay: number;
    readonly settlementRules: Readonly<ResearchProgramRules>;
  };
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
    !Number.isSafeInteger(observation.programHorizon.finalDay) ||
    observation.programHorizon.finalDay < 1
  ) {
    throw new RangeError(
      'Actor resource policy final day must be a positive integer.',
    );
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
}

function activeRound(
  capital: Readonly<CompanyCapitalState>,
): CompanyCapitalState['rounds'][number] | undefined {
  return capital.activeRoundId
    ? capital.rounds.find(({ id }) => id === capital.activeRoundId)
    : undefined;
}

function latestAcceptedRoundPublicationDay(
  capital: Readonly<CompanyCapitalState>,
): number | undefined {
  const publicationDays = capital.rounds.flatMap((round) =>
    round.status === 'accepted' && round.publication !== undefined
      ? [round.publication.publishedDay]
      : [],
  );
  return publicationDays.length > 0 ? Math.max(...publicationDays) : undefined;
}

function shouldOpenBeforePlannedQuarter(
  observation: ActorResearchTalentFinanceObservation,
  earliestQuarter: number,
): boolean {
  const evidence = observation.lastClosedFinance;
  const daysPerQuarter = observation.daysPerQuarter;
  const cashReceiptLeadDays = observation.cashReceiptLeadDays;
  const capital = observation.capital;
  if (
    evidence === undefined ||
    capital === undefined ||
    daysPerQuarter === undefined ||
    !Number.isSafeInteger(daysPerQuarter) ||
    daysPerQuarter < 1 ||
    cashReceiptLeadDays === undefined ||
    !Number.isSafeInteger(cashReceiptLeadDays) ||
    cashReceiptLeadDays < 0 ||
    !Number.isSafeInteger(earliestQuarter) ||
    earliestQuarter < 1 ||
    evidence.quarter !== observation.quarter - 1 ||
    !(evidence.closedDay < observation.day) ||
    !Number.isFinite(evidence.netBurn) ||
    evidence.netBurn <= 0
  ) {
    return false;
  }

  const latestPublicationDay = latestAcceptedRoundPublicationDay(capital);
  if (
    capital.stage !== 'founder' &&
    (latestPublicationDay === undefined ||
      evidence.closedDay <= latestPublicationDay)
  ) {
    return false;
  }

  const plannedReceiptDay =
    (earliestQuarter - 1) * daysPerQuarter + 1 + cashReceiptLeadDays;
  const daysUntilReceipt = plannedReceiptDay - observation.day;
  if (!Number.isFinite(plannedReceiptDay) || daysUntilReceipt <= 0) {
    return false;
  }
  const burnPerDay = evidence.netBurn / daysPerQuarter;
  return observation.cash < burnPerDay * daysUntilReceipt;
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
    (observation.quarter >= earliest ||
      shouldOpenBeforePlannedQuarter(observation, earliest))
  ) {
    return {
      actions: [{ type: 'startFundingRound', stage: nextStage }],
      openOfferHandled: false,
    };
  }
  return { actions: [], openOfferHandled: false };
}

interface SelectedProgram {
  readonly desired: ActorProgramDoctrine;
  readonly definition: ResearchProgramDefinition;
  readonly program?: Readonly<ResearchProgram>;
}

function selectProgram(
  observation: ActorResearchTalentFinanceObservation,
  doctrine: ActorResearchTalentFinanceDoctrine,
): SelectedProgram | undefined {
  const definitions = new Map(
    observation.definitions.map((definition) => [definition.id, definition]),
  );
  const completed = new Set(
    observation.portfolio.programs
      .filter(({ completedDay }) => completedDay !== undefined)
      .map(({ definitionId }) => definitionId),
  );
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
    if (!program) return { desired, definition };
    if (program.completedDay !== undefined) continue;
    return { desired, definition, program };
  }
  return undefined;
}

function domainCapacity(
  observation: ActorResearchTalentFinanceObservation,
  domain: TalentDomain,
): {
  readonly arrived: number;
  readonly arrivedAndPending: number;
  readonly headcount: number;
  readonly pendingHeadcount: number;
  readonly capacityPerHead: number;
  readonly quality: number;
} {
  const row = observation.talent.domains.find(
    (candidate) => candidate.domain === domain,
  );
  const capacityPerHead = row?.capacityPerHead ?? 0;
  const headcount = row?.headcount ?? 0;
  const pendingHeadcount = observation.talent.pendingHires
    .filter((hire) => hire.domain === domain)
    .reduce((sum, hire) => sum + hire.headcount, 0);
  const arrived = headcount * capacityPerHead;
  return {
    arrived,
    arrivedAndPending: arrived + pendingHeadcount * capacityPerHead,
    headcount,
    pendingHeadcount,
    capacityPerHead,
    quality: row?.quality ?? 0,
  };
}

function canCompleteNewProgram(
  observation: ActorResearchTalentFinanceObservation,
  selected: SelectedProgram,
): boolean {
  if (selected.program !== undefined) return true;
  const automationMultiplier = new ProgramResearchEffectReader(
    observation.portfolio,
  ).read('automation.research-efficiency', 1).after;
  const domain = domainCapacity(
    observation,
    selected.definition.talent.domain,
  );
  const projection = projectResearchProgramCompletion({
    definition: selected.definition,
    progress: 0,
    cashPerDay: selected.desired.cashBudgetPerDay,
    computePerDay: selected.desired.computeBudgetPerDay,
    requestedTalentCapacity: selected.desired.requestedTalentCapacity,
    talentQuality: domain.quality,
    rules: observation.programHorizon.settlementRules,
    researchAutomationMultiplier: automationMultiplier,
    startDay: observation.day,
    finalDay: observation.programHorizon.finalDay,
  });
  // This gate owns horizon waste only. The existing resource-policy path keeps
  // authority over zero-work configurations, zero-cash starts, and hiring.
  return projection.dailyWork === 0 || projection.canComplete;
}

function canReceiveActions(
  observation: ActorResearchTalentFinanceObservation,
  selected: SelectedProgram,
): boolean {
  if (selected.program !== undefined) return true;
  const activeCount = observation.portfolio.programs.filter(
    (program) => program.active && program.completedDay === undefined,
  ).length;
  return (
    observation.portfolio.programs.length <
      observation.limits.maximumPrograms &&
    activeCount < observation.limits.maximumActivePrograms
  );
}

function effectiveCashBudget(
  observation: ActorResearchTalentFinanceObservation,
  selected: SelectedProgram,
): number {
  const arrived = domainCapacity(
    observation,
    selected.definition.talent.domain,
  ).arrived;
  if (
    arrived < selected.definition.talent.minimumCapacity ||
    selected.desired.requestedTalentCapacity <
      selected.definition.talent.minimumCapacity ||
    selected.desired.computeBudgetPerDay <
      selected.definition.minimumComputePerDay
  ) {
    return 0;
  }
  return selected.desired.cashBudgetPerDay;
}

function researchActions(
  observation: ActorResearchTalentFinanceObservation,
  selected: SelectedProgram | undefined,
): PlayerAction[] {
  if (selected === undefined || !canReceiveActions(observation, selected)) {
    return [];
  }
  const cashBudgetPerDay = effectiveCashBudget(observation, selected);
  const program = selected.program;
  if (program === undefined) {
    return [
      {
        type: 'startResearchProgram',
        definitionId: selected.desired.definitionId,
        cashBudgetPerDay,
        computeBudgetPerDay: selected.desired.computeBudgetPerDay,
        requestedTalentCapacity: selected.desired.requestedTalentCapacity,
      },
    ];
  }

  const actions: PlayerAction[] = [];
  if (
    program.cashBudgetPerDay !== cashBudgetPerDay ||
    program.computeBudgetPerDay !== selected.desired.computeBudgetPerDay
  ) {
    actions.push({
      type: 'setResearchProgramBudgets',
      programId: program.id,
      cashBudgetPerDay,
      computeBudgetPerDay: selected.desired.computeBudgetPerDay,
    });
  }
  if (
    program.requestedTalentCapacity !==
    selected.desired.requestedTalentCapacity
  ) {
    actions.push({
      type: 'setResearchTalentAllocation',
      programId: program.id,
      requestedTalentCapacity: selected.desired.requestedTalentCapacity,
    });
  }
  const activeCount = observation.portfolio.programs.filter(
    (candidate) => candidate.active && candidate.completedDay === undefined,
  ).length;
  if (
    !program.active &&
    activeCount < observation.limits.maximumActivePrograms
  ) {
    actions.push({
      type: 'setResearchProgramActive',
      programId: program.id,
      active: true,
    });
  }
  return actions;
}

function talentActions(
  observation: ActorResearchTalentFinanceObservation,
  selected: SelectedProgram | undefined,
): PlayerAction[] {
  if (selected === undefined || !canReceiveActions(observation, selected)) {
    return [];
  }
  if (
    observation.limits.maximumPendingHires !== undefined &&
    observation.talent.pendingHires.length >=
      observation.limits.maximumPendingHires
  ) {
    return [];
  }
  const capacity = domainCapacity(
    observation,
    selected.definition.talent.domain,
  );
  if (capacity.capacityPerHead <= 0) return [];
  const capacityShortfall = Math.max(
    0,
    selected.desired.requestedTalentCapacity - capacity.arrivedAndPending,
  );
  const shortfall = Math.min(
    Math.ceil(capacityShortfall / capacity.capacityPerHead),
    Math.max(
      0,
      observation.limits.maximumHeadcountPerDomain -
        capacity.headcount -
        capacity.pendingHeadcount,
    ),
  );
  if (shortfall > 0) {
    return [
      {
        type: 'hireAggregateTalent',
        domain: selected.definition.talent.domain,
        headcount: shortfall,
      },
    ];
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
  const selected = selectProgram(observation, doctrine);
  const actionableSelected =
    selected === undefined || canCompleteNewProgram(observation, selected)
      ? selected
      : undefined;
  return deepFreeze([
    ...funding.actions,
    ...researchActions(observation, actionableSelected),
    ...talentActions(observation, actionableSelected),
  ]);
}

import type { ActorResearchTalentDayResult } from '../engine/research/ActorResearchTalentDay.js';
import type {
  ResearchBottleneck,
  ResearchEffect,
  ResearchProgramDefinition,
  ResearchPortfolioState,
  ResearchProgramStatus,
  ResearchResourceAllocationReason,
} from '../engine/research/contracts.js';
import type {
  AggregateTalentState,
  PendingAggregateHire,
  TalentDomain,
  TalentHiringRules,
} from '../engine/talent/contracts.js';
import {
  assertValidAggregateTalentState,
  settleTalentDay,
  startAggregateHire,
} from '../engine/talent/TalentHiringSystem.js';

export interface ResearchProgramProgressView {
  readonly completed: number;
  readonly required: number;
}

export interface ResearchProgramCashView {
  readonly configuredPerDay: number;
  /** Exact settled values are absent before the first actor-day settlement. */
  readonly usefulPerDay?: number;
  readonly allocatedToday?: number;
  readonly consumedToday?: number;
  readonly allocationReason?: ResearchResourceAllocationReason;
}

export interface ResearchProgramComputeView {
  readonly configuredPerDay: number;
  readonly usefulPerDay?: number;
  readonly assignedToday?: number;
}

export interface ResearchProgramTalentView {
  readonly requestedCapacity: number;
  readonly assignedCapacity?: number;
  readonly usefulCapacity: number;
}

export interface ResearchProgramView {
  readonly programId: string;
  readonly definitionId: string;
  readonly name: string;
  readonly prerequisiteDefinitionIds: readonly string[];
  readonly status: ResearchProgramStatus;
  readonly progress: ResearchProgramProgressView;
  readonly cash: ResearchProgramCashView;
  readonly compute: ResearchProgramComputeView;
  readonly talent: ResearchProgramTalentView;
  /** Undefined means that no exact daily settlement exists yet. */
  readonly bottlenecks?: readonly ResearchBottleneck[];
  readonly completionEffects: readonly ResearchEffect[];
}

export interface ResearchPrerequisiteView {
  readonly definitionId: string;
  readonly name: string;
  readonly complete: boolean;
}

export type ResearchOpportunityActionView =
  | {
      readonly kind: 'start' | 'resume';
      readonly enabled: true;
      readonly reason?: undefined;
    }
  | {
      readonly kind: 'start' | 'resume';
      readonly enabled: false;
      readonly reason: string;
    }
  | {
      readonly kind: 'pause';
      readonly enabled: true;
      readonly reason?: undefined;
    }
  | {
      readonly kind: 'complete';
      readonly enabled: false;
      readonly reason: string;
    };

export interface ResearchOpportunityView {
  readonly definitionId: string;
  readonly name: string;
  readonly programId?: string;
  readonly status: ResearchProgramStatus | 'not-started';
  readonly prerequisites: readonly ResearchPrerequisiteView[];
  readonly action: ResearchOpportunityActionView;
}

export interface ResearchViewLimits {
  readonly maximumPrograms: number;
  readonly maximumActivePrograms: number;
}

export interface TalentDomainView {
  readonly domain: TalentDomain;
  readonly headcount: number;
  readonly quality: number;
  readonly capacityPerHead: number;
  readonly salaryPerHeadPerDay: number;
  readonly availableCapacity?: number;
  readonly requestedCapacity?: number;
  readonly assignedCapacity?: number;
  readonly idleCapacity?: number;
  readonly overcommittedCapacity?: number;
  readonly hire: TalentHirePreviewView;
}

export type TalentHirePreviewView =
  | {
      readonly requestedHeadcount: number;
      readonly recruitingCost: number;
      readonly recruitingDelayDays: number;
      readonly arrivesDay: number;
      readonly addedSalaryPerDay: number;
      readonly action: {
        readonly enabled: true;
        readonly reason?: undefined;
      };
    }
  | {
      readonly requestedHeadcount: number;
      readonly action: {
        readonly enabled: false;
        readonly reason: string;
      };
    };

export interface AggregateTalentView {
  readonly providerId: 'aggregate-v1';
  readonly salaryPerDay: number;
  readonly domains: readonly TalentDomainView[];
  readonly pendingHires: readonly PendingAggregateHire[];
}

export interface ResearchPortfolioView {
  readonly actorId: string;
  readonly day: number;
  readonly hasSettlement: boolean;
  readonly programs: readonly ResearchProgramView[];
  readonly opportunities: readonly ResearchOpportunityView[];
  readonly talent: AggregateTalentView;
}

export interface BuildResearchPortfolioViewInput {
  /** Required when settlement is absent. */
  readonly actorId?: string;
  /** Day of the resource evidence shown by the view. */
  readonly day: number;
  /** Day that a new canonical hire action will use. */
  readonly hiringDay: number;
  readonly definitions: readonly ResearchProgramDefinition[];
  readonly limits: ResearchViewLimits;
  /** Durable state keeps the screen useful before the first settled day. */
  readonly portfolio?: Readonly<ResearchPortfolioState>;
  readonly talent?: Readonly<AggregateTalentState>;
  /** When present, this exact evidence is authoritative for all daily fields. */
  readonly settlement?: ActorResearchTalentDayResult;
  /** Canonical rules are required because the view previews the real action. */
  readonly hiringRules: TalentHiringRules;
  /** Missing domains preview one new hire. */
  readonly requestedHireHeadcounts?: Readonly<
    Partial<Record<TalentDomain, number>>
  >;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}

function definitionKey(
  definitionId: string,
  definitionVersion: number,
): string {
  return `${definitionId}\u0000${definitionVersion}`;
}

function requirePositiveLimit(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`${label} must be a positive integer.`);
  }
}

function activeProgramLimitReason(maximumActivePrograms: number): string {
  return `All ${maximumActivePrograms} active program slots are in use. Pause one program before starting or resuming another.`;
}

function actionErrorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'This aggregate hire is not available.';
}

function buildTalentHirePreview(
  talent: Readonly<AggregateTalentState>,
  day: number,
  domain: TalentDomain,
  requestedHeadcount: number,
  hiringRules: TalentHiringRules,
): TalentHirePreviewView {
  let result: ReturnType<typeof startAggregateHire>;
  try {
    result = startAggregateHire({
      state: talent,
      day,
      domain,
      headcount: requestedHeadcount,
      rules: hiringRules,
    });
  } catch (error) {
    return {
      requestedHeadcount,
      action: { enabled: false, reason: actionErrorMessage(error) },
    };
  }

  const existingIds = new Set(talent.pendingHires.map(({ id }) => id));
  const addedHires = result.state.pendingHires.filter(
    ({ id }) => !existingIds.has(id),
  );
  if (addedHires.length !== 1) {
    throw new Error('Canonical aggregate hiring did not add exactly one hire.');
  }
  const addedHire = addedHires[0]!;
  const salaryBefore = settleTalentDay({
    state: talent,
    day: addedHire.arrivesDay,
    rules: hiringRules,
  });
  const salaryAfter = settleTalentDay({
    state: result.state,
    day: addedHire.arrivesDay,
    rules: hiringRules,
  });
  const addedSalaryPerDay =
    salaryBefore.salaryCashContribution - salaryAfter.salaryCashContribution;
  if (!Number.isFinite(addedSalaryPerDay) || addedSalaryPerDay < 0) {
    throw new Error('Canonical aggregate hiring produced an invalid salary preview.');
  }

  return {
    requestedHeadcount,
    recruitingCost: addedHire.recruitingCost,
    recruitingDelayDays: addedHire.arrivesDay - day,
    arrivesDay: addedHire.arrivesDay,
    addedSalaryPerDay: addedSalaryPerDay === 0 ? 0 : addedSalaryPerDay,
    action: { enabled: true },
  };
}

function buildResearchOpportunities(
  definitions: readonly ResearchProgramDefinition[],
  portfolio: Readonly<ResearchPortfolioState>,
  limits: ResearchViewLimits,
): readonly ResearchOpportunityView[] {
  requirePositiveLimit(limits.maximumPrograms, 'Maximum research programs');
  requirePositiveLimit(
    limits.maximumActivePrograms,
    'Maximum active research programs',
  );
  if (limits.maximumActivePrograms > limits.maximumPrograms) {
    throw new RangeError(
      'Maximum active research programs cannot exceed the portfolio limit.',
    );
  }

  const definitionsById = new Map(
    definitions.map((definition) => [definition.id, definition] as const),
  );
  const programsByDefinition = new Map(
    portfolio.programs.map(
      (program) => [program.definitionId, program] as const,
    ),
  );
  const completedDefinitionIds = new Set(
    portfolio.programs
      .filter((program) => program.completedDay !== undefined)
      .map((program) => program.definitionId),
  );
  const activeProgramCount = portfolio.programs.filter(
    (program) => program.active && program.completedDay === undefined,
  ).length;
  const atPortfolioLimit = portfolio.programs.length >= limits.maximumPrograms;
  const atActiveLimit = activeProgramCount >= limits.maximumActivePrograms;

  return definitions.map((definition): ResearchOpportunityView => {
    const program = programsByDefinition.get(definition.id);
    const prerequisites = definition.prerequisiteDefinitionIds.map(
      (definitionId): ResearchPrerequisiteView => {
        const prerequisite = definitionsById.get(definitionId);
        if (!prerequisite) {
          throw new Error(
            `Research view cannot find prerequisite definition ${definitionId}.`,
          );
        }
        return {
          definitionId,
          name: prerequisite.name,
          complete: completedDefinitionIds.has(definitionId),
        };
      },
    );
    const missingPrerequisites = prerequisites.filter(
      ({ complete }) => !complete,
    );
    const missingReason =
      missingPrerequisites.length === 0
        ? undefined
        : `Complete prerequisites: ${missingPrerequisites
            .map(({ name }) => name)
            .join(', ')}.`;

    if (program?.completedDay !== undefined || program?.status === 'complete') {
      return {
        definitionId: definition.id,
        name: definition.name,
        programId: program.id,
        status: 'complete',
        prerequisites,
        action: {
          kind: 'complete',
          enabled: false,
          reason: 'This program is complete.',
        },
      };
    }
    if (program?.active) {
      return {
        definitionId: definition.id,
        name: definition.name,
        programId: program.id,
        status: program.status,
        prerequisites,
        action: { kind: 'pause', enabled: true },
      };
    }

    const kind = program ? 'resume' : 'start';
    const reason = atActiveLimit
      ? activeProgramLimitReason(limits.maximumActivePrograms)
      : !program && atPortfolioLimit
        ? `The research portfolio is at its ${limits.maximumPrograms}-program limit.`
        : missingReason;
    const action: ResearchOpportunityActionView =
      reason === undefined
        ? { kind, enabled: true }
        : { kind, enabled: false, reason };
    return {
      definitionId: definition.id,
      name: definition.name,
      ...(program === undefined ? {} : { programId: program.id }),
      status: program?.status ?? 'not-started',
      prerequisites,
      action,
    };
  });
}

/**
 * Prepare the research screen from durable actor state and, when available,
 * one canonical actor-day settlement. The builder derives display action
 * availability from supplied limits. Hire previews run canonical systems on
 * detached state; the builder does not mutate or settle the durable actor.
 */
export function buildResearchPortfolioView(
  input: BuildResearchPortfolioViewInput,
): ResearchPortfolioView {
  const definitions = new Map(
    input.definitions.map(
      (definition) =>
        [definitionKey(definition.id, definition.version), definition] as const,
    ),
  );
  const portfolio = input.portfolio ?? input.settlement?.portfolio;
  const talent = input.talent ?? input.settlement?.talent;
  const actorId = input.settlement?.actorId ?? input.actorId;
  if (!portfolio || !talent || !actorId || actorId.trim().length === 0) {
    throw new Error(
      'Research view requires a settlement or durable actor, portfolio, and talent state.',
    );
  }
  assertValidAggregateTalentState(talent, input.hiringRules);
  const opportunities = buildResearchOpportunities(
    input.definitions,
    portfolio,
    input.limits,
  );
  if (!input.settlement) {
    const programViews = portfolio.programs.map(
      (program): ResearchProgramView => {
        const definition = definitions.get(
          definitionKey(program.definitionId, program.definitionVersion),
        );
        if (!definition) {
          throw new Error(
            `Research view cannot find definition ${program.definitionId}@${program.definitionVersion}.`,
          );
        }
        return {
          programId: program.id,
          definitionId: definition.id,
          name: definition.name,
          prerequisiteDefinitionIds: [...definition.prerequisiteDefinitionIds],
          status: program.status,
          progress: {
            completed: program.progress,
            required: definition.requiredWork,
          },
          cash: { configuredPerDay: program.cashBudgetPerDay },
          compute: { configuredPerDay: program.computeBudgetPerDay },
          talent: {
            requestedCapacity: program.requestedTalentCapacity,
            usefulCapacity: definition.talent.usefulCapacity,
          },
          bottlenecks: undefined,
          completionEffects: definition.effects.map((effect) => ({
            ...effect,
          })),
        };
      },
    );
    const domains = talent.domains.map((domain): TalentDomainView => ({
      domain: domain.domain,
      headcount: domain.headcount,
      quality: domain.quality,
      capacityPerHead: domain.capacityPerHead,
      salaryPerHeadPerDay: domain.salaryPerHeadPerDay,
      availableCapacity: undefined,
      requestedCapacity: undefined,
      assignedCapacity: undefined,
      idleCapacity: undefined,
      overcommittedCapacity: undefined,
      hire: buildTalentHirePreview(
        talent,
        input.hiringDay,
        domain.domain,
        input.requestedHireHeadcounts?.[domain.domain] ?? 1,
        input.hiringRules,
      ),
    }));
    return deepFreeze({
      actorId,
      day: input.day,
      hasSettlement: false,
      programs: programViews,
      opportunities,
      talent: {
        providerId: talent.providerId,
        salaryPerDay: talent.domains.reduce(
          (total, domain) =>
            total + domain.headcount * domain.salaryPerHeadPerDay,
          0,
        ),
        domains,
        pendingHires: talent.pendingHires.map((hire) => ({ ...hire })),
      },
    });
  }

  const settlements = new Map(
    input.settlement.researchDay.settlements.map((settlement) => [
      settlement.programId,
      settlement,
    ]),
  );
  const programViews = portfolio.programs.map(
    (program): ResearchProgramView => {
      const settlement = settlements.get(program.id);
      const definition = definitions.get(
        definitionKey(program.definitionId, program.definitionVersion),
      );
      if (!definition) {
        throw new Error(
          `Research view cannot find definition ${program.definitionId}@${program.definitionVersion}.`,
        );
      }

      return {
        programId: program.id,
        definitionId: definition.id,
        name: definition.name,
        prerequisiteDefinitionIds: [...definition.prerequisiteDefinitionIds],
        status: program.status,
        progress: {
          completed: program.progress,
          required: definition.requiredWork,
        },
        cash: {
          configuredPerDay: program.cashBudgetPerDay,
          usefulPerDay: settlement?.cash.useful,
          allocatedToday: settlement?.cash.available,
          consumedToday: settlement?.cash.consumed,
          ...(settlement?.cash.allocationReason
            ? { allocationReason: settlement.cash.allocationReason }
            : {}),
        },
        compute: {
          configuredPerDay: program.computeBudgetPerDay,
          usefulPerDay: settlement?.compute.useful,
          assignedToday: settlement?.compute.consumed,
        },
        talent: {
          requestedCapacity: program.requestedTalentCapacity,
          assignedCapacity: settlement?.talent.consumed,
          usefulCapacity: definition.talent.usefulCapacity,
        },
        bottlenecks: settlement ? [...settlement.limiting] : undefined,
        completionEffects: definition.effects.map((effect) => ({ ...effect })),
      };
    },
  );

  const allocationByDomain = new Map(
    input.settlement.talentAllocation.domains.map(
      (domain) => [domain.domain, domain] as const,
    ),
  );
  const talentDomains = talent.domains.map((domain): TalentDomainView => {
    const allocation = allocationByDomain.get(domain.domain);
    return {
      domain: domain.domain,
      headcount: domain.headcount,
      quality: domain.quality,
      capacityPerHead: domain.capacityPerHead,
      salaryPerHeadPerDay: domain.salaryPerHeadPerDay,
      availableCapacity: allocation?.availableCapacity,
      requestedCapacity: allocation?.requestedCapacity,
      assignedCapacity: allocation?.assignedCapacity,
      idleCapacity: allocation?.idleCapacity,
      overcommittedCapacity: allocation?.overcommittedCapacity,
      hire: buildTalentHirePreview(
        talent,
        input.hiringDay,
        domain.domain,
        input.requestedHireHeadcounts?.[domain.domain] ?? 1,
        input.hiringRules,
      ),
    };
  });

  return deepFreeze({
    actorId: input.settlement.actorId,
    day: input.day,
    hasSettlement: true,
    programs: programViews,
    opportunities,
    talent: {
      providerId: talent.providerId,
      salaryPerDay: -input.settlement.salaryCashContribution,
      domains: talentDomains,
      pendingHires: talent.pendingHires.map((hire) => ({
        ...hire,
      })),
    },
  });
}

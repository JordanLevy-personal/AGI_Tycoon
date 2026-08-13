import type { ActorResearchTalentDayResult } from '../engine/research/ActorResearchTalentDay.js';
import type {
  ResearchBottleneck,
  ResearchEffect,
  ResearchProgramDefinition,
  ResearchPortfolioState,
  ResearchProgramStatus,
} from '../engine/research/contracts.js';
import type {
  AggregateTalentState,
  PendingAggregateHire,
  TalentDomain,
} from '../engine/talent/contracts.js';

export interface ResearchProgramProgressView {
  readonly completed: number;
  readonly required: number;
}

export interface ResearchProgramCashView {
  readonly configuredPerDay: number;
  /** Exact settled values are absent before the first actor-day settlement. */
  readonly usefulPerDay?: number;
  readonly consumedToday?: number;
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
}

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
  readonly talent: AggregateTalentView;
}

export interface BuildResearchPortfolioViewInput {
  /** Required when settlement is absent. */
  readonly actorId?: string;
  readonly day: number;
  readonly definitions: readonly ResearchProgramDefinition[];
  /** Durable state keeps the screen useful before the first settled day. */
  readonly portfolio?: Readonly<ResearchPortfolioState>;
  readonly talent?: Readonly<AggregateTalentState>;
  /** When present, this exact evidence is authoritative for all daily fields. */
  readonly settlement?: ActorResearchTalentDayResult;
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

/**
 * Prepare the research screen from durable actor state and, when available,
 * one canonical actor-day settlement. The builder copies facts only. It does
 * not allocate or settle resources.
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
    }));
    return deepFreeze({
      actorId,
      day: input.day,
      hasSettlement: false,
      programs: programViews,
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
          consumedToday: settlement?.cash.consumed,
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
    };
  });

  return deepFreeze({
    actorId: input.settlement.actorId,
    day: input.day,
    hasSettlement: true,
    programs: programViews,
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

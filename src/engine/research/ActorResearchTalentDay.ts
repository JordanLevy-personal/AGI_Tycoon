import { AggregateTalentProvider } from '../talent/AggregateTalentProvider.js';
import { allocateTalent } from '../talent/TalentAllocation.js';
import { settleTalentDay } from '../talent/TalentHiringSystem.js';
import type {
  AggregateTalentState,
  TalentAllocationResult,
  TalentHiringRules,
  TalentRequest,
} from '../talent/contracts.js';
import { allocateResearchCompute } from './ResearchComputeAllocator.js';
import { ComputeProtectedResearchCashAllocator } from './ResearchCashAllocator.js';
import { ProgramResearchEffectReader } from './ResearchEffectReader.js';
import { createResearchProgramSystem } from './ResearchProgramSystem.js';
import type {
  ResearchComputeAllocationResult,
  ResearchPortfolioState,
  ResearchProgramDayResult,
  ResearchProgramDefinition,
  ResearchProgramResourceGrant,
  ResearchProgramRules,
} from './contracts.js';

export interface ActorResearchTalentDayInput {
  readonly actorId: string;
  readonly day: number;
  readonly availableCash: number;
  /** Optional actor-specific authority over program cash. Salaries remain an
   * operating expense against `availableCash`; only program settlement uses
   * this ceiling. Startup actors omit it. */
  readonly maximumResearchCash?: number;
  readonly availableResearchGpus: number;
  readonly portfolio: Readonly<ResearchPortfolioState>;
  readonly talent: Readonly<AggregateTalentState>;
  readonly definitions: readonly ResearchProgramDefinition[];
  readonly rules: {
    readonly research: ResearchProgramRules;
    readonly hiring: TalentHiringRules;
  };
}

export interface ActorResearchTalentDayResult {
  readonly actorId: string;
  readonly talent: AggregateTalentState;
  readonly portfolio: ResearchPortfolioState;
  readonly computeAllocation: ResearchComputeAllocationResult;
  readonly talentAllocation: TalentAllocationResult;
  readonly researchDay: ResearchProgramDayResult;
  readonly researchCashContribution: number;
  readonly salaryCashContribution: number;
}

const DAILY_RESEARCH_PROGRAM_SYSTEM = createResearchProgramSystem(
  new ComputeProtectedResearchCashAllocator(),
);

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

function requireInput(input: ActorResearchTalentDayInput): void {
  if (input.actorId.trim().length === 0) {
    throw new Error('Actor research settlement requires a non-empty actor ID.');
  }
  if (!Number.isSafeInteger(input.day) || input.day < 1) {
    throw new RangeError('Actor research settlement day must be a positive safe integer.');
  }
  if (!Number.isFinite(input.availableCash) || input.availableCash < 0) {
    throw new RangeError('Actor research available cash must be finite non-negative.');
  }
  if (
    input.maximumResearchCash !== undefined &&
    (!Number.isFinite(input.maximumResearchCash) ||
      input.maximumResearchCash < 0)
  ) {
    throw new RangeError(
      'Actor maximum research cash must be finite non-negative.',
    );
  }
}

/**
 * Settle one actor's aggregate talent and funded research from explicit
 * resources. The central simulation owns cash booking and establishes the
 * post-training, serving-protected compute pool. This pure adapter owns
 * deterministic compute, talent, and protected-cash allocation.
 */
export function settleActorResearchTalentDay(
  input: ActorResearchTalentDayInput,
): ActorResearchTalentDayResult {
  requireInput(input);
  const talentDay = settleTalentDay({
    state: input.talent,
    day: input.day,
    rules: input.rules.hiring,
  });
  const definitionByKey = new Map(
    input.definitions.map((definition) => [
      `${definition.id}\0${definition.version}`,
      definition,
    ] as const),
  );
  const activePrograms = input.portfolio.programs
    .filter(
      (program) => program.active && program.completedDay === undefined,
    )
    .toSorted((left, right) => compareText(left.id, right.id));

  const computeAllocation = allocateResearchCompute({
    availableGpus: input.availableResearchGpus,
    programs: input.portfolio.programs,
    requests: activePrograms.map((program) => ({
      programId: program.id,
      requestedCompute: program.computeBudgetPerDay,
    })),
  });

  const talentRequests: TalentRequest[] = activePrograms.map((program) => {
    const definition = definitionByKey.get(
      `${program.definitionId}\0${program.definitionVersion}`,
    );
    if (!definition) {
      throw new Error(
        `Unknown research program definition ${program.definitionId}@${program.definitionVersion}.`,
      );
    }
    return {
      programId: program.id,
      domain: definition.talent.domain,
      requestedCapacity: program.requestedTalentCapacity,
    };
  });
  const talentAllocation = allocateTalent(
    new AggregateTalentProvider(talentDay.state).getSupply(),
    talentRequests,
  );
  const computeByProgram = new Map(
    computeAllocation.assignments.map((assignment) => [
      assignment.programId,
      assignment.assignedCompute,
    ] as const),
  );
  const talentByProgram = new Map(
    talentAllocation.assignments.map((assignment) => [
      assignment.programId,
      assignment,
    ] as const),
  );
  const resourceGrants: ResearchProgramResourceGrant[] = activePrograms.map(
    (program) => {
      const talent = talentByProgram.get(program.id);
      return {
        programId: program.id,
        deliveredCompute: computeByProgram.get(program.id) ?? 0,
        assignedTalentCapacity: talent?.assignedCapacity ?? 0,
        talentQuality: talent?.quality ?? 0,
      };
    },
  );
  const availableCashAfterSalary = Math.max(
    0,
    input.availableCash + talentDay.salaryCashContribution,
  );
  const availableResearchCash = Math.min(
    availableCashAfterSalary,
    input.maximumResearchCash ?? availableCashAfterSalary,
  );
  const researchEfficiency = new ProgramResearchEffectReader(
    input.portfolio,
  ).read('automation.research-efficiency', 1).after;
  const researchDay = DAILY_RESEARCH_PROGRAM_SYSTEM.settleDay({
    day: input.day,
    portfolio: input.portfolio,
    definitions: input.definitions,
    availableCash: availableResearchCash,
    resourceGrants,
    rules: {
      ...input.rules.research,
      baseDailyWork:
        input.rules.research.baseDailyWork * researchEfficiency,
    },
  });
  const researchCashContribution = researchDay.cashTrace.contributions.reduce(
    (total, contribution) => total + contribution.amount,
    0,
  );

  return deepFreeze({
    actorId: input.actorId,
    talent: talentDay.state,
    portfolio: researchDay.portfolio,
    computeAllocation,
    talentAllocation,
    researchDay,
    researchCashContribution,
    salaryCashContribution: talentDay.salaryCashContribution,
  });
}

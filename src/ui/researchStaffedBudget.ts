import type {
  ResearchProgram,
  ResearchProgramDefinition,
} from '../engine/research/contracts';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../engine/research/programCatalog';
import { researchResourceRatio } from '../engine/research/ResearchProgramProjection';
import { AggregateTalentProvider } from '../engine/talent/AggregateTalentProvider';
import type {
  AggregateTalentState,
  TalentRequest,
} from '../engine/talent/contracts';
import { allocateTalent } from '../engine/talent/TalentAllocation';
import { money, oneDecimal } from './format';

const CASH_STEP = 1_000;
const COMPUTE_STEP = 1;
const ROUNDING_EPSILON = 1e-9;
const NEW_PROGRAM_ID = '__new-research-program__';

/** The smallest daily budget that keeps a program's current staff fully busy. */
export interface ResearchStaffedBudget {
  /** Staff this program gets, up to the number it can use. */
  readonly staff: number;
  readonly minimumStaff: number;
  readonly canProgress: boolean;
  readonly cashPerDay: number;
  readonly computePerDay: number;
}

export interface ResearchStaffedBudgetInput {
  readonly definition: Readonly<ResearchProgramDefinition>;
  readonly talent: Readonly<AggregateTalentState>;
  readonly programs: readonly Readonly<ResearchProgram>[];
}

export interface ResearchBudgetAdvice {
  readonly kind: 'overspending' | 'underused-staff' | 'needs-staff';
  readonly message: string;
}

export interface ResearchBudgetAdviceInput {
  readonly budget: ResearchStaffedBudget;
  readonly cashPerDay: number;
  readonly computePerDay: number;
}

function _talentRequest(program: Readonly<ResearchProgram>): TalentRequest[] {
  const definition = V07_RESEARCH_PROGRAM_DEFINITIONS.find(
    ({ id, version }) =>
      id === program.definitionId && version === program.definitionVersion,
  );
  return definition
    ? [
        {
          programId: program.id,
          domain: definition.talent.domain,
          requestedCapacity: program.requestedTalentCapacity,
        },
      ]
    : [];
}

/** Staff the program would receive today, sharing its domain with other work. */
function _assignedStaff({
  definition,
  talent,
  programs,
}: ResearchStaffedBudgetInput): number {
  const existing = programs.find(
    (program) => program.definitionId === definition.id,
  );
  const programId = existing?.id ?? NEW_PROGRAM_ID;
  const { domain, usefulCapacity } = definition.talent;
  const competitors = programs.filter(
    (program) =>
      program.id !== programId &&
      program.active &&
      program.completedDay === undefined,
  );
  const { assignments } = allocateTalent(
    new AggregateTalentProvider(talent).getSupply(),
    [
      {
        programId,
        domain,
        requestedCapacity: existing?.requestedTalentCapacity ?? usefulCapacity,
      },
      ...competitors.flatMap(_talentRequest),
    ],
  );
  const assigned =
    assignments.find((assignment) => assignment.programId === programId)
      ?.assignedCapacity ?? 0;
  return Math.min(assigned, usefulCapacity);
}

function _stepUp(value: number, step: number): number {
  return Math.ceil(value / step - ROUNDING_EPSILON) * step;
}

/**
 * Match a program's budget to its staff.
 *
 * A program advances at the pace of its scarcest resource, but it spends its
 * whole cash budget regardless. Money beyond what the staff can use is lost.
 */
export function buildResearchStaffedBudget(
  input: ResearchStaffedBudgetInput,
): ResearchStaffedBudget {
  const { definition } = input;
  const staff = _assignedStaff(input);
  const { minimumCapacity, usefulCapacity } = definition.talent;
  const ratio = researchResourceRatio(staff, minimumCapacity, usefulCapacity);
  const canProgress = ratio > 0;
  return {
    staff,
    minimumStaff: minimumCapacity,
    canProgress,
    cashPerDay: canProgress
      ? Math.max(
          definition.minimumCashPerDay,
          _stepUp(definition.usefulCashPerDay * ratio, CASH_STEP),
        )
      : 0,
    computePerDay: canProgress
      ? Math.max(
          definition.minimumComputePerDay,
          _stepUp(definition.usefulComputePerDay * ratio, COMPUTE_STEP),
        )
      : 0,
  };
}

function _budgetLabel(cash: number, compute: number): string {
  const parts = [
    ...(cash > 0 ? [money(cash)] : []),
    ...(compute > 0
      ? [`${oneDecimal(compute)} ${compute === 1 ? 'GPU' : 'GPUs'}`]
      : []),
  ];
  return parts.join(' and ');
}

function _needsStaffAdvice(
  budget: ResearchStaffedBudget,
): ResearchBudgetAdvice {
  return {
    kind: 'needs-staff',
    message: `Needs at least ${budget.minimumStaff} staff to make progress and has ${oneDecimal(budget.staff)}. Hire first: money spent before then buys nothing.`,
  };
}

function _overspendingAdvice(
  budget: ResearchStaffedBudget,
  extraCash: number,
  extraCompute: number,
): ResearchBudgetAdvice {
  const verb = extraCash > 0 && extraCompute > 0 ? 'buy' : 'buys';
  return {
    kind: 'overspending',
    message: `Your staff can use ${_budgetLabel(budget.cashPerDay, budget.computePerDay)} a day. The extra ${_budgetLabel(extraCash, extraCompute)} ${verb} no progress.`,
  };
}

/** Say, in one line, when a budget and the staff behind it do not match. */
export function researchBudgetAdvice({
  budget,
  cashPerDay,
  computePerDay,
}: ResearchBudgetAdviceInput): ResearchBudgetAdvice | undefined {
  if (!budget.canProgress) return _needsStaffAdvice(budget);
  if (
    cashPerDay < budget.cashPerDay ||
    computePerDay < budget.computePerDay
  ) {
    return {
      kind: 'underused-staff',
      message: `Your staff could go faster with ${_budgetLabel(budget.cashPerDay, budget.computePerDay)} a day.`,
    };
  }
  const extraCash = Math.max(0, cashPerDay - budget.cashPerDay);
  const extraCompute = Math.max(0, computePerDay - budget.computePerDay);
  return extraCash > 0 || extraCompute > 0
    ? _overspendingAdvice(budget, extraCash, extraCompute)
    : undefined;
}

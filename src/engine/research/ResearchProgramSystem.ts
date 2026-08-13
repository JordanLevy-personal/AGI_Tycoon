import { TALENT_DOMAINS, type TalentDomain } from '../talent/contracts.js';
import {
  ConfiguredResearchCashAllocator,
  type ResearchCashAllocation,
  type ResearchCashAllocationResult,
  type ResearchCashAllocationReason,
  type ResearchCashAllocator,
} from './ResearchCashAllocator.js';
import {
  calculateResearchDailyWork,
  researchResourceRatio,
} from './ResearchProgramProjection.js';
import type {
  ResearchBottleneck,
  ResearchEffect,
  ResearchEffectFact,
  ResearchMetricContribution,
  ResearchMetricTrace,
  ResearchPortfolioState,
  ResearchProgram,
  ResearchProgramDayInput,
  ResearchProgramDayResult,
  ResearchProgramDefinition,
  ResearchProgramResourceGrant,
  ResearchProgramRules,
  ResearchProgramSettlement,
  ResearchProgramStatus,
  ResearchProgramSystem,
  ResearchResourceSettlement,
} from './contracts.js';

const BOTTLENECK_ORDER = Object.freeze([
  'funding',
  'compute',
  'talent',
] as const satisfies readonly ResearchBottleneck[]);

const RESEARCH_EFFECT_IDS: ReadonlySet<ResearchEffect['id']> = new Set([
  'training.algorithmic-efficiency',
  'training.token-efficiency',
  'inference.throughput',
  'data.corpus-quality',
  'data.synthetic-curation',
  'models.architecture-quality',
  'evaluation.quality',
  'alignment.control-confidence',
  'automation.research-efficiency',
  'feature.distillation',
]);

const RESEARCH_STATUSES: ReadonlySet<ResearchProgramStatus> = new Set([
  'planned',
  'active',
  'funding-limited',
  'compute-limited',
  'talent-limited',
  'complete',
]);

const TALENT_DOMAIN_SET: ReadonlySet<TalentDomain> = new Set(TALENT_DOMAINS);
const RATIO_EPSILON = 1e-12;

function compareCodePoint(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) {
    return value;
  }
  for (const child of Object.values(value)) {
    deepFreeze(child);
  }
  return Object.freeze(value);
}

function requireNonempty(label: string, value: string): void {
  if (value.trim().length === 0) {
    throw new Error(`${label} must be non-empty.`);
  }
}

function requireFiniteNonnegative(label: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be finite non-negative.`);
  }
}

function requireFinitePositive(label: string, value: number): void {
  requireFiniteNonnegative(label, value);
  if (value === 0) {
    throw new RangeError(
      `${label} must be finite non-negative and greater than zero.`,
    );
  }
}

function requireNonnegativeSafeInteger(label: string, value: number): void {
  requireFiniteNonnegative(label, value);
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be a non-negative safe integer.`);
  }
}

function requirePositiveSafeInteger(label: string, value: number): void {
  requireNonnegativeSafeInteger(label, value);
  if (value === 0) {
    throw new RangeError(`${label} must be a positive safe integer.`);
  }
}

function validateRules(rules: ResearchProgramRules): void {
  requireFinitePositive('base daily work', rules.baseDailyWork);
  requireFiniteNonnegative(
    'minimum talent quality factor',
    rules.minimumTalentQualityFactor,
  );
  requireFinitePositive(
    'maximum talent quality factor',
    rules.maximumTalentQualityFactor,
  );
  if (
    rules.minimumTalentQualityFactor > rules.maximumTalentQualityFactor
  ) {
    throw new RangeError(
      'Minimum talent quality factor cannot exceed the maximum.',
    );
  }
  requirePositiveSafeInteger('maximum programs', rules.maximumPrograms);
  requireNonnegativeSafeInteger(
    'maximum effect facts',
    rules.maximumEffectFacts,
  );
  requirePositiveSafeInteger(
    'maximum program sequence',
    rules.maximumProgramSequence,
  );
  if (rules.maximumProgramSequence < 2) {
    throw new RangeError('Maximum program sequence must permit sequence 1.');
  }
}

function validateEffect(
  effect: ResearchEffect,
  label: string,
): void {
  if (!RESEARCH_EFFECT_IDS.has(effect.id)) {
    throw new Error(`${label} has an unknown effect ID.`);
  }
  if (effect.operation === 'unlock') {
    if (effect.value !== true) {
      throw new Error(`${label} unlock value must be true.`);
    }
    return;
  }
  if (effect.operation !== 'add' && effect.operation !== 'multiply') {
    throw new Error(`${label} has an unknown effect operation.`);
  }
  requireFiniteNonnegative(`${label} value`, effect.value);
}

function definitionKey(
  definitionId: string,
  definitionVersion: number,
): string {
  return `${definitionId}\u0000${definitionVersion}`;
}

function validateDefinition(definition: ResearchProgramDefinition): void {
  requireNonempty('research definition ID', definition.id);
  requirePositiveSafeInteger(
    `${definition.id} definition version`,
    definition.version,
  );
  requireNonempty(`${definition.id} name`, definition.name);
  if (!TALENT_DOMAIN_SET.has(definition.domain)) {
    throw new Error(`${definition.id} has an unknown talent domain.`);
  }
  if (definition.talent.domain !== definition.domain) {
    throw new Error(`${definition.id} talent domain must match its domain.`);
  }
  requireFinitePositive(`${definition.id} required work`, definition.requiredWork);
  requireFiniteNonnegative(
    `${definition.id} minimum cash per day`,
    definition.minimumCashPerDay,
  );
  requireFinitePositive(
    `${definition.id} useful cash per day`,
    definition.usefulCashPerDay,
  );
  requireFiniteNonnegative(
    `${definition.id} minimum compute per day`,
    definition.minimumComputePerDay,
  );
  requireFinitePositive(
    `${definition.id} useful compute per day`,
    definition.usefulComputePerDay,
  );
  requireFiniteNonnegative(
    `${definition.id} minimum talent capacity`,
    definition.talent.minimumCapacity,
  );
  requireFinitePositive(
    `${definition.id} useful talent capacity`,
    definition.talent.usefulCapacity,
  );
  if (definition.minimumCashPerDay > definition.usefulCashPerDay) {
    throw new RangeError(`${definition.id} minimum cash exceeds useful cash.`);
  }
  if (definition.minimumComputePerDay > definition.usefulComputePerDay) {
    throw new RangeError(
      `${definition.id} minimum compute exceeds useful compute.`,
    );
  }
  if (
    definition.talent.minimumCapacity > definition.talent.usefulCapacity
  ) {
    throw new RangeError(
      `${definition.id} minimum talent exceeds useful talent.`,
    );
  }

  const prerequisites = new Set<string>();
  for (const prerequisiteId of definition.prerequisiteDefinitionIds) {
    requireNonempty(`${definition.id} prerequisite ID`, prerequisiteId);
    if (prerequisiteId === definition.id) {
      throw new Error(`${definition.id} cannot require itself.`);
    }
    if (prerequisites.has(prerequisiteId)) {
      throw new Error(`${definition.id} has a duplicate prerequisite.`);
    }
    prerequisites.add(prerequisiteId);
  }

  const effectIds = new Set<ResearchEffect['id']>();
  for (const [index, effect] of definition.effects.entries()) {
    validateEffect(effect, `${definition.id} effect ${index}`);
    if (effectIds.has(effect.id)) {
      throw new Error(`${definition.id} has a duplicate effect ID.`);
    }
    effectIds.add(effect.id);
  }
}

function canonicalDefinitions(
  definitions: readonly ResearchProgramDefinition[],
): ReadonlyMap<string, ResearchProgramDefinition> {
  const byKey = new Map<string, ResearchProgramDefinition>();
  for (const definition of definitions) {
    validateDefinition(definition);
    const key = definitionKey(definition.id, definition.version);
    if (byKey.has(key)) {
      throw new Error(
        `Duplicate research definition ${definition.id} v${definition.version}.`,
      );
    }
    byKey.set(key, definition);
  }
  return byKey;
}

function validateProgram(
  program: Readonly<ResearchProgram>,
  definition: ResearchProgramDefinition,
  day: number,
): void {
  requireNonempty('research program ID', program.id);
  requirePositiveSafeInteger(
    `${program.id} definition version`,
    program.definitionVersion,
  );
  requireNonnegativeSafeInteger(`${program.id} created day`, program.createdDay);
  if (program.createdDay > day) {
    throw new RangeError(`${program.id} cannot be created in the future.`);
  }
  requireFiniteNonnegative(
    `${program.id} cash budget per day`,
    program.cashBudgetPerDay,
  );
  requireFiniteNonnegative(
    `${program.id} compute budget per day`,
    program.computeBudgetPerDay,
  );
  requireFiniteNonnegative(
    `${program.id} requested talent capacity`,
    program.requestedTalentCapacity,
  );
  requireFiniteNonnegative(`${program.id} progress`, program.progress);
  if (program.progress > definition.requiredWork) {
    throw new RangeError(`${program.id} progress exceeds required work.`);
  }
  if (!RESEARCH_STATUSES.has(program.status)) {
    throw new Error(`${program.id} has an unknown status.`);
  }

  if (program.completedDay !== undefined) {
    requireNonnegativeSafeInteger(
      `${program.id} completed day`,
      program.completedDay,
    );
    if (program.completedDay > day) {
      throw new RangeError(`${program.id} cannot complete in the future.`);
    }
    if (
      program.active ||
      program.status !== 'complete' ||
      program.progress !== definition.requiredWork
    ) {
      throw new Error(`${program.id} has inconsistent completion state.`);
    }
  } else if (
    program.status === 'complete' ||
    program.progress === definition.requiredWork
  ) {
    throw new Error(`${program.id} is complete without a completion day.`);
  }
}

function validateExistingEffectFact(
  fact: Readonly<ResearchEffectFact>,
  index: number,
  day: number,
): void {
  requireNonempty(`effect fact ${index} source program ID`, fact.sourceProgramId);
  requireNonnegativeSafeInteger(
    `effect fact ${index} completed day`,
    fact.completedDay,
  );
  if (fact.completedDay > day) {
    throw new RangeError(`Effect fact ${index} cannot complete in the future.`);
  }
  validateEffect(fact.effect, `effect fact ${index}`);
}

function cloneEffect(effect: ResearchEffect): ResearchEffect {
  return { ...effect };
}

function cloneFact(fact: Readonly<ResearchEffectFact>): ResearchEffectFact {
  return {
    sourceProgramId: fact.sourceProgramId,
    completedDay: fact.completedDay,
    effect: cloneEffect(fact.effect),
  };
}

function compareFacts(
  left: Readonly<ResearchEffectFact>,
  right: Readonly<ResearchEffectFact>,
): number {
  return (
    compareCodePoint(left.sourceProgramId, right.sourceProgramId) ||
    left.completedDay - right.completedDay ||
    compareCodePoint(left.effect.id, right.effect.id) ||
    compareCodePoint(left.effect.operation, right.effect.operation)
  );
}

function canonicalExistingFacts(
  facts: readonly ResearchEffectFact[],
  day: number,
): ResearchEffectFact[] {
  const seen = new Set<string>();
  const copies = facts.map((fact, index) => {
    validateExistingEffectFact(fact, index, day);
    const key = `${fact.sourceProgramId}\u0000${fact.effect.id}`;
    if (seen.has(key)) {
      throw new Error(`Duplicate research effect fact for ${fact.sourceProgramId}.`);
    }
    seen.add(key);
    return cloneFact(fact);
  });
  return copies.sort(compareFacts);
}

function canonicalGrants(
  grants: readonly ResearchProgramResourceGrant[],
  programIds: ReadonlySet<string>,
  maximumPrograms: number,
): ReadonlyMap<string, ResearchProgramResourceGrant> {
  if (grants.length > maximumPrograms) {
    throw new RangeError('Research resource-grant program limit exceeded.');
  }
  const byProgramId = new Map<string, ResearchProgramResourceGrant>();
  for (const grant of grants) {
    requireNonempty('research resource-grant program ID', grant.programId);
    if (!programIds.has(grant.programId)) {
      throw new Error(`Resource grant references unknown program ${grant.programId}.`);
    }
    if (byProgramId.has(grant.programId)) {
      throw new Error(`Duplicate resource grant for ${grant.programId}.`);
    }
    requireFiniteNonnegative(
      `${grant.programId} delivered compute`,
      grant.deliveredCompute,
    );
    requireFiniteNonnegative(
      `${grant.programId} assigned talent capacity`,
      grant.assignedTalentCapacity,
    );
    requireFiniteNonnegative(
      `${grant.programId} talent quality`,
      grant.talentQuality,
    );
    byProgramId.set(grant.programId, grant);
  }
  return byProgramId;
}

function canonicalProgramsAndDefinitions(
  input: ResearchProgramDayInput,
  definitions: ReadonlyMap<string, ResearchProgramDefinition>,
): readonly {
  readonly program: Readonly<ResearchProgram>;
  readonly definition: ResearchProgramDefinition;
}[] {
  if (input.portfolio.programs.length > input.rules.maximumPrograms) {
    throw new RangeError('Research program limit exceeded.');
  }
  const seenIds = new Set<string>();
  return [...input.portfolio.programs]
    .sort((left, right) => compareCodePoint(left.id, right.id))
    .map((program) => {
      if (seenIds.has(program.id)) {
        throw new Error(`Duplicate research program ${program.id}.`);
      }
      seenIds.add(program.id);
      const definition = definitions.get(
        definitionKey(program.definitionId, program.definitionVersion),
      );
      if (!definition) {
        throw new Error(
          `${program.id} references unknown research definition ${program.definitionId} v${program.definitionVersion}.`,
        );
      }
      validateProgram(program, definition, input.day);
      return { program, definition };
    });
}

function validatedCashAvailability(
  requests: readonly {
    readonly programId: string;
    readonly requestedCash: number;
  }[],
  availableCash: number,
  result: ResearchCashAllocationResult,
): ReadonlyMap<string, ResearchCashAllocation> {
  requireFiniteNonnegative(
    'research cash allocation requested total',
    result.requestedCash,
  );
  requireFiniteNonnegative(
    'research cash allocation available total',
    result.availableCash,
  );
  requireFiniteNonnegative(
    'research cash allocation allocated total',
    result.allocatedCash,
  );
  const requestedCash = requests.reduce(
    (sum, request) => sum + request.requestedCash,
    0,
  );
  requireFiniteNonnegative(
    'research cash allocation canonical requested total',
    requestedCash,
  );
  if (result.requestedCash !== requestedCash) {
    throw new Error(
      'Research cash allocation requested total does not match its requests.',
    );
  }
  if (result.availableCash !== availableCash) {
    throw new Error(
      'Research cash allocation available total does not match its authority.',
    );
  }
  if (!Array.isArray(result.allocations)) {
    throw new Error('Research cash allocation rows must be an array.');
  }

  const requestByProgram = new Map(
    requests.map((request) => [request.programId, request] as const),
  );
  const allocationByProgram = new Map<string, ResearchCashAllocation>();
  for (const allocation of result.allocations) {
    if (allocationByProgram.has(allocation.programId)) {
      throw new Error(
        `Research cash allocation has duplicate program ${allocation.programId}.`,
      );
    }
    const request = requestByProgram.get(allocation.programId);
    if (!request) {
      throw new Error(
        `Research cash allocation references unknown program ${allocation.programId}.`,
      );
    }
    requireFiniteNonnegative(
      `${allocation.programId} research cash allocation request`,
      allocation.requestedCash,
    );
    requireFiniteNonnegative(
      `${allocation.programId} research cash allocation amount`,
      allocation.allocatedCash,
    );
    if (allocation.requestedCash !== request.requestedCash) {
      throw new Error(
        `${allocation.programId} research cash allocation request does not match its program.`,
      );
    }
    if (allocation.allocatedCash > request.requestedCash) {
      throw new RangeError(
        `${allocation.programId} research cash allocation exceeds its request.`,
      );
    }
    allocationByProgram.set(allocation.programId, allocation);
  }
  if (allocationByProgram.size !== requestByProgram.size) {
    throw new Error(
      'Research cash allocation must contain exactly one row for every request.',
    );
  }

  const allocatedCash = requests.reduce(
    (sum, request) =>
      sum + allocationByProgram.get(request.programId)!.allocatedCash,
    0,
  );
  requireFiniteNonnegative(
    'research cash allocation canonical allocated total',
    allocatedCash,
  );
  if (result.allocatedCash !== allocatedCash) {
    throw new Error(
      'Research cash allocation allocated total does not match its rows.',
    );
  }
  if (allocatedCash > availableCash) {
    throw new RangeError(
      'Research cash allocation exceeds available cash authority.',
    );
  }
  return allocationByProgram;
}

function resourceSettlement(
  requested: number,
  available: number,
  minimum: number,
  useful: number,
  allocationReason?: ResearchCashAllocationReason,
): ResearchResourceSettlement {
  const consumed = Math.min(requested, available);
  const ratio = researchResourceRatio(consumed, minimum, useful);
  return {
    requested,
    available,
    consumed,
    ...(allocationReason ? { allocationReason } : {}),
    minimum,
    useful,
    ratio,
    idle: Math.max(0, available - consumed),
    overcommitted: Math.max(0, requested - available),
  };
}

function inactiveResource(
  minimum: number,
  useful: number,
): ResearchResourceSettlement {
  return {
    requested: 0,
    available: 0,
    consumed: 0,
    minimum,
    useful,
    ratio: 0,
    idle: 0,
    overcommitted: 0,
  };
}

function metricTrace(
  before: number,
  contributions: readonly ResearchMetricContribution[],
): ResearchMetricTrace {
  return {
    before,
    contributions: contributions.map((contribution) => ({ ...contribution })),
    after: contributions.reduce(
      (value, contribution) => value + contribution.amount,
      before,
    ),
  };
}

function contributionToExactTarget(before: number, target: number): number {
  let contribution = target - before;
  let after = before + contribution;
  if (after !== target) {
    contribution += target - after;
    after = before + contribution;
  }
  if (after !== target) {
    throw new RangeError('Research progress cannot reconcile to its target.');
  }
  return contribution;
}

function limitingResources(
  cash: ResearchResourceSettlement,
  compute: ResearchResourceSettlement,
  talent: ResearchResourceSettlement,
): readonly ResearchBottleneck[] {
  const ratios: Readonly<Record<ResearchBottleneck, number>> = {
    // Protected cash is an effect of the compute limit, not a second funding
    // cause. Use compute's ratio so the tied-limit evidence stays causal.
    funding:
      cash.allocationReason === 'compute-below-minimum'
        ? compute.ratio
        : cash.ratio,
    compute: compute.ratio,
    talent: talent.ratio,
  };
  const throughputRatio = Math.min(...Object.values(ratios));
  if (throughputRatio >= 1 - RATIO_EPSILON) {
    return [];
  }
  return BOTTLENECK_ORDER.filter(
    (resource) =>
      !(
        resource === 'funding' &&
        cash.allocationReason === 'compute-below-minimum'
      ),
  ).filter(
    (resource) => Math.abs(ratios[resource] - throughputRatio) <= RATIO_EPSILON,
  );
}

function limitedStatus(
  limiting: readonly ResearchBottleneck[],
): ResearchProgramStatus {
  switch (limiting[0]) {
    case 'funding':
      return 'funding-limited';
    case 'compute':
      return 'compute-limited';
    case 'talent':
      return 'talent-limited';
    default:
      return 'active';
  }
}

function cloneProgram(
  source: Readonly<ResearchProgram>,
  overrides: Partial<ResearchProgram> = {},
): ResearchProgram {
  return { ...source, ...overrides };
}

function inactiveSettlement(
  program: Readonly<ResearchProgram>,
  definition: ResearchProgramDefinition,
  status: 'planned' | 'complete',
): ResearchProgramSettlement {
  return {
    programId: program.id,
    definitionId: definition.id,
    status,
    cash: inactiveResource(
      definition.minimumCashPerDay,
      definition.usefulCashPerDay,
    ),
    compute: inactiveResource(
      definition.minimumComputePerDay,
      definition.usefulComputePerDay,
    ),
    talent: inactiveResource(
      definition.talent.minimumCapacity,
      definition.talent.usefulCapacity,
    ),
    throughputRatio: 0,
    talentQualityFactor: 0,
    dailyWork: 0,
    limiting: [],
    progressTrace: metricTrace(program.progress, []),
    completedThisDay: false,
  };
}

function settleDay(
  input: ResearchProgramDayInput,
  cashAllocator: ResearchCashAllocator,
): ResearchProgramDayResult {
  validateRules(input.rules);
  requireNonnegativeSafeInteger('research settlement day', input.day);
  requireFiniteNonnegative('available cash', input.availableCash);
  if (input.portfolio.effectFacts.length > input.rules.maximumEffectFacts) {
    throw new RangeError('Research effect-fact limit exceeded.');
  }
  requirePositiveSafeInteger(
    'next research program sequence',
    input.portfolio.nextProgramSequence,
  );
  if (
    input.portfolio.nextProgramSequence > input.rules.maximumProgramSequence
  ) {
    throw new RangeError('Research program sequence exceeds its bound.');
  }

  const definitions = canonicalDefinitions(input.definitions);
  const rows = canonicalProgramsAndDefinitions(input, definitions);
  const programIds = new Set(rows.map(({ program }) => program.id));
  const grants = canonicalGrants(
    input.resourceGrants,
    programIds,
    input.rules.maximumPrograms,
  );
  const cashRequests = rows
    .filter(
      ({ program }) =>
        program.active && program.completedDay === undefined,
    )
    .map(({ program, definition }) => ({
      programId: program.id,
      requestedCash: program.cashBudgetPerDay,
      deliveredCompute: Math.min(
        program.computeBudgetPerDay,
        grants.get(program.id)?.deliveredCompute ?? 0,
      ),
      minimumCompute: definition.minimumComputePerDay,
    }));
  const cashAllocation = cashAllocator.allocate({
    availableCash: input.availableCash,
    requests: cashRequests,
  });
  const cashAvailable = validatedCashAvailability(
    cashRequests,
    input.availableCash,
    cashAllocation,
  );
  const allEffectFacts = canonicalExistingFacts(
    input.portfolio.effectFacts,
    input.day,
  );
  const effectFactKeys = new Set(
    allEffectFacts.map(
      (fact) => `${fact.sourceProgramId}\u0000${fact.effect.id}`,
    ),
  );
  const nextPrograms: ResearchProgram[] = [];
  const settlements: ResearchProgramSettlement[] = [];
  const cashContributions: ResearchMetricContribution[] = [];
  const emittedEffectFacts: ResearchEffectFact[] = [];

  for (const { program, definition } of rows) {
    if (program.completedDay !== undefined) {
      nextPrograms.push(cloneProgram(program));
      settlements.push(inactiveSettlement(program, definition, 'complete'));
      continue;
    }
    if (!program.active) {
      nextPrograms.push(cloneProgram(program, { status: 'planned' }));
      settlements.push(inactiveSettlement(program, definition, 'planned'));
      continue;
    }

    const grant = grants.get(program.id);
    const allocatedCash = cashAvailable.get(program.id);
    const cash = resourceSettlement(
      program.cashBudgetPerDay,
      allocatedCash?.allocatedCash ?? 0,
      definition.minimumCashPerDay,
      definition.usefulCashPerDay,
      allocatedCash?.allocationReason,
    );
    const compute = resourceSettlement(
      program.computeBudgetPerDay,
      grant?.deliveredCompute ?? 0,
      definition.minimumComputePerDay,
      definition.usefulComputePerDay,
    );
    const talent = resourceSettlement(
      program.requestedTalentCapacity,
      grant?.assignedTalentCapacity ?? 0,
      definition.talent.minimumCapacity,
      definition.talent.usefulCapacity,
    );
    const work = calculateResearchDailyWork({
      resourceRatios: {
        cash: cash.ratio,
        compute: compute.ratio,
        talent: talent.ratio,
      },
      talentQuality: grant?.talentQuality ?? 0,
      baseDailyWork: input.rules.baseDailyWork,
      minimumTalentQualityFactor: input.rules.minimumTalentQualityFactor,
      maximumTalentQualityFactor: input.rules.maximumTalentQualityFactor,
    });
    const {
      throughputRatio,
      talentQualityFactor,
      dailyWork: unclampedDailyWork,
    } = work;
    const remainingWork = definition.requiredWork - program.progress;
    const preliminaryContribution = Math.min(
      remainingWork,
      unclampedDailyWork,
    );
    const completedThisDay = preliminaryContribution === remainingWork;
    const progressContribution = completedThisDay
      ? contributionToExactTarget(program.progress, definition.requiredWork)
      : preliminaryContribution;
    const progressTrace = metricTrace(program.progress, [
      {
        source: `research:${program.id}`,
        label: `${definition.name} daily work`,
        amount: progressContribution,
      },
    ]);
    const limiting = limitingResources(cash, compute, talent);
    const status = completedThisDay ? 'complete' : limitedStatus(limiting);

    if (cash.consumed > 0) {
      cashContributions.push({
        source: `research:${program.id}`,
        label: `${definition.name} research budget`,
        amount: -cash.consumed,
      });
    }

    if (completedThisDay) {
      const newFacts = definition.effects.map((effect) => ({
        sourceProgramId: program.id,
        completedDay: input.day,
        effect: cloneEffect(effect),
      }));
      if (
        newFacts.some((fact) =>
          effectFactKeys.has(
            `${fact.sourceProgramId}\u0000${fact.effect.id}`,
          ),
        )
      ) {
        throw new Error(`${program.id} already has a completion effect fact.`);
      }
      if (
        allEffectFacts.length +
          emittedEffectFacts.length +
          newFacts.length >
        input.rules.maximumEffectFacts
      ) {
        throw new RangeError('Research effect-fact limit exceeded.');
      }
      emittedEffectFacts.push(...newFacts);
      for (const fact of newFacts) {
        effectFactKeys.add(`${fact.sourceProgramId}\u0000${fact.effect.id}`);
      }
    }

    nextPrograms.push(
      cloneProgram(program, {
        progress: progressTrace.after,
        active: completedThisDay ? false : program.active,
        status,
        ...(completedThisDay ? { completedDay: input.day } : {}),
      }),
    );
    settlements.push({
      programId: program.id,
      definitionId: definition.id,
      status,
      cash,
      compute,
      talent,
      throughputRatio,
      talentQualityFactor,
      dailyWork: progressTrace.contributions[0]!.amount,
      limiting: completedThisDay ? [] : limiting,
      progressTrace,
      completedThisDay,
    });
  }

  const portfolio: ResearchPortfolioState = {
    programs: nextPrograms,
    effectFacts: [...allEffectFacts, ...emittedEffectFacts].sort(compareFacts),
    nextProgramSequence: input.portfolio.nextProgramSequence,
  };

  return deepFreeze({
    portfolio,
    settlements,
    cashTrace: metricTrace(input.availableCash, cashContributions),
    emittedEffectFacts,
  });
}

export function createResearchProgramSystem(
  cashAllocator: ResearchCashAllocator = new ConfiguredResearchCashAllocator(),
): ResearchProgramSystem {
  return Object.freeze({
    settleDay: (input: ResearchProgramDayInput) =>
      settleDay(input, cashAllocator),
  });
}

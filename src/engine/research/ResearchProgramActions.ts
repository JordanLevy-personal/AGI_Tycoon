import { TALENT_DOMAINS, type TalentDomain } from '../talent/contracts.js';
import type {
  ResearchEffect,
  ResearchEffectFact,
  ResearchPortfolioState,
  ResearchProgram,
  ResearchProgramActionContext,
  ResearchProgramDefinition,
  ResearchProgramRules,
  ResearchProgramStatus,
  SetResearchProgramActiveInput,
  SetResearchProgramCashBudgetInput,
  SetResearchProgramComputeBudgetInput,
  SetResearchProgramRequestedTalentInput,
  StartResearchProgramInput,
} from './contracts.js';

const MAXIMUM_ACTOR_ID_LENGTH = 48;
const MAXIMUM_PROGRAM_ID_LENGTH = 96;
const MAXIMUM_DEFINITION_ID_LENGTH = 128;
const MAXIMUM_NAME_LENGTH = 256;
const ACTOR_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

const TALENT_DOMAIN_SET: ReadonlySet<TalentDomain> = new Set(TALENT_DOMAINS);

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

interface ValidatedActionContext {
  readonly programs: ResearchProgram[];
  readonly effectFacts: ResearchEffectFact[];
  readonly nextProgramSequence: number;
  readonly definitionsByKey: ReadonlyMap<string, ResearchProgramDefinition>;
  readonly definitionIds: ReadonlySet<string>;
  readonly completedDefinitionIds: ReadonlySet<string>;
}

function compareCodePoint(left: string, right: string): number {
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

function requireBoundedText(
  label: string,
  value: string,
  maximumLength: number,
): void {
  if (
    typeof value !== 'string' ||
    value.trim().length === 0 ||
    value.length > maximumLength ||
    value.includes('\u0000')
  ) {
    throw new Error(`${label} must be non-empty and bounded.`);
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
    throw new RangeError(`${label} must be finite and greater than zero.`);
  }
}

function requireNonnegativeSafeInteger(label: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative safe integer.`);
  }
}

function requirePositiveSafeInteger(label: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`${label} must be a positive safe integer.`);
  }
}

function validateRules(rules: ResearchProgramRules): void {
  requireFinitePositive('Base daily work', rules.baseDailyWork);
  requireFiniteNonnegative(
    'Minimum talent quality factor',
    rules.minimumTalentQualityFactor,
  );
  requireFinitePositive(
    'Maximum talent quality factor',
    rules.maximumTalentQualityFactor,
  );
  if (rules.minimumTalentQualityFactor > rules.maximumTalentQualityFactor) {
    throw new RangeError(
      'Minimum talent quality factor cannot exceed the maximum.',
    );
  }
  requirePositiveSafeInteger('Maximum programs', rules.maximumPrograms);
  requireNonnegativeSafeInteger(
    'Maximum effect facts',
    rules.maximumEffectFacts,
  );
  requirePositiveSafeInteger(
    'Maximum program sequence',
    rules.maximumProgramSequence,
  );
  if (rules.maximumProgramSequence < 2) {
    throw new RangeError('Maximum program sequence must permit sequence 1.');
  }
}

function validateEffect(effect: ResearchEffect, label: string): void {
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

function definitionKey(id: string, version: number): string {
  return `${id}\u0000${version}`;
}

function validateDefinition(definition: ResearchProgramDefinition): void {
  requireBoundedText(
    'Research definition ID',
    definition.id,
    MAXIMUM_DEFINITION_ID_LENGTH,
  );
  requirePositiveSafeInteger(
    `${definition.id} definition version`,
    definition.version,
  );
  requireBoundedText(
    `${definition.id} name`,
    definition.name,
    MAXIMUM_NAME_LENGTH,
  );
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
    throw new RangeError(`${definition.id} minimum compute exceeds useful compute.`);
  }
  if (definition.talent.minimumCapacity > definition.talent.usefulCapacity) {
    throw new RangeError(`${definition.id} minimum talent exceeds useful talent.`);
  }

  const prerequisiteIds = new Set<string>();
  for (const prerequisiteId of definition.prerequisiteDefinitionIds) {
    requireBoundedText(
      `${definition.id} prerequisite ID`,
      prerequisiteId,
      MAXIMUM_DEFINITION_ID_LENGTH,
    );
    if (prerequisiteId === definition.id) {
      throw new Error(`${definition.id} cannot require itself.`);
    }
    if (prerequisiteIds.has(prerequisiteId)) {
      throw new Error(`${definition.id} has a duplicate prerequisite.`);
    }
    prerequisiteIds.add(prerequisiteId);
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

function validateDefinitionGraph(
  definitions: readonly ResearchProgramDefinition[],
  definitionIds: ReadonlySet<string>,
): void {
  const prerequisitesById = new Map<string, Set<string>>();
  for (const definition of definitions) {
    const prerequisites = prerequisitesById.get(definition.id) ?? new Set();
    for (const prerequisiteId of definition.prerequisiteDefinitionIds) {
      if (!definitionIds.has(prerequisiteId)) {
        throw new Error(
          `${definition.id} references unknown prerequisite ${prerequisiteId}.`,
        );
      }
      prerequisites.add(prerequisiteId);
    }
    prerequisitesById.set(definition.id, prerequisites);
  }

  const complete = new Set<string>();
  const visiting = new Set<string>();
  const visit = (id: string): void => {
    if (complete.has(id)) return;
    if (visiting.has(id)) {
      throw new Error(`Research prerequisite cycle includes ${id}.`);
    }
    visiting.add(id);
    for (const prerequisiteId of prerequisitesById.get(id) ?? []) {
      visit(prerequisiteId);
    }
    visiting.delete(id);
    complete.add(id);
  };
  for (const id of definitionIds) visit(id);
}

function canonicalDefinitions(
  definitions: readonly ResearchProgramDefinition[],
): {
  readonly byKey: ReadonlyMap<string, ResearchProgramDefinition>;
  readonly ids: ReadonlySet<string>;
} {
  const byKey = new Map<string, ResearchProgramDefinition>();
  const ids = new Set<string>();
  for (const definition of definitions) {
    validateDefinition(definition);
    const key = definitionKey(definition.id, definition.version);
    if (byKey.has(key)) {
      throw new Error(
        `Duplicate research definition ${definition.id} v${definition.version}.`,
      );
    }
    byKey.set(key, definition);
    ids.add(definition.id);
  }
  validateDefinitionGraph(definitions, ids);
  return { byKey, ids };
}

function exactDefinition(
  definitionId: string,
  definitionVersion: number,
  definitionsByKey: ReadonlyMap<string, ResearchProgramDefinition>,
  definitionIds: ReadonlySet<string>,
): ResearchProgramDefinition {
  const exact = definitionsByKey.get(
    definitionKey(definitionId, definitionVersion),
  );
  if (exact) return exact;
  if (definitionIds.has(definitionId)) {
    throw new Error(
      `Research definition ${definitionId} has a version mismatch for v${definitionVersion}.`,
    );
  }
  throw new Error(`Unknown research definition ${definitionId}.`);
}

function validateProgram(
  program: Readonly<ResearchProgram>,
  definition: ResearchProgramDefinition,
  day: number,
): void {
  requireBoundedText(
    'Research program ID',
    program.id,
    MAXIMUM_PROGRAM_ID_LENGTH,
  );
  requireBoundedText(
    `${program.id} definition ID`,
    program.definitionId,
    MAXIMUM_DEFINITION_ID_LENGTH,
  );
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
  if (typeof program.active !== 'boolean') {
    throw new Error(`${program.id} active state must be boolean.`);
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

function cloneProgram(program: Readonly<ResearchProgram>): ResearchProgram {
  return { ...program };
}

function cloneEffect(effect: ResearchEffect): ResearchEffect {
  return { ...effect };
}

function compareEffectFacts(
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

function canonicalEffectFacts(
  facts: readonly ResearchEffectFact[],
  day: number,
  maximumEffectFacts: number,
): ResearchEffectFact[] {
  if (facts.length > maximumEffectFacts) {
    throw new RangeError('Research effect-fact limit exceeded.');
  }
  const seen = new Set<string>();
  return facts
    .map((fact, index) => {
      requireBoundedText(
        `Effect fact ${index} source program ID`,
        fact.sourceProgramId,
        MAXIMUM_PROGRAM_ID_LENGTH,
      );
      requireNonnegativeSafeInteger(
        `Effect fact ${index} completed day`,
        fact.completedDay,
      );
      if (fact.completedDay > day) {
        throw new RangeError(`Effect fact ${index} cannot complete in the future.`);
      }
      validateEffect(fact.effect, `Effect fact ${index}`);
      const key = `${fact.sourceProgramId}\u0000${fact.effect.id}`;
      if (seen.has(key)) {
        throw new Error(
          `Duplicate research effect fact for ${fact.sourceProgramId}.`,
        );
      }
      seen.add(key);
      return {
        sourceProgramId: fact.sourceProgramId,
        completedDay: fact.completedDay,
        effect: cloneEffect(fact.effect),
      };
    })
    .sort(compareEffectFacts);
}

function canonicalPrograms(
  programs: readonly ResearchProgram[],
  day: number,
  maximumPrograms: number,
  definitionsByKey: ReadonlyMap<string, ResearchProgramDefinition>,
  definitionIds: ReadonlySet<string>,
): ResearchProgram[] {
  if (programs.length > maximumPrograms) {
    throw new RangeError('Research program limit exceeded.');
  }
  const seenIds = new Set<string>();
  return programs
    .map((program) => {
      if (seenIds.has(program.id)) {
        throw new Error(`Duplicate research program ${program.id}.`);
      }
      seenIds.add(program.id);
      const definition = exactDefinition(
        program.definitionId,
        program.definitionVersion,
        definitionsByKey,
        definitionIds,
      );
      validateProgram(program, definition, day);
      return cloneProgram(program);
    })
    .sort((left, right) => compareCodePoint(left.id, right.id));
}

function completedEvidence(
  explicitDefinitionIds: readonly string[],
  programs: readonly ResearchProgram[],
  definitionIds: ReadonlySet<string>,
): ReadonlySet<string> {
  const completed = new Set<string>();
  for (const definitionId of explicitDefinitionIds) {
    requireBoundedText(
      'Completed research definition ID',
      definitionId,
      MAXIMUM_DEFINITION_ID_LENGTH,
    );
    if (!definitionIds.has(definitionId)) {
      throw new Error(
        `Completed evidence references unknown research definition ${definitionId}.`,
      );
    }
    if (completed.has(definitionId)) {
      throw new Error(`Duplicate completed research evidence ${definitionId}.`);
    }
    completed.add(definitionId);
  }
  for (const program of programs) {
    if (program.completedDay !== undefined) {
      completed.add(program.definitionId);
    }
  }
  return completed;
}

function validateContext(
  input: ResearchProgramActionContext,
): ValidatedActionContext {
  validateRules(input.rules);
  requireNonnegativeSafeInteger('Research action day', input.day);
  requirePositiveSafeInteger(
    'Next research program sequence',
    input.portfolio.nextProgramSequence,
  );
  if (input.portfolio.nextProgramSequence > input.rules.maximumProgramSequence) {
    throw new RangeError('Research program sequence exceeds its bound.');
  }

  const definitions = canonicalDefinitions(input.definitions);
  const programs = canonicalPrograms(
    input.portfolio.programs,
    input.day,
    input.rules.maximumPrograms,
    definitions.byKey,
    definitions.ids,
  );
  const effectFacts = canonicalEffectFacts(
    input.portfolio.effectFacts,
    input.day,
    input.rules.maximumEffectFacts,
  );
  return {
    programs,
    effectFacts,
    nextProgramSequence: input.portfolio.nextProgramSequence,
    definitionsByKey: definitions.byKey,
    definitionIds: definitions.ids,
    completedDefinitionIds: completedEvidence(
      input.completedDefinitionIds,
      programs,
      definitions.ids,
    ),
  };
}

function effectsMatch(
  left: Readonly<ResearchEffect>,
  right: Readonly<ResearchEffect>,
): boolean {
  return (
    left.id === right.id &&
    left.operation === right.operation &&
    left.value === right.value
  );
}

/** Validate a durable portfolio, including exact completion-effect evidence. */
export function assertValidResearchPortfolio(
  input: ResearchProgramActionContext,
): void {
  const context = validateContext(input);
  const factsByProgram = new Map<string, ResearchEffectFact[]>();
  for (const fact of context.effectFacts) {
    const program = context.programs.find(
      (candidate) => candidate.id === fact.sourceProgramId,
    );
    if (!program || program.completedDay === undefined) {
      throw new Error(
        `Research effect fact ${fact.sourceProgramId} has no complete program.`,
      );
    }
    if (program.completedDay !== fact.completedDay) {
      throw new Error(
        `${fact.sourceProgramId} effect completion day does not match its program.`,
      );
    }
    const definition = context.definitionsByKey.get(
      definitionKey(program.definitionId, program.definitionVersion),
    )!;
    if (!definition.effects.some((effect) => effectsMatch(effect, fact.effect))) {
      throw new Error(
        `${fact.sourceProgramId} effect does not match its versioned definition.`,
      );
    }
    const rows = factsByProgram.get(program.id) ?? [];
    rows.push(fact);
    factsByProgram.set(program.id, rows);
  }

  for (const program of context.programs) {
    const facts = factsByProgram.get(program.id) ?? [];
    if (program.completedDay === undefined) {
      if (facts.length > 0) {
        throw new Error(`${program.id} is incomplete but has effect facts.`);
      }
      continue;
    }
    const definition = context.definitionsByKey.get(
      definitionKey(program.definitionId, program.definitionVersion),
    )!;
    if (
      facts.length !== definition.effects.length ||
      definition.effects.some(
        (effect) => !facts.some((fact) => effectsMatch(effect, fact.effect)),
      )
    ) {
      throw new Error(
        `${program.id} effect facts must exactly match its versioned definition.`,
      );
    }
  }
}

function missingPrerequisites(
  definition: ResearchProgramDefinition,
  completedDefinitionIds: ReadonlySet<string>,
): readonly string[] {
  return definition.prerequisiteDefinitionIds
    .filter((id) => !completedDefinitionIds.has(id))
    .toSorted(compareCodePoint);
}

function requirePrerequisites(
  definition: ResearchProgramDefinition,
  completedDefinitionIds: ReadonlySet<string>,
): void {
  const missing = missingPrerequisites(definition, completedDefinitionIds);
  if (missing.length > 0) {
    throw new Error(
      `${definition.id} has unmet prerequisites: ${missing.join(', ')}.`,
    );
  }
}

function detachedPortfolio(
  programs: readonly ResearchProgram[],
  effectFacts: readonly ResearchEffectFact[],
  nextProgramSequence: number,
): ResearchPortfolioState {
  return deepFreeze({
    programs: programs
      .map(cloneProgram)
      .toSorted((left, right) => compareCodePoint(left.id, right.id)),
    effectFacts: effectFacts
      .map((fact) => ({
        sourceProgramId: fact.sourceProgramId,
        completedDay: fact.completedDay,
        effect: cloneEffect(fact.effect),
      }))
      .toSorted(compareEffectFacts),
    nextProgramSequence,
  });
}

function canonicalProgramId(actorId: string, sequence: number): string {
  if (
    typeof actorId !== 'string' ||
    actorId.length > MAXIMUM_ACTOR_ID_LENGTH ||
    !ACTOR_ID_PATTERN.test(actorId)
  ) {
    throw new Error('Research actor ID must be canonical and bounded.');
  }
  const id = `${actorId}-research-${String(sequence).padStart(6, '0')}`;
  if (id.length > MAXIMUM_PROGRAM_ID_LENGTH) {
    throw new Error('Research program ID must be canonical and bounded.');
  }
  return id;
}

export function startResearchProgram(
  input: StartResearchProgramInput,
): ResearchPortfolioState {
  const context = validateContext(input);
  const id = canonicalProgramId(input.actorId, context.nextProgramSequence);
  requireBoundedText(
    'Research definition ID',
    input.definitionId,
    MAXIMUM_DEFINITION_ID_LENGTH,
  );
  requirePositiveSafeInteger(
    'Research definition version',
    input.definitionVersion,
  );
  const definition = exactDefinition(
    input.definitionId,
    input.definitionVersion,
    context.definitionsByKey,
    context.definitionIds,
  );

  if (context.completedDefinitionIds.has(definition.id)) {
    throw new Error(`Research definition ${definition.id} is already completed.`);
  }
  if (context.programs.some((program) => program.definitionId === definition.id)) {
    throw new Error(`Research portfolio already has ${definition.id}.`);
  }
  if (context.programs.length >= input.rules.maximumPrograms) {
    throw new RangeError('Cannot start research: program limit reached.');
  }
  if (context.nextProgramSequence >= input.rules.maximumProgramSequence) {
    throw new RangeError('Research program sequence is exhausted.');
  }
  if (context.programs.some((program) => program.id === id)) {
    throw new Error(`Research program ID already exists: ${id}.`);
  }
  requirePrerequisites(definition, context.completedDefinitionIds);

  const created: ResearchProgram = {
    id,
    definitionId: definition.id,
    definitionVersion: definition.version,
    createdDay: input.day,
    cashBudgetPerDay: 0,
    computeBudgetPerDay: 0,
    requestedTalentCapacity: 0,
    progress: 0,
    active: false,
    status: 'planned',
  };
  return detachedPortfolio(
    [...context.programs, created],
    context.effectFacts,
    context.nextProgramSequence + 1,
  );
}

type ProgramUpdateInput = ResearchProgramActionContext & {
  readonly programId: string;
};

function updateResearchProgram(
  input: ProgramUpdateInput,
  update: (
    program: Readonly<ResearchProgram>,
    definition: ResearchProgramDefinition,
    context: ValidatedActionContext,
  ) => ResearchProgram,
): ResearchPortfolioState {
  requireBoundedText(
    'Research program ID',
    input.programId,
    MAXIMUM_PROGRAM_ID_LENGTH,
  );
  const context = validateContext(input);
  const index = context.programs.findIndex(
    (program) => program.id === input.programId,
  );
  if (index < 0) {
    throw new Error(`Unknown research program ${input.programId}.`);
  }
  const program = context.programs[index]!;
  if (program.completedDay !== undefined || program.status === 'complete') {
    throw new Error(`Cannot update complete program ${input.programId}.`);
  }
  const definition = context.definitionsByKey.get(
    definitionKey(program.definitionId, program.definitionVersion),
  )!;
  const programs = context.programs.map((candidate, candidateIndex) =>
    candidateIndex === index
      ? update(candidate, definition, context)
      : cloneProgram(candidate),
  );
  return detachedPortfolio(
    programs,
    context.effectFacts,
    context.nextProgramSequence,
  );
}

export function setResearchProgramCashBudget(
  input: SetResearchProgramCashBudgetInput,
): ResearchPortfolioState {
  requireFiniteNonnegative(
    'Research cash budget per day',
    input.cashBudgetPerDay,
  );
  return updateResearchProgram(input, (program) => ({
    ...program,
    cashBudgetPerDay: input.cashBudgetPerDay,
  }));
}

export function setResearchProgramComputeBudget(
  input: SetResearchProgramComputeBudgetInput,
): ResearchPortfolioState {
  requireFiniteNonnegative(
    'Research compute budget per day',
    input.computeBudgetPerDay,
  );
  return updateResearchProgram(input, (program) => ({
    ...program,
    computeBudgetPerDay: input.computeBudgetPerDay,
  }));
}

export function setResearchProgramRequestedTalent(
  input: SetResearchProgramRequestedTalentInput,
): ResearchPortfolioState {
  requireFiniteNonnegative(
    'Requested research talent capacity',
    input.requestedTalentCapacity,
  );
  return updateResearchProgram(input, (program) => ({
    ...program,
    requestedTalentCapacity: input.requestedTalentCapacity,
  }));
}

export function setResearchProgramActive(
  input: SetResearchProgramActiveInput,
): ResearchPortfolioState {
  if (typeof input.active !== 'boolean') {
    throw new Error('Research program active state must be boolean.');
  }
  return updateResearchProgram(input, (program, definition, context) => {
    if (input.active) {
      requirePrerequisites(definition, context.completedDefinitionIds);
    }
    return {
      ...program,
      active: input.active,
      status: input.active ? 'active' : 'planned',
    };
  });
}

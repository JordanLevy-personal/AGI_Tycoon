import type { GameState } from '../engine/types';
import { V07_RULESET_ID, type Ruleset } from '../engine/core/rules';
import { ownershipBreakdown } from '../engine/company/capTable.js';
import { assertValidCompanyCapitalState } from '../engine/company/FundingRoundSystem.js';
import { assertValidIncumbentFinanceState } from '../engine/company/IncumbentFinanceSystem.js';
import type {
  CapTable,
  CompanyCapitalState,
  IncumbentFinanceState,
} from '../engine/company/contracts.js';
import { assertValidResearchPortfolio } from '../engine/research/ResearchProgramActions.js';
import type { ResearchPortfolioState } from '../engine/research/contracts.js';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../engine/research/programCatalog.js';
import { assertValidAggregateTalentState } from '../engine/talent/TalentHiringSystem.js';
import {
  TALENT_DOMAINS,
  type AggregateTalentState,
  type TalentDomain,
} from '../engine/talent/contracts.js';

const PROJECTED_COMMON_SHARES = 10_000_000;

export class SchemaFiveStateError extends Error {
  readonly path: string;
  readonly detail: string;

  constructor(path: string, detail: string) {
    super(`${path}: ${detail}`);
    this.name = 'SchemaFiveStateError';
    this.path = path;
    this.detail = detail;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function isPositiveSequence(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 1;
}

function isNonnegativeSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function invalidSchemaFive(path: string, detail: string): never {
  throw new SchemaFiveStateError(path, detail);
}

function requireRecord(
  value: unknown,
  path: string,
  label: string,
): Record<string, unknown> {
  if (!isRecord(value)) {
    invalidSchemaFive(path, `${label} must be a record`);
  }
  return value;
}

function requireArray(
  value: unknown,
  path: string,
  label: string,
): unknown[] {
  if (!Array.isArray(value)) {
    invalidSchemaFive(path, `${label} must be an array`);
  }
  return value;
}

function requireNonemptyString(
  value: unknown,
  path: string,
  label: string,
): string {
  if (typeof value !== 'string' || value.trim() === '') {
    invalidSchemaFive(path, `${label} must be a non-empty string`);
  }
  return value;
}

function requireNonnegativeInteger(
  value: unknown,
  path: string,
  label: string,
): number {
  if (!isNonnegativeSafeInteger(value)) {
    invalidSchemaFive(path, `${label} must be a finite non-negative whole number`);
  }
  return value;
}

function requirePositiveInteger(
  value: unknown,
  path: string,
  label: string,
): number {
  if (!isPositiveSequence(value)) {
    invalidSchemaFive(path, `${label} must be a positive whole number`);
  }
  return value;
}

function requireFiniteNonnegative(
  value: unknown,
  path: string,
  label: string,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    invalidSchemaFive(path, `${label} must be a finite non-negative number`);
  }
  return value;
}

function requireFinitePositive(
  value: unknown,
  path: string,
  label: string,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    invalidSchemaFive(path, `${label} must be a finite positive number`);
  }
  return value;
}

function requireUnitInterval(
  value: unknown,
  path: string,
  label: string,
): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 1
  ) {
    invalidSchemaFive(path, `${label} must be finite and between zero and one`);
  }
  return value;
}

function requireKnownValue(
  value: unknown,
  allowed: ReadonlySet<string>,
  path: string,
  label: string,
): string {
  const text = requireNonemptyString(value, path, label);
  if (!allowed.has(text)) {
    invalidSchemaFive(path, `${label} is not supported`);
  }
  return text;
}

function generatedSequence(id: string, prefix: string): number | undefined {
  if (!id.startsWith(prefix)) return undefined;
  const remainder = id.slice(prefix.length);
  const suffix =
    prefix === 'cohort-'
      ? remainder.slice(remainder.lastIndexOf('-') + 1)
      : remainder;
  if (!/^\d+$/.test(suffix)) return undefined;
  const sequence = Number(suffix);
  return Number.isSafeInteger(sequence) && sequence >= 1
    ? sequence
    : undefined;
}

function requireFreshSequence(
  value: unknown,
  ids: readonly string[],
  prefix: string,
  path: string,
  label: string,
): void {
  const next = requirePositiveInteger(value, path, `${label} sequence`);
  const highest = Math.max(
    0,
    ...ids.flatMap((id) => {
      const sequence = generatedSequence(id, prefix);
      return sequence === undefined ? [] : [sequence];
    }),
  );
  if (next <= highest) {
    invalidSchemaFive(
      path,
      `${label} sequence is stale; it must be greater than ${highest}`,
    );
  }
}

interface SchemaFiveActor {
  readonly id: string;
  readonly kind: 'startup' | 'public-incumbent';
  readonly path: string;
  readonly company: Record<string, unknown>;
  readonly research: Record<string, unknown>;
}

const RESEARCH_PROGRAM_STATUSES = new Set([
  'planned',
  'active',
  'funding-limited',
  'compute-limited',
  'talent-limited',
  'complete',
]);

const RESEARCH_EFFECT_IDS = new Set([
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

function schemaFiveActors(state: Record<string, unknown>): SchemaFiveActor[] {
  const result: SchemaFiveActor[] = [
    {
      id: 'player',
      kind: 'startup',
      path: 'state',
      company: requireRecord(state.company, 'state.company', 'company'),
      research: requireRecord(state.research, 'state.research', 'research'),
    },
  ];
  for (const [index, value] of requireArray(
    state.rivals,
    'state.rivals',
    'rivals',
  ).entries()) {
    const path = `state.rivals[${index}]`;
    const rival = requireRecord(value, path, 'rival');
    const id = requireNonemptyString(rival.id, `${path}.id`, 'rival ID');
    const kind = rival.strategy === 'enterprise'
      ? 'public-incumbent' as const
      : 'startup' as const;
    result.push({
      id,
      kind,
      path,
      company: requireRecord(rival.company, `${path}.company`, 'company'),
      research: requireRecord(rival.research, `${path}.research`, 'research'),
    });
  }
  return result;
}

function requireSchemaFiveIncumbentFinance(
  actor: SchemaFiveActor,
  rules: Ruleset,
  day: number,
): void {
  const path = `${actor.path}.company.incumbentFinance`;
  if (actor.company.capital !== undefined) {
    invalidSchemaFive(
      `${actor.path}.company.capital`,
      'public incumbent cannot have startup venture capital',
    );
  }
  if (!rules.finance.publicIncumbent) {
    invalidSchemaFive(path, 'resolved rules do not define public-incumbent finance');
  }
  const finance = requireRecord(
    actor.company.incumbentFinance,
    path,
    'public-incumbent finance state',
  );
  requireArray(finance.obligations, `${path}.obligations`, 'incumbent obligations');
  requireArray(finance.commitments, `${path}.commitments`, 'incumbent commitments');
  requireRecord(finance.capitalBudget, `${path}.capitalBudget`, 'incumbent capital budget');
  if (finance.pendingBudgetRequest !== undefined) {
    requireRecord(
      finance.pendingBudgetRequest,
      `${path}.pendingBudgetRequest`,
      'incumbent capital-budget request',
    );
  }
  try {
    assertValidIncumbentFinanceState(
      finance as unknown as IncumbentFinanceState,
      rules.finance.publicIncumbent,
    );
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    invalidSchemaFive(path, `public-incumbent finance state is invalid: ${detail}`);
  }
  const incumbent = finance as unknown as IncumbentFinanceState;
  if (incumbent.lastSettledDay >= day) {
    invalidSchemaFive(
      `${path}.lastSettledDay`,
      `last settled day must be before current day ${day}`,
    );
  }
  if (incumbent.capitalBudget.approvedDay > day) {
    invalidSchemaFive(
      `${path}.capitalBudget.approvedDay`,
      `approval day cannot be after current day ${day}`,
    );
  }
  const pending = incumbent.pendingBudgetRequest;
  if (pending && pending.requestedDay > day) {
    invalidSchemaFive(
      `${path}.pendingBudgetRequest.requestedDay`,
      `request day cannot be after current day ${day}`,
    );
  }
  for (const [index, commitment] of incumbent.commitments.entries()) {
    if (commitment.committedDay > day) {
      invalidSchemaFive(
        `${path}.commitments[${index}].committedDay`,
        `commitment day cannot be after current day ${day}`,
      );
    }
  }
}

function requireSchemaFiveActorFinance(
  actor: SchemaFiveActor,
  rules: Ruleset,
  day: number,
): void {
  if (
    rules.finance.mode === 'startup-rounds' &&
    actor.kind === 'public-incumbent'
  ) {
    requireSchemaFiveIncumbentFinance(actor, rules, day);
    return;
  }
  if (actor.company.incumbentFinance !== undefined) {
    invalidSchemaFive(
      `${actor.path}.company.incumbentFinance`,
      'startup and legacy actors cannot have public-incumbent finance',
    );
  }
  requireSchemaFiveCapital(actor, rules, day);
}

function requireSchemaFiveTalent(
  actor: SchemaFiveActor,
  rules: Ruleset,
): void {
  const path = `${actor.path}.company.talent`;
  const talent = requireRecord(actor.company.talent, path, 'talent state');
  if (talent.providerId !== 'aggregate-v1') {
    invalidSchemaFive(`${path}.providerId`, 'talent provider is not supported');
  }
  const domains = requireArray(
    talent.domains,
    `${path}.domains`,
    'talent domains',
  );
  if (domains.length !== TALENT_DOMAINS.length) {
    invalidSchemaFive(
      `${path}.domains`,
      'talent domains must be complete with every canonical domain',
    );
  }
  const seen = new Set<string>();
  const settledHeadcount = new Map<TalentDomain, number>();
  for (const [index, value] of domains.entries()) {
    const domainPath = `${path}.domains[${index}]`;
    const row = requireRecord(value, domainPath, 'talent domain');
    const domain = requireKnownValue(
      row.domain,
      new Set(TALENT_DOMAINS),
      `${domainPath}.domain`,
      'talent domain',
    );
    if (seen.has(domain)) {
      invalidSchemaFive(
        `${domainPath}.domain`,
        'talent domain IDs must be unique; duplicate domain found',
      );
    }
    seen.add(domain);
    const headcount = requireNonnegativeInteger(
      row.headcount,
      `${domainPath}.headcount`,
      'talent headcount',
    );
    requireFiniteNonnegative(
      row.quality,
      `${domainPath}.quality`,
      'talent quality',
    );
    requireFiniteNonnegative(
      row.capacityPerHead,
      `${domainPath}.capacityPerHead`,
      'talent capacity per head',
    );
    const salary = requireFiniteNonnegative(
      row.salaryPerHeadPerDay,
      `${domainPath}.salaryPerHeadPerDay`,
      'talent salary per head per day',
    );
    if (headcount > rules.talent.hiring.maximumHeadcountPerDomain) {
      invalidSchemaFive(
        `${domainPath}.headcount`,
        'talent headcount exceeds the resolved rules maximum',
      );
    }
    if (rules.talent.mode === 'inert' && (headcount !== 0 || salary !== 0)) {
      invalidSchemaFive(
        domainPath,
        'legacy talent domains must remain inert',
      );
    }
    if (
      rules.talent.mode === 'inert' &&
      (row.quality !== 1 || row.capacityPerHead !== 1)
    ) {
      invalidSchemaFive(
        domainPath,
        'legacy talent quality and capacity must remain neutral',
      );
    }
    settledHeadcount.set(domain as TalentDomain, headcount);
  }
  const pending = requireArray(
    talent.pendingHires,
    `${path}.pendingHires`,
    'pending talent hires',
  );
  if (pending.length > rules.talent.hiring.maximumPendingHires) {
    invalidSchemaFive(
      `${path}.pendingHires`,
      'pending talent hires exceed the resolved rules maximum',
    );
  }
  if (rules.talent.mode === 'inert' && pending.length !== 0) {
    invalidSchemaFive(
      `${path}.pendingHires`,
      'legacy talent state cannot contain pending hires',
    );
  }
  const pendingIds: string[] = [];
  const pendingHeadcount = new Map<TalentDomain, number>();
  for (const [index, value] of pending.entries()) {
    const hirePath = `${path}.pendingHires[${index}]`;
    const hire = requireRecord(value, hirePath, 'pending talent hire');
    pendingIds.push(
      requireNonemptyString(hire.id, `${hirePath}.id`, 'pending hire ID'),
    );
    const domain = requireKnownValue(
      hire.domain,
      new Set(TALENT_DOMAINS),
      `${hirePath}.domain`,
      'pending hire domain',
    ) as TalentDomain;
    const headcount = requirePositiveInteger(
      hire.headcount,
      `${hirePath}.headcount`,
      'pending hire headcount',
    );
    requirePositiveInteger(
      hire.arrivesDay,
      `${hirePath}.arrivesDay`,
      'pending hire arrival day',
    );
    requireFiniteNonnegative(
      hire.recruitingCost,
      `${hirePath}.recruitingCost`,
      'pending hire recruiting cost',
    );
    pendingHeadcount.set(
      domain,
      (pendingHeadcount.get(domain) ?? 0) + headcount,
    );
  }
  if (new Set(pendingIds).size !== pendingIds.length) {
    invalidSchemaFive(`${path}.pendingHires`, 'pending hire IDs must be unique');
  }
  for (const domain of TALENT_DOMAINS) {
    const projected =
      (settledHeadcount.get(domain) ?? 0) +
      (pendingHeadcount.get(domain) ?? 0);
    if (
      !Number.isSafeInteger(projected) ||
      projected > rules.talent.hiring.maximumHeadcountPerDomain
    ) {
      invalidSchemaFive(
        `${path}.pendingHires`,
        `${domain} projected talent headcount exceeds the resolved maximum bound`,
      );
    }
  }
  requireFreshSequence(
    talent.nextHireSequence,
    pendingIds,
    'aggregate-hire-',
    `${path}.nextHireSequence`,
    'aggregate hire',
  );
  if (rules.talent.mode === 'inert' && talent.nextHireSequence !== 1) {
    invalidSchemaFive(
      `${path}.nextHireSequence`,
      'legacy talent sequence must remain at one',
    );
  }
  try {
    assertValidAggregateTalentState(
      talent as unknown as AggregateTalentState,
      rules.talent.hiring,
    );
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    invalidSchemaFive(path, `talent state is invalid: ${detail}`);
  }
}

function researchDefinition(
  definitionId: string,
  version: number,
) {
  return V07_RESEARCH_PROGRAM_DEFINITIONS.find(
    (candidate) =>
      candidate.id === definitionId && candidate.version === version,
  );
}

function requireFreshResearchProgramSequence(
  value: unknown,
  programIds: readonly string[],
  path: string,
): void {
  const next = requirePositiveInteger(
    value,
    path,
    'research program sequence',
  );
  const highest = Math.max(
    0,
    ...programIds.flatMap((id) => {
      const match = /-research-(\d+)$/u.exec(id);
      if (!match) return [];
      const sequence = Number(match[1]);
      return Number.isSafeInteger(sequence) && sequence >= 1
        ? [sequence]
        : [];
    }),
  );
  if (next <= highest) {
    invalidSchemaFive(
      path,
      `research program sequence is stale; it must be greater than ${highest}`,
    );
  }
}

function requireSchemaFivePortfolio(
  actor: SchemaFiveActor,
  rules: Ruleset,
  day: number,
): void {
  const path = `${actor.path}.research.portfolio`;
  const portfolio = requireRecord(
    actor.research.portfolio,
    path,
    'research portfolio',
  );
  const programs = requireArray(
    portfolio.programs,
    `${path}.programs`,
    'research programs',
  );
  const facts = requireArray(
    portfolio.effectFacts,
    `${path}.effectFacts`,
    'research effect facts',
  );
  const limits = rules.research.fundedPrograms.limits;
  const settlement = rules.research.fundedPrograms.settlement;
  if (programs.length > limits.maximumPrograms) {
    invalidSchemaFive(
      `${path}.programs`,
      'research programs exceed the resolved rules maximum',
    );
  }
  if (facts.length > settlement.maximumEffectFacts) {
    invalidSchemaFive(
      `${path}.effectFacts`,
      'research effect facts exceed the resolved rules maximum',
    );
  }
  if (
    rules.research.mode === 'legacy-nodes' &&
    (programs.length !== 0 || facts.length !== 0)
  ) {
    invalidSchemaFive(path, 'legacy research portfolio must remain inert');
  }
  if (
    rules.research.mode === 'legacy-nodes' &&
    portfolio.nextProgramSequence !== 1
  ) {
    invalidSchemaFive(
      `${path}.nextProgramSequence`,
      'legacy research portfolio sequence must remain at one',
    );
  }

  const programIds: string[] = [];
  const programStatus = new Map<string, string>();
  const programRecords = new Map<string, Record<string, unknown>>();
  const programDefinitions = new Map<
    string,
    (typeof V07_RESEARCH_PROGRAM_DEFINITIONS)[number]
  >();
  let activePrograms = 0;
  for (const [index, value] of programs.entries()) {
    const programPath = `${path}.programs[${index}]`;
    const program = requireRecord(value, programPath, 'research program');
    const id = requireNonemptyString(
      program.id,
      `${programPath}.id`,
      'research program ID',
    );
    if (programIds.includes(id)) {
      invalidSchemaFive(`${programPath}.id`, 'research program IDs must be unique');
    }
    programIds.push(id);
    programRecords.set(id, program);
    const definitionId = requireNonemptyString(
      program.definitionId,
      `${programPath}.definitionId`,
      'research definition reference',
    );
    const definitionVersion = requirePositiveInteger(
      program.definitionVersion,
      `${programPath}.definitionVersion`,
      'research definition version',
    );
    const definition = researchDefinition(definitionId, definitionVersion);
    if (!definition) {
      invalidSchemaFive(
        `${programPath}.definitionId`,
        'research definition reference is unknown',
      );
    }
    programDefinitions.set(id, definition);
    requirePositiveInteger(
      program.createdDay,
      `${programPath}.createdDay`,
      'research program creation day',
    );
    const cash = requireFiniteNonnegative(
      program.cashBudgetPerDay,
      `${programPath}.cashBudgetPerDay`,
      'research cash budget',
    );
    if (cash > limits.maximumCashPerDay) {
      invalidSchemaFive(
        `${programPath}.cashBudgetPerDay`,
        'research cash budget exceeds the resolved maximum bound',
      );
    }
    const compute = requireFiniteNonnegative(
      program.computeBudgetPerDay,
      `${programPath}.computeBudgetPerDay`,
      'research compute budget',
    );
    if (compute > limits.maximumComputePerDay) {
      invalidSchemaFive(
        `${programPath}.computeBudgetPerDay`,
        'research compute budget exceeds the resolved maximum bound',
      );
    }
    const talent = requireFiniteNonnegative(
      program.requestedTalentCapacity,
      `${programPath}.requestedTalentCapacity`,
      'research talent request',
    );
    if (talent > limits.maximumTalentCapacity) {
      invalidSchemaFive(
        `${programPath}.requestedTalentCapacity`,
        'research talent request exceeds the resolved maximum bound',
      );
    }
    const progress = requireFiniteNonnegative(
      program.progress,
      `${programPath}.progress`,
      'research progress',
    );
    if (progress > definition.requiredWork) {
      invalidSchemaFive(
        `${programPath}.progress`,
        'research progress exceeds the definition required-work bound',
      );
    }
    if (typeof program.active !== 'boolean') {
      invalidSchemaFive(`${programPath}.active`, 'research active flag must be boolean');
    }
    const status = requireKnownValue(
      program.status,
      RESEARCH_PROGRAM_STATUSES,
      `${programPath}.status`,
      'research program status',
    );
    const completedDay =
      program.completedDay === undefined
        ? undefined
        : requireNonnegativeInteger(
            program.completedDay,
            `${programPath}.completedDay`,
            'research completion day',
          );
    if (
      completedDay !== undefined &&
      (program.active ||
        status !== 'complete' ||
        progress !== definition.requiredWork)
    ) {
      invalidSchemaFive(
        `${programPath}.completedDay`,
        'research completion state is inconsistent',
      );
    }
    if (
      completedDay === undefined &&
      (status === 'complete' || progress === definition.requiredWork)
    ) {
      invalidSchemaFive(
        `${programPath}.completedDay`,
        'complete research program requires a completion day',
      );
    }
    if (program.active && status !== 'complete') activePrograms += 1;
    programStatus.set(id, status);
  }
  if (activePrograms > limits.maximumActivePrograms) {
    invalidSchemaFive(
      `${path}.programs`,
      'active research programs exceed the resolved rules maximum',
    );
  }
  requireFreshResearchProgramSequence(
    portfolio.nextProgramSequence,
    programIds,
    `${path}.nextProgramSequence`,
  );
  if (
    (portfolio.nextProgramSequence as number) >
    settlement.maximumProgramSequence
  ) {
    invalidSchemaFive(
      `${path}.nextProgramSequence`,
      'research program sequence exceeds the resolved maximum bound',
    );
  }

  const factKeys = new Set<string>();
  const factsByProgram = new Map<string, Record<string, unknown>[]>();
  for (const [index, value] of facts.entries()) {
    const factPath = `${path}.effectFacts[${index}]`;
    const fact = requireRecord(value, factPath, 'research effect fact');
    const sourceProgramId = requireNonemptyString(
      fact.sourceProgramId,
      `${factPath}.sourceProgramId`,
      'research effect program reference',
    );
    if (programStatus.get(sourceProgramId) !== 'complete') {
      invalidSchemaFive(
        `${factPath}.sourceProgramId`,
        'research effect program reference is unknown or incomplete',
      );
    }
    const completedDay = requireNonnegativeInteger(
      fact.completedDay,
      `${factPath}.completedDay`,
      'research effect completion day',
    );
    const program = programRecords.get(sourceProgramId)!;
    if (program.completedDay !== completedDay) {
      invalidSchemaFive(
        `${factPath}.completedDay`,
        'research effect completion day must match its completed program',
      );
    }
    const effect = requireRecord(
      fact.effect,
      `${factPath}.effect`,
      'research effect',
    );
    const effectId = requireKnownValue(
      effect.id,
      RESEARCH_EFFECT_IDS,
      `${factPath}.effect.id`,
      'research effect ID',
    );
    const operation = requireKnownValue(
      effect.operation,
      new Set(['add', 'multiply', 'unlock']),
      `${factPath}.effect.operation`,
      'research effect operation',
    );
    if (operation === 'unlock') {
      if (effect.value !== true) {
        invalidSchemaFive(
          `${factPath}.effect.value`,
          'research unlock effect value must be true',
        );
      }
    } else {
      requireFiniteNonnegative(
        effect.value,
        `${factPath}.effect.value`,
        'research effect value',
      );
    }
    const definition = programDefinitions.get(sourceProgramId)!;
    const exactEffect = definition.effects.find(
      (candidate) =>
        candidate.id === effectId &&
        candidate.operation === operation &&
        candidate.value === effect.value,
    );
    if (!exactEffect) {
      invalidSchemaFive(
        `${factPath}.effect`,
        'research effect must match its versioned definition',
      );
    }
    const key = `${sourceProgramId}\u0000${effectId}`;
    if (factKeys.has(key)) {
      invalidSchemaFive(`${factPath}.effect.id`, 'research effect facts must be unique');
    }
    factKeys.add(key);
    const rows = factsByProgram.get(sourceProgramId) ?? [];
    rows.push(fact);
    factsByProgram.set(sourceProgramId, rows);
  }
  for (const [programId, program] of programRecords) {
    if (program.completedDay === undefined) continue;
    const expected = programDefinitions.get(programId)!.effects;
    const actual = factsByProgram.get(programId) ?? [];
    if (actual.length !== expected.length) {
      invalidSchemaFive(
        `${path}.effectFacts`,
        `${programId} research effect facts must exactly match its versioned definition`,
      );
    }
  }
  try {
    assertValidResearchPortfolio({
      portfolio: portfolio as unknown as ResearchPortfolioState,
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      completedDefinitionIds: [],
      day,
      rules: settlement,
    });
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    invalidSchemaFive(path, `research portfolio is invalid: ${detail}`);
  }
}

function requireSchemaFiveCapital(
  actor: SchemaFiveActor,
  rules: Ruleset,
  day: number,
): void {
  const path = `${actor.path}.company.capital`;
  const capital = requireRecord(actor.company.capital, path, 'capital state');
  const capTable = requireRecord(
    capital.capTable,
    `${path}.capTable`,
    'cap table',
  );
  const classes = requireArray(
    capTable.securityClasses,
    `${path}.capTable.securityClasses`,
    'capital security classes',
  );
  const holdings = requireArray(
    capTable.holdings,
    `${path}.capTable.holdings`,
    'capital holdings',
  );
  const lifecycle = rules.finance.startupRounds.lifecycle;
  if (classes.length > lifecycle.maximumSecurityClasses) {
    invalidSchemaFive(
      `${path}.capTable.securityClasses`,
      'capital security classes exceed the resolved maximum',
    );
  }
  if (holdings.length > lifecycle.maximumHoldings) {
    invalidSchemaFive(
      `${path}.capTable.holdings`,
      'capital holdings exceed the resolved maximum',
    );
  }
  const classIds = new Set<string>();
  for (const [index, value] of classes.entries()) {
    const classPath = `${path}.capTable.securityClasses[${index}]`;
    const securityClass = requireRecord(value, classPath, 'security class');
    const id = requireNonemptyString(
      securityClass.id,
      `${classPath}.id`,
      'security class ID',
    );
    if (classIds.has(id)) {
      invalidSchemaFive(`${classPath}.id`, 'security class IDs must be unique');
    }
    classIds.add(id);
    if (securityClass.kind !== 'common' && securityClass.kind !== 'preferred') {
      invalidSchemaFive(`${classPath}.kind`, 'security class kind is unsupported');
    }
  }
  for (const [index, value] of holdings.entries()) {
    const holdingPath = `${path}.capTable.holdings[${index}]`;
    const holding = requireRecord(value, holdingPath, 'capital holding');
    requireNonemptyString(
      holding.holderId,
      `${holdingPath}.holderId`,
      'capital holder ID',
    );
    const classId = requireNonemptyString(
      holding.securityClassId,
      `${holdingPath}.securityClassId`,
      'capital class reference',
    );
    if (!classIds.has(classId)) {
      invalidSchemaFive(
        `${holdingPath}.securityClassId`,
        'capital cap-table class reference is unknown',
      );
    }
    requireFinitePositive(
      holding.shares,
      `${holdingPath}.shares`,
      'capital shares',
    );
  }
  const rounds = requireArray(capital.rounds, `${path}.rounds`, 'funding rounds');
  const agreements = requireArray(
    capital.acceptedAgreements,
    `${path}.acceptedAgreements`,
    'accepted funding agreements',
  );
  if (rounds.length > lifecycle.maximumRounds) {
    invalidSchemaFive(`${path}.rounds`, 'funding rounds exceed the resolved maximum');
  }
  if (agreements.length > lifecycle.maximumAcceptedAgreements) {
    invalidSchemaFive(
      `${path}.acceptedAgreements`,
      'accepted agreements exceed the resolved maximum',
    );
  }
  const roundById = new Map<string, Record<string, unknown>>();
  let highestRoundSequence = 0;
  for (const [index, value] of rounds.entries()) {
    const roundPath = `${path}.rounds[${index}]`;
    const round = requireRecord(value, roundPath, 'funding round');
    const id = requireNonemptyString(
      round.id,
      `${roundPath}.id`,
      'funding round ID',
    );
    if (roundById.has(id)) {
      invalidSchemaFive(`${roundPath}.id`, 'funding round IDs must be unique');
    }
    roundById.set(id, round);
    const match = /^funding-round-(\d{4})$/u.exec(id);
    if (!match) {
      invalidSchemaFive(`${roundPath}.id`, 'funding round ID must be canonical');
    }
    highestRoundSequence = Math.max(highestRoundSequence, Number(match[1]));
  }
  const nextRoundSequence = requirePositiveInteger(
    capital.nextRoundSequence,
    `${path}.nextRoundSequence`,
    'funding round sequence',
  );
  if (nextRoundSequence > lifecycle.maximumRoundSequence + 1) {
    invalidSchemaFive(
      `${path}.nextRoundSequence`,
      'funding round sequence exceeds the resolved maximum',
    );
  }
  if (nextRoundSequence <= highestRoundSequence) {
    invalidSchemaFive(
      `${path}.nextRoundSequence`,
      'funding round sequence is stale and must follow existing round IDs',
    );
  }
  if (capital.activeRoundId !== undefined) {
    const activeRoundId = requireNonemptyString(
      capital.activeRoundId,
      `${path}.activeRoundId`,
      'active funding round reference',
    );
    const active = roundById.get(activeRoundId);
    if (
      !active ||
      (active.status !== 'preparing' && active.status !== 'open')
    ) {
      invalidSchemaFive(
        `${path}.activeRoundId`,
        'active funding round reference must match one preparing or open round',
      );
    }
  }
  for (const [index, value] of agreements.entries()) {
    const agreementPath = `${path}.acceptedAgreements[${index}]`;
    const agreement = requireRecord(
      value,
      agreementPath,
      'accepted funding agreement',
    );
    const offer = requireRecord(
      agreement.offer,
      `${agreementPath}.offer`,
      'accepted funding offer',
    );
    const roundId = requireNonemptyString(
      offer.roundId,
      `${agreementPath}.offer.roundId`,
      'accepted agreement round reference',
    );
    const round = roundById.get(roundId);
    if (
      !round ||
      round.status !== 'accepted' ||
      round.acceptedOfferId !== offer.id
    ) {
      invalidSchemaFive(
        `${agreementPath}.offer.roundId`,
        'accepted agreement round reference must match an accepted round offer',
      );
    }
  }

  try {
    assertValidCompanyCapitalState(
      capital as unknown as CompanyCapitalState,
      lifecycle,
    );
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    invalidSchemaFive(path, `capital state is invalid: ${detail}`);
  }
  for (const [index, value] of rounds.entries()) {
    const roundPath = `${path}.rounds[${index}]`;
    const round = requireRecord(value, roundPath, 'funding round');
    if ((round.openedDay as number) > day) {
      invalidSchemaFive(
        `${roundPath}.openedDay`,
        `funding round opened day cannot be after current day ${day}`,
      );
    }
    if (round.publication === undefined) continue;
    const publication = requireRecord(
      round.publication,
      `${roundPath}.publication`,
      'funding publication',
    );
    if ((publication.publishedDay as number) > day) {
      invalidSchemaFive(
        `${roundPath}.publication.publishedDay`,
        `funding publication day cannot be after current day ${day}`,
      );
    }
  }
  if (
    rules.finance.mode === 'legacy-offer' &&
    (capital.stage !== 'founder' ||
      rounds.length !== 0 ||
      agreements.length !== 0 ||
      capital.activeRoundId !== undefined ||
      nextRoundSequence !== 1)
  ) {
    invalidSchemaFive(
      path,
      'legacy capital state must remain an inert founder-stage projection',
    );
  }
  if (rules.finance.mode === 'legacy-offer') {
    const governance = requireRecord(
      capital.governance,
      `${path}.governance`,
      'legacy capital governance',
    );
    const protectedDecisions = requireArray(
      governance.protectedDecisions,
      `${path}.governance.protectedDecisions`,
      'legacy protected decisions',
    );
    if (
      governance.founderSeats !== 1 ||
      governance.investorSeats !== 0 ||
      governance.independentSeats !== 0 ||
      protectedDecisions.length !== 0
    ) {
      invalidSchemaFive(
        `${path}.governance`,
        'legacy capital governance must remain founder-only',
      );
    }
    if (
      classes.length !== 1 ||
      (classes[0] as Record<string, unknown>).id !== 'common' ||
      (classes[0] as Record<string, unknown>).kind !== 'common' ||
      holdings.some((value) => {
        const holding = value as Record<string, unknown>;
        return (
          holding.securityClassId !== 'common' ||
          (holding.holderId !== 'founder' &&
            holding.holderId !== 'legacy-investor')
        );
      })
    ) {
      invalidSchemaFive(
        `${path}.capTable`,
        'legacy capital must remain a common-only founder projection',
      );
    }
  }

  let ownership;
  try {
    ownership = ownershipBreakdown(capTable as unknown as CapTable);
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    invalidSchemaFive(`${path}.capTable`, `capital cap-table is invalid: ${detail}`);
  }
  const founder = ownership.positions.find(
    (position) => position.holderId === 'founder',
  );
  if (
    rules.finance.mode === 'legacy-offer' &&
    ownership.totalAsConvertedShares !== PROJECTED_COMMON_SHARES
  ) {
    invalidSchemaFive(
      `${path}.capTable`,
      `legacy capital must retain exactly ${PROJECTED_COMMON_SHARES} projected common shares`,
    );
  }
  const projectedOwnership = requireUnitInterval(
    actor.company.ownershipFraction,
    `${actor.path}.company.ownershipFraction`,
    'legacy founder ownership projection',
  );
  if (
    Math.abs((founder?.ownershipFraction ?? 0) - projectedOwnership) > 1e-12
  ) {
    invalidSchemaFive(
      `${actor.path}.company.ownershipFraction`,
      'legacy ownership projection must equal founder cap-table ownership',
    );
  }
}

export function assertValidSchemaFiveResearchTalentCapitalState(
  state: Record<string, unknown>,
  rules: Ruleset,
): void {
  const quarter = requirePositiveInteger(
    state.quarter,
    'state.quarter',
    'quarter',
  );
  const dayOfQuarter = requirePositiveInteger(
    state.dayOfQuarter,
    'state.dayOfQuarter',
    'day of quarter',
  );
  const day =
    (quarter - 1) * rules.research.daysPerQuarter + dayOfQuarter;
  if (!Number.isSafeInteger(day)) {
    invalidSchemaFive('state.dayOfQuarter', 'current day exceeds the safe range');
  }
  for (const actor of schemaFiveActors(state)) {
    requireSchemaFivePortfolio(actor, rules, day);
    requireSchemaFiveTalent(actor, rules);
    requireSchemaFiveActorFinance(actor, rules, day);
  }
}

export function projectStateForSchemaFive(
  source: GameState,
  rules: Ruleset,
): GameState {
  const state = clone(source);
  for (const actor of schemaFiveActors(
    state as unknown as Record<string, unknown>,
  )) {
    if (
      actor.research.portfolio === undefined &&
      rules.research.mode === 'legacy-nodes'
    ) {
      actor.research.portfolio = {
        programs: [],
        effectFacts: [],
        nextProgramSequence: 1,
      };
    }
    if (
      actor.company.talent === undefined &&
      rules.talent.mode === 'inert'
    ) {
      actor.company.talent = inertTalentState();
    }
    if (
      actor.company.capital === undefined &&
      rules.finance.mode === 'legacy-offer'
    ) {
      actor.company.capital = projectedLegacyCapital(actor.company);
    }
  }
  return state;
}


function inertTalentState(): Record<string, unknown> {
  return {
    providerId: 'aggregate-v1',
    domains: TALENT_DOMAINS.map((domain) => ({
      domain,
      headcount: 0,
      quality: 1,
      capacityPerHead: 1,
      salaryPerHeadPerDay: 0,
    })),
    pendingHires: [],
    nextHireSequence: 1,
  };
}

function projectedLegacyCapital(
  company: Record<string, unknown>,
): Record<string, unknown> {
  const ownershipFraction = company.ownershipFraction;
  if (
    typeof ownershipFraction !== 'number' ||
    !Number.isFinite(ownershipFraction) ||
    ownershipFraction < 0 ||
    ownershipFraction > 1
  ) {
    throw new Error(
      'legacy company ownershipFraction must be finite and between zero and one',
    );
  }
  const founderShares = PROJECTED_COMMON_SHARES * ownershipFraction;
  const investorShares = PROJECTED_COMMON_SHARES - founderShares;
  return {
    stage: 'founder',
    capTable: {
      securityClasses: [{ id: 'common', kind: 'common' }],
      holdings: [
        ...(founderShares > 0
          ? [
              {
                holderId: 'founder',
                securityClassId: 'common',
                shares: founderShares,
              },
            ]
          : []),
        ...(investorShares > 0
          ? [
              {
                holderId: 'legacy-investor',
                securityClassId: 'common',
                shares: investorShares,
              },
            ]
          : []),
      ],
    },
    governance: {
      founderSeats: 1,
      investorSeats: 0,
      independentSeats: 0,
      protectedDecisions: [],
    },
    rounds: [],
    acceptedAgreements: [],
    nextRoundSequence: 1,
  };
}

function addSchemaFiveActorState(
  actor: Record<string, unknown>,
  path: string,
): void {
  const company = isRecord(actor.company)
    ? actor.company
    : (() => {
        throw new Error('schema 4 actor is missing company state');
      })();
  const research = isRecord(actor.research)
    ? actor.research
    : (() => {
        throw new Error('schema 4 actor is missing research state');
      })();
  for (const [record, key, fieldPath] of [
    [research, 'portfolio', `${path}.research.portfolio`],
    [company, 'talent', `${path}.company.talent`],
    [company, 'capital', `${path}.company.capital`],
  ] as const) {
    if (Object.hasOwn(record, key)) {
      throw new SchemaFiveStateError(
        fieldPath,
        'schema 4 already contains a schema-five actor field',
      );
    }
  }
  research.portfolio = {
    programs: [],
    effectFacts: [],
    nextProgramSequence: 1,
  };
  company.talent = inertTalentState();
  company.capital = projectedLegacyCapital(company);
}

export function migrateSchemaFourStateToFive(
  state: Record<string, unknown>,
): void {
  if (state.rulesetId === V07_RULESET_ID) {
    throw new SchemaFiveStateError(
      'state.rulesetId',
      'schema 4 cannot contain a v0.7 ruleset identity',
    );
  }
  addSchemaFiveActorState(state, 'state');
  if (!Array.isArray(state.rivals)) {
    throw new Error('schema 4 save is missing rival state');
  }
  for (const [index, rival] of state.rivals.entries()) {
    if (!isRecord(rival)) {
      throw new Error('schema 4 save has an invalid rival');
    }
    addSchemaFiveActorState(rival, `state.rivals[${index}]`);
  }
}

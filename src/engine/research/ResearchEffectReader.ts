import type {
  LegacyNumericResearchEffectBinding,
  LegacyResearchEffectBindings,
  LegacyResearchStateSnapshot,
  ResearchEffect,
  ResearchEffectContribution,
  ResearchEffectFact,
  ResearchEffectId,
  ResearchEffectReadResult,
  ResearchEffectReader,
  ResearchNumericEffectOperation,
  ResearchPortfolioState,
  ResearchProgram,
} from './contracts.js';

const RESEARCH_EFFECT_IDS = Object.freeze([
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
] as const satisfies readonly ResearchEffectId[]);

const RESEARCH_EFFECT_ID_SET: ReadonlySet<ResearchEffectId> = new Set(
  RESEARCH_EFFECT_IDS,
);
const UNLOCK_EFFECT_ID: ResearchEffectId = 'feature.distillation';

interface CanonicalNumericEffect {
  readonly effectId: ResearchEffectId;
  readonly source: string;
  readonly label: string;
  readonly operation: ResearchNumericEffectOperation;
  readonly configuredValue: number;
  readonly completedDay: number;
  readonly sourceId: string;
}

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

function requireNonnegativeSafeInteger(label: string, value: number): void {
  requireFiniteNonnegative(label, value);
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be a non-negative safe integer.`);
  }
}

function requireEffectId(value: ResearchEffectId): void {
  if (!RESEARCH_EFFECT_ID_SET.has(value)) {
    throw new Error(`Unknown research effect ID: ${String(value)}.`);
  }
}

function validateEffect(effect: ResearchEffect, label: string): void {
  requireEffectId(effect.id);
  if (effect.operation === 'unlock') {
    if (effect.id !== UNLOCK_EFFECT_ID || effect.value !== true) {
      throw new Error(`${label} has an invalid unlock effect.`);
    }
    return;
  }
  if (effect.id === UNLOCK_EFFECT_ID) {
    throw new Error(`${label} must use the unlock operation.`);
  }
  requireFiniteNonnegative(`${label} value`, effect.value);
}

function validateCompleteProgram(program: Readonly<ResearchProgram>): void {
  requireNonempty('research program ID', program.id);
  requireFiniteNonnegative(`${program.id} progress`, program.progress);
  if (
    program.status !== 'complete' ||
    program.active ||
    program.completedDay === undefined
  ) {
    throw new Error(`${program.id} is not a complete program.`);
  }
  requireNonnegativeSafeInteger(
    `${program.id} completion day`,
    program.completedDay,
  );
}

function compareProgramFacts(
  left: Readonly<ResearchEffectFact>,
  right: Readonly<ResearchEffectFact>,
): number {
  return (
    left.completedDay - right.completedDay ||
    compareCodePoint(left.sourceProgramId, right.sourceProgramId) ||
    compareCodePoint(left.effect.id, right.effect.id) ||
    compareCodePoint(left.effect.operation, right.effect.operation)
  );
}

function canonicalProgramEffects(
  portfolio: Readonly<ResearchPortfolioState>,
): {
  readonly numeric: readonly CanonicalNumericEffect[];
  readonly unlocked: ReadonlySet<ResearchEffectId>;
} {
  const programs = new Map<string, Readonly<ResearchProgram>>();
  for (const program of portfolio.programs) {
    requireNonempty('research program ID', program.id);
    if (programs.has(program.id)) {
      throw new Error(`Duplicate research program ${program.id}.`);
    }
    programs.set(program.id, program);
  }

  const numeric: CanonicalNumericEffect[] = [];
  const unlocked = new Set<ResearchEffectId>();
  const sourceEffects = new Set<string>();
  const facts = [...portfolio.effectFacts].sort(compareProgramFacts);
  for (const [index, fact] of facts.entries()) {
    requireNonempty(`research effect fact ${index} source`, fact.sourceProgramId);
    requireNonnegativeSafeInteger(
      `${fact.sourceProgramId} effect completion day`,
      fact.completedDay,
    );
    validateEffect(fact.effect, `${fact.sourceProgramId} effect`);
    const program = programs.get(fact.sourceProgramId);
    if (!program) {
      throw new Error(
        `Research effect fact ${fact.sourceProgramId} has no complete program.`,
      );
    }
    validateCompleteProgram(program);
    if (program.completedDay !== fact.completedDay) {
      throw new Error(
        `${fact.sourceProgramId} effect completion day does not match its program.`,
      );
    }
    const sourceEffectKey = `${fact.sourceProgramId}\u0000${fact.effect.id}`;
    if (sourceEffects.has(sourceEffectKey)) {
      throw new Error(
        `Duplicate source and effect fact for ${fact.sourceProgramId}.`,
      );
    }
    sourceEffects.add(sourceEffectKey);

    if (fact.effect.operation === 'unlock') {
      unlocked.add(fact.effect.id);
      continue;
    }
    numeric.push({
      effectId: fact.effect.id,
      source: `research:${fact.sourceProgramId}`,
      label: `${fact.effect.id} from ${fact.sourceProgramId}`,
      operation: fact.effect.operation,
      configuredValue: fact.effect.value,
      completedDay: fact.completedDay,
      sourceId: fact.sourceProgramId,
    });
  }

  return {
    numeric: deepFreeze(numeric),
    unlocked,
  };
}

function exactContribution(
  before: number,
  target: number,
): { readonly amount: number; readonly after: number } {
  requireFiniteNonnegative('research effect result', target);
  let amount = target - before;
  let after = before + amount;
  if (after !== target) {
    amount += target - after;
    after = before + amount;
  }
  if (after !== target || !Number.isFinite(amount)) {
    throw new RangeError('Research effect contribution cannot reconcile exactly.');
  }
  return { amount, after };
}

function readNumericEffects(
  numeric: readonly CanonicalNumericEffect[],
  effectId: ResearchEffectId,
  base: number,
): ResearchEffectReadResult {
  requireEffectId(effectId);
  requireFiniteNonnegative(`${effectId} base`, base);
  let current = base;
  const contributions: ResearchEffectContribution[] = [];
  for (const effect of numeric) {
    if (effect.effectId !== effectId) {
      continue;
    }
    const target =
      effect.operation === 'multiply'
        ? current * effect.configuredValue
        : current + effect.configuredValue;
    const reconciled = exactContribution(current, target);
    contributions.push({
      source: effect.source,
      label: effect.label,
      operation: effect.operation,
      configuredValue: effect.configuredValue,
      before: current,
      amount: reconciled.amount,
      after: reconciled.after,
    });
    current = reconciled.after;
  }
  return deepFreeze({
    effectId,
    before: base,
    contributions,
    after: current,
  });
}

/** Reads only effect facts that reconcile to completed funded programs. */
export class ProgramResearchEffectReader implements ResearchEffectReader {
  readonly #numeric: readonly CanonicalNumericEffect[];
  readonly #unlocked: ReadonlySet<ResearchEffectId>;

  constructor(portfolio: Readonly<ResearchPortfolioState>) {
    const canonical = canonicalProgramEffects(portfolio);
    this.#numeric = canonical.numeric;
    this.#unlocked = canonical.unlocked;
    Object.freeze(this);
  }

  read(effectId: ResearchEffectId, base: number): ResearchEffectReadResult {
    return readNumericEffects(this.#numeric, effectId, base);
  }

  isUnlocked(effectId: ResearchEffectId): boolean {
    requireEffectId(effectId);
    return this.#unlocked.has(effectId);
  }
}

function validateLegacyBinding(
  binding: LegacyNumericResearchEffectBinding,
  snapshot: Readonly<LegacyResearchStateSnapshot>,
): CanonicalNumericEffect {
  requireEffectId(binding.effectId);
  if (binding.effectId === UNLOCK_EFFECT_ID) {
    throw new Error(`${binding.effectId} must use an unlock binding.`);
  }
  requireNonempty(`${binding.effectId} multiplier key`, binding.multiplierKey);
  requireNonempty(`${binding.effectId} label`, binding.label);
  requireFiniteNonnegative(`${binding.effectId} baseline`, binding.baseline);
  const current = snapshot.multipliers[binding.multiplierKey];
  requireFiniteNonnegative(
    `${binding.effectId} legacy multiplier`,
    current,
  );
  if (binding.operation === 'multiply' && binding.baseline === 0) {
    throw new RangeError(
      `${binding.effectId} multiply baseline must be greater than zero.`,
    );
  }
  const configuredValue =
    binding.operation === 'multiply'
      ? current / binding.baseline
      : current - binding.baseline;
  requireFiniteNonnegative(
    `${binding.effectId} legacy configured value`,
    configuredValue,
  );
  return {
    effectId: binding.effectId,
    source: `legacy:${binding.multiplierKey}`,
    label: binding.label,
    operation: binding.operation,
    configuredValue,
    completedDay: 0,
    sourceId: binding.multiplierKey,
  };
}

function compareCanonicalEffects(
  left: CanonicalNumericEffect,
  right: CanonicalNumericEffect,
): number {
  return (
    left.completedDay - right.completedDay ||
    compareCodePoint(left.sourceId, right.sourceId) ||
    compareCodePoint(left.effectId, right.effectId) ||
    compareCodePoint(left.operation, right.operation)
  );
}

/** Adapts old ResearchState multipliers and node unlocks through an explicit
 * semantic mapping. It creates no program or completion records. */
export class LegacyResearchEffectReader implements ResearchEffectReader {
  readonly #numeric: readonly CanonicalNumericEffect[];
  readonly #unlocked: ReadonlySet<ResearchEffectId>;

  constructor(
    snapshot: Readonly<LegacyResearchStateSnapshot>,
    bindings: Readonly<LegacyResearchEffectBindings>,
  ) {
    const unlockedNodes = new Set<string>();
    for (const nodeId of snapshot.unlocked) {
      requireNonempty('legacy unlocked node ID', nodeId);
      if (unlockedNodes.has(nodeId)) {
        throw new Error(`Duplicate legacy unlocked node ${nodeId}.`);
      }
      unlockedNodes.add(nodeId);
    }

    const boundEffects = new Set<ResearchEffectId>();
    const numeric = bindings.numeric.map((binding) => {
      if (boundEffects.has(binding.effectId)) {
        throw new Error(`Duplicate research effect binding ${binding.effectId}.`);
      }
      boundEffects.add(binding.effectId);
      return validateLegacyBinding(binding, snapshot);
    });
    const unlocked = new Set<ResearchEffectId>();
    for (const binding of bindings.unlocks) {
      requireEffectId(binding.effectId);
      if (binding.effectId !== UNLOCK_EFFECT_ID) {
        throw new Error(`${binding.effectId} must use a numeric binding.`);
      }
      requireNonempty(`${binding.effectId} legacy node ID`, binding.nodeId);
      if (boundEffects.has(binding.effectId)) {
        throw new Error(`Duplicate research effect binding ${binding.effectId}.`);
      }
      boundEffects.add(binding.effectId);
      if (unlockedNodes.has(binding.nodeId)) {
        unlocked.add(binding.effectId);
      }
    }

    this.#numeric = deepFreeze(numeric.sort(compareCanonicalEffects));
    this.#unlocked = unlocked;
    Object.freeze(this);
  }

  read(effectId: ResearchEffectId, base: number): ResearchEffectReadResult {
    return readNumericEffects(this.#numeric, effectId, base);
  }

  isUnlocked(effectId: ResearchEffectId): boolean {
    requireEffectId(effectId);
    return this.#unlocked.has(effectId);
  }
}

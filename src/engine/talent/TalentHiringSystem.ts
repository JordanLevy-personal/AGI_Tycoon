import {
  TALENT_DOMAINS,
  type AggregateTalentDomainState,
  type AggregateTalentState,
  type PendingAggregateHire,
  type SettleTalentDayInput,
  type SettleTalentDayResult,
  type StartAggregateHireInput,
  type StartAggregateHireResult,
  type TalentDomain,
  type TalentHiringRules,
} from './contracts.js';

const TALENT_DOMAIN_SET: ReadonlySet<TalentDomain> = new Set(TALENT_DOMAINS);
const HIRE_ID_PREFIX = 'aggregate-hire-';

function compareCodePoint(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function requireFiniteNonnegative(label: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be finite non-negative.`);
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

function validateRules(rules: TalentHiringRules): void {
  requireNonnegativeSafeInteger(
    'Maximum pending hires',
    rules.maximumPendingHires,
  );
  requireNonnegativeSafeInteger(
    'Maximum headcount per domain',
    rules.maximumHeadcountPerDomain,
  );
  requireNonnegativeSafeInteger(
    'Recruiting delay days',
    rules.recruitingDelayDays,
  );
  requireFiniteNonnegative(
    'Recruiting cost per head',
    rules.recruitingCostPerHead,
  );
}

function validateDomainRow(
  row: Readonly<AggregateTalentDomainState>,
  rules: TalentHiringRules,
): void {
  requireNonnegativeSafeInteger(`${row.domain} headcount`, row.headcount);
  if (row.headcount > rules.maximumHeadcountPerDomain) {
    throw new RangeError(`${row.domain} headcount exceeds the headcount limit.`);
  }
  requireFiniteNonnegative(`${row.domain} quality`, row.quality);
  requireFiniteNonnegative(
    `${row.domain} capacity per head`,
    row.capacityPerHead,
  );
  requireFiniteNonnegative(
    `${row.domain} salary per head per day`,
    row.salaryPerHeadPerDay,
  );
}

function validatePendingHire(hire: Readonly<PendingAggregateHire>): void {
  if (hire.id.trim().length === 0 || hire.id.length > 64) {
    throw new Error('Pending aggregate hire ID must be non-empty and bounded.');
  }
  if (!TALENT_DOMAIN_SET.has(hire.domain)) {
    throw new Error(`Unknown pending-hire talent domain: ${String(hire.domain)}.`);
  }
  requirePositiveSafeInteger(`${hire.id} headcount`, hire.headcount);
  requirePositiveSafeInteger(`${hire.id} arrival day`, hire.arrivesDay);
  requireFiniteNonnegative(`${hire.id} recruiting cost`, hire.recruitingCost);
}

function validateState(
  state: Readonly<AggregateTalentState>,
  rules: TalentHiringRules,
): ReadonlyMap<TalentDomain, Readonly<AggregateTalentDomainState>> {
  if (state.providerId !== 'aggregate-v1') {
    throw new Error(`Unknown aggregate talent provider: ${String(state.providerId)}.`);
  }
  if (state.pendingHires.length > rules.maximumPendingHires) {
    throw new RangeError('Aggregate talent state exceeds the pending hire limit.');
  }
  requirePositiveSafeInteger('Next aggregate hire sequence', state.nextHireSequence);

  const domains = new Map<
    TalentDomain,
    Readonly<AggregateTalentDomainState>
  >();
  for (const row of state.domains) {
    if (!TALENT_DOMAIN_SET.has(row.domain)) {
      throw new Error(`Unknown talent domain: ${String(row.domain)}.`);
    }
    if (domains.has(row.domain)) {
      throw new Error(`Duplicate talent domain: ${row.domain}.`);
    }
    validateDomainRow(row, rules);
    domains.set(row.domain, row);
  }
  for (const domain of TALENT_DOMAINS) {
    if (!domains.has(domain)) throw new Error(`Missing talent domain: ${domain}.`);
  }

  const pendingIds = new Set<string>();
  const pendingHeadcount = new Map<TalentDomain, number>();
  for (const hire of state.pendingHires) {
    validatePendingHire(hire);
    if (pendingIds.has(hire.id)) {
      throw new Error(`Duplicate pending aggregate hire ID: ${hire.id}.`);
    }
    pendingIds.add(hire.id);
    const projected = (pendingHeadcount.get(hire.domain) ?? 0) + hire.headcount;
    requireNonnegativeSafeInteger(
      `${hire.domain} pending aggregate headcount`,
      projected,
    );
    pendingHeadcount.set(hire.domain, projected);
  }

  for (const domain of TALENT_DOMAINS) {
    const projected = domains.get(domain)!.headcount +
      (pendingHeadcount.get(domain) ?? 0);
    if (
      !Number.isSafeInteger(projected) ||
      projected > rules.maximumHeadcountPerDomain
    ) {
      throw new RangeError(`${domain} projected headcount exceeds the headcount limit.`);
    }
  }
  return domains;
}

/** Validate a durable aggregate-talent snapshot without changing it. */
export function assertValidAggregateTalentState(
  state: Readonly<AggregateTalentState>,
  rules: TalentHiringRules,
): void {
  validateRules(rules);
  validateState(state, rules);
}

function canonicalPendingHires(
  pendingHires: readonly PendingAggregateHire[],
): PendingAggregateHire[] {
  return pendingHires
    .map((hire) => ({ ...hire }))
    .toSorted((left, right) =>
      left.arrivesDay === right.arrivesDay
        ? compareCodePoint(left.id, right.id)
        : left.arrivesDay - right.arrivesDay,
    );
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

function detachedCanonicalState(
  state: Readonly<AggregateTalentState>,
  domains: ReadonlyMap<TalentDomain, Readonly<AggregateTalentDomainState>>,
  pendingHires: readonly PendingAggregateHire[] = state.pendingHires,
  nextHireSequence = state.nextHireSequence,
): AggregateTalentState {
  return deepFreeze({
    providerId: 'aggregate-v1',
    domains: TALENT_DOMAINS.map((domain) => ({ ...domains.get(domain)! })),
    pendingHires: canonicalPendingHires(pendingHires),
    nextHireSequence,
  });
}

function canonicalHireId(sequence: number): string {
  return `${HIRE_ID_PREFIX}${String(sequence).padStart(6, '0')}`;
}

/** Starts recruiting only. Cash attribution is booked by the integration adapter. */
export function startAggregateHire(
  input: StartAggregateHireInput,
): StartAggregateHireResult {
  validateRules(input.rules);
  requirePositiveSafeInteger('Aggregate hiring day', input.day);
  requirePositiveSafeInteger('Requested aggregate headcount', input.headcount);
  if (!TALENT_DOMAIN_SET.has(input.domain)) {
    throw new Error(`Unknown talent domain: ${String(input.domain)}.`);
  }
  const domains = validateState(input.state, input.rules);
  if (input.state.pendingHires.length >= input.rules.maximumPendingHires) {
    throw new RangeError('Cannot start aggregate hire: pending hire limit reached.');
  }
  if (input.state.nextHireSequence >= Number.MAX_SAFE_INTEGER) {
    throw new RangeError('Aggregate hire sequence is exhausted.');
  }

  const pendingForDomain = input.state.pendingHires.reduce(
    (total, hire) =>
      hire.domain === input.domain ? total + hire.headcount : total,
    0,
  );
  const projectedHeadcount =
    domains.get(input.domain)!.headcount + pendingForDomain + input.headcount;
  if (
    !Number.isSafeInteger(projectedHeadcount) ||
    projectedHeadcount > input.rules.maximumHeadcountPerDomain
  ) {
    throw new RangeError(
      `Cannot start aggregate hire: ${input.domain} headcount limit exceeded.`,
    );
  }

  const arrivesDay = input.day + input.rules.recruitingDelayDays;
  if (!Number.isSafeInteger(arrivesDay)) {
    throw new RangeError('Aggregate hire arrival day exceeds the safe range.');
  }
  const recruitingCost = input.headcount * input.rules.recruitingCostPerHead;
  requireFiniteNonnegative('Aggregate hire recruiting cost', recruitingCost);
  const id = canonicalHireId(input.state.nextHireSequence);
  if (input.state.pendingHires.some((hire) => hire.id === id)) {
    throw new Error(`Aggregate hire ID already exists: ${id}.`);
  }

  const pendingHire: PendingAggregateHire = {
    id,
    domain: input.domain,
    headcount: input.headcount,
    arrivesDay,
    recruitingCost,
  };
  return deepFreeze({
    state: detachedCanonicalState(
      input.state,
      domains,
      [...input.state.pendingHires, pendingHire],
      input.state.nextHireSequence + 1,
    ),
    recruitingCashContribution:
      recruitingCost === 0 ? 0 : -recruitingCost,
  });
}

/** Matures due hires, then prices one salary day for settled headcount only. */
export function settleTalentDay(
  input: SettleTalentDayInput,
): SettleTalentDayResult {
  validateRules(input.rules);
  requirePositiveSafeInteger('Talent settlement day', input.day);
  const sourceDomains = validateState(input.state, input.rules);
  const arrivingHeadcount = new Map<TalentDomain, number>();
  const pendingHires: PendingAggregateHire[] = [];
  for (const hire of input.state.pendingHires) {
    if (hire.arrivesDay <= input.day) {
      arrivingHeadcount.set(
        hire.domain,
        (arrivingHeadcount.get(hire.domain) ?? 0) + hire.headcount,
      );
    } else {
      pendingHires.push(hire);
    }
  }

  const settledDomains = new Map<
    TalentDomain,
    Readonly<AggregateTalentDomainState>
  >();
  let salaryCost = 0;
  for (const domain of TALENT_DOMAINS) {
    const source = sourceDomains.get(domain)!;
    const headcount = source.headcount + (arrivingHeadcount.get(domain) ?? 0);
    if (
      !Number.isSafeInteger(headcount) ||
      headcount > input.rules.maximumHeadcountPerDomain
    ) {
      throw new RangeError(`${domain} arrival exceeds the headcount limit.`);
    }
    const row = { ...source, headcount };
    settledDomains.set(domain, row);
    salaryCost += headcount * row.salaryPerHeadPerDay;
    requireFiniteNonnegative('Settled aggregate talent salary', salaryCost);
  }

  return deepFreeze({
    state: detachedCanonicalState(
      input.state,
      settledDomains,
      pendingHires,
    ),
    salaryCashContribution: salaryCost === 0 ? 0 : -salaryCost,
  });
}

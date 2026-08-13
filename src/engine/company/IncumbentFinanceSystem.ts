import type {
  IncumbentFinanceContribution,
  IncumbentFinanceMetricTrace,
  IncumbentFinanceRules,
  IncumbentFinanceState,
} from './contracts.js';

export interface CreateIncumbentFinanceStateInput {
  readonly rules: IncumbentFinanceRules;
}

export interface RequestIncumbentCapitalBudgetInput {
  readonly state: Readonly<IncumbentFinanceState>;
  readonly day: number;
  readonly amount: number;
  readonly rules: IncumbentFinanceRules;
}

export interface SettleIncumbentFinanceDayInput {
  readonly state: Readonly<IncumbentFinanceState>;
  readonly day: number;
  /** Canonical `Company.cash` before this adapter's contributions are booked. */
  readonly cashBefore: number;
  readonly rules: IncumbentFinanceRules;
}

export interface SettleIncumbentFinanceDayResult {
  readonly state: IncumbentFinanceState;
  readonly operatingCashTrace: IncumbentFinanceMetricTrace;
  readonly capitalBudgetTrace?: IncumbentFinanceMetricTrace;
  readonly approvedRequestId?: string;
}

export type IncumbentProgramSpendRejection =
  | 'capital-budget-exceeded'
  | 'operating-cash-insufficient';

export interface CommitIncumbentProgramSpendInput {
  readonly state: Readonly<IncumbentFinanceState>;
  readonly day: number;
  readonly programId: string;
  readonly amount: number;
  /** Canonical `Company.cash` available immediately before this spend. */
  readonly availableOperatingCash: number;
  readonly rules: IncumbentFinanceRules;
}

export type CommitIncumbentProgramSpendResult =
  | {
      readonly status: 'accepted';
      readonly state: IncumbentFinanceState;
      readonly committedCapitalTrace: IncumbentFinanceMetricTrace;
      /** The central accrual adapter must book this exact research cash debit. */
      readonly authorizedAmount: number;
    }
  | {
      readonly status: 'rejected';
      readonly reason: IncumbentProgramSpendRejection;
      readonly state: IncumbentFinanceState;
    };

function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) {
    return value;
  }
  for (const child of Object.values(value as Record<string, unknown>)) {
    deepFreeze(child);
  }
  return Object.freeze(value);
}

function cloneState(source: Readonly<IncumbentFinanceState>): IncumbentFinanceState {
  return structuredClone(source);
}

function requireFinite(label: string, value: number): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${label} must be finite.`);
  }
}

function requireFiniteNonnegative(label: string, value: number): void {
  requireFinite(label, value);
  if (value < 0) throw new RangeError(`${label} must be non-negative.`);
}

function requirePositiveSafeInteger(label: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`${label} must be a positive safe integer.`);
  }
}

function requireNonnegativeSafeInteger(label: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative safe integer.`);
  }
}

function exactAfter(
  before: number,
  contributions: readonly IncumbentFinanceContribution[],
): number {
  return contributions.reduce((value, contribution) => {
    requireFinite('incumbent finance contribution', contribution.amount);
    return value + contribution.amount;
  }, before);
}

function trace(
  metric: IncumbentFinanceMetricTrace['metric'],
  before: number,
  contributions: readonly IncumbentFinanceContribution[],
): IncumbentFinanceMetricTrace {
  return {
    metric,
    before,
    contributions: contributions.map((contribution) => ({ ...contribution })),
    after: exactAfter(before, contributions),
  };
}

function requireRules(rules: IncumbentFinanceRules): void {
  requirePositiveSafeInteger(
    'incumbent approval decision delay',
    rules.approvalDecisionDelayDays,
  );
  requirePositiveSafeInteger('incumbent obligation maximum', rules.maximumObligations);
  requirePositiveSafeInteger('incumbent commitment maximum', rules.maximumCommitments);
  requireFiniteNonnegative('incumbent capital-budget maximum', rules.maximumCapitalBudget);
  requireFiniteNonnegative(
    'incumbent budget-request maximum',
    rules.maximumBudgetRequestAmount,
  );
  requirePositiveSafeInteger(
    'incumbent budget-request sequence maximum',
    rules.maximumBudgetRequestSequence,
  );
  requireFiniteNonnegative(
    'incumbent opening capital budget',
    rules.openingApprovedCapitalBudget,
  );
  if (rules.openingApprovedCapitalBudget > rules.maximumCapitalBudget) {
    throw new RangeError('Incumbent opening capital budget exceeds its maximum.');
  }
  if (rules.openingObligations.length > rules.maximumObligations) {
    throw new RangeError('Incumbent opening obligations exceed their maximum.');
  }
  const operatingCashFlowIds = new Set<string>();
  for (const flow of rules.operatingCashFlows) {
    if (flow.id.trim() === '' || flow.label.trim() === '') {
      throw new Error('Incumbent operating cash-flow ID and label must be non-empty.');
    }
    if (operatingCashFlowIds.has(flow.id)) {
      throw new Error(`Duplicate incumbent operating cash flow ID: ${flow.id}`);
    }
    operatingCashFlowIds.add(flow.id);
    requireFiniteNonnegative(
      `${flow.id} incumbent operating cash flow`,
      flow.amountPerDay,
    );
  }
  const ids = new Set<string>();
  for (const obligation of rules.openingObligations) {
    if (obligation.id.trim() === '' || obligation.label.trim() === '') {
      throw new Error('Incumbent obligation ID and label must be non-empty.');
    }
    if (ids.has(obligation.id)) {
      throw new Error(`Duplicate incumbent obligation ID: ${obligation.id}`);
    }
    ids.add(obligation.id);
    requireFiniteNonnegative(
      `${obligation.id} incumbent obligation`,
      obligation.amountPerDay,
    );
  }
}

export function assertValidIncumbentFinanceState(
  state: Readonly<IncumbentFinanceState>,
  rules: IncumbentFinanceRules,
): void {
  requireRules(rules);
  if (state.stage !== 'public-incumbent') {
    throw new Error('Incumbent finance stage must be public-incumbent.');
  }
  if (state.approvalDecisionDelayDays !== rules.approvalDecisionDelayDays) {
    throw new Error('Incumbent approval decision delay must match resolved rules.');
  }
  if (state.obligations.length > rules.maximumObligations) {
    throw new RangeError('Incumbent obligations exceed their maximum.');
  }
  if (
    JSON.stringify(state.obligations) !== JSON.stringify(rules.openingObligations)
  ) {
    throw new Error('Incumbent obligations must match resolved rules.');
  }
  requireFiniteNonnegative(
    'incumbent approved capital budget',
    state.capitalBudget.approvedAmount,
  );
  requireFiniteNonnegative(
    'incumbent committed capital',
    state.capitalBudget.committedAmount,
  );
  if (state.capitalBudget.approvedAmount > rules.maximumCapitalBudget) {
    throw new RangeError('Incumbent approved capital budget exceeds its maximum.');
  }
  if (state.capitalBudget.committedAmount > state.capitalBudget.approvedAmount) {
    throw new RangeError('Incumbent committed capital exceeds the approved budget.');
  }
  requireNonnegativeSafeInteger(
    'incumbent capital-budget approval day',
    state.capitalBudget.approvedDay,
  );
  requireNonnegativeSafeInteger('incumbent last settled day', state.lastSettledDay);
  requirePositiveSafeInteger(
    'incumbent budget-request sequence',
    state.nextBudgetRequestSequence,
  );
  if (state.nextBudgetRequestSequence > rules.maximumBudgetRequestSequence + 1) {
    throw new RangeError('Incumbent budget-request sequence exceeds its maximum.');
  }
  if (state.commitments.length > rules.maximumCommitments) {
    throw new RangeError('Incumbent commitments exceed their maximum.');
  }
  const committedProgramIds = new Set<string>();
  let committedTotal = 0;
  for (const commitment of state.commitments) {
    if (commitment.programId.trim() === '') {
      throw new Error('Incumbent program commitment ID must be non-empty.');
    }
    if (committedProgramIds.has(commitment.programId)) {
      throw new Error(`Duplicate incumbent program commitment: ${commitment.programId}`);
    }
    committedProgramIds.add(commitment.programId);
    requireNonnegativeSafeInteger(
      `${commitment.programId} commitment day`,
      commitment.committedDay,
    );
    requireFiniteNonnegative(
      `${commitment.programId} commitment amount`,
      commitment.amount,
    );
    committedTotal += commitment.amount;
  }
  if (committedTotal !== state.capitalBudget.committedAmount) {
    throw new Error('Incumbent commitment rows must equal committed capital.');
  }
  const pending = state.pendingBudgetRequest;
  if (pending) {
    if (pending.id !== `capital-budget-request-${String(state.nextBudgetRequestSequence - 1).padStart(6, '0')}`) {
      throw new Error('Incumbent pending budget-request ID is not canonical.');
    }
    requirePositiveSafeInteger('incumbent request day', pending.requestedDay);
    requirePositiveSafeInteger('incumbent decision day', pending.decisionDay);
    if (pending.decisionDay !== pending.requestedDay + rules.approvalDecisionDelayDays) {
      throw new Error('Incumbent decision day must use the resolved delay.');
    }
    requireFiniteNonnegative('incumbent requested budget amount', pending.amount);
    if (pending.amount <= 0 || pending.amount > rules.maximumBudgetRequestAmount) {
      throw new RangeError('Incumbent requested budget amount is outside its bounds.');
    }
  }
}

export function createIncumbentFinanceState(
  input: CreateIncumbentFinanceStateInput,
): IncumbentFinanceState {
  requireRules(input.rules);
  const state: IncumbentFinanceState = {
    stage: 'public-incumbent',
    obligations: input.rules.openingObligations.map((obligation) => ({
      ...obligation,
    })),
    approvalDecisionDelayDays: input.rules.approvalDecisionDelayDays,
    capitalBudget: {
      approvedAmount: input.rules.openingApprovedCapitalBudget,
      committedAmount: 0,
      approvedDay: 0,
    },
    commitments: [],
    nextBudgetRequestSequence: 1,
    lastSettledDay: 0,
  };
  assertValidIncumbentFinanceState(state, input.rules);
  return deepFreeze(state);
}

export function requestIncumbentCapitalBudget(
  input: RequestIncumbentCapitalBudgetInput,
): IncumbentFinanceState {
  assertValidIncumbentFinanceState(input.state, input.rules);
  requirePositiveSafeInteger('incumbent budget-request day', input.day);
  requireFiniteNonnegative('incumbent budget-request amount', input.amount);
  if (input.amount <= 0 || input.amount > input.rules.maximumBudgetRequestAmount) {
    throw new RangeError('Incumbent budget-request amount is outside its bounds.');
  }
  if (input.state.pendingBudgetRequest) {
    throw new Error('Incumbent already has a pending capital-budget request.');
  }
  if (input.state.nextBudgetRequestSequence > input.rules.maximumBudgetRequestSequence) {
    throw new RangeError('Incumbent budget-request sequence is exhausted.');
  }
  if (
    input.state.capitalBudget.approvedAmount + input.amount >
    input.rules.maximumCapitalBudget
  ) {
    throw new RangeError('Incumbent budget request exceeds the maximum capital budget.');
  }
  const sequence = input.state.nextBudgetRequestSequence;
  return deepFreeze({
    ...cloneState(input.state),
    pendingBudgetRequest: {
      id: `capital-budget-request-${String(sequence).padStart(6, '0')}`,
      requestedDay: input.day,
      decisionDay: input.day + input.rules.approvalDecisionDelayDays,
      amount: input.amount,
    },
    nextBudgetRequestSequence: sequence + 1,
  });
}

export function settleIncumbentFinanceDay(
  input: SettleIncumbentFinanceDayInput,
): SettleIncumbentFinanceDayResult {
  assertValidIncumbentFinanceState(input.state, input.rules);
  requirePositiveSafeInteger('incumbent settlement day', input.day);
  requireFinite('incumbent cash before settlement', input.cashBefore);
  if (input.day <= input.state.lastSettledDay) {
    throw new RangeError('Incumbent finance day must advance monotonically.');
  }
  const cashContributions: IncumbentFinanceContribution[] = [
    ...input.rules.operatingCashFlows.map((flow) => ({
      source: `operating-cash:${flow.id}`,
      label: flow.label,
      amount: flow.amountPerDay,
    })),
    ...input.state.obligations.map((obligation) => ({
      source: `obligation:${obligation.id}`,
      label: obligation.label,
      amount: -obligation.amountPerDay,
    })),
  ];
  const operatingCashTrace = trace(
    'operating-cash',
    input.cashBefore,
    cashContributions,
  );
  const pending = input.state.pendingBudgetRequest;
  const approves = pending !== undefined && pending.decisionDay <= input.day;
  const capitalBudgetTrace = approves
    ? trace('approved-capital-budget', input.state.capitalBudget.approvedAmount, [
        {
          source: `capital-budget-approval:${pending.id}`,
          label: `Approved capital budget request ${pending.id}`,
          amount: pending.amount,
        },
      ])
    : undefined;
  const state: IncumbentFinanceState = {
    ...cloneState(input.state),
    lastSettledDay: input.day,
    ...(approves
      ? {
          capitalBudget: {
            ...input.state.capitalBudget,
            approvedAmount: capitalBudgetTrace!.after,
            approvedDay: input.day,
          },
          pendingBudgetRequest: undefined,
        }
      : {}),
  };
  assertValidIncumbentFinanceState(state, input.rules);
  return deepFreeze({
    state,
    operatingCashTrace,
    ...(capitalBudgetTrace ? { capitalBudgetTrace } : {}),
    ...(approves ? { approvedRequestId: pending.id } : {}),
  });
}

export function commitIncumbentProgramSpend(
  input: CommitIncumbentProgramSpendInput,
): CommitIncumbentProgramSpendResult {
  assertValidIncumbentFinanceState(input.state, input.rules);
  requireNonnegativeSafeInteger('incumbent program commitment day', input.day);
  requireFiniteNonnegative('incumbent program commitment amount', input.amount);
  requireFinite(
    'incumbent available operating cash',
    input.availableOperatingCash,
  );
  if (input.programId.trim() === '' || input.amount <= 0) {
    throw new RangeError('Incumbent program ID and spend amount must be positive.');
  }
  const reject = (
    reason: IncumbentProgramSpendRejection,
  ): CommitIncumbentProgramSpendResult =>
    deepFreeze({ status: 'rejected', reason, state: cloneState(input.state) });
  const existingCommitment = input.state.commitments.find(
    ({ programId }) => programId === input.programId,
  );
  if (!existingCommitment && input.state.commitments.length >= input.rules.maximumCommitments) {
    throw new RangeError('Incumbent commitments exceed their maximum.');
  }
  const availableBudget =
    input.state.capitalBudget.approvedAmount -
    input.state.capitalBudget.committedAmount;
  if (input.amount > availableBudget) return reject('capital-budget-exceeded');
  if (input.amount > Math.max(0, input.availableOperatingCash)) {
    return reject('operating-cash-insufficient');
  }
  const committedCapitalTrace = trace(
    'committed-capital',
    input.state.capitalBudget.committedAmount,
    [
      {
        source: `capital-program:${input.programId}`,
        label: `${input.programId} capital commitment`,
        amount: input.amount,
      },
    ],
  );
  const state: IncumbentFinanceState = {
    ...cloneState(input.state),
    capitalBudget: {
      ...input.state.capitalBudget,
      committedAmount: committedCapitalTrace.after,
    },
    commitments: existingCommitment
      ? input.state.commitments.map((commitment) =>
          commitment.programId === input.programId
            ? {
                ...commitment,
                amount: commitment.amount + input.amount,
              }
            : { ...commitment },
        )
      : [
          ...input.state.commitments.map((commitment) => ({ ...commitment })),
          {
            programId: input.programId,
            committedDay: input.day,
            amount: input.amount,
          },
        ],
  };
  assertValidIncumbentFinanceState(state, input.rules);
  return deepFreeze({
    status: 'accepted',
    state,
    committedCapitalTrace,
    authorizedAmount: input.amount,
  });
}

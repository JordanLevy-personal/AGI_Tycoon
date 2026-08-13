import { describe, expect, it } from 'vitest';
import type {
  IncumbentFinanceMetricTrace,
  IncumbentFinanceState,
} from '../../src/engine/company/contracts';
import type { ActorResearchTalentFinanceDay } from '../../src/engine/types';
import {
  createTelemetryCheckpoint,
  buildTelemetryDelta,
  restoreTelemetryCursor,
  telemetryCheckpointExceedsSession,
  type TelemetryCursor,
  type TelemetrySessionInput,
} from '../../src/telemetry/payload';
import { createTelemetryEnvelope } from '../../src/telemetry/envelope';
import { mergeTelemetryExportEnvelopes } from '../../src/telemetry/export';
import {
  createResearchTalentFinanceTelemetry,
  mapActorResearchTalentFinanceDayToTelemetry,
} from '../../src/telemetry/researchTalentFinance';

const OPERATING_TRACE: IncumbentFinanceMetricTrace = {
  metric: 'operating-cash',
  before: 80_000_000,
  contributions: [
    {
      source: 'operating-cash:legacy-products',
      label: 'Legacy product revenue',
      amount: 250_000,
    },
    {
      source: 'obligation:legacy-support',
      label: 'Legacy product support',
      amount: -45_000,
    },
    {
      source: 'obligation:public-company-base',
      label: 'Public company base',
      amount: -30_000,
    },
    {
      source: 'obligation:infrastructure',
      label: 'Infrastructure obligations',
      amount: -25_000,
    },
  ],
  after: 80_150_000,
};

const APPROVAL_TRACE: IncumbentFinanceMetricTrace = {
  metric: 'approved-capital-budget',
  before: 15_000_000,
  contributions: [
    {
      source: 'capital-budget-approval:capital-budget-request-000001',
      label: 'Approved capital budget request capital-budget-request-000001',
      amount: 10_000_000,
    },
  ],
  after: 25_000_000,
};

const COMMITMENT_TRACE: IncumbentFinanceMetricTrace = {
  metric: 'committed-capital',
  before: 0,
  contributions: [
    {
      source: 'capital-program:enterpriseai-research-000001',
      label: 'enterpriseai-research-000001 capital commitment',
      amount: 100_000,
    },
  ],
  after: 100_000,
};

function incumbentState(
  overrides: Partial<IncumbentFinanceState> = {},
): IncumbentFinanceState {
  return {
    stage: 'public-incumbent',
    obligations: [
      {
        id: 'legacy-support',
        label: 'Legacy product support',
        amountPerDay: 45_000,
      },
      {
        id: 'public-company-base',
        label: 'Public company base',
        amountPerDay: 30_000,
      },
      {
        id: 'infrastructure',
        label: 'Infrastructure obligations',
        amountPerDay: 25_000,
      },
    ],
    approvalDecisionDelayDays: 30,
    capitalBudget: {
      approvedAmount: 25_000_000,
      committedAmount: 100_000,
      approvedDay: 31,
    },
    commitments: [
      {
        programId: 'enterpriseai-research-000001',
        committedDay: 31,
        amount: 100_000,
      },
    ],
    nextBudgetRequestSequence: 2,
    lastSettledDay: 31,
    ...overrides,
  };
}

function exactTrace(trace: IncumbentFinanceMetricTrace): void {
  expect(
    trace.before +
      trace.contributions.reduce((sum, contribution) => {
        return sum + contribution.amount;
      }, 0),
  ).toBe(trace.after);
}

function actorDay(
  day: number,
  state: IncumbentFinanceState,
  events: NonNullable<
    ActorResearchTalentFinanceDay['incumbentFinance']
  >['events'],
): ActorResearchTalentFinanceDay {
  return {
    day,
    actorId: 'enterpriseai',
    actorKind: 'rival',
    cash: 80_150_000,
    valuation: 2_000_000_000,
    ownershipFraction: 1,
    incumbentFinance: { state, events },
  };
}

const BASE_CURSOR: TelemetryCursor = {
  days: 0,
  actions: 0,
  events: 0,
  reports: 0,
  rivalDecisions: 0,
  modelLabEvents: 0,
  modelPerceptionUpdates: 0,
  cohortDailyStates: 0,
  userFlows: 0,
  dataPolicyOutcomes: 0,
  corpusSliceStates: 0,
  syntheticSettlements: 0,
  researchProgramDays: 0,
  researchEffectApplications: 0,
  talentDomainStates: 0,
  fundingEvents: 0,
  capitalSnapshots: 0,
  incumbentFinanceEvents: 0,
  incumbentFinanceSnapshots: 0,
};

function telemetrySession(): TelemetrySessionInput {
  const mapped = mapActorResearchTalentFinanceDayToTelemetry(
    actorDay(31, incumbentState(), [
      {
        kind: 'obligations-settled',
        actorId: 'enterpriseai',
        day: 31,
        amount: 100_000,
        operatingCashTrace: OPERATING_TRACE,
      },
      {
        kind: 'budget-approved',
        actorId: 'enterpriseai',
        day: 31,
        requestId: 'capital-budget-request-000001',
        amount: 10_000_000,
        capitalBudgetTrace: APPROVAL_TRACE,
      },
    ]),
  );
  return {
    runId: 'v07-incumbent-finance-payload',
    startedAt: '2026-08-13T18:00:00.000Z',
    seed: 70_731,
    rulesetId: 'v0.7.0',
    difficultyId: 'challenger',
    eventMode: 'off',
    guidanceFocusHistory: [],
    days: [],
    actions: [],
    events: [],
    reports: [],
    rivalDecisions: [],
    modelLabEvents: [],
    modelPerceptionUpdates: [],
    cohortDailyStates: [],
    userFlows: [],
    dataPolicyOutcomes: [],
    corpusSliceStates: [],
    syntheticSettlements: [],
    researchProgramDays: [],
    researchEffectApplications: [],
    talentDomainStates: [],
    fundingEvents: [],
    capitalSnapshots: [],
    incumbentFinanceEvents: [
      ...mapped.incumbentFinanceEvents,
      {
        ...structuredClone(mapped.incumbentFinanceEvents[0]!),
        day: 32,
      },
    ],
    incumbentFinanceSnapshots: [
      ...mapped.incumbentFinanceSnapshots,
      {
        ...structuredClone(mapped.incumbentFinanceSnapshots[0]!),
        day: 32,
      },
    ],
  };
}

describe('schema-5 public-incumbent telemetry', () => {
  it('maps each authority event once with exact traces and a detached material snapshot', () => {
    const state = incumbentState({
      pendingBudgetRequest: {
        id: 'capital-budget-request-000002',
        requestedDay: 31,
        decisionDay: 61,
        amount: 5_000_000,
      },
    });
    const source = actorDay(31, state, [
      {
        kind: 'budget-requested',
        actorId: 'enterpriseai',
        day: 31,
        request: state.pendingBudgetRequest!,
        amount: 5_000_000,
      },
      {
        kind: 'budget-approved',
        actorId: 'enterpriseai',
        day: 31,
        requestId: 'capital-budget-request-000001',
        amount: 10_000_000,
        capitalBudgetTrace: APPROVAL_TRACE,
      },
      {
        kind: 'obligations-settled',
        actorId: 'enterpriseai',
        day: 31,
        amount: 100_000,
        operatingCashTrace: OPERATING_TRACE,
      },
      {
        kind: 'program-commitment-accepted',
        actorId: 'enterpriseai',
        day: 31,
        programId: 'enterpriseai-research-000001',
        amount: 100_000,
        committedCapitalTrace: COMMITMENT_TRACE,
      },
      {
        kind: 'program-commitment-rejected',
        actorId: 'enterpriseai',
        day: 31,
        programId: 'enterpriseai-research-000002',
        amount: 200_000,
        reason: 'capital-budget-exceeded',
      },
    ]);
    const original = structuredClone(source);

    const mapped = mapActorResearchTalentFinanceDayToTelemetry(source);

    expect(mapped.incumbentFinanceEvents).toEqual([
      {
        day: 31,
        actorId: 'enterpriseai',
        actorKind: 'rival',
        kind: 'budget-requested',
        amount: 5_000_000,
        request: state.pendingBudgetRequest,
      },
      {
        day: 31,
        actorId: 'enterpriseai',
        actorKind: 'rival',
        kind: 'budget-approved',
        amount: 10_000_000,
        requestId: 'capital-budget-request-000001',
        capitalBudgetTrace: APPROVAL_TRACE,
      },
      {
        day: 31,
        actorId: 'enterpriseai',
        actorKind: 'rival',
        kind: 'obligations-settled',
        amount: 100_000,
        operatingCashTrace: OPERATING_TRACE,
      },
      {
        day: 31,
        actorId: 'enterpriseai',
        actorKind: 'rival',
        kind: 'program-commitment-accepted',
        amount: 100_000,
        programId: 'enterpriseai-research-000001',
        committedCapitalTrace: COMMITMENT_TRACE,
      },
      {
        day: 31,
        actorId: 'enterpriseai',
        actorKind: 'rival',
        kind: 'program-commitment-rejected',
        amount: 200_000,
        programId: 'enterpriseai-research-000002',
        reason: 'capital-budget-exceeded',
      },
    ]);
    expect(
      mapped.incumbentFinanceEvents.filter(
        ({ kind }) => kind === 'obligations-settled',
      ),
    ).toHaveLength(1);
    exactTrace(
      mapped.incumbentFinanceEvents[1]!.capitalBudgetTrace!,
    );
    exactTrace(
      mapped.incumbentFinanceEvents[2]!.operatingCashTrace!,
    );
    exactTrace(
      mapped.incumbentFinanceEvents[3]!.committedCapitalTrace!,
    );
    expect(mapped.incumbentFinanceSnapshots).toEqual([
      {
        day: 31,
        actorId: 'enterpriseai',
        actorKind: 'rival',
        cash: 80_150_000,
        valuation: 2_000_000_000,
        stage: 'public-incumbent',
        approvalDecisionDelayDays: 30,
        capitalBudget: state.capitalBudget,
        availableCapitalBudget: 24_900_000,
        pendingBudgetRequest: state.pendingBudgetRequest,
        obligations: state.obligations,
        obligationsPerDay: 100_000,
        commitments: state.commitments,
        nextBudgetRequestSequence: 2,
        lastSettledDay: 31,
      },
    ]);
    expect(mapped.incumbentFinanceEvents[0]).not.toBe(
      source.incumbentFinance!.events[0],
    );
    expect(mapped.incumbentFinanceSnapshots[0]!.capitalBudget).not.toBe(
      state.capitalBudget,
    );
    expect(source).toEqual(original);
  });

  it('keeps snapshots sparse when only lastSettledDay or an existing commitment total changes', () => {
    const state = incumbentState({
      capitalBudget: {
        approvedAmount: 25_000_000,
        committedAmount: 200_000,
        approvedDay: 31,
      },
      commitments: [
        {
          programId: 'enterpriseai-research-000001',
          committedDay: 31,
          amount: 200_000,
        },
      ],
      lastSettledDay: 32,
    });
    const mapped = mapActorResearchTalentFinanceDayToTelemetry(
      actorDay(32, state, [
        {
          kind: 'obligations-settled',
          actorId: 'enterpriseai',
          day: 32,
          amount: 100_000,
          operatingCashTrace: {
            ...OPERATING_TRACE,
            before: OPERATING_TRACE.after,
            after: OPERATING_TRACE.after + 150_000,
          },
        },
        {
          kind: 'program-commitment-accepted',
          actorId: 'enterpriseai',
          day: 32,
          programId: 'enterpriseai-research-000001',
          amount: 100_000,
          committedCapitalTrace: {
            ...COMMITMENT_TRACE,
            before: 100_000,
            after: 200_000,
          },
        },
      ]),
    );

    expect(mapped.incumbentFinanceEvents).toHaveLength(2);
    expect(mapped.incumbentFinanceSnapshots).toEqual([]);
  });

  it('emits one opening snapshot on the first settled incumbent day', () => {
    const state = incumbentState({
      capitalBudget: {
        approvedAmount: 15_000_000,
        committedAmount: 0,
        approvedDay: 0,
      },
      commitments: [],
      nextBudgetRequestSequence: 1,
      lastSettledDay: 1,
    });
    const mapped = mapActorResearchTalentFinanceDayToTelemetry(
      actorDay(1, state, [
        {
          kind: 'obligations-settled',
          actorId: 'enterpriseai',
          day: 1,
          amount: 100_000,
          operatingCashTrace: OPERATING_TRACE,
        },
      ]),
    );

    expect(mapped.incumbentFinanceSnapshots).toHaveLength(1);
  });

  it('sequences, restores, detects gaps, and merges both streams by absolute cursor', () => {
    const session = telemetrySession() as TelemetrySessionInput & {
      incumbentFinanceEvents: Array<Record<string, unknown>>;
      incumbentFinanceSnapshots: Array<Record<string, unknown>>;
    };
    const withBase = {
      ...session,
      recoveryBaseCursor: {
        ...BASE_CURSOR,
        incumbentFinanceEvents: 10,
        incumbentFinanceSnapshots: 4,
      },
    };
    const delta = buildTelemetryDelta(withBase, BASE_CURSOR);

    expect(delta.payload.incumbentFinanceEvents?.map(({ seq }) => seq)).toEqual([
      10,
      11,
      12,
    ]);
    expect(
      delta.payload.incumbentFinanceSnapshots?.map(({ seq }) => seq),
    ).toEqual([4, 5]);
    expect(delta.cursor).toMatchObject({
      incumbentFinanceEvents: 13,
      incumbentFinanceSnapshots: 6,
    });

    const checkpoint = createTelemetryCheckpoint(session.runId, {
      ...delta.cursor,
      incumbentFinanceSnapshots: 7,
    });
    expect(telemetryCheckpointExceedsSession(withBase, checkpoint)).toBe(true);
    expect(restoreTelemetryCursor(withBase, checkpoint)).toMatchObject({
      incumbentFinanceEvents: 13,
      incumbentFinanceSnapshots: 6,
    });

    const remoteSession = telemetrySession() as TelemetrySessionInput & {
      incumbentFinanceEvents: Array<Record<string, unknown>>;
      incumbentFinanceSnapshots: Array<Record<string, unknown>>;
    };
    remoteSession.incumbentFinanceEvents = remoteSession.incumbentFinanceEvents.slice(0, 1);
    remoteSession.incumbentFinanceSnapshots = remoteSession.incumbentFinanceSnapshots.slice(0, 1);
    const remote = buildTelemetryDelta(remoteSession, BASE_CURSOR);
    const localSession = telemetrySession() as typeof remoteSession;
    localSession.incumbentFinanceEvents = localSession.incumbentFinanceEvents.slice(1);
    localSession.incumbentFinanceSnapshots = localSession.incumbentFinanceSnapshots.slice(1);
    localSession.recoveryBaseCursor = {
      ...BASE_CURSOR,
      incumbentFinanceEvents: 1,
      incumbentFinanceSnapshots: 1,
    };
    const local = buildTelemetryDelta(localSession, BASE_CURSOR);
    const merged = mergeTelemetryExportEnvelopes(
      createTelemetryEnvelope(remote.payload),
      createTelemetryEnvelope(local.payload),
    );

    expect(merged.payload.incumbentFinanceEvents?.map(({ seq }) => seq)).toEqual([
      0,
      1,
      2,
    ]);
    expect(
      merged.payload.incumbentFinanceSnapshots?.map(({ seq }) => seq),
    ).toEqual([0, 1]);
  });

  it('initializes both streams and keeps schema-four envelopes sparse', () => {
    expect(createResearchTalentFinanceTelemetry()).toMatchObject({
      incumbentFinanceEvents: [],
      incumbentFinanceSnapshots: [],
    });
    const current = telemetrySession();
    const {
      incumbentFinanceEvents: _incumbentFinanceEvents,
      incumbentFinanceSnapshots: _incumbentFinanceSnapshots,
      ...schema4Payload
    } = current as TelemetrySessionInput & {
      incumbentFinanceEvents: unknown[];
      incumbentFinanceSnapshots: unknown[];
    };
    const envelope = {
      schemaVersion: 4,
      gameVersion: '0.6.0-alpha.1',
      runId: schema4Payload.runId,
      rulesetId: 'v0.6.0',
      difficultyId: schema4Payload.difficultyId,
      payload: { ...schema4Payload, rulesetId: 'v0.6.0' },
    };
    const source = structuredClone(envelope);
    const merged = mergeTelemetryExportEnvelopes(source, source);

    expect(source).toEqual(envelope);
    expect(merged.schemaVersion).toBe(4);
    expect(merged.payload).not.toHaveProperty('incumbentFinanceEvents');
    expect(merged.payload).not.toHaveProperty('incumbentFinanceSnapshots');
  });
});

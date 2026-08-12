import { createRequire } from 'node:module';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createTelemetryStore,
  type TelemetryDatabase,
} from '../../telemetry/plugin';
import { CURRENT_RULESET_ID } from '../../src/engine/core/rules';
import {
  createTelemetryEnvelope,
  decodeTelemetryEnvelope,
} from '../../src/telemetry/envelope';
import {
  buildTelemetryDelta,
  type TelemetryCursor,
  type TelemetryModelLabEvent,
  type TelemetrySessionInput,
} from '../../src/telemetry/payload';
import {
  GAME_VERSION,
  TELEMETRY_SCHEMA_VERSION,
} from '../../src/version';
import legacyV04TelemetryFixture from '../fixtures/telemetry/v0.4.0-alpha.1.json';

type Row = Record<string, unknown>;

interface TestStatement {
  run(...params: unknown[]): void;
  all(...params: unknown[]): Row[];
  get(...params: unknown[]): Row | undefined;
}

interface TestDatabase extends TelemetryDatabase {
  prepare(sql: string): TestStatement;
}

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3') as new (
  filename: string,
) => TestDatabase;

const knowledgePlan = {
  kind: 'training-plan-created',
  day: 3,
  actorId: 'player',
  actorKind: 'player',
  trainingRunId: 'pt-1',
  runSequence: 1,
  plan: {
    planId: 'player-balanced-1',
    architectureId: 'audited-dense',
    parameterCountB: 18,
    tokenBudgetB: 360,
    computeBudgetGpuDays: 2_400,
    dataset: {
      slices: [
        { corpusId: 'public-web', tokensB: 260 },
        { corpusId: 'scientific-corpus', tokensB: 100 },
      ],
      totalTokensB: 360,
      syntheticShare: 0,
    },
    objectiveWeights: {
      knowledge: 0.45,
      reasoning: 0.3,
      coding: 0.1,
      alignment: 0.15,
    },
    allocationPolicyId: 'weighted-idle',
  },
  allocationSharePercent: 65,
} as const satisfies TelemetryModelLabEvent;

const knowledgeCheckpoint = {
  kind: 'training-checkpoint',
  day: 8,
  actorId: 'player',
  actorKind: 'player',
  trainingRunId: 'pt-1',
  runSequence: 1,
  checkpoint: {
    progress: 0.25,
    investedGpuDays: 600,
    loss: 2.41,
    projectedBenchmarks: {
      knowledge: 48,
      reasoning: 45,
      coding: 38,
      alignment: 46,
    },
  },
  projection: {
    p10: { knowledge: 45, reasoning: 42, coding: 35, alignment: 43 },
    p50: { knowledge: 50, reasoning: 47, coding: 40, alignment: 48 },
    p90: { knowledge: 55, reasoning: 52, coding: 45, alignment: 53 },
    confidence: 0.8,
  },
} as const satisfies TelemetryModelLabEvent;

const knowledgeCompletion = {
  kind: 'training-completed',
  day: 22,
  actorId: 'player',
  actorKind: 'player',
  trainingRunId: 'pt-1',
  runSequence: 1,
  modelId: 'model-2',
  realization: {
    seed: 5050,
    variationByBenchmark: {
      knowledge: 0.012,
      reasoning: -0.008,
      coding: 0.025,
      alignment: -0.004,
    },
  },
  benchmarks: {
    knowledge: 50.6,
    reasoning: 46.624,
    coding: 41,
    alignment: 47.808,
  },
  traits: [
    {
      id: 'auditable',
      strength: 1.08,
      segmentFactors: {
        developers: 1,
        enterprise: 1.12,
        massMarket: 0.98,
      },
    },
  ],
  earnedPerceptions: {
    reliability: 0.04,
    steerability: 0.02,
    priceFairness: 0,
  },
} as const satisfies TelemetryModelLabEvent;

const rivalPlan = {
  ...knowledgePlan,
  day: 4,
  actorId: 'rival-cheap',
  actorKind: 'rival',
  trainingRunId: 'rival-cheap-pt-7',
  runSequence: 7,
  plan: {
    ...knowledgePlan.plan,
    planId: 'cheap-efficient-7',
    architectureId: 'efficient-moe',
    parameterCountB: 8,
    tokenBudgetB: 180,
    dataset: {
      slices: [{ corpusId: 'public-web', tokensB: 180 }],
      totalTokensB: 180,
      syntheticShare: 0,
    },
    objectiveWeights: {
      knowledge: 0.2,
      reasoning: 0.15,
      coding: 0.25,
      alignment: 0.4,
    },
  },
  allocationSharePercent: 40,
} as const satisfies TelemetryModelLabEvent;

const rivalCheckpoint = {
  ...knowledgeCheckpoint,
  day: 9,
  actorId: 'rival-cheap',
  actorKind: 'rival',
  trainingRunId: 'rival-cheap-pt-7',
  runSequence: 7,
} as const satisfies TelemetryModelLabEvent;

const rivalCompletion = {
  ...knowledgeCompletion,
  day: 19,
  actorId: 'rival-cheap',
  actorKind: 'rival',
  trainingRunId: 'rival-cheap-pt-7',
  runSequence: 7,
  modelId: 'rival-cheap-model-4',
} as const satisfies TelemetryModelLabEvent;

const modelLabEvents: TelemetryModelLabEvent[] = [
  knowledgePlan,
  rivalPlan,
  knowledgeCheckpoint,
  rivalCheckpoint,
  rivalCompletion,
  knowledgeCompletion,
];

type CurrentSession = TelemetrySessionInput & {
  rulesetId: string;
  difficultyId: 'challenger';
  modelLabEvents: TelemetryModelLabEvent[];
};

function makeSession(runId = 'model-lab-wire'): CurrentSession {
  return {
    runId,
    startedAt: '2026-08-12T18:00:00.000Z',
    seed: 5050,
    rulesetId: CURRENT_RULESET_ID,
    difficultyId: 'challenger',
    eventMode: 'off',
    guidanceFocusHistory: [],
    days: [],
    actions: [],
    events: [],
    reports: [],
    rivalDecisions: [],
    modelLabEvents: structuredClone(modelLabEvents),
  };
}

function emptyCursor(): TelemetryCursor {
  return {
    days: 0,
    actions: 0,
    events: 0,
    reports: 0,
    rivalDecisions: 0,
    modelLabEvents: 0,
  };
}

describe('v0.5 model-laboratory telemetry contract', () => {
  it('publishes a new v0.5 build, ruleset, and telemetry schema identity', () => {
    expect({
      gameVersion: GAME_VERSION,
      rulesetId: CURRENT_RULESET_ID,
      telemetrySchemaVersion: TELEMETRY_SCHEMA_VERSION,
    }).toEqual({
      gameVersion: '0.5.0-alpha.1',
      rulesetId: 'v0.5.0',
      telemetrySchemaVersion: 3,
    });
  });

  it('emits raw player and rival plan, checkpoint, and completion records', () => {
    const session = makeSession();
    const snapshot = structuredClone(session);

    const delta = buildTelemetryDelta(session, emptyCursor());

    expect(delta.payload.modelLabEvents).toEqual(
      modelLabEvents.map((event, seq) => ({ ...event, seq })),
    );
    expect(delta.payload.modelLabEvents?.map((event) => [
      event.actorId,
      event.actorKind,
      event.trainingRunId,
      event.runSequence,
    ])).toEqual([
      ['player', 'player', 'pt-1', 1],
      ['rival-cheap', 'rival', 'rival-cheap-pt-7', 7],
      ['player', 'player', 'pt-1', 1],
      ['rival-cheap', 'rival', 'rival-cheap-pt-7', 7],
      ['rival-cheap', 'rival', 'rival-cheap-pt-7', 7],
      ['player', 'player', 'pt-1', 1],
    ]);
    expect(delta.payload.modelLabEvents).not.toBe(session.modelLabEvents);
    expect(delta.payload.modelLabEvents?.[0]).not.toBe(session.modelLabEvents[0]);
    expect(session).toEqual(snapshot);
  });

  it('uses a separate cursor so every rich record is sent exactly once', () => {
    const session = makeSession();
    const first = buildTelemetryDelta(session, emptyCursor());

    expect(first.cursor.modelLabEvents).toBe(modelLabEvents.length);
    expect(buildTelemetryDelta(session, first.cursor).payload.modelLabEvents).toEqual([]);

    session.modelLabEvents.push({
      ...knowledgeCheckpoint,
      day: 23,
      checkpoint: {
        ...knowledgeCheckpoint.checkpoint,
        progress: 0.5,
        investedGpuDays: 1_200,
        loss: 1.87,
      },
    });
    const next = buildTelemetryDelta(session, first.cursor);

    expect(next.payload.modelLabEvents).toEqual([
      { ...session.modelLabEvents.at(-1), seq: modelLabEvents.length },
    ]);
  });

  it('decodes schema 2 without inventing model-laboratory records', () => {
    const source = structuredClone(legacyV04TelemetryFixture);
    const snapshot = structuredClone(source);

    const decoded = decodeTelemetryEnvelope(source);

    expect(decoded).toMatchObject({
      schemaVersion: 2,
      gameVersion: '0.4.0-alpha.1',
      rulesetId: 'v0.4.0',
      difficultyId: 'challenger',
    });
    expect(Object.hasOwn(decoded.payload, 'modelLabEvents')).toBe(false);
    expect(source).toEqual(snapshot);
  });

  describe('SQLite rows', () => {
    let db: TestDatabase;
    let store: ReturnType<typeof createTelemetryStore>;

    beforeEach(() => {
      db = new Database(':memory:');
      store = createTelemetryStore(db);
    });

    it('persists one idempotent, actor-keyed row for each rich record', () => {
      const delta = buildTelemetryDelta(makeSession(), emptyCursor());
      const envelope = createTelemetryEnvelope(delta.payload);

      store.writeSession(envelope);
      store.writeSession(envelope);

      const rows = db.prepare(
        'SELECT * FROM model_lab_events ORDER BY seq',
      ).all();
      expect(rows).toHaveLength(modelLabEvents.length);
      expect(rows.map((row) => ({
        seq: row.seq,
        kind: row.kind,
        actorId: row.actor_id,
        actorKind: row.actor_kind,
        trainingRunId: row.training_run_id,
        runSequence: row.run_sequence,
        modelId: row.model_id,
      }))).toEqual([
        {
          seq: 0,
          kind: 'training-plan-created',
          actorId: 'player',
          actorKind: 'player',
          trainingRunId: 'pt-1',
          runSequence: 1,
          modelId: null,
        },
        {
          seq: 1,
          kind: 'training-plan-created',
          actorId: 'rival-cheap',
          actorKind: 'rival',
          trainingRunId: 'rival-cheap-pt-7',
          runSequence: 7,
          modelId: null,
        },
        {
          seq: 2,
          kind: 'training-checkpoint',
          actorId: 'player',
          actorKind: 'player',
          trainingRunId: 'pt-1',
          runSequence: 1,
          modelId: null,
        },
        {
          seq: 3,
          kind: 'training-checkpoint',
          actorId: 'rival-cheap',
          actorKind: 'rival',
          trainingRunId: 'rival-cheap-pt-7',
          runSequence: 7,
          modelId: null,
        },
        {
          seq: 4,
          kind: 'training-completed',
          actorId: 'rival-cheap',
          actorKind: 'rival',
          trainingRunId: 'rival-cheap-pt-7',
          runSequence: 7,
          modelId: 'rival-cheap-model-4',
        },
        {
          seq: 5,
          kind: 'training-completed',
          actorId: 'player',
          actorKind: 'player',
          trainingRunId: 'pt-1',
          runSequence: 1,
          modelId: 'model-2',
        },
      ]);
      expect(rows.map((row) => JSON.parse(String(row.record)))).toEqual(
        delta.payload.modelLabEvents,
      );
    });
  });
});

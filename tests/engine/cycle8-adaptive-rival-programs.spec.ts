import { describe, expect, it } from 'vitest';
import {
  DAYS_PER_QUARTER,
  GAME_LENGTH_QUARTERS,
} from '../../src/engine/constants';
import { runDay } from '../../src/engine/simulation';
import { createInitialState, normalizeRival } from '../../src/engine/state';
import type {
  ActorActionOutcome,
  GameState,
  Rival,
  RivalDecisionState,
  RivalStrategy,
} from '../../src/engine/types';
import { makeLegacyRival } from './fixtures';

const ADAPTIVE_SEED = 20_260_728;
const BASELINE_DAYS = 100;

type AdaptiveMarketResponse = {
  summary: string;
  evidence: string;
  evidenceDay: number;
};

type AdaptiveDecisionState = RivalDecisionState & {
  activeProgram?: RivalStrategy;
  lastPivotDay?: number;
  lastResponseRuleId?: string;
  marketMemory?: Array<{ day: number }>;
  marketResponse?: AdaptiveMarketResponse;
};

type AdaptiveRival = Rival & {
  decision: AdaptiveDecisionState;
};

type TracedAction = ActorActionOutcome & {
  day: number;
  beforeTrust: number;
  afterTrust: number;
  activeProgram?: RivalStrategy;
};

type BaselineRun = {
  initialCore: ReadonlyMap<string, RivalStrategy>;
  state: GameState;
  trace: TracedAction[];
};

function adaptive(rival: Rival): AdaptiveRival {
  return rival as AdaptiveRival;
}

function runBaseline(): BaselineRun {
  let state = createInitialState(ADAPTIVE_SEED);
  const initialCore = new Map(
    state.rivals.map((rival) => [rival.id, rival.strategy] as const),
  );
  const trace: TracedAction[] = [];

  for (let index = 0; index < BASELINE_DAYS; index += 1) {
    const before = state;
    const result = runDay(state, []);

    for (const entry of result.actorActions) {
      if (entry.origin !== 'rival') {
        continue;
      }
      const beforeRival = before.rivals.find(
        (rival) => rival.id === entry.actorId,
      );
      const afterRival = result.state.rivals.find(
        (rival) => rival.id === entry.actorId,
      );
      expect(beforeRival, `${entry.actorId} must exist before its action`).toBeDefined();
      expect(afterRival, `${entry.actorId} must exist after its action`).toBeDefined();
      trace.push({
        ...entry,
        day: result.dayStats.day,
        beforeTrust: beforeRival?.company.trust ?? Number.NaN,
        afterTrust: afterRival?.company.trust ?? Number.NaN,
        activeProgram: afterRival
          ? adaptive(afterRival).decision.activeProgram
          : undefined,
      });
    }

    for (const rival of result.state.rivals) {
      expect(
        rival.strategy,
        `${rival.name} mutated its core identity on D${result.dayStats.day}`,
      ).toBe(initialCore.get(rival.id));
    }
    state = result.state;
  }

  return { initialCore, state, trace };
}

describe('Cycle 8: evidence-backed adaptive rival programs', () => {
  it('has at least two rivals running non-core programs by D100 without mutating core identities', () => {
    const run = runBaseline();
    const adaptiveRivals = run.state.rivals.filter((rival) => {
      const activeProgram = adaptive(rival).decision.activeProgram;
      expect(
        activeProgram,
        `${rival.name} needs an explicit active program at D${BASELINE_DAYS}`,
      ).toBeDefined();
      return activeProgram !== rival.strategy;
    });

    expect(
      adaptiveRivals.length,
      `the baseline market should provoke at least two genuine cross-strategy responses by about D100; observed ${
        adaptiveRivals
          .map(
            (rival) =>
              `${rival.name}: ${rival.strategy} core → ${adaptive(rival).decision.activeProgram ?? 'missing'} program`,
          )
          .join(', ') || 'none'
      }`,
    ).toBeGreaterThanOrEqual(2);

    for (const rival of run.state.rivals) {
      expect(rival.strategy).toBe(run.initialCore.get(rival.id));
      expect(
        adaptive(rival).decision.marketMemory?.at(-1)?.day,
        `${rival.name} must base its program on a dated market observation`,
      ).toBe(BASELINE_DAYS);
    }
  });

  it('lets a responding rival execute another program through canonical data actions', () => {
    const run = runBaseline();
    const acquisition = run.trace.find(
      (entry) =>
        entry.action.type === 'acquireDataSource' &&
        entry.activeProgram !== undefined &&
        entry.activeProgram !== run.initialCore.get(entry.actorId),
    );
    const respondingRival = run.state.rivals.find(
      (rival) => rival.id === acquisition?.actorId,
    );

    expect(
      acquisition,
      'a cross-strategy response must cause a real canonical data acquisition',
    ).toBeDefined();
    expect(acquisition).toMatchObject({
      origin: 'rival',
      outcome: 'accepted',
      action: {
        type: 'acquireDataSource',
      },
      warnings: [],
    });
    expect(respondingRival).toBeDefined();
    if (
      acquisition?.action.type !== 'acquireDataSource' ||
      !respondingRival
    ) {
      return;
    }
    expect(respondingRival.dataSources).toContain(
      acquisition.action.sourceId,
    );
    expect(acquisition.activeProgram).not.toBe(respondingRival.strategy);

    const decision = adaptive(respondingRival).decision;
    expect(respondingRival.strategy).toBe(
      run.initialCore.get(respondingRival.id),
    );
    expect(decision.activeProgram).toBe(acquisition.activeProgram);
    expect(decision?.lastResponseRuleId).toBeTruthy();
    expect(decision?.lastPivotDay).toBeLessThanOrEqual(acquisition?.day ?? 0);
    expect(decision?.marketResponse).toMatchObject({
      evidenceDay: expect.any(Number),
      summary: expect.any(String),
      evidence: expect.any(String),
    });
    expect(decision?.marketResponse?.evidenceDay).toBeLessThanOrEqual(
      acquisition?.day ?? 0,
    );
  });

  it('issues no rejected rival commands while adapting through D100', () => {
    const run = runBaseline();
    const rejected = run.trace.filter((entry) => entry.outcome === 'rejected');

    expect(
      rejected,
      rejected
        .map(
          (entry) =>
            `D${entry.day} ${entry.actorId} ${entry.action.type}: ${entry.reason ?? entry.warnings.join('; ')}`,
        )
        .join('\n'),
    ).toEqual([]);
  });

  it('emits ordered decisions from prior evidence, then records the current market day', () => {
    let state = createInitialState(ADAPTIVE_SEED);
    const coreByActor = new Map(
      state.rivals.map((rival) => [rival.id, rival.strategy] as const),
    );

    for (let day = 1; day <= BASELINE_DAYS; day += 1) {
      const before = state;
      const scheduledActors = before.rivals
        .filter((rival) => day >= rival.decision.nextDecisionDay)
        .map((rival) => rival.id);
      const result = runDay(before, []);

      expect(result.rivalDecisions.map((decision) => decision.actorId)).toEqual(
        scheduledActors,
      );
      for (const decision of result.rivalDecisions) {
        const beforeRival = before.rivals.find(
          (rival) => rival.id === decision.actorId,
        );
        const afterRival = result.state.rivals.find(
          (rival) => rival.id === decision.actorId,
        );

        expect(decision.day).toBe(day);
        expect(decision.coreStrategy).toBe(coreByActor.get(decision.actorId));
        expect(decision.previousProgram).toBe(
          beforeRival?.decision.activeProgram,
        );
        expect(decision.activeProgram).toBe(
          afterRival?.decision.activeProgram,
        );
        expect(decision.responseRuleId.length).toBeGreaterThan(0);
        expect(decision.rationale.length).toBeGreaterThan(0);
        if (decision.evidenceDay !== undefined) {
          expect(
            decision.evidenceDay,
            `D${day} ${decision.actorId} cannot react to same-day evidence`,
          ).toBeLessThan(day);
        }
      }

      for (const rival of result.state.rivals) {
        const evidence = rival.decision.marketMemory.at(-1);
        const share = result.dayStats.shares.find(
          (entry) => entry.actorId === rival.id,
        );

        expect(rival.decision.marketMemory.length).toBeLessThanOrEqual(
          Math.ceil(day / DAYS_PER_QUARTER) * 2 + 1,
        );
        expect(evidence?.day).toBe(day);
        expect(evidence?.marketShare).toBe(share?.share);
      }

      state = result.state;
    }
  });

  it('keeps full-run market memory bounded while retaining the latest causal day', () => {
    let state = createInitialState(ADAPTIVE_SEED);

    const fullRunDays = GAME_LENGTH_QUARTERS * DAYS_PER_QUARTER;
    for (let day = 1; day <= fullRunDays; day += 1) {
      const result = runDay(state, []);
      for (const rival of result.state.rivals) {
        expect(rival.decision.marketMemory.length).toBeLessThanOrEqual(
          GAME_LENGTH_QUARTERS * 2 + 1,
        );
        expect(rival.decision.marketMemory.at(-1)?.day).toBe(day);
      }
      state = result.state;
    }
  });

  it('normalizes pre-adaptation saves into their core program with empty dated memory', () => {
    const oldScalar = makeLegacyRival({
      id: 'legacy-open',
      name: 'OpenForge',
      strategy: 'open',
      modelName: 'OF-3',
      modelVersion: 3,
      capability: 61,
      price: 9,
    });
    const normalized = adaptive(normalizeRival(oldScalar));

    expect(normalized.strategy).toBe('open');
    expect(normalized.decision.activeProgram).toBe('open');
    expect(normalized.decision.marketMemory).toEqual([]);
    expect(normalized.decision.lastPivotDay).toBeUndefined();
    expect(normalized.decision.lastResponseRuleId).toBeUndefined();
    expect(normalized.decision.marketResponse).toBeUndefined();
    expect(normalized.capability).toBe(61);
    expect(normalized.price).toBe(9);
    expect(normalized.modelName).toBe('OF-3');
    expect(normalized.modelVersion).toBe(3);
  });
});

import { beforeAll, describe, expect, it } from 'vitest';
import {
  DAYS_PER_QUARTER,
  GAME_LENGTH_QUARTERS,
} from '../../src/engine/constants';
import {
  applyRivalActions,
  runDay,
} from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type {
  ActorActionOutcome,
  GameState,
  PlayerAction,
  Rival,
} from '../../src/engine/types';

const FULL_RUN_DAYS = GAME_LENGTH_QUARTERS * DAYS_PER_QUARTER;
const ENTERPRISE_SEED = 20_260_727;

type StrategicFamily =
  | 'training'
  | 'portfolio'
  | 'commercial'
  | 'distribution'
  | 'compute'
  | 'research'
  | 'data'
  | 'capital'
  | 'talent';

type V07ActionType =
  | 'startResearchProgram'
  | 'setResearchProgramBudgets'
  | 'setResearchTalentAllocation'
  | 'setResearchProgramActive'
  | 'hireAggregateTalent'
  | 'startFundingRound';

type EnterpriseTraceEntry = ActorActionOutcome & {
  day: number;
};

const STRATEGIC_FAMILY: Readonly<
  Record<PlayerAction['type'] | V07ActionType, StrategicFamily>
> = {
  startPretrain: 'training',
  startPosttrain: 'training',
  setTrainingReservation: 'training',
  setTrainingAutoReserve: 'training',
  setTrainingAllocation: 'training',
  distill: 'training',
  deploy: 'portfolio',
  deprecate: 'portfolio',
  setPrice: 'commercial',
  releaseOpenWeights: 'distribution',
  buyGpus: 'compute',
  setRentedGpus: 'compute',
  setAutoRent: 'compute',
  setResearchFocus: 'research',
  setResearchQueue: 'research',
  setResearchBudget: 'research',
  acquireDataSource: 'data',
  publishSubscriptionOffer: 'commercial',
  repriceSubscriptionOffer: 'commercial',
  setDataPolicy: 'data',
  startSyntheticDataProgram: 'data',
  adjustSyntheticDataProgram: 'data',
  stopSyntheticDataProgram: 'data',
  setCorpusSelection: 'data',
  acceptFunding: 'capital',
  startResearchProgram: 'research',
  setResearchProgramBudgets: 'research',
  setResearchTalentAllocation: 'research',
  setResearchProgramActive: 'research',
  hireAggregateTalent: 'talent',
  startFundingRound: 'capital',
};

function enterpriseRival(state: GameState): Rival | undefined {
  return state.rivals.find(
    (rival) =>
      rival.id === 'enterpriseai' ||
      rival.name === 'EnterpriseAI' ||
      rival.strategy === 'enterprise',
  );
}

function fullEnterpriseRun(seed: number): {
  state: GameState;
  trace: EnterpriseTraceEntry[];
} {
  let state = createInitialState(seed);
  const enterprise = enterpriseRival(state);
  const trace: EnterpriseTraceEntry[] = [];

  if (!enterprise) {
    return { state, trace };
  }

  for (let index = 0; index < FULL_RUN_DAYS; index += 1) {
    const result = runDay(state, []);
    trace.push(
      ...result.actorActions
        .filter(
          (entry) =>
            entry.origin === 'rival' && entry.actorId === enterprise.id,
        )
        .map((entry) => ({
          ...entry,
          day: result.dayStats.day,
        })),
    );
    state = result.state;
  }

  return { state, trace };
}

function traceProjection(trace: EnterpriseTraceEntry[]): unknown {
  return trace.map((entry) => ({
    day: entry.day,
    action: entry.action,
    outcome: entry.outcome,
    warnings: entry.warnings,
    reason: entry.reason,
  }));
}

describe('Cycle 7: EnterpriseAI joins the live autonomous market', () => {
  it('starts every new game with four distinct, resource-backed rival agents', () => {
    const state = createInitialState(ENTERPRISE_SEED);

    expect(state.rivals).toHaveLength(4);
    expect(state.rivals.map((rival) => rival.name)).toEqual([
      'FrontierMax',
      'CheapMind',
      'OpenForge',
      'EnterpriseAI',
    ]);
    expect(new Set(state.rivals.map((rival) => rival.id)).size).toBe(4);
    expect(new Set(state.rivals.map((rival) => rival.strategy))).toEqual(
      new Set(['frontier', 'cheap', 'open', 'enterprise']),
    );

    for (const rival of state.rivals) {
      expect(rival.company.cash, `${rival.name} needs an operating company`).toBeGreaterThan(0);
      expect(
        rival.company.gpus + rival.company.rentedGpus,
        `${rival.name} needs a live compute fleet`,
      ).toBeGreaterThan(0);
      expect(
        rival.models.some((model) => model.status === 'serving'),
        `${rival.name} needs a live serving portfolio`,
      ).toBe(true);
      expect(rival.decision.policyId).toContain(rival.strategy);
      expect(rival.decision.nextDecisionDay).toBeGreaterThanOrEqual(1);
    }
  });

  it('lets EnterpriseAI acquire publisher provenance through the canonical action path for exactly +4 trust', () => {
    let state = createInitialState(ENTERPRISE_SEED);
    const enterprise = enterpriseRival(state);
    expect(enterprise, 'EnterpriseAI must be present in the initial rival roster').toBeDefined();
    if (!enterprise) {
      return;
    }

    let acquisition:
      | {
          beforeTrust: number;
          afterTrust: number;
          outcome: ActorActionOutcome;
        }
      | undefined;

    for (let index = 0; index < DAYS_PER_QUARTER && !acquisition; index += 1) {
      const before = enterpriseRival(state);
      const result = runDay(state, []);
      const outcome = result.actorActions.find(
        (entry) =>
          entry.actorId === enterprise.id &&
          entry.origin === 'rival' &&
          entry.action.type === 'acquireDataSource' &&
          entry.action.sourceId === 'publisherDeal',
      );
      if (outcome && before) {
        // The live day also settles service and data-policy trust. Replay only
        // the observed canonical acquisition against its pre-day state so this
        // contract measures the provenance action, not unrelated daily flows.
        const isolated = applyRivalActions(
          state,
          enterprise.id,
          [outcome.action],
        );
        const isolatedAfter = enterpriseRival(isolated.state);
        if (!isolatedAfter) continue;
        acquisition = {
          beforeTrust: before.company.trust,
          afterTrust: isolatedAfter.company.trust,
          outcome,
        };
      }
      state = result.state;
    }

    expect(acquisition, 'EnterpriseAI must acquire publisherDeal during Q1').toBeDefined();
    expect(acquisition?.outcome).toMatchObject({
      actorId: enterprise.id,
      origin: 'rival',
      outcome: 'accepted',
      action: {
        type: 'acquireDataSource',
        sourceId: 'publisherDeal',
      },
      warnings: [],
    });
    expect(
      (acquisition?.afterTrust ?? 0) - (acquisition?.beforeTrust ?? 0),
    ).toBe(4);
  });

  it('reports one normalized market-share entry for the player and every live rival', () => {
    const initial = createInitialState(ENTERPRISE_SEED);
    const result = runDay(initial, []);
    const expectedLabs = ['You', ...initial.rivals.map((rival) => rival.name)];

    expect(result.dayStats.shares).toHaveLength(initial.rivals.length + 1);
    expect(result.dayStats.shares.map((entry) => entry.lab)).toEqual(expectedLabs);
    expect(new Set(result.dayStats.shares.map((entry) => entry.lab)).size).toBe(
      expectedLabs.length,
    );
    expect(
      result.dayStats.shares.reduce((sum, entry) => sum + entry.share, 0),
    ).toBeCloseTo(1, 10);
    expect(
      result.dayStats.shares.filter((entry) => entry.isPlayer),
    ).toHaveLength(1);
  });
});

describe('Cycle 7: EnterpriseAI full-run agency', () => {
  let first: ReturnType<typeof fullEnterpriseRun>;
  let replay: ReturnType<typeof fullEnterpriseRun>;

  beforeAll(
    () => {
      first = fullEnterpriseRun(ENTERPRISE_SEED);
      replay = fullEnterpriseRun(ENTERPRISE_SEED);
    },
    45_000,
  );

  it('acts across data, research, compute, training, and portfolio families without rejected commands', () => {
    const accepted = first.trace.filter((entry) => entry.outcome === 'accepted');
    const rejected = first.trace.filter((entry) => entry.outcome === 'rejected');
    const families = new Set(
      accepted.map((entry) => STRATEGIC_FAMILY[entry.action.type]),
    );

    expect(first.trace.length, 'EnterpriseAI must produce a full-run action trace').toBeGreaterThan(0);
    expect(
      rejected,
      rejected
        .map(
          (entry) =>
            `D${entry.day} ${entry.action.type}: ${entry.reason ?? entry.warnings.join('; ')}`,
        )
        .join('\n'),
    ).toEqual([]);
    expect([...families]).toEqual(
      expect.arrayContaining([
        'data',
        'research',
        'compute',
        'training',
        'portfolio',
      ]),
    );
  });

  it('replays the exact same 1080-day EnterpriseAI action trace for the same seed', () => {
    expect(traceProjection(replay.trace)).toEqual(traceProjection(first.trace));
    expect(enterpriseRival(replay.state)).toEqual(enterpriseRival(first.state));
  });
});

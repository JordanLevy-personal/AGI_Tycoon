import { describe, expect, it } from 'vitest';
import {
  DAYS_PER_QUARTER,
  GAME_LENGTH_QUARTERS,
  LAUNCH_RAMP_DAYS,
  TRUST_WIN_THRESHOLD,
} from '../../src/engine/constants';
import { V07_RULESET_ID } from '../../src/engine/core/rules';
import type {
  ActorDayStats,
  DayResult,
  DayStats,
  GameState,
  GameEvent,
  PlayerAction,
} from '../../src/engine/types';
import type { UserFlowRecord } from '../../src/engine/users/DemandAllocator';
import type {
  UserActorDaySummary,
  UserEconomyDay,
} from '../../src/engine/users/UserEconomySystem';
import type { SubscriptionPlan } from '../../src/engine/users/SubscriptionPlanValidator';
import {
  ANOMALY_DETECTOR_IDS,
  scanDayForAnomalies,
  type AnomalyWindow,
} from '../../src/harness/anomalies';
import { renderAutoplayReport, runAutoplay } from '../../src/harness/autoplay';
import { POLICY_IDS } from '../../src/harness/policies';
import { makeState } from '../engine/fixtures';

/**
 * The instrument, not the game.
 *
 * A playtester found the bench-at-ready bug by noticing his old model's demand
 * doubling for no reason (see tests/engine/bench-eligibility.spec.ts). Nothing
 * in the harness noticed. These detectors are that noticing, written down: an
 * unexplained day-over-day demand move, and a lab degrading service while its
 * fleet sits idle. Zero anomalies across the balance-gate runs is the
 * regression guard — the executable claim that the tools catch this class now.
 */

const FULL_RUN = GAME_LENGTH_QUARTERS * DAYS_PER_QUARTER;
const SEEDS = [1, 2, 3];
const FULL_RUN_TIMEOUT_MS = 120_000;

// ---------------------------------------------------------------------------
// Synthetic day fixtures: just enough DayResult for a detector to read.
// ---------------------------------------------------------------------------

function actorRow(overrides: Partial<ActorDayStats> = {}): ActorDayStats {
  return {
    day: 1,
    actorId: 'player',
    actorKind: 'player',
    labName: 'You',
    cash: 1_000_000,
    demandTokens: 1_000,
    servedTokens: 1_000,
    segmentDemand: { developers: 400, enterprise: 300, massMarket: 300 },
    segmentServed: { developers: 400, enterprise: 300, massMarket: 300 },
    revenueToday: 10_000,
    costToday: 5_000,
    netToday: 5_000,
    degradation: 0,
    ownedGpus: 100,
    rentedGpus: 0,
    reservedGpus: 0,
    freeGpus: 100,
    gpusServing: 40,
    trust: 50,
    trustDelta: 0,
    sentiment: 50,
    momentum: 0,
    ...overrides,
  };
}

interface DayFixture {
  day: number;
  rows: Partial<ActorDayStats>[];
  events?: GameEvent[];
  actions?: { actorId: string; action: PlayerAction }[];
  state?: GameState;
  userEconomy?: UserEconomyDay;
}

function dayResult(fixture: DayFixture): DayResult {
  const rows = fixture.rows.map((row) => actorRow({ day: fixture.day, ...row }));
  const dayStats = {
    day: fixture.day,
    demandTokens: rows[0]?.demandTokens ?? 0,
    servedTokens: rows[0]?.servedTokens ?? 0,
    degradation: rows[0]?.degradation ?? 0,
    freeGpus: rows[0]?.freeGpus ?? 0,
    reservedGpus: 0,
    cash: 0,
    revenueToday: 0,
    costToday: 0,
    netToday: 0,
    costBreakdown: { opex: 0, rent: 0, research: 0, dataLicenses: 0 },
    revenueQuarterToDate: 0,
    valuation: 0,
    gpusServing: 0,
    rentedGpus: 0,
    hype: 0,
    trust: 50,
    ecosystem: 0,
    sentiment: 50,
    momentum: 0,
    tam: 0,
    marketShare: 0,
    shares: [],
    segmentDemand: { developers: 0, enterprise: 0, massMarket: 0 },
    models: [],
    actorStats: rows,
  } as unknown as DayStats;
  return {
    state: fixture.state ?? makeState(),
    dayStats,
    events: fixture.events ?? [],
    actorActions: (fixture.actions ?? []).map((entry) => ({
      actorId: entry.actorId,
      origin: entry.actorId === 'player' ? ('player' as const) : ('rival' as const),
      action: entry.action,
      outcome: 'accepted' as const,
      warnings: [],
    })),
    rivalDecisions: [],
    modelLabEvents: [],
    modelPerceptionUpdates: [],
    userEconomy: fixture.userEconomy,
  };
}

/** The last fixture is today; everything before it is history, newest first. */
function windowOf(fixtures: DayFixture[]): AnomalyWindow {
  const results = fixtures.map(dayResult);
  const today = results.at(-1)!;
  return {
    day: today.dayStats.day,
    today,
    history: results.slice(0, -1).reverse(),
  };
}

/** A flat run of `days` quiet days ending the day before `today`. */
function quietDaysBefore(today: number, days: number, row: Partial<ActorDayStats>): DayFixture[] {
  return Array.from({ length: days }, (_, index) => ({
    day: today - days + index,
    rows: [row],
  }));
}

function userEconomyDay(
  day: number,
  actorSummaries: readonly Pick<
    UserActorDaySummary,
    'actorId' | 'users' | 'activeToday' | 'requestedTokens'
  >[],
  flows: readonly UserFlowRecord[] = [],
): UserEconomyDay {
  return {
    day,
    cohorts: [],
    flows,
    actorSummaries: actorSummaries.map((summary) => ({
      ...summary,
      active7d: summary.activeToday,
      active30d: summary.activeToday,
      servedTokens: summary.requestedTokens,
    })),
    offerScores: [],
  };
}

function userFlow(overrides: Partial<UserFlowRecord> = {}): UserFlowRecord {
  return {
    day: 10,
    segmentId: 'enterprise',
    cohortId: 'cohort-enterprise-source',
    labId: 'player',
    modelId: 'm1',
    subscriptionPlanId: 'enterprise-plan',
    usersBefore: 500,
    acquiredUsers: 0,
    switchedInUsers: 0,
    switchedOutUsers: 0,
    churnedUsers: 0,
    usersAfter: 500,
    ...overrides,
  };
}

function stateWithEnterprisePlan(expiresDay: number): GameState {
  const plan: SubscriptionPlan = {
    id: 'enterprise-plan',
    actorId: 'player',
    modelId: 'm1',
    segmentId: 'enterprise',
    kind: 'enterprise-contract',
    pricePerMonth: 1_000,
    includedTokens: 1_000,
    overagePrice: 1,
    startsDay: 1,
    durationDays: expiresDay,
    expiresDay,
    dataPolicyId: 'player-zero-retention',
  };
  return makeState({
    dataEconomy: {
      actors: [
        {
          actorId: 'player',
          subscriptionPlans: [plan],
          subscriptionPriceChanges: [],
          corpus: {
            labId: 'player',
            slices: [],
            policy: { id: 'player-zero-retention', retention: 'zero-retention' },
          },
          corpusSelection: { selectedSourceIds: [], curationStrength: 0 },
          syntheticPrograms: [],
          nextSubscriptionPlanSequence: 2,
          nextSyntheticProgramSequence: 1,
        },
      ],
    },
  });
}

const CALM = { actorId: 'player', labName: 'You', demandTokens: 1_000 };
const SPIKE = { actorId: 'player', labName: 'You', demandTokens: 1_400 };

describe('the detector registry', () => {
  it('publishes every detector by id', () => {
    expect([...ANOMALY_DETECTOR_IDS].sort()).toEqual([
      'demand-jump',
      'idle-fleet-degradation',
      'starved-serving',
    ]);
  });
});

describe('detector: demand-jump', () => {
  it('flags a day-over-day demand move nobody did anything to cause', () => {
    const anomalies = scanDayForAnomalies(
      windowOf([
        ...quietDaysBefore(10, 3, CALM),
        { day: 10, rows: [SPIKE] },
      ]),
    );

    expect(anomalies).toHaveLength(1);
    expect(anomalies[0]?.detector).toBe('demand-jump');
    expect(anomalies[0]?.day).toBe(10);
    expect(anomalies[0]?.actorId).toBe('player');
    expect(anomalies[0]?.lab).toBe('You');
    expect(anomalies[0]?.metrics.deltaFraction).toBeCloseTo(0.4, 6);
  });

  it('reports the announcement it could not accept as a candidate cause', () => {
    // The bench-at-ready signature: a model finished training and the lab's
    // book moved. An announcement is not permission to move contested demand,
    // so it never suppresses the anomaly — it is filed as the lead.
    const anomalies = scanDayForAnomalies(
      windowOf([
        ...quietDaysBefore(10, 3, CALM),
        {
          day: 9,
          rows: [CALM],
          events: [
            { kind: 'modelReady', message: 'Nova-2 finished training', actorId: 'player' },
          ],
        },
        { day: 10, rows: [SPIKE] },
      ]),
    );

    expect(anomalies).toHaveLength(1);
    expect(anomalies[0]?.candidateCauses.join(' ')).toContain('modelReady');
  });

  it('accepts the lab’s own market-facing move as an explanation', () => {
    const anomalies = scanDayForAnomalies(
      windowOf([
        ...quietDaysBefore(10, 3, CALM),
        {
          day: 9,
          rows: [CALM],
          actions: [{ actorId: 'player', action: { type: 'setPrice', modelId: 'm1', price: 4 } }],
        },
        { day: 10, rows: [SPIKE] },
      ]),
    );

    expect(anomalies).toHaveLength(0);
  });

  it('accepts a competitor re-dividing the pool', () => {
    const anomalies = scanDayForAnomalies(
      windowOf([
        ...quietDaysBefore(10, 3, CALM),
        {
          day: 10,
          rows: [SPIKE],
          actions: [{ actorId: 'r1', action: { type: 'setPrice', modelId: 'r1-m1', price: 2 } }],
        },
      ]),
    );

    expect(anomalies).toHaveLength(0);
  });

  it('stays quiet all the way through a launch ramp', () => {
    const anomalies = scanDayForAnomalies(
      windowOf([
        {
          day: 10 - LAUNCH_RAMP_DAYS + 1,
          rows: [CALM],
          actions: [{ actorId: 'player', action: { type: 'deploy', modelId: 'm2', price: 10 } }],
        },
        ...quietDaysBefore(10, LAUNCH_RAMP_DAYS - 2, CALM),
        { day: 10, rows: [SPIKE] },
      ]),
    );

    expect(anomalies).toHaveLength(0);
  });

  it('does not exempt a demand spike merely because trust crossed the smooth band center', () => {
    const below = { ...CALM, trust: TRUST_WIN_THRESHOLD - 0.1 };
    const above = { ...SPIKE, trust: TRUST_WIN_THRESHOLD };
    const anomalies = scanDayForAnomalies(
      windowOf([
        ...quietDaysBefore(10, 3, below),
        { day: 10, rows: [above] },
      ]),
    );

    expect(anomalies).toEqual([
      expect.objectContaining({ detector: 'demand-jump', actorId: 'player' }),
    ]);
  });

  it('ignores a lab with no book to move', () => {
    const anomalies = scanDayForAnomalies(
      windowOf([
        ...quietDaysBefore(10, 3, { ...CALM, demandTokens: 0 }),
        { day: 10, rows: [{ ...CALM, demandTokens: 0.4 }] },
      ]),
    );

    expect(anomalies).toHaveLength(0);
  });

  it('accepts a reconciled v0.6 activity change as an explanation', () => {
    const anomalies = scanDayForAnomalies(
      windowOf([
        {
          day: 9,
          rows: [CALM],
          userEconomy: userEconomyDay(9, [
            { actorId: 'player', users: 1_000, activeToday: 100, requestedTokens: 1_000 },
          ]),
        },
        {
          day: 10,
          rows: [SPIKE],
          userEconomy: userEconomyDay(10, [
            { actorId: 'player', users: 1_000, activeToday: 140, requestedTokens: 1_400 },
          ]),
        },
      ]),
    );

    expect(anomalies).toHaveLength(0);
  });

  it('accepts the settled zero-activity fact that drives the next demand day', () => {
    const anomalies = scanDayForAnomalies(
      windowOf([
        {
          day: 8,
          rows: [CALM],
          userEconomy: userEconomyDay(8, [
            { actorId: 'player', users: 1_000, activeToday: 100, requestedTokens: 1_000 },
          ]),
        },
        {
          day: 9,
          rows: [CALM],
          userEconomy: userEconomyDay(9, [
            { actorId: 'player', users: 1_000, activeToday: 0, requestedTokens: 1_000 },
          ]),
        },
        {
          day: 10,
          rows: [{ ...CALM, demandTokens: 0 }],
          userEconomy: userEconomyDay(10, [
            { actorId: 'player', users: 1_000, activeToday: 0, requestedTokens: 0 },
          ]),
        },
      ]),
    );

    expect(anomalies).toHaveLength(0);
  });

  it('does not accept activity evidence that does not reconcile to the demand book', () => {
    const anomalies = scanDayForAnomalies(
      windowOf([
        {
          day: 9,
          rows: [CALM],
          userEconomy: userEconomyDay(9, [
            { actorId: 'player', users: 1_000, activeToday: 100, requestedTokens: 900 },
          ]),
        },
        {
          day: 10,
          rows: [SPIKE],
          userEconomy: userEconomyDay(10, [
            { actorId: 'player', users: 1_000, activeToday: 140, requestedTokens: 1_200 },
          ]),
        },
      ]),
    );

    expect(anomalies).toEqual([
      expect.objectContaining({ detector: 'demand-jump', actorId: 'player' }),
    ]);
  });

  it('accepts an exact expired-offer lifecycle reallocation', () => {
    const beforeRows = [
      { ...CALM, actorId: 'player', labName: 'You' },
      { ...CALM, actorId: 'rival-enterprise', actorKind: 'rival' as const, labName: 'EnterpriseAI' },
    ];
    const afterRows = [
      { ...CALM, actorId: 'player', labName: 'You', demandTokens: 500 },
      {
        ...CALM,
        actorId: 'rival-enterprise',
        actorKind: 'rival' as const,
        labName: 'EnterpriseAI',
        demandTokens: 1_400,
      },
    ];
    const anomalies = scanDayForAnomalies(
      windowOf([
        {
          day: 9,
          rows: beforeRows,
          state: stateWithEnterprisePlan(9),
          userEconomy: userEconomyDay(9, [
            { actorId: 'player', users: 500, activeToday: 100, requestedTokens: 1_000 },
            {
              actorId: 'rival-enterprise',
              users: 1_000,
              activeToday: 100,
              requestedTokens: 1_000,
            },
          ]),
        },
        {
          day: 10,
          rows: afterRows,
          state: stateWithEnterprisePlan(9),
          userEconomy: userEconomyDay(
            10,
            [
              { actorId: 'player', users: 0, activeToday: 100, requestedTokens: 500 },
              {
                actorId: 'rival-enterprise',
                users: 1_500,
                activeToday: 100,
                requestedTokens: 1_400,
              },
            ],
            [
              userFlow({ switchedOutUsers: 500, usersAfter: 0 }),
              userFlow({
                cohortId: 'cohort-enterprise-target',
                labId: 'rival-enterprise',
                modelId: 'rival-m1',
                subscriptionPlanId: 'rival-enterprise-plan',
                usersBefore: 1_000,
                switchedInUsers: 500,
                usersAfter: 1_500,
              }),
            ],
          ),
        },
      ]),
    );

    expect(anomalies).toHaveLength(0);
  });

  it('does not accept ordinary lifecycle movement under a still-active offer', () => {
    const anomalies = scanDayForAnomalies(
      windowOf([
        {
          day: 9,
          rows: [CALM],
          state: stateWithEnterprisePlan(10),
          userEconomy: userEconomyDay(9, [
            { actorId: 'player', users: 500, activeToday: 100, requestedTokens: 1_000 },
          ]),
        },
        {
          day: 10,
          rows: [SPIKE],
          state: stateWithEnterprisePlan(10),
          userEconomy: userEconomyDay(
            10,
            [{ actorId: 'player', users: 0, activeToday: 100, requestedTokens: 1_400 }],
            [userFlow({ switchedOutUsers: 500, usersAfter: 0 })],
          ),
        },
      ]),
    );

    expect(anomalies).toEqual([
      expect.objectContaining({ detector: 'demand-jump', actorId: 'player' }),
    ]);
  });
});

describe('detector: idle-fleet degradation', () => {
  const degraded = {
    actorId: 'player',
    labName: 'You',
    degradation: 0.4,
    gpusServing: 60,
    freeGpus: 200,
  };

  it('flags service degrading while the fleet has room to spare', () => {
    const anomalies = scanDayForAnomalies(
      windowOf([
        { day: 9, rows: [{ actorId: 'player', labName: 'You' }] },
        { day: 10, rows: [degraded] },
      ]),
    );

    const idle = anomalies.filter((entry) => entry.detector === 'idle-fleet-degradation');
    expect(idle).toHaveLength(1);
    expect(idle[0]?.metrics.degradation).toBeCloseTo(0.4, 6);
    expect(idle[0]?.metrics.gpusNeeded).toBeCloseTo(100, 6);
    expect(idle[0]?.metrics.freeGpus).toBe(200);
  });

  it('stays quiet when the fleet was genuinely the constraint', () => {
    const anomalies = scanDayForAnomalies(
      windowOf([
        { day: 9, rows: [{ actorId: 'player', labName: 'You' }] },
        {
          day: 10,
          rows: [{ ...degraded, freeGpus: 60 }],
        },
      ]),
    );

    expect(anomalies.filter((entry) => entry.detector === 'idle-fleet-degradation')).toHaveLength(0);
  });

  it('stays quiet for a lab that has no serving fleet at all', () => {
    const anomalies = scanDayForAnomalies(
      windowOf([
        { day: 9, rows: [{ actorId: 'player', labName: 'You' }] },
        {
          day: 10,
          rows: [
            { actorId: 'player', labName: 'You', degradation: 1, gpusServing: 0, freeGpus: 0 },
          ],
        },
      ]),
    );

    expect(anomalies.filter((entry) => entry.detector === 'idle-fleet-degradation')).toHaveLength(0);
  });
});

describe('detector: starved-serving', () => {
  /**
   * The class Jordan reported twice and neither existing detector could see.
   *
   * `idle-fleet-degradation` asks "did the allocator leave capacity on the
   * floor?" and answers no whenever a training run legitimately holds the
   * fleet — which is precisely the state complained about. This one asks the
   * operator's question instead: a solvent lab with a full order book that
   * delivered almost none of it, while its GPUs sat on a training reservation,
   * has made a mistake no market can be blamed for.
   *
   * A lab that is genuinely out of money is exempt, because cutting inference
   * when you cannot pay for capacity is a decision rather than a defect.
   */
  const STARVED = {
    actorId: 'rival-cheap',
    actorKind: 'rival' as const,
    labName: 'CheapMind',
    demandTokens: 9_500,
    servedTokens: 0,
    degradation: 1,
    cash: 30_000_000,
    netToday: -50_000,
    ownedGpus: 110,
    rentedGpus: 40,
    reservedGpus: 150,
    freeGpus: 0,
    gpusServing: 0,
    gpusRequested: 120,
  };

  it('flags a solvent lab that trained through its own order book', () => {
    const anomalies = scanDayForAnomalies(
      windowOf([
        ...quietDaysBefore(20, 2, STARVED),
        { day: 20, rows: [STARVED] },
      ]),
    );

    const starved = anomalies.filter(
      (entry) => entry.detector === 'starved-serving',
    );
    expect(starved).toHaveLength(1);
    expect(starved[0]!.lab).toBe('CheapMind');
    expect(starved[0]!.metrics.servedShare).toBeLessThan(0.05);
  });

  it('stays quiet for a lab that is genuinely out of money', () => {
    const anomalies = scanDayForAnomalies(
      windowOf([
        { day: 20, rows: [{ ...STARVED, cash: 500_000, netToday: -400_000 }] },
      ]),
    );

    expect(
      anomalies.filter((entry) => entry.detector === 'starved-serving'),
    ).toEqual([]);
  });

  it('stays quiet when the fleet was the constraint and nothing was reserved', () => {
    const anomalies = scanDayForAnomalies(
      windowOf([
        { day: 20, rows: [{ ...STARVED, reservedGpus: 0, gpusServing: 5, servedTokens: 300 }] },
      ]),
    );

    expect(
      anomalies.filter((entry) => entry.detector === 'starved-serving'),
    ).toEqual([]);
  });

  it('stays quiet for a lab serving above the floor', () => {
    const anomalies = scanDayForAnomalies(
      windowOf([
        {
          day: 20,
          rows: [{ ...STARVED, servedTokens: 8_000, degradation: 0.16, gpusServing: 100 }],
        },
      ]),
    );

    expect(
      anomalies.filter((entry) => entry.detector === 'starved-serving'),
    ).toEqual([]);
  });

  it('ignores the player, who is allowed to make this mistake on purpose', () => {
    const anomalies = scanDayForAnomalies(
      windowOf([
        { day: 20, rows: [{ ...STARVED, actorId: 'player', actorKind: 'player' as const, labName: 'You' }] },
      ]),
    );

    expect(
      anomalies.filter((entry) => entry.detector === 'starved-serving'),
    ).toEqual([]);
  });
});

describe('anomalies travel with the run', () => {
  it('records them on the run object', () => {
    const run = runAutoplay({ seed: 1, policyId: 'mediocre', days: 3 * DAYS_PER_QUARTER });
    expect(Array.isArray(run.anomalies)).toBe(true);
  });

  it('renders an Anomalies section in the aggregate report', () => {
    const runs = [
      runAutoplay({ seed: 1, policyId: 'mediocre', days: DAYS_PER_QUARTER }),
      runAutoplay({ seed: 2, policyId: 'mediocre', days: DAYS_PER_QUARTER }),
    ];
    const report = renderAutoplayReport(runs, { runstamp: 'anomaly-spec' });

    expect(report).toContain('## Anomalies');
  });
});

describe('the balance-gate runs are anomaly-free', () => {
  for (const policyId of POLICY_IDS) {
    it(
      `${policyId} raises nothing on seeds ${SEEDS.join(', ')}`,
      () => {
        for (const seed of SEEDS) {
          const run = runAutoplay({
            seed,
            policyId,
            rulesetId: V07_RULESET_ID,
            days: FULL_RUN,
          });
          expect(
            run.anomalies.map(
              (entry) =>
                `${entry.detector} d${entry.day} ${entry.lab} ${entry.summary}`,
            ),
            `${policyId} seed ${seed}`,
          ).toEqual([]);
        }
      },
      FULL_RUN_TIMEOUT_MS,
    );
  }
});

describe('the slow-deployer probe', () => {
  // Not an identity and not part of the balance gate: a shaped probe that
  // trains a frontier model and then sits on it for ten days before shipping.
  // Before the bench-at-ready fix this policy flagged a demand jump on the day
  // the model landed. It must be silent now.
  it(
    'holds a finished model for ten days without moving demand',
    () => {
      for (const seed of SEEDS) {
        const run = runAutoplay({
          seed,
          policyId: 'slow-deployer',
          rulesetId: V07_RULESET_ID,
          days: FULL_RUN,
        });
        expect(
          run.anomalies.filter((entry) => entry.detector === 'demand-jump'),
          `slow-deployer seed ${seed}`,
        ).toEqual([]);
      }
    },
    FULL_RUN_TIMEOUT_MS,
  );
});

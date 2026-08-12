import { describe, expect, it } from 'vitest';
import {
  alignmentLeaderboard,
  benchmarkLeaderboard,
  knowledgeLeaderboard,
  playerBenchmarkRank,
} from '../../src/engine/_market';
import {
  HYPE_ON_MODEL_COMPLETE,
  MARKET_LEADER_SHARE_MULTIPLIER,
} from '../../src/engine/constants';
import { evaluateEnding } from '../../src/engine/endings';
import { runDay, runQuarter } from '../../src/engine/simulation';
import type { DayResult, GameState } from '../../src/engine/types';
import { makeModel, makeRival, makeState } from './fixtures';

/**
 * Benchmark eligibility: the board ranks what customers can actually buy.
 *
 * Reported from playtest — "all the added demand goes to my old-gen model that
 * i didn't change lol". Finishing a frontier pretrain put the still-undeployed
 * model on the capability board, which flipped `playerBenchmarkRank` to #1,
 * which switched on `benchmarkLeaderHalo` (x1.75 on contested demand) for the
 * whole lab. The player's OLD serving model doubled its book on the strength of
 * a model nobody could buy yet.
 *
 * The rule these tests pin: benchmark rank, the leader halo, and everything
 * downstream key on `serving` and `openWeights` — the same set price/perf
 * already uses, and the same rule rivals have always been held to (a rival's
 * published `capability` only moves when it deploys). Announcement buzz stays:
 * a completed pretrain still pays HYPE_ON_MODEL_COMPLETE. What moves to deploy
 * day is the *ranking*, and the real demand that rides on it.
 */

const PRETRAIN_DAYS = 7; // 1,600 GPU-days at a 200-GPU reservation, started day 1.
const COMPLETION_DAY = 1 + PRETRAIN_DAYS; // day 8: Nova-2 lands READY.
const DEPLOY_DAY = 12; // four full days of holding it back.

interface DayRecord {
  day: number;
  rank: number;
  novaOneDemand: number;
  hype: number;
  result: DayResult;
}

/** Old model serving at 40, one rival parked at 55, a pretrain that lands at
 * ~64 — high enough to seize #1 the moment it counts. */
function _labWithPendingFrontier(): GameState {
  const state = makeState({
    models: [
      makeModel({
        id: 'm1',
        name: 'Nova-1',
        status: 'serving',
        stats: { capability: 40, knowledge: 40, alignment: 40, efficiency: 50, safety: 50 },
        baseCapability: 40,
      }),
    ],
    // `enterprise` grows slowly enough that the rival stays put at 55 across
    // the fortnight this fixture covers, so rank is about the player only.
    rivals: [makeRival({ id: 'r1', capability: 55, strategy: 'enterprise' })],
  });
  state.company.gpus = 400;
  return state;
}

/** Play the fixture forward, optionally deploying Nova-2 on `deployDay`. */
function _playFrontierRun(days: number, deployDay?: number): DayRecord[] {
  let state = _labWithPendingFrontier();
  const log: DayRecord[] = [];
  for (let day = 1; day <= days; day += 1) {
    const nova2 = state.models.find((model) => model.name === 'Nova-2');
    const actions =
      day === 1
        ? [
            {
              type: 'startPretrain' as const,
              name: 'Nova-2',
              targetGpuDays: 1_600,
              reservedGpus: 200,
            },
          ]
        : day === deployDay && nova2
          ? [{ type: 'deploy' as const, modelId: nova2.id, price: 10 }]
          : [];
    const result = runDay(state, actions);
    state = result.state;
    log.push({
      day,
      rank: playerBenchmarkRank(state),
      novaOneDemand:
        result.dayStats.models.find((model) => model.modelId === 'm1')?.demandTokens ?? 0,
      hype: state.company.hype,
      result,
    });
  }
  return log;
}

function _atDay(log: DayRecord[], day: number): DayRecord {
  const record = log.find((entry) => entry.day === day);
  if (!record) {
    throw new Error(`no record for day ${day}`);
  }
  return record;
}

describe('benchmark eligibility: the player path', () => {
  it('lands the pretrain READY without moving benchmark rank', () => {
    const log = _playFrontierRun(DEPLOY_DAY - 1);
    const completion = _atDay(log, COMPLETION_DAY);
    const nova2 = completion.result.state.models.find((model) => model.name === 'Nova-2');

    expect(nova2?.status).toBe('ready');
    expect(nova2?.stats.capability).toBeGreaterThan(55);
    for (let day = COMPLETION_DAY; day <= DEPLOY_DAY - 1; day += 1) {
      expect(_atDay(log, day).rank, `rank on day ${day}`).toBe(2);
    }
  });

  it('moves the old serving model’s book by the announcement, not the halo', () => {
    const log = _playFrontierRun(DEPLOY_DAY - 1);
    const before = _atDay(log, COMPLETION_DAY - 1).novaOneDemand;
    // Completion buzz is real and stays: HYPE_ON_MODEL_COMPLETE lifts the whole
    // lab's appeal by at most (1 + hype/100). That ceiling is the point of this
    // assertion — the leader halo is x1.75, so anything at or above the hype
    // ceiling means the *ranking* moved on a model nobody can buy.
    const announcementCeiling = before * (1 + HYPE_ON_MODEL_COMPLETE / 100);

    expect(before).toBeGreaterThan(0);
    expect(announcementCeiling).toBeLessThan(before * MARKET_LEADER_SHARE_MULTIPLIER);
    for (let day = COMPLETION_DAY; day <= DEPLOY_DAY - 1; day += 1) {
      const demand = _atDay(log, day).novaOneDemand;
      expect(
        demand,
        `Nova-1 demand on day ${day} (was ${before.toFixed(0)} before completion)`,
      ).toBeLessThanOrEqual(announcementCeiling);
    }
  });

  it('still pays announcement hype the day the model finishes training', () => {
    const log = _playFrontierRun(COMPLETION_DAY);
    const completion = _atDay(log, COMPLETION_DAY);

    expect(completion.result.events.some((event) => event.kind === 'modelReady')).toBe(true);
    // Hype decays daily, so the day's close sits just under the full kick.
    expect(completion.hype).toBeGreaterThan(HYPE_ON_MODEL_COMPLETE * 0.9);
    expect(completion.hype).toBeLessThanOrEqual(HYPE_ON_MODEL_COMPLETE);
  });

  it('flips rank and pays the leader halo the day the model deploys', () => {
    const log = _playFrontierRun(DEPLOY_DAY + 2, DEPLOY_DAY);
    const held = _atDay(log, DEPLOY_DAY - 1);
    const deployed = _atDay(log, DEPLOY_DAY);
    const afterHalo = _atDay(log, DEPLOY_DAY + 1);

    expect(held.rank).toBe(2);
    expect(deployed.rank).toBe(1);
    // The halo is read at the opening of a day, so it lands on the tick after
    // the deploy — the same one-day beat every actor's release already gets.
    expect(afterHalo.novaOneDemand).toBeGreaterThan(held.novaOneDemand * 1.5);
  });

  it('withholds the quarter rank-hype bonus while the model is undeployed', () => {
    const { state, report } = runQuarter(_labWithPendingFrontier(), [
      { type: 'startPretrain', name: 'Nova-2', targetGpuDays: 1_600, reservedGpus: 200 },
    ]);

    expect(state.models.find((model) => model.name === 'Nova-2')?.status).toBe('ready');
    expect(report.benchmarkRank).toBe(2);
    // Completion hype only. The rank bonus (HYPE_RANK_BONUS[0] = a large kick)
    // would push the quarter's close well past the completion kick alone.
    expect(state.company.hype).toBeLessThan(HYPE_ON_MODEL_COMPLETE);
  });

  it('does not crown a Frontier Lab ending on a model nobody can buy', () => {
    const state = makeState({
      models: [
        makeModel({ id: 'm1', name: 'Nova-1', status: 'serving' }),
        makeModel({
          id: 'm2',
          name: 'Nova-2',
          status: 'ready',
          stats: { capability: 90, knowledge: 90, alignment: 90, efficiency: 50, safety: 50 },
          baseCapability: 90,
        }),
      ],
      rivals: [makeRival({ id: 'r1', capability: 70 })],
    });

    expect(evaluateEnding(state, { marketShare: 0.5 }).achieved).not.toContain('frontierLab');

    const deployed = {
      ...state,
      models: state.models.map((model) =>
        model.id === 'm2' ? { ...model, status: 'serving' as const } : model,
      ),
    };
    expect(evaluateEnding(deployed, { marketShare: 0.5 }).achieved).toContain('frontierLab');
  });
});

describe('benchmark eligibility: the boards themselves', () => {
  function boardState(status: 'ready' | 'serving'): GameState {
    return makeState({
      models: [
        makeModel({
          id: 'm2',
          name: 'Nova-2',
          status,
          stats: { capability: 90, knowledge: 88, alignment: 92, efficiency: 50, safety: 50 },
          baseCapability: 90,
        }),
      ],
      rivals: [makeRival({ id: 'r1', capability: 70 })],
    });
  }

  it('keeps an undeployed model off the capability board', () => {
    expect(benchmarkLeaderboard(boardState('ready')).some((entry) => entry.isPlayer)).toBe(false);
    expect(benchmarkLeaderboard(boardState('serving')).some((entry) => entry.isPlayer)).toBe(true);
  });

  it('keeps it off the knowledge and alignment boards too', () => {
    const held = boardState('ready');
    expect(knowledgeLeaderboard(held).some((entry) => entry.isPlayer)).toBe(false);
    expect(alignmentLeaderboard(held).some((entry) => entry.isPlayer)).toBe(false);

    const shipped = boardState('serving');
    expect(knowledgeLeaderboard(shipped).some((entry) => entry.isPlayer)).toBe(true);
    expect(alignmentLeaderboard(shipped).some((entry) => entry.isPlayer)).toBe(true);
  });

  it('ranks a lab with nothing on sale behind every rival', () => {
    expect(playerBenchmarkRank(boardState('ready'))).toBe(2);
    expect(playerBenchmarkRank(boardState('serving'))).toBe(1);
  });
});

describe('benchmark eligibility: the rival path is the same rule', () => {
  /** A rival with a pretrain two days from landing and nothing else to do. */
  function rivalMidPretrain() {
    const rival = makeRival({ id: 'r1', capability: 45, strategy: 'frontier' });
    rival.company.gpus = 400;
    rival.trainingRuns = [
      {
        id: 'r1-run-1',
        kind: 'pretrain',
        modelId: 'r1-model-9',
        reservedGpus: 200,
        autoReserve: false,
        targetGpuDays: 1_600,
        investedGpuDays: 1_400,
      },
    ];
    rival.models = [
      ...rival.models,
      makeModel({
        id: 'r1-model-9',
        name: 'FrontierMax-9',
        status: 'training',
        stats: { capability: 0, knowledge: 0, alignment: 0, efficiency: 50, safety: 55 },
        baseCapability: 0,
        investedPretrainCompute: 0,
        demandBase: 0,
      }),
    ];
    return rival;
  }

  it('holds a rival at its deployed score through its own READY window', () => {
    let state: GameState = makeState({
      models: [makeModel({ id: 'm1', name: 'Nova-1', status: 'serving' })],
      rivals: [rivalMidPretrain()],
    });

    let readyDays = 0;
    let deployedScore: number | undefined;
    for (let day = 1; day <= 25; day += 1) {
      state = runDay(state, []).state;
      const shell = state.rivals[0] as unknown as {
        capability: number;
        models?: { name: string; status: string; stats: { capability: number } }[];
      };
      const trained = shell.models?.find((model) => model.name === 'FrontierMax-9');
      const board = benchmarkLeaderboard(state).find((entry) => !entry.isPlayer);
      if (trained?.status === 'ready') {
        readyDays += 1;
        // The finished model outscores what the rival still sells, and the
        // board does not know about it yet.
        expect(trained.stats.capability).toBeGreaterThan(60);
        expect(board?.score).toBeCloseTo(45, 6);
      }
      if (trained?.status === 'serving' && deployedScore === undefined) {
        deployedScore = board?.score;
      }
    }

    expect(readyDays).toBeGreaterThan(5);
    expect(deployedScore).toBeGreaterThan(60);
  });
});

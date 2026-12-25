import { beforeAll, describe, expect, it } from 'vitest';
import {
  DAYS_PER_QUARTER,
  GAME_LENGTH_QUARTERS,
} from '../../src/engine/constants';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type {
  ActorActionOutcome,
  DayResult,
  GameState,
  Rival,
} from '../../src/engine/types';

const BALANCE_SEED = 7;
const FULL_RUN_DAYS = GAME_LENGTH_QUARTERS * DAYS_PER_QUARTER;
const DEBUG = process.env.DEBUG_BALANCE === '1';

type PassiveRun = {
  state: GameState;
  finalDay: DayResult;
  rivalActions: ActorActionOutcome[];
  actorStats: PassiveActorStats[];
};

type PassiveActorStats = {
  actorId: string;
  revenueToday: number;
};

function runPassiveGame(seed = BALANCE_SEED): PassiveRun {
  let state = {
    ...createInitialState(seed),
    eventsEnabled: false,
  };
  let finalDay: DayResult | undefined;
  const rivalActions: ActorActionOutcome[] = [];
  const actorStats: PassiveActorStats[] = [];

  for (let index = 0; index < FULL_RUN_DAYS; index += 1) {
    finalDay = runDay(state, []);
    rivalActions.push(
      ...finalDay.actorActions.filter((entry) => entry.origin === 'rival'),
    );
    actorStats.push(
      ...(
        finalDay.dayStats as typeof finalDay.dayStats & {
          actorStats?: PassiveActorStats[];
        }
      ).actorStats?.filter((entry) => entry.actorId !== 'player') ?? [],
    );
    state = finalDay.state;
  }

  if (!finalDay?.quarterReport) {
    throw new Error('The 1080-day balance run did not close Q12');
  }

  return { state, finalDay, rivalActions, actorStats };
}

function rivalByName(run: PassiveRun, name: string): Rival {
  const rival = run.state.rivals.find((candidate) => candidate.name === name);
  if (!rival) {
    throw new Error(`Missing expected rival ${name}`);
  }
  return rival;
}

function acceptedFor(
  run: PassiveRun,
  rival: Rival,
  type: ActorActionOutcome['action']['type'],
): ActorActionOutcome[] {
  return run.rivalActions.filter(
    (entry) =>
      entry.actorId === rival.id &&
      entry.outcome === 'accepted' &&
      entry.action.type === type,
  );
}

describe('Cycle 2 balance contracts', () => {
  let passive: PassiveRun;

  beforeAll(
    () => {
      passive = runPassiveGame();
      if (DEBUG) {
        console.log(
          `passive: share=${(passive.finalDay.dayStats.marketShare * 100).toFixed(3)}% ` +
            `rank=${passive.finalDay.quarterReport?.benchmarkRank}`,
        );
        for (const rival of passive.state.rivals) {
          const actions = passive.rivalActions.filter(
            (entry) =>
              entry.actorId === rival.id && entry.outcome === 'accepted',
          );
          console.log(
            `${rival.name}: cash=${(rival.company.cash / 1_000_000).toFixed(3)}M ` +
              `cap=${rival.capability.toFixed(3)} price=${rival.price.toFixed(2)} ` +
              `eco=${rival.company.ecosystem.toFixed(3)} deploy=${actions.filter((entry) => entry.action.type === 'deploy').length} ` +
              `distill=${actions.filter((entry) => entry.action.type === 'distill').length} ` +
              `open=${actions.filter((entry) => entry.action.type === 'releaseOpenWeights').length}`,
          );
        }
      }
    },
  );

  it('makes a passive player irrelevant by Q12', () => {
    expect(
      passive.finalDay.dayStats.marketShare,
      `passive Q12 share was ${(passive.finalDay.dayStats.marketShare * 100).toFixed(2)}%`,
    ).toBeLessThanOrEqual(0.025);
    expect(passive.finalDay.quarterReport?.benchmarkRank).toBe(5);
  });

  it('FrontierMax ships at least four action-backed releases and reaches capability 82', () => {
    const frontier = rivalByName(passive, 'FrontierMax');
    expect(
      acceptedFor(passive, frontier, 'deploy').length,
      `FrontierMax accepted ${acceptedFor(passive, frontier, 'deploy').length} deploys`,
    ).toBeGreaterThanOrEqual(4);
    expect(frontier.capability).toBeGreaterThanOrEqual(82);
  });

  // Retuned 2026-07-28, when distillation was parked (constants.ts
  // DISTILLATION_ENABLED). This used to read "CheapMind distills a utility
  // model and holds its final price at or below $3.25", and the distill count
  // was the interesting half: the value doctrine expressed itself as a cheap
  // student rather than as a price. With the mechanic parked, CheapMind's
  // doctrine has only the price and the release cadence left, so those are what
  // the contract pins — and it must issue NO distill command, because a
  // controller that keeps proposing a refused action is planning in bad faith.
  // Measured on this run: price $1.95, six action-backed releases, $16.3M cash.
  // What it lost is the 2.5B `-Lite`; see the report on this cycle.
  it('CheapMind holds a value price and ships, without reaching for a parked mechanic', () => {
    const cheap = rivalByName(passive, 'CheapMind');
    expect(acceptedFor(passive, cheap, 'distill')).toHaveLength(0);
    expect(
      passive.rivalActions.filter(
        (entry) => entry.actorId === cheap.id && entry.action.type === 'distill',
      ),
      'CheapMind proposed a distillation this build cannot execute',
    ).toHaveLength(0);
    expect(
      acceptedFor(passive, cheap, 'deploy').length,
      `CheapMind accepted ${acceptedFor(passive, cheap, 'deploy').length} deploys`,
    ).toBeGreaterThanOrEqual(4);
    expect(cheap.price).toBeLessThanOrEqual(3.25);
  });

  it('OpenForge compounds at least three open releases into ecosystem 60', () => {
    const open = rivalByName(passive, 'OpenForge');
    expect(
      acceptedFor(passive, open, 'releaseOpenWeights').length,
      `OpenForge accepted ${acceptedFor(passive, open, 'releaseOpenWeights').length} open releases`,
    ).toBeGreaterThanOrEqual(3);
    expect(open.company.ecosystem).toBeGreaterThanOrEqual(60);
  });

  it('keeps every autonomous rival solvent through its full strategy program', () => {
    for (const rival of passive.state.rivals) {
      expect(
        rival.company.cash,
        `${rival.name} finished with ${(rival.company.cash / 1_000_000).toFixed(2)}M cash`,
      ).toBeGreaterThan(0);
    }
  });

  it('makes every autonomous rival earn realized serving revenue over the full run', () => {
    for (const rival of passive.state.rivals) {
      const revenue = passive.actorStats
        .filter((entry) => entry.actorId === rival.id)
        .reduce((sum, entry) => sum + entry.revenueToday, 0);
      expect(
        revenue,
        `${rival.name} completed Q12 without booking any serving revenue`,
      ).toBeGreaterThan(0);
    }
  });
});

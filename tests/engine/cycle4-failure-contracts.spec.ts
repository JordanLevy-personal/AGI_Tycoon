import { describe, expect, it } from 'vitest';
import {
  ECOSYSTEM_WIN_THRESHOLD,
  GAME_LENGTH_QUARTERS,
  TRUST_WIN_THRESHOLD,
} from '../../src/engine/constants';
import { evaluateEnding } from '../../src/engine/endings';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type {
  EndingEvaluation,
  CrownEndingId,
  GameState,
} from '../../src/engine/types';
import { makeModel, makeRival, makeState } from './fixtures';
import {
  doNothingPolicy,
  playGame,
  starveInferencePolicy,
  type Policy,
} from './policies';

const evaluateAtShare = evaluateEnding;

const OPERATING_COLLAPSE = 'operatingCollapse';
const MARKET_IRRELEVANCE = 'marketIrrelevance';
const MEANINGFUL_ADOPTION_SHARE = 0.03;
const IRRELEVANT_SHARE = 0.01;

function playUntilOperatingCollapse(
  policy: Policy,
  seed = 7,
  eventsEnabled = false,
): { quarter: number; ending: EndingEvaluation } | undefined {
  let state = {
    ...createInitialState(seed),
    eventsEnabled,
  };

  for (let quarter = 1; quarter <= GAME_LENGTH_QUARTERS; quarter += 1) {
    let result = runDay(state, policy(state, quarter));
    while (!result.quarterReport) {
      result = runDay(result.state, []);
    }
    state = result.state;

    const ending = evaluateAtShare(state, {
      marketShare: result.dayStats.marketShare,
    });
    if (ending.primary === OPERATING_COLLAPSE) {
      return { quarter, ending };
    }
  }

  return undefined;
}

function playStarvedRun(seed: number): {
  final: EndingEvaluation['primary'];
  collapseQuarter?: number;
  everAchieved: CrownEndingId[];
} {
  let state = { ...createInitialState(seed), eventsEnabled: true };
  const everAchieved: CrownEndingId[] = [];
  let ending: EndingEvaluation = { primary: 'alsoRan', achieved: [] };

  for (let quarter = 1; quarter <= GAME_LENGTH_QUARTERS; quarter += 1) {
    let result = runDay(state, starveInferencePolicy(state, quarter));
    while (!result.quarterReport) {
      result = runDay(result.state, []);
    }
    state = result.state;
    ending = evaluateAtShare(state, {
      marketShare: result.dayStats.marketShare,
    });
    everAchieved.push(...ending.achieved);
    if (ending.primary === OPERATING_COLLAPSE) {
      return { final: ending.primary, collapseQuarter: quarter, everAchieved };
    }
  }

  return { final: ending.primary, everAchieved };
}

describe('Cycle 4 meaningful failure contracts', () => {
  it('does not close an unhealthy lab before six completed quarters', () => {
    const state = makeState({
      quarter: 6,
      rivals: [makeRival({ capability: 99, price: 5 })],
    });
    state.company.trust = 0;

    expect(evaluateAtShare(state, { marketShare: 0 }).primary).toBe('alsoRan');
  });

  it('requires both collapsed trust and vanished adoption at the Q6 gate', () => {
    // Cycle 1 moved the trust bar 35 -> 40: in a contested market the
    // customers leave before the outage can finish the job, so a starved lab
    // settles around 36 instead of driving trust into the twenties.
    const collapsed = makeState({
      quarter: 7,
      rivals: [makeRival({ capability: 99, price: 5 })],
    });
    collapsed.company.trust = 40;

    expect(
      evaluateAtShare(collapsed, { marketShare: 0.005 }).primary,
    ).toBe(OPERATING_COLLAPSE);

    const trusted = structuredClone(collapsed);
    trusted.company.trust = 41;
    expect(evaluateAtShare(trusted, { marketShare: 0.005 }).primary).toBe(
      'alsoRan',
    );
    expect(evaluateAtShare(collapsed, { marketShare: 0.0051 }).primary).toBe(
      'alsoRan',
    );
  });

  it('keeps bankruptcy first and Q12 irrelevance more specific than collapse', () => {
    const state = makeState({
      quarter: 13,
      rivals: [makeRival({ capability: 99, price: 5 })],
    });
    state.company.trust = 0;
    state.company.cash = -1;
    expect(evaluateAtShare(state, { marketShare: 0 }).primary).toBe('bankrupt');

    state.company.cash = 1;
    expect(evaluateAtShare(state, { marketShare: 0 }).primary).toBe(
      MARKET_IRRELEVANCE,
    );
  });

  it('reserves also-ran for a credible uncrowned lab above the irrelevance line', () => {
    const state = makeState({
      quarter: 13,
      rivals: [makeRival({ capability: 99, price: 5 })],
    });

    expect(evaluateAtShare(state, { marketShare: 0.0251 }).primary).toBe(
      'alsoRan',
    );
  });

  it('terminates inference starvation as an operating collapse during Q6-Q8', () => {
    const terminal = playUntilOperatingCollapse(starveInferencePolicy);

    expect(
      terminal,
      'starvation never produced an operating-collapse ending',
    ).toBeDefined();
    expect(terminal?.quarter).toBeGreaterThanOrEqual(6);
    expect(terminal?.quarter).toBeLessThanOrEqual(8);
    expect(terminal?.ending.primary).toBe(OPERATING_COLLAPSE);
  });

  it('never lets stochastic events rescue a starved lab', () => {
    // Cycle 1 loosened this from "every seed collapses in Q6-Q8" to "no seed
    // survives, and the ones that collapse still do it in Q6-Q8". In a
    // contested market the customers walk away before the outage finishes the
    // job, so a lucky trust card can leave a starved lab merely irrelevant
    // instead of formally collapsed. Both are losses; neither is recoverable.
    const losses = new Set([OPERATING_COLLAPSE, MARKET_IRRELEVANCE]);
    const collapses: number[] = [];

    for (const seed of [1, 7, 19, 42, 73]) {
      const run = playStarvedRun(seed);

      expect(run.everAchieved, `seed ${seed} earned a crown`).toEqual([]);
      expect(losses.has(run.final), `seed ${seed} ended ${run.final}`).toBe(true);
      if (run.collapseQuarter !== undefined) {
        collapses.push(run.collapseQuarter);
        expect(run.collapseQuarter).toBeGreaterThanOrEqual(6);
        expect(run.collapseQuarter).toBeLessThanOrEqual(8);
      }
    }

    // The collapse remains the normal outcome, not the exception.
    expect(collapses.length).toBeGreaterThanOrEqual(4);
  }, 60_000);

  it('gives a passive Q12 lab a specific market-irrelevance ending', () => {
    const run = playGame(doNothingPolicy);
    const finalQuarter = run.log.at(-1);

    expect(finalQuarter?.quarter).toBe(GAME_LENGTH_QUARTERS);
    expect(finalQuarter?.marketShare).toBeLessThanOrEqual(0.025);
    expect(
      evaluateAtShare(run.state, {
        marketShare: finalQuarter?.marketShare ?? 1,
      }).primary,
    ).toBe(MARKET_IRRELEVANCE);
    expect(MARKET_IRRELEVANCE).not.toBe('alsoRan');
  });

  const crownCases: readonly {
    name: string;
    crown: CrownEndingId;
    state: () => GameState;
  }[] = [
    {
      name: 'frontier',
      crown: 'frontierLab',
      state: () => makeState({ rivals: [makeRival({ capability: 40 })] }),
    },
    {
      name: 'efficient utility',
      crown: 'efficientUtility',
      state: () =>
        makeState({
          models: [makeModel({ price: 2 })],
          rivals: [makeRival({ capability: 80, price: 25 })],
        }),
    },
    {
      name: 'open ecosystem',
      crown: 'openEcosystem',
      state: () => {
        const state = makeState({
          rivals: [makeRival({ capability: 99 })],
        });
        state.company.ecosystem = ECOSYSTEM_WIN_THRESHOLD;
        return state;
      },
    },
    {
      name: 'trusted enterprise',
      crown: 'trustedEnterprise',
      state: () => {
        const state = makeState({
          models: [makeModel({ demandBase: 300_000 })],
          rivals: [makeRival({ capability: 99 })],
        });
        state.company.trust = TRUST_WIN_THRESHOLD;
        return state;
      },
    },
  ];

  it.each(crownCases)(
    'requires meaningful adoption before awarding the $name crown',
    ({ crown, state: makeCrownState }) => {
      const state = makeCrownState();

      expect(
        evaluateAtShare(state, { marketShare: IRRELEVANT_SHARE }).achieved,
      ).not.toContain(crown);
      expect(
        evaluateAtShare(state, {
          marketShare: MEANINGFUL_ADOPTION_SHARE,
        }).achieved,
      ).toContain(crown);
    },
  );
});

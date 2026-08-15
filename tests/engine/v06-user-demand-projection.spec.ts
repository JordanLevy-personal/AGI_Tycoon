import { describe, expect, it } from 'vitest';
import { DAYS_PER_QUARTER } from '../../src/engine/constants';
import {
  LEGACY_V05_RULESET_ID,
  LEGACY_V06_RULESET_ID,
} from '../../src/engine/core/rules';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { GameState, ModelEntity, Segment } from '../../src/engine/types';

const SEGMENTS: readonly Segment[] = [
  'developers',
  'enterprise',
  'massMarket',
];

function actorModels(state: GameState, actorId: string): ModelEntity[] {
  if (actorId === 'player') return state.models;
  return state.rivals.find((rival) => rival.id === actorId)?.models ?? [];
}

describe('v0.6 cohort demand compatibility projection', () => {
  it('projects exact cohort requests into player and rival model demandBase', () => {
    const result = runDay(
      createInitialState(606_901, {
        rulesetId: LEGACY_V06_RULESET_ID,
      }),
      [],
    );
    const rows = result.userEconomy?.cohorts ?? [];
    const actors = ['player', ...result.state.rivals.map((rival) => rival.id)];

    for (const actorId of actors) {
      for (const model of actorModels(result.state, actorId)) {
        if (model.status !== 'serving' && model.status !== 'openWeights') {
          expect(model.demandBase).toBe(0);
          continue;
        }
        const matching = rows.filter(
          (row) => row.actorId === actorId && row.modelId === model.id,
        );
        const requestedBySegment = Object.fromEntries(
          SEGMENTS.map((segment) => [
            segment,
            matching
              .filter((row) => row.segmentId === segment)
              .reduce((sum, row) => sum + row.requestedTokens, 0),
          ]),
        ) as Record<Segment, number>;
        const requestedToday = Object.values(requestedBySegment).reduce(
          (sum, value) => sum + value,
          0,
        );

        expect(model.demandBase).toBeCloseTo(
          requestedToday * DAYS_PER_QUARTER,
          9,
        );
        if (requestedToday > 0) {
          for (const segment of SEGMENTS) {
            expect(model.demandMix[segment]).toBeCloseTo(
              requestedBySegment[segment] / requestedToday,
              12,
            );
          }
        }
      }
    }

    const player = result.state.models.find(
      (model) => model.status === 'serving' || model.status === 'openWeights',
    );
    expect(player).toBeDefined();
    const metric = `model:${player?.id}:demandBase`;
    const before = result.state.accrual.startValues[metric] ?? 0;
    const contributions = result.state.accrual.contributions[metric] ?? [];
    expect(contributions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: 'users:cohort-demand' }),
      ]),
    );
    expect(
      before +
        contributions.reduce((sum, contribution) => sum + contribution.amount, 0),
    ).toBeCloseTo(player?.demandBase ?? 0, 9);
  });

  it('leaves the tagged v0.5 demand law and inert user records unchanged', () => {
    const source = createInitialState(606_902, {
      rulesetId: LEGACY_V05_RULESET_ID,
    });
    const before = source.models.map((model) => model.demandBase);
    const result = runDay(source, []);

    expect(result.userEconomy).toBeUndefined();
    expect(result.state.userMarket.cohorts).toEqual([]);
    expect(result.state.models.map((model) => model.demandBase)).not.toEqual(
      before.map(() => 0),
    );
    expect(
      Object.values(result.state.accrual.contributions)
        .flat()
        .some((contribution) => contribution.source === 'users:cohort-demand'),
    ).toBe(false);
  });
});

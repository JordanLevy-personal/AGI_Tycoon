import { describe, expect, it } from 'vitest';
import { LAUNCH_RAMP_DAYS } from '../../src/engine/constants';
import { LEGACY_V06_RULESET_ID } from '../../src/engine/core/rules';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { DayResult, ModelEntity } from '../../src/engine/types';

interface OfferScoreRow {
  readonly modelId: string;
  readonly segmentId: string;
  readonly contributions: readonly {
    sourceKind: string;
    contribution: number;
  }[];
}

function awareness(
  result: DayResult,
  modelId: string,
  segmentId = 'developers',
): number {
  const score = result.userEconomy?.offerScores.find(
    (row) => row.modelId === modelId && row.segmentId === segmentId,
  ) as OfferScoreRow | undefined;
  const term = score?.contributions.find(
    (contribution) => contribution.sourceKind === 'awareness',
  );
  if (!term) {
    throw new Error(`Missing awareness evidence for ${modelId}/${segmentId}.`);
  }
  return term.contribution;
}

describe('v0.6 launch awareness ramp', () => {
  it('grows a new model from bounded launch exposure to the mature lab audience', () => {
    const state = createInitialState(60_650, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    state.company.hype = 80;
    const opening = state.models[0]!;
    const newcomer: ModelEntity = {
      ...structuredClone(opening),
      id: 'player-newcomer',
      name: 'Newcomer',
      status: 'ready',
      releasedQuarter: undefined,
      releasedDay: undefined,
      launchPrice: undefined,
      demandBase: 0,
      demandRamp: undefined,
      lifetime: { revenue: 0, cost: 0 },
    };
    state.models.push(newcomer);

    let result = runDay(state, [
      { type: 'deploy', modelId: newcomer.id, price: opening.price },
    ]);
    const matureExposure = awareness(result, opening.id);
    const launchExposure = awareness(result, newcomer.id);

    expect(launchExposure).toBeGreaterThan(0);
    expect(launchExposure).toBeLessThan(matureExposure);

    let midpointExposure = launchExposure;
    const exposures = [launchExposure];
    for (let elapsed = 1; elapsed <= LAUNCH_RAMP_DAYS; elapsed += 1) {
      result = runDay(result.state, []);
      exposures.push(awareness(result, newcomer.id));
      if (elapsed === Math.floor(LAUNCH_RAMP_DAYS / 2)) {
        midpointExposure = awareness(result, newcomer.id);
      }
    }

    expect(midpointExposure).toBeGreaterThan(launchExposure);
    expect(awareness(result, newcomer.id)).toBeCloseTo(
      awareness(result, opening.id),
      12,
    );
    const gain = (from: number) => exposures[from + 1]! - exposures[from]!;
    expect(gain(0)).toBeLessThan(
      gain(Math.floor(LAUNCH_RAMP_DAYS / 2)),
    );
    expect(gain(LAUNCH_RAMP_DAYS - 1)).toBeLessThan(
      gain(Math.floor(LAUNCH_RAMP_DAYS / 2)),
    );
  });

  it('keeps the v0.5 user-market replacement disabled', () => {
    const state = createInitialState(50_650, { rulesetId: 'v0.5.0' });
    const before = structuredClone(state.models[0]!.demandRamp);
    const result = runDay(state, []);

    expect(result.userEconomy).toBeUndefined();
    expect(state.models[0]!.demandRamp).toEqual(before);
  });
});

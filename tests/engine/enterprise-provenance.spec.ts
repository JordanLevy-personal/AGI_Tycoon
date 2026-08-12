import { describe, expect, it } from 'vitest';
import { EVENT_DECK, findEvent } from '../../src/engine/data/events';
import {
  applyActions,
  applyRivalActions,
  runDay,
} from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type {
  GameState,
  MetricTrace,
  QuarterReport,
} from '../../src/engine/types';
import { makeCompany, makeRival, makeState } from './fixtures';

const PUBLISHER_DEAL = 'publisherDeal';
const PROVENANCE_TRUST_GAIN = 4;
const DATA_LAWSUIT_INDEX = EVENT_DECK.findIndex(
  (event) => event.id === 'dataLawsuit',
);

function trustTrace(report: QuarterReport): MetricTrace {
  const trace = report.traces.find((candidate) => candidate.metric === 'trust');
  if (!trace) {
    throw new Error('Expected a trust trace');
  }
  return trace;
}

function closeQuarterWithDataLawsuit(state: GameState) {
  let current = state;
  while (current.dayOfQuarter < 90) {
    current = runDay(current, []).state;
  }
  return runDay(
    current,
    [],
    () => (DATA_LAWSUIT_INDEX + 0.5) / EVENT_DECK.length,
  );
}

describe('Cycle 6 licensed enterprise provenance', () => {
  it('grants the player exactly +4 trust with a balanced provenance trace', () => {
    const state = makeState({
      company: makeCompany({ trust: 50 }),
      rivals: [],
    });
    const result = applyActions(state, [
      { type: 'acquireDataSource', sourceId: PUBLISHER_DEAL },
    ]);
    const provenance = result.state.accrual.contributions.trust?.find(
      (contribution) =>
        contribution.amount === PROVENANCE_TRUST_GAIN &&
        /publisher|provenance/i.test(contribution.label),
    );

    expect(result.actorActions[0]?.outcome).toBe('accepted');
    expect(result.state.company.trust).toBe(54);
    expect(provenance).toBeDefined();
    expect(
      (result.state.accrual.startValues.trust ?? state.company.trust) +
        (result.state.accrual.contributions.trust ?? []).reduce(
          (sum, contribution) => sum + contribution.amount,
          0,
        ),
    ).toBe(result.state.company.trust);
  });

  it('applies the same +4 trust effect through the canonical rival adapter', () => {
    const rival = makeRival({
      id: 'enterprise-rival',
      strategy: 'enterprise',
      company: makeCompany({ trust: 50 }),
      dataSources: [],
    });
    const state = makeState({ rivals: [rival] });
    const result = applyRivalActions(state, rival.id, [
      { type: 'acquireDataSource', sourceId: PUBLISHER_DEAL },
    ]);
    const updated = result.state.rivals.find(
      (candidate) => candidate.id === rival.id,
    );

    expect(result.actorActions[0]).toMatchObject({
      actorId: rival.id,
      origin: 'rival',
      outcome: 'accepted',
      action: {
        type: 'acquireDataSource',
        sourceId: PUBLISHER_DEAL,
      },
    });
    expect(updated?.company.trust).toBe(54);
  });

  it('declares the lawsuit defense as data, not a simulation id branch', () => {
    expect(findEvent('dataLawsuit')).toMatchObject({
      mitigation: {
        requiresSourceId: PUBLISHER_DEAL,
        effects: { trust: 0 },
      },
    });
  });

  it('keeps the unlicensed data lawsuit at a traced -5 trust', () => {
    const state = makeState({
      eventsEnabled: true,
      company: makeCompany({ trust: 50 }),
      dataSources: [],
    });
    const result = closeQuarterWithDataLawsuit(state);
    const trace = trustTrace(result.quarterReport!);
    const lawsuit = trace.contributions.find(
      (contribution) => contribution.source === 'event:dataLawsuit',
    );

    expect(result.quarterReport?.headlines).toContain(
      'A publisher files suit over training data provenance.',
    );
    expect(lawsuit?.amount).toBe(-5);
    expect(
      trace.before +
        trace.contributions.reduce(
          (sum, contribution) => sum + contribution.amount,
          0,
        ),
    ).toBeCloseTo(trace.after, 8);
  });

  it('uses licensed provenance to remove the lawsuit trust loss visibly', () => {
    const state = makeState({
      eventsEnabled: true,
      company: makeCompany({ trust: 50 }),
      dataSources: [PUBLISHER_DEAL],
    });
    const result = closeQuarterWithDataLawsuit(state);
    const trace = trustTrace(result.quarterReport!);
    const lawsuit = trace.contributions.find(
      (contribution) => contribution.source === 'event:dataLawsuit',
    );

    expect(lawsuit?.amount ?? 0).toBe(0);
    expect(result.quarterReport?.headlines).not.toContain(
      'A publisher files suit over training data provenance.',
    );
    expect(
      result.quarterReport?.headlines.some((headline) =>
        /licensed|provenance|documentation/i.test(headline),
      ),
    ).toBe(true);
    expect(
      trace.before +
        trace.contributions.reduce(
          (sum, contribution) => sum + contribution.amount,
          0,
        ),
    ).toBeCloseTo(trace.after, 8);
  });

  it('keeps stochastic events off in the standard game state', () => {
    expect(createInitialState(7).eventsEnabled).toBe(false);
  });

  it('preserves deterministic event behavior when experimental events are opted in', () => {
    const first = makeState({ seed: 97, eventsEnabled: true });
    const second = makeState({ seed: 97, eventsEnabled: true });
    const a = closeQuarterWithDataLawsuit(first);
    const b = closeQuarterWithDataLawsuit(second);

    expect(a.quarterReport).toEqual(b.quarterReport);
    expect(
      a.quarterReport?.headlines.some((headline) =>
        EVENT_DECK.some((event) =>
          event.headline === headline ||
          /licensed|provenance|documentation/i.test(headline),
        ),
      ),
    ).toBe(true);
  });
});

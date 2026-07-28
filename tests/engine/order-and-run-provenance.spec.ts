import { describe, expect, it } from 'vitest';
import { applyActions, applyRivalActions, runDay } from '../../src/engine/simulation';
import { currentDay } from '../../src/engine/state';
import { makeModel, makeRival, makeState } from './fixtures';

/**
 * Two small records the UI cannot honestly do without.
 *
 * A pending order knows when it lands and never knew when it was placed, so
 * "ordered 40 GPUs, 12 days ago, 6 to go" was two thirds guesswork. And a
 * training run knows its reservation, which for an auto run is a fallback
 * rather than a fact — so an estimated finish date computed from it would be
 * confidently wrong exactly when the fleet is contested.
 */
describe('GPU order provenance', () => {
  it('stamps the day an order was placed alongside the day it lands', () => {
    const state = makeState({ quarter: 2, dayOfQuarter: 20 });

    const result = applyActions(state, [{ type: 'buyGpus', count: 12 }]);

    const [delivery] = result.state.pendingGpuDeliveries;
    expect(delivery.count).toBe(12);
    expect(delivery.orderedOnDay).toBe(currentDay(state));
    expect(delivery.arrivesOnDay).toBe(
      currentDay(state) + state.gpuMarket.leadTimeDays,
    );
  });

  it('stamps a rival order through the same canonical action', () => {
    const state = makeState({
      quarter: 1,
      dayOfQuarter: 7,
      rivals: [makeRival({ id: 'r1' })],
    });

    const result = applyRivalActions(state, 'r1', [{ type: 'buyGpus', count: 30 }]);

    expect(result.state.rivals[0].pendingGpuDeliveries[0].orderedOnDay).toBe(7);
  });

  it('leaves an order placed before the record undated rather than inventing one', () => {
    const state = makeState({
      pendingGpuDeliveries: [{ count: 5, arrivesOnDay: 9 }],
    });

    const after = runDay(state, []);

    expect(after.state.pendingGpuDeliveries[0].orderedOnDay).toBeUndefined();
  });
});

describe('training run allocation provenance', () => {
  it('records what a manual run actually absorbed today', () => {
    const state = makeState({
      models: [makeModel({ id: 'm1', demandBase: 0 })],
      trainingRuns: [
        {
          id: 'run-1',
          kind: 'pretrain',
          modelId: 'm1',
          reservedGpus: 40,
          targetGpuDays: 400,
          investedGpuDays: 0,
        },
      ],
    });

    const after = runDay(state, []);

    expect(after.state.trainingRuns[0].lastInvestedGpus).toBeCloseTo(40, 6);
    expect(after.state.trainingRuns[0].investedGpuDays).toBeCloseTo(40, 6);
  });

  it('records the smaller number on a run’s final partial day', () => {
    const state = makeState({
      models: [makeModel({ id: 'm1', demandBase: 0 })],
      trainingRuns: [
        {
          id: 'run-1',
          kind: 'pretrain',
          modelId: 'm1',
          reservedGpus: 40,
          targetGpuDays: 400,
          investedGpuDays: 390,
        },
      ],
    });

    const after = runDay(state, []);

    // The run finished and left state, so the record has to survive as the
    // day's fact rather than as a field on a run that no longer exists.
    expect(after.state.trainingRuns).toHaveLength(0);
    expect(after.dayStats.reservedGpus).toBeCloseTo(10, 6);
  });

  it('records a zero for an auto run the fleet had nothing left for', () => {
    const state = makeState({
      // One model with real demand plus a manual run claiming the rest: the
      // auto run is legitimately last in the queue and gets nothing.
      models: [makeModel({ id: 'm1', demandBase: 5_000_000 })],
      trainingRuns: [
        {
          id: 'manual',
          kind: 'pretrain',
          modelId: 'm1',
          reservedGpus: 100,
          targetGpuDays: 4_000,
          investedGpuDays: 0,
        },
        {
          id: 'auto',
          kind: 'pretrain',
          modelId: 'm1',
          reservedGpus: 0,
          autoReserve: true,
          targetGpuDays: 4_000,
          investedGpuDays: 0,
        },
      ],
    });

    const after = runDay(state, []);
    const auto = after.state.trainingRuns.find((run) => run.id === 'auto');

    expect(auto?.lastInvestedGpus).toBe(0);
  });

  it('leaves a run that has not been settled yet without a record', () => {
    const state = makeState({
      models: [makeModel({ id: 'm1' })],
      trainingRuns: [
        {
          id: 'run-1',
          kind: 'pretrain',
          modelId: 'm1',
          reservedGpus: 10,
          targetGpuDays: 100,
          investedGpuDays: 0,
        },
      ],
    });

    expect(state.trainingRuns[0].lastInvestedGpus).toBeUndefined();
  });
});

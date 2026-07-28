import { describe, expect, it } from 'vitest';
import { buildPendingOrders } from '../../src/ui/fleetOrders';
import { trainingEta } from '../../src/ui/trainingEta';
import { makeRival, makeState } from '../engine/fixtures';
import type { TrainingRun } from '../../src/engine/types';

function run(overrides: Partial<TrainingRun> = {}): TrainingRun {
  return {
    id: 'run-1',
    kind: 'pretrain',
    modelId: 'm1',
    reservedGpus: 40,
    targetGpuDays: 400,
    investedGpuDays: 120,
    ...overrides,
  };
}

describe('pending GPU orders, across the whole market', () => {
  function field() {
    return makeState({
      company: { ...makeState().company, name: 'Aurora Labs' },
      pendingGpuDeliveries: [
        { count: 40, orderedOnDay: 48, arrivesOnDay: 62 },
        { count: 10, orderedOnDay: 50, arrivesOnDay: 55 },
      ],
      rivals: [
        makeRival({
          id: 'frontiermax',
          strategy: 'frontier',
          pendingGpuDeliveries: [{ count: 300, orderedOnDay: 40, arrivesOnDay: 58 }],
        }),
        makeRival({ id: 'cheapmind', strategy: 'cheap', pendingGpuDeliveries: [] }),
      ],
    });
  }

  it('lists every lab’s orders, soonest landing first', () => {
    const rows = buildPendingOrders(field(), 54);

    expect(rows.map((row) => [row.lab, row.count, row.arrivesOnDay])).toEqual([
      ['Aurora Labs', 10, 55],
      ['FrontierMax', 300, 58],
      ['Aurora Labs', 40, 62],
    ]);
  });

  it('counts the days left against today, and never counts backwards', () => {
    const rows = buildPendingOrders(field(), 54);

    expect(rows[0].daysRemaining).toBe(1);
    expect(rows[2].daysRemaining).toBe(8);
    expect(buildPendingOrders(field(), 70)[0].daysRemaining).toBe(0);
  });

  it('says when an order was placed, and says nothing when it cannot', () => {
    const rows = buildPendingOrders(field(), 54);
    expect(rows[0].orderedLabel).toBe('D50');

    const legacy = buildPendingOrders(
      makeState({ pendingGpuDeliveries: [{ count: 5, arrivesOnDay: 60 }] }),
      54,
    );
    expect(legacy[0].orderedOnDay).toBeUndefined();
    expect(legacy[0].orderedLabel).toBe('—');
  });

  it('marks the player’s own row and colours every row by its lab', () => {
    const rows = buildPendingOrders(field(), 54);

    expect(rows.filter((row) => row.isPlayer)).toHaveLength(2);
    expect(rows.find((row) => row.lab === 'FrontierMax')?.color).toBe('#ff5c5c');
    expect(rows.find((row) => row.isPlayer)?.color).toBe('#3ddc84');
    expect(rows.every((row) => row.actorId.length > 0)).toBe(true);
  });

  it('is empty, not broken, when nobody is expanding', () => {
    expect(buildPendingOrders(makeState(), 12)).toEqual([]);
  });
});

describe('training run finish estimates', () => {
  it('divides the compute still owed by the GPUs actually feeding the run', () => {
    // 280 GPU-days left at 40 a day.
    const eta = trainingEta(run());

    expect(eta.remainingGpuDays).toBeCloseTo(280, 6);
    expect(eta.gpusToday).toBe(40);
    expect(eta.days).toBe(7);
    expect(eta.stalled).toBe(false);
    expect(eta.label).toContain('7d');
    expect(eta.label).toContain('40');
  });

  it('re-derives the moment the reservation changes', () => {
    expect(trainingEta(run({ reservedGpus: 70 })).days).toBe(4);
    expect(trainingEta(run({ reservedGpus: 20 })).days).toBe(14);
  });

  it('reads an auto run off what it actually received, not what it asked for', () => {
    const eta = trainingEta(
      run({ autoReserve: true, reservedGpus: 90, lastInvestedGpus: 35 }),
    );

    expect(eta.gpusToday).toBe(35);
    expect(eta.days).toBe(8);
  });

  it('calls a starved auto run stalled instead of infinite', () => {
    const eta = trainingEta(
      run({ autoReserve: true, reservedGpus: 90, lastInvestedGpus: 0 }),
    );

    expect(eta.stalled).toBe(true);
    expect(eta.days).toBeUndefined();
    expect(eta.label.toLowerCase()).toContain('stalled');
  });

  it('waits for a day before guessing at an auto run that has never run', () => {
    const eta = trainingEta(run({ autoReserve: true, reservedGpus: 90 }));

    expect(eta.days).toBeUndefined();
    expect(eta.stalled).toBe(false);
    expect(eta.label.toLowerCase()).toContain('awaiting');
  });

  it('never promises less than a day, and caps the last day at what is left', () => {
    // 5 GPU-days left, 40 GPUs reserved: the run can only absorb 5 today.
    const eta = trainingEta(run({ investedGpuDays: 395 }));

    expect(eta.gpusToday).toBe(5);
    expect(eta.days).toBe(1);
    expect(eta.label).toContain('1d');
  });

  it('reports a finished run as done rather than as a division', () => {
    const eta = trainingEta(run({ investedGpuDays: 400 }));

    expect(eta.remainingGpuDays).toBe(0);
    expect(eta.days).toBe(0);
    expect(eta.label.toLowerCase()).toContain('complete');
  });
});

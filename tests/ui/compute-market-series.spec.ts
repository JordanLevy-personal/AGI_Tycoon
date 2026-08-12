import { describe, expect, it } from 'vitest';
import {
  buildGpuMarketFlow,
  sampleGpuMarket,
  type GpuMarketSample,
} from '../../src/ui/computeMarketSeries';
import { makeRival, makeState } from '../engine/fixtures';

function sample(overrides: Partial<GpuMarketSample> = {}): GpuMarketSample {
  return {
    day: 1,
    pricePerGpu: 60_000,
    availableSupply: 480,
    leadTimeDays: 15,
    rentPerQuarter: 12_000,
    unitsHeld: 500,
    ...overrides,
  };
}

describe('compute market sampling', () => {
  it('records the quoted terms and every unit the labs are holding', () => {
    const state = makeState({
      rivals: [makeRival({ id: 'r1' }), makeRival({ id: 'r2' })],
      pendingGpuDeliveries: [{ count: 25, arrivesOnDay: 40 }],
    });
    state.company.gpus = 100;
    state.company.rentedGpus = 50;
    state.rivals[0].company.gpus = 120;
    state.rivals[0].company.rentedGpus = 30;
    state.rivals[0].pendingGpuDeliveries = [{ count: 10, arrivesOnDay: 33 }];
    state.rivals[1].company.gpus = 120;

    const point = sampleGpuMarket(state, 7);

    expect(point.day).toBe(7);
    expect(point.pricePerGpu).toBe(state.gpuMarket.pricePerGpu);
    expect(point.availableSupply).toBe(state.gpuMarket.availableSupply);
    expect(point.leadTimeDays).toBe(state.gpuMarket.leadTimeDays);
    expect(point.rentPerQuarter).toBe(state.gpuMarket.rentPerQuarter);
    // A paid-for order is off the shelf even before it comes online.
    expect(point.unitsHeld).toBe(100 + 50 + 25 + 120 + 30 + 10 + 120);
  });
});

describe('compute market supply and demand', () => {
  it('reads demand off what the labs took, and supply off what appeared', () => {
    // Day 2: 20 units left the shelf for the labs, and 5 new ones came off
    // the production line (480 - 20 + 5 = 465).
    const flow = buildGpuMarketFlow(
      [
        sample({ day: 1, availableSupply: 480, unitsHeld: 500 }),
        sample({ day: 2, availableSupply: 465, unitsHeld: 520 }),
      ],
      30,
    );

    expect(flow).toHaveLength(1);
    expect(flow[0].day).toBe(2);
    expect(flow[0].demandPerDay).toBe(20);
    expect(flow[0].supplyPerDay).toBe(5);
  });

  it('reads a released rental as supply handed back, not as production', () => {
    const flow = buildGpuMarketFlow([
      sample({ day: 1, availableSupply: 400, unitsHeld: 600 }),
      sample({ day: 2, availableSupply: 450, unitsHeld: 550 }),
    ]);

    expect(flow[0].demandPerDay).toBe(-50);
    expect(flow[0].supplyPerDay).toBe(0);
  });

  it('smooths both flows over a trailing window', () => {
    const samples = [
      sample({ day: 1, availableSupply: 480, unitsHeld: 500 }),
      sample({ day: 2, availableSupply: 450, unitsHeld: 530 }),
      sample({ day: 3, availableSupply: 440, unitsHeld: 540 }),
      sample({ day: 4, availableSupply: 435, unitsHeld: 545 }),
    ];

    const wide = buildGpuMarketFlow(samples, 30);
    // Deltas of 30, 10, 5 — the trailing mean expands until the window fills.
    expect(wide.map((point) => point.demandPerDay)).toEqual([30, 20, 15]);

    const narrow = buildGpuMarketFlow(samples, 2);
    expect(narrow.map((point) => point.demandPerDay)).toEqual([30, 20, 7.5]);
  });

  it('carries the quoted terms through so price can be overlaid', () => {
    const flow = buildGpuMarketFlow([
      sample({ day: 1, pricePerGpu: 60_000 }),
      sample({ day: 2, pricePerGpu: 71_000, availableSupply: 300, leadTimeDays: 28 }),
    ]);

    expect(flow[0].pricePerGpu).toBe(71_000);
    expect(flow[0].availableSupply).toBe(300);
    expect(flow[0].leadTimeDays).toBe(28);
  });

  it('needs two days before it can describe a flow', () => {
    expect(buildGpuMarketFlow([])).toEqual([]);
    expect(buildGpuMarketFlow([sample()])).toEqual([]);
  });
});

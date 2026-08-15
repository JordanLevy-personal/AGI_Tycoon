import { describe, expect, it } from 'vitest';
import {
  GPU_OPEX_PER_QUARTER,
  GPU_RENT_PER_QUARTER,
} from '../../src/engine/constants';
import { LEGACY_V06_RULESET_ID } from '../../src/engine/core/rules';
import {
  RIVAL_COMPUTE_DOCTRINES,
  selectRivalComputePlan,
  type RivalComputePlanInput,
} from '../../src/engine/ai/RivalComputePlan';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { PlayerAction, RivalStrategy } from '../../src/engine/types';

/**
 * Rent for bursts, own for the long haul — for rivals too.
 *
 * The producer's queue has been missing its demand side since v2 shipped: no
 * rival ever bought a GPU, which is both unrealistic for a frontier lab and the
 * documented reason the book thins out after Q2. The decision a lab actually
 * makes is an arithmetic one — does a rack cost less to own over the horizon I
 * expect to hold it than to rent for the same time — gated by whether the cash
 * FLOW survives writing the cheque, not merely whether the balance sheet does.
 */

const REFERENCE: RivalComputePlanInput = {
  day: 200,
  quarter: 3,
  strategy: 'frontier',
  cash: 60_000_000,
  ownedGpus: 200,
  rentedGpus: 40,
  inTransitGpus: 0,
  openOrderUnits: 0,
  servingForecastGpus: 60,
  spotPricePerGpu: 60_000,
  rentPerQuarter: 15_000,
  settledQuarter: {
    quarter: 2,
    closedDay: 180,
    realizedNet: 4_000_000,
    netBurn: 0,
    runwayQuarters: null,
  },
  autoRent: undefined,
};

function planWith(
  overrides: Partial<RivalComputePlanInput>,
): ReturnType<typeof selectRivalComputePlan> {
  return selectRivalComputePlan({ ...REFERENCE, ...overrides });
}

function buyAction(
  actions: readonly PlayerAction[],
): Extract<PlayerAction, { type: 'buyGpus' }> | undefined {
  return actions.find(
    (action): action is Extract<PlayerAction, { type: 'buyGpus' }> =>
      action.type === 'buyGpus',
  );
}

function autoRentAction(
  actions: readonly PlayerAction[],
): Extract<PlayerAction, { type: 'setAutoRent' }> | undefined {
  return actions.find(
    (action): action is Extract<PlayerAction, { type: 'setAutoRent' }> =>
      action.type === 'setAutoRent',
  );
}

describe('every doctrine turns auto-rent on and names its own caps', () => {
  const strategies: RivalStrategy[] = [
    'frontier',
    'cheap',
    'open',
    'enterprise',
  ];

  it.each(strategies)('%s enables it with a rate cap of its own', (strategy) => {
    const plan = planWith({ strategy });
    const action = autoRentAction(plan.actions);

    expect(action?.enabled).toBe(true);
    expect(action!.maxRatePerQuarter).toBeGreaterThan(0);
    expect(action!.maxGpus).toBeGreaterThan(0);
  });

  it('says nothing when the settings it wants are already in force', () => {
    const first = planWith({});
    const settings = autoRentAction(first.actions)!;
    const second = planWith({
      autoRent: {
        enabled: true,
        maxRatePerQuarter: settings.maxRatePerQuarter!,
        maxGpus: settings.maxGpus!,
      },
    });

    expect(autoRentAction(second.actions)).toBeUndefined();
  });

  it('tightens the rate cap when the last closed quarter burned cash', () => {
    const healthy = autoRentAction(planWith({}).actions)!;
    const burning = autoRentAction(
      planWith({
        settledQuarter: {
          quarter: 2,
          closedDay: 180,
          realizedNet: -6_000_000,
          netBurn: 6_000_000,
          runwayQuarters: 1.5,
        },
      }).actions,
    )!;

    expect(burning.maxRatePerQuarter).toBeLessThan(healthy.maxRatePerQuarter!);
    expect(burning.maxGpus).toBeLessThanOrEqual(healthy.maxGpus!);
  });
});

describe('the rent-versus-own arithmetic', () => {
  it('rents while a rack is cheaper to rent over the horizon it would be held', () => {
    // Ownership over the frontier horizon costs spot/h + opex a quarter. Quote
    // rent under that and there is nothing to think about.
    const doctrine = RIVAL_COMPUTE_DOCTRINES.frontier;
    const ownCost =
      60_000 / doctrine.ownershipHorizonQuarters + GPU_OPEX_PER_QUARTER;
    const plan = planWith({ rentPerQuarter: ownCost * 0.8 });

    expect(buyAction(plan.actions)).toBeUndefined();
    expect(plan.ruleId).toBe('renting-is-cheaper');
  });

  it('buys once renting costs more than owning over that horizon', () => {
    const doctrine = RIVAL_COMPUTE_DOCTRINES.frontier;
    const ownCost =
      60_000 / doctrine.ownershipHorizonQuarters + GPU_OPEX_PER_QUARTER;
    const plan = planWith({ rentPerQuarter: ownCost * 1.3 });

    expect(buyAction(plan.actions)?.count).toBeGreaterThan(0);
    expect(plan.ruleId).toBe('own-beats-rent');
  });

  it('a doctrine that expects to hold racks longer buys at a lower rent', () => {
    const frontier = RIVAL_COMPUTE_DOCTRINES.frontier;
    const cheap = RIVAL_COMPUTE_DOCTRINES.cheap;

    // The frontier lab plans to keep the cluster; the cheap lab wants its money
    // back fast. Same market, different answers.
    expect(frontier.ownershipHorizonQuarters).toBeGreaterThan(
      cheap.ownershipHorizonQuarters,
    );
    const rent = 60_000 / frontier.ownershipHorizonQuarters + GPU_OPEX_PER_QUARTER + 500;
    expect(buyAction(planWith({ strategy: 'frontier', rentPerQuarter: rent }).actions))
      .toBeDefined();
    expect(buyAction(planWith({ strategy: 'cheap', rentPerQuarter: rent }).actions))
      .toBeUndefined();
  });
});

describe('cash flow, not just cash on hand, decides whether capital moves', () => {
  const dearRent = 30_000;

  it('a cash-rich lab with sustained demand commits', () => {
    const plan = planWith({ rentPerQuarter: dearRent });

    expect(buyAction(plan.actions)?.count).toBeGreaterThan(0);
  });

  it('a lab burning through its runway rents instead, however much cash it holds', () => {
    const plan = planWith({
      rentPerQuarter: dearRent,
      cash: 60_000_000,
      settledQuarter: {
        quarter: 2,
        closedDay: 180,
        realizedNet: -20_000_000,
        netBurn: 20_000_000,
        runwayQuarters: 3,
      },
    });

    expect(buyAction(plan.actions)).toBeUndefined();
    expect(plan.ruleId).toBe('cash-flow-protects-capital');
  });

  it('never writes a cheque that leaves it without runway', () => {
    const plan = planWith({
      rentPerQuarter: dearRent,
      cash: 12_000_000,
      settledQuarter: {
        quarter: 2,
        closedDay: 180,
        realizedNet: -2_000_000,
        netBurn: 2_000_000,
        runwayQuarters: 6,
      },
    });

    const order = buyAction(plan.actions);
    if (order) {
      const spend = order.count * 60_000;
      const doctrine = RIVAL_COMPUTE_DOCTRINES.frontier;
      expect(12_000_000 - spend).toBeGreaterThanOrEqual(
        2_000_000 * doctrine.minRunwayQuartersAfterBuy,
      );
    }
  });

  it('holds when no quarter has closed yet — there is no cash flow to read', () => {
    const plan = planWith({ rentPerQuarter: dearRent, settledQuarter: undefined });

    expect(buyAction(plan.actions)).toBeUndefined();
    expect(plan.ruleId).toBe('no-settled-quarter');
    // ...but it still rents. A lab without a closed book still has customers.
    expect(autoRentAction(plan.actions)?.enabled).toBe(true);
  });
});

describe('one lab, one place in the line', () => {
  it('does not order while its own order is still standing', () => {
    const plan = planWith({ rentPerQuarter: 30_000, openOrderUnits: 80 });

    expect(buyAction(plan.actions)).toBeUndefined();
    expect(plan.ruleId).toBe('queue-position-taken');
  });

  it('counts racks already committed against what it still wants', () => {
    const withNothing = buyAction(
      planWith({ rentPerQuarter: 30_000 }).actions,
    )!.count;
    const withTransit = buyAction(
      planWith({ rentPerQuarter: 30_000, inTransitGpus: 40 }).actions,
    );

    expect(withTransit === undefined || withTransit.count < withNothing).toBe(
      true,
    );
  });

  it('stops buying once the fleet is the size the doctrine wants', () => {
    const plan = planWith({
      rentPerQuarter: 30_000,
      ownedGpus: 5_000,
      servingForecastGpus: 60,
    });

    expect(buyAction(plan.actions)).toBeUndefined();
    expect(plan.ruleId).toBe('fleet-is-sized');
  });
});

describe('doctrine flavour is visible in the order, not just the rationale', () => {
  it('frontier commits the biggest cluster, cheap the smallest', () => {
    expect(
      RIVAL_COMPUTE_DOCTRINES.frontier.trainingFleetTargetGpus,
    ).toBeGreaterThan(RIVAL_COMPUTE_DOCTRINES.cheap.trainingFleetTargetGpus);
    expect(
      RIVAL_COMPUTE_DOCTRINES.enterprise.maxOrderFleetFraction,
    ).toBeLessThan(RIVAL_COMPUTE_DOCTRINES.frontier.maxOrderFleetFraction);
  });

  it('every doctrine caps rent somewhere near the reference rate', () => {
    for (const doctrine of Object.values(RIVAL_COMPUTE_DOCTRINES)) {
      const cap = doctrine.rentRateCapMultiple * GPU_RENT_PER_QUARTER;
      expect(cap).toBeGreaterThan(GPU_RENT_PER_QUARTER * 0.8);
      expect(cap).toBeLessThan(GPU_RENT_PER_QUARTER * 3);
    }
  });
});

/**
 * The same decision, seen from outside: a twelve-quarter market with nobody
 * touching the player's controls. Before this cycle every assertion below was
 * false by construction — no rival lab had ever placed a GPU order, and no
 * rival had ever had `autoRent` set.
 */
describe('rivals stand in the producer queue and rent through the same switch', () => {
  const RUN_DAYS = 1_080;

  function passiveRun(seed: number) {
    let state = {
      ...createInitialState(seed, {
        rulesetId: LEGACY_V06_RULESET_ID,
      }),
      eventsEnabled: false,
    };
    const orders: { lab: string; units: number; day: number }[] = [];
    let peakAutoRented = 0;
    let daysAutoRenting = 0;

    for (let day = 1; day <= RUN_DAYS; day += 1) {
      const before = new Set(
        state.gpuMarket.producer.queue.map((order) => order.id),
      );
      const result = runDay(state, []);
      state = result.state;
      for (const order of state.gpuMarket.producer.queue) {
        if (order.buyerKind !== 'lab' || order.buyerId === 'player') continue;
        if (before.has(order.id)) continue;
        const lab = state.rivals.find((entry) => entry.id === order.buyerId);
        orders.push({
          lab: lab?.name ?? order.buyerId,
          units: order.units,
          day: order.orderedOnDay,
        });
      }
      const held = state.rivals.reduce(
        (sum, rival) => sum + (rival.company.autoRentedGpus ?? 0),
        0,
      );
      peakAutoRented = Math.max(peakAutoRented, held);
      if (held > 0) daysAutoRenting += 1;
    }
    return { state, orders, peakAutoRented, daysAutoRenting };
  }

  it('every doctrine commits capital at least once over a full run', () => {
    const run = passiveRun(7);
    const buyers = new Set(run.orders.map((order) => order.lab));

    expect(run.orders.length).toBeGreaterThan(0);
    expect(buyers.size).toBeGreaterThanOrEqual(3);
    for (const order of run.orders) {
      expect(order.units).toBeGreaterThan(0);
    }
  });

  it('turns rented capacity into owned capacity rather than piling both up', () => {
    const run = passiveRun(7);

    for (const rival of run.state.rivals) {
      expect(rival.company.autoRent?.enabled).toBe(true);
      expect(rival.company.gpus).toBeGreaterThan(0);
    }
    // Somebody's fleet grew by buying, and nobody's ran away with it.
    const grew = run.state.rivals.filter((rival) => rival.company.gpus > 160);
    expect(grew.length).toBeGreaterThan(0);
    // 600 -> 800 on 2026-07-29 (balance pass 2). The rail is against a lab
    // running away with the whole producer's output, not a pinned number: the
    // elasticity rebalance grew the addressable market, so the book every lab
    // is answering with capital is bigger. Measured, the largest fleet any
    // rival ended a run with across the 56-run seed-1-to-8 sweep is OpenForge
    // at 664 racks, and this passive seed-7 run puts one lab at 628.
    for (const rival of run.state.rivals) {
      expect(rival.company.gpus).toBeLessThan(800);
    }
  });

  it('actually uses auto-rent day to day, not merely as a switch that is on', () => {
    const run = passiveRun(7);

    expect(run.peakAutoRented).toBeGreaterThan(0);
    expect(run.daysAutoRenting).toBeGreaterThan(RUN_DAYS / 4);
  });

  it('never buys a lab into immediate distress', () => {
    const run = passiveRun(7);

    for (const rival of run.state.rivals) {
      if (rival.solvency?.status !== 'active') continue;
      expect(rival.company.cash).toBeGreaterThan(0);
    }
  });
});

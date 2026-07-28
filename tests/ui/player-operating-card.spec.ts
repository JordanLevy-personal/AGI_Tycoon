import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { QuarterReport } from '../../src/engine/types';
import { buildPlayerOperatingCard } from '../../src/ui/playerOperatingCard';
import { makeModel, makeState } from '../engine/fixtures';
import { makeActorDay, makeDayStats, makeShare } from './fixtures';

function state() {
  return makeState({
    company: {
      name: 'Helix Labs',
      cash: 12_000_000,
      gpus: 240,
      rentedGpus: 60,
      hype: 40,
      trust: 50,
      ownershipFraction: 0.72,
      valuation: 30_000_000,
      ecosystem: 18,
      sentiment: 50,
      momentum: 0,
    },
    models: [
      makeModel({ id: 'nova-1', name: 'Nova-1', price: 10, status: 'serving' }),
      makeModel({
        id: 'nova-2',
        name: 'Nova-2',
        price: 24,
        status: 'serving',
        stats: {
          capability: 71,
          knowledge: 71,
          alignment: 71,
          efficiency: 50,
          safety: 50,
        },
      }),
      makeModel({ id: 'nova-3', name: 'Nova-3', status: 'training' }),
    ],
    dataSources: ['codeArchive', 'publisherDeal'],
    research: {
      focusNodeId: undefined,
      queue: [],
      budgetPerQuarter: 0,
      progress: {},
      unlocked: ['sparseAttention', 'ropeScaling', 'rlhf'],
      multipliers: {
        algoEfficiency: 1,
        inferenceThroughput: 1,
        dataQuality: 1,
        postTrainHeadroom: 1,
      },
    },
  });
}

function today() {
  return makeDayStats({
    valuation: 41_000_000,
    shares: [
      makeShare({
        actorId: 'player',
        share: 0.22,
        segmentShares: {
          developers: 0.31,
          enterprise: 0.12,
          massMarket: 0.2,
        },
      }),
    ],
    actorStats: [
      makeActorDay({
        demandTokens: 1_000,
        servedTokens: 850,
        degradation: 0.15,
        trust: 58,
        trustDelta: 1.4,
        gpusServing: 180,
        freeGpus: 220,
        reservedGpus: 80,
        revenueToday: 42_000,
        netToday: -6_000,
      }),
    ],
  });
}

function report(overrides: Partial<QuarterReport> = {}): QuarterReport {
  return {
    quarter: 3,
    traces: [],
    headlines: [],
    warnings: [],
    benchmarkRank: 2,
    pricePerfRank: 4,
    actorFinance: [
      {
        actorId: 'player',
        actorKind: 'player',
        labName: 'Helix Labs',
        quarter: 3,
        closedDay: 270,
        revenue: 3_000_000,
        opex: 2_000_000,
        research: 400_000,
        rent: 500_000,
        dataLicenses: 100_000,
        recurringCostsTotal: 3_000_000,
        realizedNet: 0,
        netBurn: 0,
        runwayQuarters: null,
        valuation: 30_000_000,
        cash: 12_000_000,
        ownershipFraction: 0.72,
      },
    ],
    ...overrides,
  };
}

describe('player operating card', () => {
  it('names the lab from state rather than a hardcoded placeholder', () => {
    const card = buildPlayerOperatingCard({ state: state() });

    expect(card.actorId).toBe('player');
    expect(card.lab).toBe('Helix Labs');
    expect(card.lab).not.toBe('You');
  });

  it('fields the best sellable model as the flagship, with its own price', () => {
    const card = buildPlayerOperatingCard({ state: state() });

    expect(card.flagship.model).toBe('Nova-2');
    expect(card.flagship.capability).toBe(71);
    expect(card.flagship.price).toBe(24);
  });

  it('reports no flagship as dashes rather than NaN', () => {
    const card = buildPlayerOperatingCard({
      state: makeState({ models: [] }),
    });

    expect(card.flagship.model).toBe('—');
    expect(card.flagship.capability).toBe(0);
    expect(card.flagship.price).toBe(0);
  });

  it('shows the guidance focus where a rival shows its program', () => {
    expect(
      buildPlayerOperatingCard({ state: state(), guidanceFocus: 'efficiency' })
        .focusChip,
    ).toBe('EFFICIENCY');
    expect(buildPlayerOperatingCard({ state: state() }).focusChip).toBe(
      'UNSET',
    );
    expect(
      buildPlayerOperatingCard({ state: state(), guidanceFocus: 'open' })
        .tagline,
    ).not.toBe(buildPlayerOperatingCard({ state: state() }).tagline);
  });

  it('carries share alongside the strongest segment, like the rival cards', () => {
    const card = buildPlayerOperatingCard({ state: state(), lastDay: today() });

    expect(card.share).toBeCloseTo(0.22, 9);
    expect(card.strongestSegment).toEqual({
      segment: 'developers',
      share: 0.31,
    });
  });

  it('leaves share and segment absent before the first market read', () => {
    const card = buildPlayerOperatingCard({ state: state() });

    expect(card.share).toBeUndefined();
    expect(card.strongestSegment).toBeUndefined();
  });

  it('reads trust off today’s book with its delta and tone', () => {
    const card = buildPlayerOperatingCard({ state: state(), lastDay: today() });

    expect(card.trust).toBe(58);
    expect(card.trustDelta).toBeCloseTo(1.4, 9);
    expect(card.trustTone).toBe('pos');
    expect(card.trustReason).toBe('outage pressure');
  });

  it('falls back to company trust and says it is waiting on a tick', () => {
    const card = buildPlayerOperatingCard({ state: state() });

    expect(card.trust).toBe(50);
    expect(card.trustDelta).toBeUndefined();
    expect(card.trustTone).toBe('dim');
    expect(card.trustReason).toBe('awaiting first operating day');
  });

  it('tones a losing trust day negative and a flat one dim', () => {
    const losing = makeDayStats({
      actorStats: [makeActorDay({ trustDelta: -0.8, degradation: 0 })],
    });
    const flat = makeDayStats({
      actorStats: [makeActorDay({ trustDelta: 0, degradation: 0 })],
    });

    expect(
      buildPlayerOperatingCard({ state: state(), lastDay: losing }).trustTone,
    ).toBe('neg');
    expect(
      buildPlayerOperatingCard({ state: state(), lastDay: losing }).trustReason,
    ).toBe('non-service loss');
    expect(
      buildPlayerOperatingCard({ state: state(), lastDay: flat }).trustTone,
    ).toBe('dim');
    expect(
      buildPlayerOperatingCard({ state: state(), lastDay: flat }).trustReason,
    ).toBe('flat');
  });

  it('reuses the shared uptime window for the 30-day delivered figure', () => {
    const history = [
      makeDayStats({
        day: 1,
        actorStats: [makeActorDay({ demandTokens: 1_000, servedTokens: 400 })],
      }),
      makeDayStats({
        day: 2,
        actorStats: [makeActorDay({ demandTokens: 1_000, servedTokens: 600 })],
      }),
    ];
    const card = buildPlayerOperatingCard({
      state: state(),
      lastDay: history[1],
      dailySeries: history,
    });

    expect(card.uptime).toBeCloseTo(0.5, 9);
    expect(buildPlayerOperatingCard({ state: state() }).uptime).toBeUndefined();
  });

  it('lines up the vitals a rival card shows on the same rows', () => {
    const card = buildPlayerOperatingCard({ state: state(), lastDay: today() });

    expect(card.ecosystem).toBe(18);
    expect(card.cash).toBe(12_000_000);
    expect(card.fleet).toBe(300);
    expect(card.dataCount).toBe(2);
    expect(card.researchCount).toBe(3);
    expect(card.valuation).toBe(41_000_000);
    expect(card.ownershipFraction).toBeCloseTo(0.72, 9);
  });

  it('marks value off the last realized close until a day is booked', () => {
    expect(buildPlayerOperatingCard({ state: state() }).valuation).toBe(
      30_000_000,
    );
  });

  it('books live operations from today’s actor stats', () => {
    const card = buildPlayerOperatingCard({ state: state(), lastDay: today() });

    expect(card.operations).toEqual({
      servedFraction: 0.85,
      degraded: true,
      servedTokens: 850,
      demandTokens: 1_000,
      gpusServing: 180,
      idleGpus: 40,
      reservedGpus: 80,
      revenueToday: 42_000,
      netToday: -6_000,
    });
  });

  it('never reports negative idle compute', () => {
    const card = buildPlayerOperatingCard({
      state: state(),
      lastDay: makeDayStats({
        actorStats: [makeActorDay({ freeGpus: 10, gpusServing: 40 })],
      }),
    });

    expect(card.operations?.idleGpus).toBe(0);
  });

  it('leaves operations absent before the first operating day', () => {
    expect(buildPlayerOperatingCard({ state: state() }).operations).toBeUndefined();
  });

  it('names the owned data sources the way rival cards do', () => {
    expect(buildPlayerOperatingCard({ state: state() }).dataProgram).toBe(
      'Code Archive License · Publisher Consortium Deal',
    );
    expect(
      buildPlayerOperatingCard({ state: makeState({ dataSources: [] }) })
        .dataProgram,
    ).toBe('');
  });

  it('books capital off the canonical quarter settlement', () => {
    const card = buildPlayerOperatingCard({
      state: state(),
      latestReport: report(),
    });

    expect(card.capital).toEqual({
      quarter: 3,
      closedDay: 270,
      revenue: 3_000_000,
      recurringCostsTotal: 3_000_000,
      realizedNet: 0,
    });
    expect(card.runwayQuarters).toBeNull();
  });

  it('takes runway from the canonical selector, including a burning quarter', () => {
    const burning = report({
      actorFinance: [
        {
          actorId: 'player',
          actorKind: 'player',
          labName: 'Helix Labs',
          quarter: 3,
          closedDay: 270,
          revenue: 1_000_000,
          opex: 2_000_000,
          research: 400_000,
          rent: 500_000,
          dataLicenses: 100_000,
          recurringCostsTotal: 3_000_000,
          realizedNet: -2_000_000,
          netBurn: 2_000_000,
          runwayQuarters: 6,
          valuation: 30_000_000,
          cash: 12_000_000,
          ownershipFraction: 0.72,
        },
      ],
    });
    const card = buildPlayerOperatingCard({
      state: state(),
      latestReport: burning,
    });

    expect(card.runwayQuarters).toBe(6);
    expect(card.capital?.realizedNet).toBe(-2_000_000);
  });

  it('leaves capital and runway absent before the first quarter closes', () => {
    const card = buildPlayerOperatingCard({ state: state() });

    expect(card.capital).toBeUndefined();
    expect(card.runwayQuarters).toBeUndefined();
  });
});

describe('player operating card wiring', () => {
  const marketTab = readFileSync(
    new URL('../../src/ui/tabs/MarketTab.tsx', import.meta.url),
    'utf8',
  );

  it('renders the player card first in the same row as the rival cards', () => {
    const playerAt = marketTab.indexOf('<PlayerOperatingCard');
    const rivalsAt = marketTab.indexOf('state.rivals.map(');

    expect(playerAt).toBeGreaterThan(-1);
    expect(rivalsAt).toBeGreaterThan(-1);
    expect(playerAt).toBeLessThan(rivalsAt);
    // Same grid container: no closing </div> between the player card and the
    // rival map, or they are not side by side.
    expect(marketTab.slice(playerAt, rivalsAt)).not.toContain('</div>');
  });

  it('feeds the card from store selectors rather than a second source of truth', () => {
    const component = readFileSync(
      new URL(
        '../../src/ui/components/PlayerOperatingCard.tsx',
        import.meta.url,
      ),
      'utf8',
    );

    expect(component).toMatch(/buildPlayerOperatingCard\(/);
    expect(component).toMatch(/useGame\(\(store\) =>/);
    expect(component).not.toMatch(/'You'/);
  });
});

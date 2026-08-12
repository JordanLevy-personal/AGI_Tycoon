import type {
  ActorDayStats,
  DayModelStats,
  DayStats,
  MarketShareEntry,
  Segment,
} from '../../src/engine/types';

/** Neutral per-segment split so a fixture never accidentally biases a segment. */
function thirds(total: number): Record<Segment, number> {
  return {
    developers: total / 3,
    enterprise: total / 3,
    massMarket: total / 3,
  };
}

export function makeDayModel(
  overrides: Partial<DayModelStats> = {},
): DayModelStats {
  const demandTokens = overrides.demandTokens ?? 300;
  return {
    modelId: 'm1',
    demandTokens,
    servedTokens: demandTokens,
    revenue: 3_000,
    gpusUsed: 12,
    cost: 800,
    demandFactors: {
      churn: 1,
      capability: 1,
      trust: 1,
      adoption: 1,
      sentiment: 1,
      momentum: 1,
    },
    demandBySegment: thirds(demandTokens),
    ...overrides,
  };
}

export function makeActorDay(
  overrides: Partial<ActorDayStats> = {},
): ActorDayStats {
  const demandTokens = overrides.demandTokens ?? 300;
  const servedTokens = overrides.servedTokens ?? demandTokens;
  return {
    day: 1,
    actorId: 'player',
    actorKind: 'player',
    labName: 'You',
    cash: 20_000_000,
    demandTokens,
    servedTokens,
    segmentDemand: thirds(demandTokens),
    segmentServed: thirds(servedTokens),
    revenueToday: 3_000,
    costToday: 2_000,
    netToday: 1_000,
    degradation: 0,
    ownedGpus: 100,
    rentedGpus: 0,
    reservedGpus: 0,
    freeGpus: 100,
    gpusServing: 12,
    trust: 50,
    trustDelta: 0,
    sentiment: 50,
    momentum: 0,
    ...overrides,
  };
}

export function makeShare(
  overrides: Partial<MarketShareEntry> = {},
): MarketShareEntry {
  const share = overrides.share ?? 0.25;
  return {
    actorId: 'player',
    lab: 'You',
    share,
    servedTokens: 300,
    demandTokens: 300,
    segmentShares: {
      developers: share,
      enterprise: share,
      massMarket: share,
    },
    isPlayer: true,
    ...overrides,
  };
}

export function makeDayStats(overrides: Partial<DayStats> = {}): DayStats {
  const demandTokens = overrides.demandTokens ?? 300;
  const servedTokens = overrides.servedTokens ?? demandTokens;
  return {
    day: 1,
    demandTokens,
    servedTokens,
    degradation: 0,
    freeGpus: 100,
    reservedGpus: 0,
    cash: 20_000_000,
    revenueToday: 3_000,
    costToday: 2_000,
    netToday: 1_000,
    costBreakdown: { opex: 2_000, rent: 0, research: 0, dataLicenses: 0 },
    revenueQuarterToDate: 3_000,
    valuation: 25_000_000,
    gpusServing: 12,
    rentedGpus: 0,
    hype: 50,
    trust: 50,
    ecosystem: 0,
    sentiment: 50,
    momentum: 0,
    tam: 1_000_000,
    marketShare: 0.25,
    shares: [makeShare()],
    segmentDemand: thirds(demandTokens),
    models: [makeDayModel({ demandTokens, servedTokens })],
    actorStats: [makeActorDay({ demandTokens, servedTokens })],
    ...overrides,
  };
}

import { describe, expect, it } from 'vitest';
import { buildStartupFinanceSnapshot } from '../../src/engine/company/StartupFinanceSnapshot';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../../src/engine/research/programCatalog';
import { createInitialState } from '../../src/engine/state';
import type { GameState, QuarterFinanceSummary } from '../../src/engine/types';
import { V07_RULESET_ID } from '../../src/engine/core/rules';

function closedFinance(): QuarterFinanceSummary {
  return {
    quarter: 1,
    closedDay: 90,
    revenue: 9_000_000,
    opex: 3_000_000,
    research: 1_000_000,
    talent: 500_000,
    rent: 900_000,
    dataLicenses: 100_000,
    recurringCostsTotal: 5_500_000,
    realizedNet: 3_500_000,
    netBurn: 0,
    runwayQuarters: null,
    valuation: 50_000_000,
    cash: 20_000_000,
    ownershipFraction: 1,
  };
}

function state(): GameState {
  const state = createInitialState(70_713, { rulesetId: V07_RULESET_ID });
  const definition = V07_RESEARCH_PROGRAM_DEFINITIONS.find(
    ({ id }) => id === 'architecture-recipes',
  )!;
  state.company.cash = 20_000_000;
  state.company.momentum = 0.4;
  state.company.trust = 80;
  for (const rival of state.rivals) {
    for (const model of rival.models) model.stats.capability = 0;
  }
  state.lastClosedFinance = closedFinance();
  state.research.portfolio!.programs = [
    {
      id: 'player-research-000001',
      definitionId: definition.id,
      definitionVersion: definition.version,
      createdDay: 1,
      cashBudgetPerDay: definition.usefulCashPerDay,
      computeBudgetPerDay: definition.usefulComputePerDay,
      requestedTalentCapacity: definition.talent.usefulCapacity,
      progress: 50,
      active: true,
      status: 'active',
    },
  ];
  const playerCohort = state.userMarket.cohorts.find(
    ({ labId }) => labId === 'player',
  );
  if (!playerCohort) throw new Error('Opening player cohort is missing');
  state.userMarket = {
    ...state.userMarket,
    cohorts: [
      {
        ...playerCohort,
        users: 1_000,
        active7d: 700,
        active30d: 900,
      },
    ],
  };
  return state;
}

describe('v0.7 startup finance snapshot projection', () => {
  it('projects exact public traction, research, risk, and recurring burn facts', () => {
    const source = state();
    const before = structuredClone(source);
    const snapshot = buildStartupFinanceSnapshot(source, 'player');

    expect(snapshot).toEqual({
      stage: 'founder',
      revenueRunRate: 36_000_000,
      grossMargin: 8_000_000 / 9_000_000,
      growth: 0.4,
      wau: 700,
      mau: 900,
      retention: 0.9,
      researchAssetValue: 5_000_000,
      frontierPosition: 1,
      risk: 0.2,
      cash: 20_000_000,
      recurringBurn: 0,
    });
    expect(source).toEqual(before);
    expect(Object.isFrozen(snapshot)).toBe(true);
  });

  it('is actor-neutral for equivalent player and rival public state', () => {
    const source = state();
    const rival = source.rivals[0]!;
    rival.company = structuredClone(source.company);
    rival.models = structuredClone(source.models);
    rival.research = structuredClone(source.research);
    rival.finance.lastClosed = structuredClone(source.lastClosedFinance);
    source.userMarket = {
      ...source.userMarket,
      cohorts: [
        ...source.userMarket.cohorts,
        ...source.userMarket.cohorts.map((cohort) => ({
          ...cohort,
          id: `${rival.id}-${cohort.id}`,
          labId: rival.id,
          modelId: rival.models[0]!.id,
        })),
      ],
    };

    expect(buildStartupFinanceSnapshot(source, rival.id)).toEqual(
      buildStartupFinanceSnapshot(source, 'player'),
    );
  });

  it('values only public board-eligible capability', () => {
    const source = state();
    const publicModel = source.models[0]!;
    publicModel.status = 'serving';
    publicModel.stats.capability = 50;
    source.rivals[0]!.models[0]!.status = 'serving';
    source.rivals[0]!.models[0]!.stats.capability = 80;
    const baseline = buildStartupFinanceSnapshot(source, 'player');
    source.models.push({
      ...structuredClone(publicModel),
      id: 'hidden-ready-model',
      status: 'ready',
      stats: { ...publicModel.stats, capability: 100 },
    });

    expect(buildStartupFinanceSnapshot(source, 'player')).toEqual(baseline);
    expect(baseline.frontierPosition).toBe(50 / 80);
  });

  it('rejects unknown actors and capital-ineligible stages', () => {
    const source = state();
    expect(() => buildStartupFinanceSnapshot(source, 'missing')).toThrow(
      /unknown actor/i,
    );
    source.company.capital = undefined;
    expect(() => buildStartupFinanceSnapshot(source, 'player')).toThrow(
      /capital/i,
    );
  });
});

import { describe, expect, it } from 'vitest';
import {
  V07_RULESET_ID,
  resolveRuleset,
} from '../../src/engine/core/rules';
import { planRivalDecision } from '../../src/engine/ai/RivalPolicy';
import { runDay } from '../../src/engine/simulation';
import { createInitialState } from '../../src/engine/state';
import type { Rival } from '../../src/engine/types';

const LEGACY_RESEARCH_ACTIONS = new Set([
  'setResearchBudget',
  'setResearchFocus',
  'setResearchQueue',
]);

function armGrowthRunwayEvidence(rival: Rival, cash: number): void {
  const capital = rival.company.capital;
  if (!capital) throw new Error('Missing v0.7 rival startup capital state.');
  rival.company.cash = cash;
  rival.finance.lastClosed = {
    quarter: 4,
    closedDay: 360,
    revenue: 0,
    opex: 6_766_000,
    research: 0,
    talent: 0,
    rent: 0,
    dataLicenses: 0,
    recurringCostsTotal: 6_766_000,
    realizedNet: -6_766_000,
    netBurn: 6_766_000,
    runwayQuarters: cash / 6_766_000,
    valuation: 20_000_000,
    cash,
    ownershipFraction: 0.6,
  };
  rival.company.capital = {
    ...capital,
    stage: 'series-b',
    rounds: [
      {
        id: 'funding-round-0002',
        stage: 'series-b',
        openedDay: 271,
        closesDay: 302,
        offers: [],
        status: 'accepted',
        publication: {
          publishedDay: 272,
          snapshot: {
            stage: 'series-a',
            revenueRunRate: 0,
            grossMargin: 0,
            growth: 0,
            wau: 0,
            mau: 0,
            retention: 0,
            researchAssetValue: 0,
            frontierPosition: 0,
            risk: 0,
            cash: 0,
            recurringBurn: 0,
          },
          valuation: {
            before: 0,
            low: 0,
            base: 0,
            high: 0,
            contributions: [],
          },
        },
      },
    ],
  };
}

describe('v0.7 autonomous rival resource policy', () => {
  it('uses canonical funded research and talent for every rival and startup rounds for startup labs', () => {
    const state = createInitialState(70_713, { rulesetId: V07_RULESET_ID });
    const rules = resolveRuleset(state);
    const startupIds = new Set(['frontiermax', 'cheapmind', 'openforge']);

    for (const rival of state.rivals) {
      const plan = planRivalDecision({
        day: 1,
        quarter: 1,
        playerBestCapability: Math.max(
          ...state.models.map((model) => model.stats.capability),
        ),
        benchmarkCeiling: state.market.benchmarkCeiling,
        rival,
        resourceRules: {
          research: rules.research,
          talent: rules.talent,
          finance: rules.finance,
        },
      } as Parameters<typeof planRivalDecision>[0]);
      const types = plan.actions.map(({ type }) => type);

      expect(types, rival.id).toContain('startResearchProgram');
      expect(types, rival.id).not.toContain('hireAggregateTalent');
      expect(
        types.some((type) => LEGACY_RESEARCH_ACTIONS.has(type)),
        `${rival.id} emitted a legacy research command under funded-program rules`,
      ).toBe(false);
      if (startupIds.has(rival.id)) {
        expect(types, rival.id).toContain('startFundingRound');
      }
    }
  });

  it('classifies the EnterpriseAI reserve request as finance and never emits venture actions', () => {
    const state = createInitialState(70_713, { rulesetId: V07_RULESET_ID });
    const rules = resolveRuleset(state);
    const enterprise = state.rivals.find(
      ({ strategy }) => strategy === 'enterprise',
    );
    if (!enterprise?.company.incumbentFinance) {
      throw new Error('Missing EnterpriseAI public-incumbent finance.');
    }
    enterprise.company.incumbentFinance = {
      ...enterprise.company.incumbentFinance,
      capitalBudget: {
        ...enterprise.company.incumbentFinance.capitalBudget,
        committedAmount: 1,
      },
    };

    const plan = planRivalDecision({
      day: 2,
      quarter: 1,
      playerBestCapability: Math.max(
        ...state.models.map((model) => model.stats.capability),
      ),
      benchmarkCeiling: state.market.benchmarkCeiling,
      rival: enterprise,
      resourceRules: {
        research: rules.research,
        talent: rules.talent,
        finance: rules.finance,
      },
    });
    const financeAction = plan.actions.find(
      ({ type }) => type === 'requestIncumbentCapitalBudget',
    );

    expect(financeAction).toEqual({
      type: 'requestIncumbentCapitalBudget',
      amount: 60_000_000,
    });
    expect(plan.funding).toMatchObject({
      ruleId: 'v07-resource-doctrine',
      acted: true,
    });
    expect(
      plan.actions.some(
        ({ type }) => type === 'startFundingRound' || type === 'acceptFunding',
      ),
    ).toBe(false);
  });

  it('uses the closed rival book and its decision cadence as a conservative receipt lead', () => {
    const state = createInitialState(70_713, { rulesetId: V07_RULESET_ID });
    const rules = resolveRuleset(state);
    const frontier = state.rivals.find(
      ({ strategy }) => strategy === 'frontier',
    );
    if (!frontier) throw new Error('Missing FrontierMax rival.');
    armGrowthRunwayEvidence(frontier, 20_600_000);

    const plan = planRivalDecision({
      day: 361,
      quarter: 5,
      playerBestCapability: Math.max(
        ...state.models.map((model) => model.stats.capability),
      ),
      benchmarkCeiling: state.market.benchmarkCeiling,
      rival: frontier,
      resourceRules: {
        research: rules.research,
        talent: rules.talent,
        finance: rules.finance,
      },
    });

    expect(frontier.decision.cadenceDays).toBe(7);
    expect(plan.actions).toContainEqual({
      type: 'startFundingRound',
      stage: 'growth',
    });
  });

  it('executes each startup resource program and selected offer without rejected or legacy research actions', () => {
    let state = createInitialState(70_713, { rulesetId: V07_RULESET_ID });
    const acceptedByActor = new Map<string, Set<string>>();
    const rejected: string[] = [];
    const legacy: string[] = [];

    for (let day = 1; day <= 40; day += 1) {
      const result = runDay(state, []);
      for (const entry of result.actorActions) {
        if (entry.origin !== 'rival') continue;
        if (entry.outcome === 'rejected') {
          rejected.push(`${entry.actorId}:${entry.action.type}:${entry.reason}`);
          continue;
        }
        const type = entry.action.type;
        if (LEGACY_RESEARCH_ACTIONS.has(type)) {
          legacy.push(`${entry.actorId}:${type}`);
        }
        const actor = acceptedByActor.get(entry.actorId) ?? new Set<string>();
        actor.add(type);
        acceptedByActor.set(entry.actorId, actor);
      }
      state = result.state;
    }

    expect(rejected).toEqual([]);
    expect(legacy).toEqual([]);
    for (const rival of state.rivals) {
      const actions = acceptedByActor.get(rival.id) ?? new Set<string>();
      expect(actions.has('startResearchProgram'), rival.id).toBe(true);
      expect(actions.has('hireAggregateTalent'), rival.id).toBe(false);
      if (rival.strategy !== 'enterprise') {
        expect(actions.has('startFundingRound'), rival.id).toBe(true);
        expect(actions.has('acceptFunding'), rival.id).toBe(true);
      } else {
        expect(actions.has('requestIncumbentCapitalBudget'), rival.id).toBe(
          true,
        );
        expect(actions.has('startFundingRound'), rival.id).toBe(false);
        expect(actions.has('acceptFunding'), rival.id).toBe(false);
      }
    }
  });

  it('advances one bounded v0.7 market through D450 with legal rival solvency states', () => {
    let state = createInitialState(70_713, { rulesetId: V07_RULESET_ID });
    let lastDay = 0;
    const rejected: string[] = [];

    for (let day = 1; day <= 450; day += 1) {
      const result = runDay(state, []);
      lastDay = result.dayStats.day;
      state = result.state;
      rejected.push(
        ...result.actorActions
          .filter(
            (entry) => entry.origin === 'rival' && entry.outcome === 'rejected',
          )
          .map(
            (entry) =>
              `${entry.actorId}:${entry.action.type}:${entry.reason}`,
          ),
      );
    }

    expect(lastDay).toBe(450);
    expect(rejected).toEqual([]);
    for (const rival of state.rivals) {
      expect(
        rival.company.cash >= 0 || rival.solvency.status !== 'trading',
        rival.id,
      ).toBe(true);
    }
  });
});

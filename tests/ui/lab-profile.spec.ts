import { describe, expect, it } from 'vitest';
import { buildLabProfile } from '../../src/ui/labProfile';
import { deriveLabEvents } from '../../src/ui/labEvents';
import { makeCompany, makeModel, makeRival, makeState } from '../engine/fixtures';
import { makeActorDay, makeDayStats, makeShare } from './fixtures';
import type { GameState } from '../../src/engine/types';

function stat(stats: { key: string; value: string }[], key: string): string {
  const found = stats.find((entry) => entry.key === key);
  if (!found) throw new Error(`no stat ${key} in ${stats.map((s) => s.key).join(', ')}`);
  return found.value;
}

function world(overrides: Partial<GameState> = {}): GameState {
  return makeState({
    company: {
      ...makeState().company,
      name: 'Aurora Labs',
      cash: 12_000_000,
      trust: 61,
      hype: 44,
    },
    models: [
      makeModel({
        id: 'nova-1',
        name: 'Nova-1',
        status: 'serving',
        price: 15,
        launchPrice: 15,
        releasedDay: 0,
      }),
      makeModel({
        id: 'nova-2',
        name: 'Nova-2',
        status: 'serving',
        price: 7,
        launchPrice: 9,
        releasedDay: 34,
        stats: {
          capability: 72,
          knowledge: 78,
          alignment: 66,
          efficiency: 55,
          safety: 60,
        },
      }),
      makeModel({ id: 'nova-3', name: 'Nova-3', status: 'training' }),
    ],
    pendingGpuDeliveries: [{ count: 40, arrivesOnDay: 60 }],
    rivals: [
      makeRival({
        id: 'cheapmind',
        strategy: 'cheap',
        capability: 51,
        price: 4,
        models: [
          makeModel({
            id: 'cm-1',
            name: 'CM-1',
            price: 4,
            launchPrice: 6,
            releasedDay: 12,
          }),
        ],
      }),
    ],
    ...overrides,
  });
}

function today() {
  return makeDayStats({
    day: 55,
    shares: [
      makeShare({ actorId: 'player', lab: 'Aurora Labs', share: 0.34, servedTokens: 340 }),
      makeShare({
        actorId: 'cheapmind',
        lab: 'CheapMind',
        share: 0.66,
        servedTokens: 660,
        isPlayer: false,
      }),
    ],
    actorStats: [
      makeActorDay({ actorId: 'player', labName: 'Aurora Labs', servedTokens: 340, revenueToday: 5_100 }),
      makeActorDay({
        actorId: 'cheapmind',
        actorKind: 'rival',
        labName: 'CheapMind',
        strategyId: 'cheap',
        servedTokens: 660,
        revenueToday: 2_640,
        trust: 47,
      }),
    ],
  });
}

describe('buildLabProfile — the player', () => {
  it('is the player’s own lab under its own name, never “You”', () => {
    const profile = buildLabProfile({
      state: world(),
      actorId: 'player',
      lastDay: today(),
    });

    expect(profile?.lab).toBe('Aurora Labs');
    expect(profile?.isPlayer).toBe(true);
    expect(profile?.doctrine).toBe('YOUR LAB');
    expect(profile?.status).toBe('active');
  });

  it('counts the fleet as owned plus rented plus paid-for and in transit', () => {
    const profile = buildLabProfile({
      state: world(),
      actorId: 'player',
      lastDay: today(),
    });

    // 100 owned + 0 rented + 40 in transit.
    expect(stat(profile!.overview, 'gpus')).toContain('140');
    expect(profile!.overview.find((entry) => entry.key === 'gpus')?.note).toContain('40');
  });

  it('carries the Market-tab numbers for this lab and nobody else', () => {
    const profile = buildLabProfile({
      state: world(),
      actorId: 'player',
      lastDay: today(),
    });

    expect(stat(profile!.market, 'share')).toBe('34.0%');
    expect(stat(profile!.market, 'flagship')).toBe('Nova-2');
    expect(stat(profile!.market, 'capability')).toBe('72');
  });

  it('lists the whole catalogue newest first, with launch day and both prices', () => {
    const profile = buildLabProfile({
      state: world(),
      actorId: 'player',
      lastDay: today(),
    });

    expect(profile!.models.map((model) => model.name)).toEqual([
      'Nova-3',
      'Nova-2',
      'Nova-1',
    ]);

    const nova2 = profile!.models.find((model) => model.name === 'Nova-2')!;
    expect(nova2.releasedDay).toBe(34);
    expect(nova2.releasedLabel).toBe('D34');
    expect(nova2.launchPrice).toBe(9);
    expect(nova2.priceLabel).toBe('$7.00');
    expect(nova2.launchLabel).toContain('$9.00');
    expect(nova2.live).toBe(true);

    const nova1 = profile!.models.find((model) => model.name === 'Nova-1')!;
    // Day 0 is "it was already on sale", not a day anybody played.
    expect(nova1.releasedLabel).toBe('at launch');

    const nova3 = profile!.models.find((model) => model.name === 'Nova-3')!;
    expect(nova3.live).toBe(false);
    expect(nova3.releasedLabel).toBe('—');
    expect(nova3.statusLabel.toLowerCase()).toContain('training');
  });

  it('prices capability on every model card, and divides by zero on none', () => {
    const state = world({
      models: [
        makeModel({
          id: 'nova-2',
          name: 'Nova-2',
          status: 'serving',
          price: 8,
          launchPrice: 8,
          releasedDay: 34,
          stats: {
            capability: 72,
            knowledge: 78,
            alignment: 66,
            efficiency: 55,
            safety: 60,
          },
        }),
        makeModel({
          id: 'nova-open',
          name: 'Nova-Open',
          status: 'openWeights',
          price: 0,
          releasedDay: 12,
        }),
      ],
    });

    const models = buildLabProfile({ state, actorId: 'player', lastDay: today() })!.models;

    const priced = models.find((model) => model.name === 'Nova-2')!;
    expect(priced.capabilityPerDollar).toBe(9);
    // Same two decimals the YOU VS THE FIELD board uses.
    expect(priced.capabilityPerDollarLabel).toBe('9.00');

    const free = models.find((model) => model.name === 'Nova-Open')!;
    expect(free.capabilityPerDollar).toBeUndefined();
    expect(free.capabilityPerDollarLabel).toBe('—');
  });

  it('shows this lab’s timeline and nobody else’s', () => {
    const state = world();
    const profile = buildLabProfile({
      state,
      actorId: 'player',
      lastDay: today(),
      events: deriveLabEvents(state),
    });

    expect(profile!.events.every((event) => event.actorId === 'player')).toBe(true);
    expect(profile!.events.map((event) => event.day)).toEqual([34, 0]);
  });

  it('has no rival program card — the player is the program', () => {
    expect(
      buildLabProfile({ state: world(), actorId: 'player', lastDay: today() })?.program,
    ).toBeUndefined();
  });
});

describe('buildLabProfile — a rival', () => {
  it('names the doctrine and what it means', () => {
    const profile = buildLabProfile({
      state: world(),
      actorId: 'cheapmind',
      lastDay: today(),
    });

    expect(profile?.lab).toBe('CheapMind');
    expect(profile?.doctrine).toBe('CHEAP');
    expect(profile?.blurb).toBe('undercuts everyone');
    expect(profile?.color).toBe('#ffb454');
  });

  it('surfaces the live program card with its evidence', () => {
    const state = world({
      rivals: [
        makeRival({
          id: 'cheapmind',
          strategy: 'cheap',
          models: [makeModel({ id: 'cm-1', name: 'CM-1', releasedDay: 12 })],
          decision: {
            policyId: 'cheap-policy-v2',
            cadenceDays: 5,
            nextDecisionDay: 60,
            modelCounter: 2,
            activeProgram: 'frontier',
            marketMemory: [],
            lastRationale: 'Share erosion is capability-shaped, not price-shaped.',
            marketResponse: {
              summary: 'Answering a capability release',
              evidence: 'lost 6.1 share points since D40',
              evidenceDay: 40,
            },
          },
        }),
      ],
    });

    const program = buildLabProfile({ state, actorId: 'cheapmind', lastDay: today() })!.program!;

    expect(program.core).toBe('cheap');
    expect(program.active).toBe('frontier');
    expect(program.responding).toBe(true);
    expect(program.nextDecisionDay).toBe(60);
    expect(program.rationale).toContain('capability-shaped');
    expect(program.decisions.map((decision) => decision.key)).toEqual(['market']);
    expect(program.decisions[0].evidence).toContain('6.1');
  });

  it('says out loud that a lab is on its way off the board', () => {
    const state = world({
      rivals: [
        makeRival({
          id: 'cheapmind',
          strategy: 'cheap',
          models: [],
          solvency: {
            status: 'windingDown',
            distressedRaises: 2,
            windDownStartedDay: 210,
            exitDay: 240,
          },
        }),
      ],
    });

    const profile = buildLabProfile({ state, actorId: 'cheapmind', lastDay: today() })!;

    expect(profile.status).toBe('windingDown');
    expect(profile.statusNote).toContain('240');
  });

  it('shows public-incumbent finance instead of founder and runway claims', () => {
    const state = world({
      rivals: [
        makeRival({
          id: 'enterpriseai',
          strategy: 'enterprise',
          company: makeCompany({
            incumbentFinance: {
              stage: 'public-incumbent',
              obligations: [
                {
                  id: 'legacy-products',
                  label: 'Legacy product support',
                  amountPerDay: 45_000,
                },
                {
                  id: 'public-company-base',
                  label: 'Public-company cost base',
                  amountPerDay: 30_000,
                },
                {
                  id: 'infrastructure-commitments',
                  label: 'Infrastructure commitments',
                  amountPerDay: 25_000,
                },
              ],
              approvalDecisionDelayDays: 30,
              capitalBudget: {
                approvedAmount: 15_000_000,
                committedAmount: 7_000_000,
                approvedDay: 1,
              },
              pendingBudgetRequest: {
                id: 'incumbent-budget-2',
                requestedDay: 15,
                decisionDay: 45,
                amount: 25_000_000,
              },
              commitments: [
                {
                  programId: 'alignment-evals',
                  committedDay: 18,
                  amount: 7_000_000,
                },
              ],
              nextBudgetRequestSequence: 3,
              lastSettledDay: 20,
            },
          }),
        }),
      ],
    });

    const profile = buildLabProfile({ state, actorId: 'enterpriseai' })!;

    expect(stat(profile.overview, 'stage')).toBe('PUBLIC INCUMBENT');
    expect(stat(profile.overview, 'budgetApproved')).toBe('$15.0M');
    expect(stat(profile.overview, 'budgetCommitted')).toBe('$7.0M');
    expect(stat(profile.overview, 'budgetAvailable')).toBe('$8.0M');
    expect(stat(profile.overview, 'budgetRequest')).toBe('$25.0M');
    expect(
      profile.overview.find((entry) => entry.key === 'budgetRequest')?.note,
    ).toBe('decision D45');
    expect(stat(profile.overview, 'obligations')).toBe('$100K/day');
    expect(stat(profile.overview, 'latestCommitment')).toBe('$7.0M');
    expect(
      profile.overview.find((entry) => entry.key === 'latestCommitment')?.note,
    ).toContain('alignment-evals · committed D18');
    expect(profile.overview.map((entry) => entry.label)).not.toContain('FOUNDER');
    expect(profile.overview.map((entry) => entry.label)).not.toContain('RUNWAY');
  });

  it('keeps founder and runway facts for startup rivals', () => {
    const profile = buildLabProfile({
      state: world(),
      actorId: 'cheapmind',
      lastDay: today(),
    })!;

    expect(profile.overview.map((entry) => entry.label)).toContain('FOUNDER');
    expect(profile.overview.map((entry) => entry.label)).toContain('RUNWAY');
    expect(profile.overview.map((entry) => entry.label)).not.toContain(
      'PUBLIC INCUMBENT',
    );
  });
});

describe('buildLabProfile — nobody', () => {
  it('returns nothing for a lab that is not on the board', () => {
    expect(
      buildLabProfile({ state: world(), actorId: 'ghost', lastDay: today() }),
    ).toBeUndefined();
  });

  it('builds a profile before the first tick, with the numbers it has', () => {
    const profile = buildLabProfile({ state: world(), actorId: 'player' });

    expect(profile?.lab).toBe('Aurora Labs');
    expect(stat(profile!.market, 'share')).toBe('0.0%');
    expect(profile!.models).toHaveLength(3);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveRuleset, V07_RULESET_ID } from '../../src/engine/core/rules';
import { settleActorResearchTalentDay } from '../../src/engine/research/ActorResearchTalentDay';
import { V07_RESEARCH_PROGRAM_DEFINITIONS } from '../../src/engine/research/programCatalog';
import { createInitialState } from '../../src/engine/state';
import type { ActorResearchTalentFinanceDay } from '../../src/engine/types';

class MemoryStorage implements Storage {
  readonly #values = new Map<string, string>();

  get length(): number {
    return this.#values.size;
  }

  clear(): void {
    this.#values.clear();
  }

  getItem(key: string): string | null {
    return this.#values.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.#values.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.#values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.#values.set(key, value);
  }
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(70_715);
  vi.stubGlobal('localStorage', new MemoryStorage());
  vi.stubGlobal('sessionStorage', new MemoryStorage());
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(undefined, { status: 204 })),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function playerSettlement(day: number): ActorResearchTalentFinanceDay {
  const state = createInitialState(70_715, { rulesetId: V07_RULESET_ID });
  const rules = resolveRuleset(V07_RULESET_ID, state.difficultyId);
  const portfolio = state.research.portfolio;
  const talent = state.company.talent;
  if (!portfolio || !talent || rules.research.mode !== 'funded-programs') {
    throw new Error('Missing v0.7 research presentation fixture.');
  }
  return {
    day,
    actorId: 'player',
    actorKind: 'player',
    cash: state.company.cash,
    valuation: state.company.valuation,
    ownershipFraction: state.company.ownershipFraction,
    researchBefore: structuredClone(portfolio),
    research: settleActorResearchTalentDay({
      actorId: 'player',
      day,
      availableCash: state.company.cash,
      availableResearchGpus: 0,
      portfolio,
      talent,
      definitions: V07_RESEARCH_PROGRAM_DEFINITIONS,
      rules: {
        research: rules.research.fundedPrograms.settlement,
        hiring: rules.talent.hiring,
      },
    }),
  };
}

describe('v0.7 research presentation state', () => {
  it('selects the latest player settlement without replacing it with capital-only action evidence', async () => {
    const { latestPlayerResearchSettlement } =
      await import('../../src/ui/store');
    const first = playerSettlement(1);
    const latest = playerSettlement(2);
    const capitalOnly: ActorResearchTalentFinanceDay = {
      day: 2,
      actorId: 'player',
      actorKind: 'player',
      cash: latest.cash,
      valuation: latest.valuation,
      ownershipFraction: latest.ownershipFraction,
      capital: createInitialState(70_715, {
        rulesetId: V07_RULESET_ID,
      }).company.capital,
    };
    const rival = {
      ...playerSettlement(3),
      actorId: 'frontier-labs',
      actorKind: 'rival' as const,
    };

    expect(
      latestPlayerResearchSettlement(first, [latest, capitalOnly, rival]),
    ).toEqual(latest);
  });

  it('retains the final player settlement from an ordinary multi-day tick', async () => {
    const { useGame } = await import('../../src/ui/store');
    useGame.getState().newGame({ rulesetId: V07_RULESET_ID });

    useGame.getState().setSpeed(4);
    await vi.advanceTimersByTimeAsync(300);
    useGame.getState().pause();

    const settlement = useGame.getState().lastResearchTalentFinance;
    expect(useGame.getState().lastDay?.day).toBe(4);
    expect(settlement).toMatchObject({
      day: 4,
      actorId: 'player',
      actorKind: 'player',
      research: expect.any(Object),
    });

    expect(
      useGame.getState().act({
        type: 'startFundingRound',
        stage: 'series-a',
      }),
    ).toEqual([]);
    expect(useGame.getState().lastResearchTalentFinance).toEqual(settlement);
  });

  it('round-trips the latest player settlement through a named save slot', async () => {
    const { useGame } = await import('../../src/ui/store');
    const settlement = playerSettlement(12);
    useGame.getState().newGame({ rulesetId: V07_RULESET_ID });
    useGame.setState({ lastResearchTalentFinance: settlement });

    useGame.getState().saveSlot('research evidence');
    const slotId = useGame.getState().slots[0]?.id;
    if (!slotId) throw new Error('Missing named save slot.');

    useGame.getState().newGame({ rulesetId: V07_RULESET_ID });
    expect(useGame.getState().lastResearchTalentFinance).toBeUndefined();

    useGame.getState().loadSlot(slotId);
    expect(useGame.getState().lastResearchTalentFinance).toEqual(settlement);
  });
});

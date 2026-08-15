import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  DataEconomyDay,
  SyntheticSettlementRecord,
} from '../../src/engine/data/DataEconomySystem';
import { LEGACY_V06_RULESET_ID } from '../../src/engine/core/rules';
import { createInitialState } from '../../src/engine/state';
import type { GameState } from '../../src/engine/types';
import { SyntheticProgramForm } from '../../src/ui/components/SyntheticProgramForm';
import {
  buildUsersDataView,
  type SyntheticProgramView,
} from '../../src/ui/usersDataView';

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

interface PresentationFixture {
  readonly state: GameState;
  readonly latestDataEconomy: DataEconomyDay;
}

function settlement(
  overrides: Partial<SyntheticSettlementRecord>,
): SyntheticSettlementRecord {
  return {
    day: 12,
    actorId: 'player',
    actorKind: 'player',
    programId: 'synthetic-limited',
    generatorModelId: 'nova-1',
    requestedCompute: 12,
    computeConsumed: 4,
    cashRequested: 4_800,
    cashConsumed: 1_600,
    baseOutputTokensB: 0.1,
    outputTokensB: 0.075,
    outputQuality: 1.5,
    reasons: [
      {
        code: 'generator-quality',
        message: 'Generator quality limits the useful synthetic signal.',
        appliedFactor: 0.75,
      },
      {
        code: 'curation-strength',
        message: 'Curation removes low-value generated examples.',
        appliedFactor: 1,
      },
    ],
    deliveredCompute: 4,
    availableCash: 100_000,
    generatorQuality: 1.5,
    curationProgramId: 'expert-review',
    curationStrength: 1,
    sourceId: 'synthetic:synthetic-limited',
    cashContribution: {
      source: 'syntheticData:synthetic-limited',
      label: 'Synthetic data program synthetic-limited',
      amount: -1_600,
    },
    ...overrides,
  };
}

function presentationFixture(): PresentationFixture {
  const state = createInitialState(606_910, {
    rulesetId: LEGACY_V06_RULESET_ID,
  });
  const actor = state.dataEconomy.actors.find(
    (candidate) => candidate.actorId === 'player',
  );
  const model = state.models[0];
  if (!actor || !model) throw new Error('Missing player data fixture.');
  actor.syntheticPrograms = [
    {
      id: 'synthetic-limited',
      generatorModelId: model.id,
      computePerDay: 12,
      cashPerDay: 4_800,
      curationProgramId: 'expert-review',
    },
    {
      id: 'synthetic-zero',
      generatorModelId: model.id,
      computePerDay: 8,
      cashPerDay: 3_200,
    },
  ];
  actor.nextSyntheticProgramSequence = 3;

  return {
    state,
    latestDataEconomy: {
      day: 12,
      dataPolicyOutcomes: [],
      corpusSliceStates: [],
      syntheticSettlements: [
        settlement({ generatorModelId: model.id }),
        settlement({
          programId: 'synthetic-zero',
          generatorModelId: model.id,
          requestedCompute: 8,
          computeConsumed: 0,
          cashRequested: 3_200,
          cashConsumed: 0,
          baseOutputTokensB: 0,
          outputTokensB: 0,
          outputQuality: 0,
          reasons: [
            {
              code: 'generator-quality',
              message: 'Generator quality limits the useful synthetic signal.',
              appliedFactor: 0,
            },
            {
              code: 'curation-strength',
              message: 'Curation removes low-value generated examples.',
              appliedFactor: 1,
            },
          ],
          deliveredCompute: 8,
          generatorQuality: 0,
          curationProgramId: undefined,
          sourceId: 'synthetic:synthetic-zero',
          cashContribution: {
            source: 'syntheticData:synthetic-zero',
            label: 'Synthetic data program synthetic-zero',
            amount: 0,
          },
        }),
      ],
    },
  };
}

function buildView(fixture: PresentationFixture) {
  return buildUsersDataView({
    actorId: 'player',
    day: 12,
    market: fixture.state.userMarket,
    dataEconomy: fixture.state.dataEconomy,
    latestDataEconomy: fixture.latestDataEconomy,
    models: fixture.state.models.map((model) => ({
      modelId: model.id,
      label: model.name,
      serving: model.status === 'serving' || model.status === 'openWeights',
    })),
  } as Parameters<typeof buildUsersDataView>[0]);
}

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('localStorage', new MemoryStorage());
  vi.stubGlobal('sessionStorage', new MemoryStorage());
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(undefined, { status: 204 })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('v0.6 truthful synthetic-settlement presentation', () => {
  it('maps latest actor/program evidence onto every active synthetic program without mutating input', () => {
    const fixture = presentationFixture();
    const before = structuredClone(fixture);
    const view = buildView(fixture);

    expect(fixture).toEqual(before);
    expect(view.syntheticPrograms).toEqual([
      {
        id: 'synthetic-limited',
        generatorModelId: fixture.state.models[0]!.id,
        generatorLabel: fixture.state.models[0]!.name,
        computePerDay: 12,
        cashPerDay: 4_800,
        curationProgramId: 'expert-review',
        settlement: {
          day: 12,
          requestedCompute: 12,
          actualCompute: 4,
          requestedCash: 4_800,
          actualCash: 1_600,
          outputTokensB: 0.075,
          outputQuality: 1.5,
          status: 'limited',
          reasonCode: 'idle-compute',
          reason: 'Idle compute limited this program.',
        },
      },
      {
        id: 'synthetic-zero',
        generatorModelId: fixture.state.models[0]!.id,
        generatorLabel: fixture.state.models[0]!.name,
        computePerDay: 8,
        cashPerDay: 3_200,
        curationProgramId: undefined,
        settlement: {
          day: 12,
          requestedCompute: 8,
          actualCompute: 0,
          requestedCash: 3_200,
          actualCash: 0,
          outputTokensB: 0,
          outputQuality: 0,
          status: 'zero',
          reasonCode: 'generator-unavailable',
          reason: 'The generator was unavailable or had zero quality.',
        },
      },
    ]);
    expect(Object.isFrozen(view.syntheticPrograms[0]?.settlement)).toBe(true);
  });

  it('renders requested and actual resources, output, and named constraint reasons', () => {
    const fixture = presentationFixture();
    const programs = buildView(fixture)
      .syntheticPrograms as unknown as readonly SyntheticProgramView[];
    const html = renderToStaticMarkup(
      <SyntheticProgramForm
        draft={{
          programId: '',
          generatorModelId: fixture.state.models[0]!.id,
          computePerDay: 0,
          cashPerDay: 0,
          curationProgramId: '',
        }}
        programs={programs}
        generators={[
          {
            modelId: fixture.state.models[0]!.id,
            label: fixture.state.models[0]!.name,
          },
        ]}
        feedback=""
        onDraftChange={() => undefined}
        onFeedback={() => undefined}
        act={() => []}
      />,
    );

    for (const label of [
      'COMPUTE REQUESTED',
      'COMPUTE ACTUAL',
      'CASH REQUESTED',
      'CASH ACTUAL',
      'OUTPUT TOKENS',
      'OUTPUT QUALITY',
      'SETTLEMENT',
    ]) {
      expect(html).toContain(label);
    }
    expect(html).toContain('synthetic-limited');
    expect(html).toContain('0.075B');
    expect(html).toContain('1.50');
    expect(html).toContain('Idle compute limited this program.');
    expect(html).toContain('synthetic-zero');
    expect(html).toContain('The generator was unavailable or had zero quality.');
  });

  it('round-trips the latest data-economy evidence through a named save slot', async () => {
    const fixture = presentationFixture();
    const { useGame } = await import('../../src/ui/store');
    type StoreWithDataEvidence = ReturnType<typeof useGame.getState> & {
      readonly lastDataEconomy?: DataEconomyDay;
    };
    useGame.setState({
      state: fixture.state,
      lastDataEconomy: fixture.latestDataEconomy,
    } as Partial<StoreWithDataEvidence>);

    useGame.getState().saveSlot('synthetic evidence');
    const slotId = useGame.getState().slots[0]?.id;
    if (!slotId) throw new Error('Missing named save slot.');
    useGame.getState().newGame();
    expect(
      (useGame.getState() as StoreWithDataEvidence).lastDataEconomy,
    ).toBeUndefined();

    useGame.getState().loadSlot(slotId);
    const loaded = useGame.getState() as StoreWithDataEvidence;
    expect(loaded.lastDataEconomy).toEqual(fixture.latestDataEconomy);
    expect(
      buildUsersDataView({
        actorId: 'player',
        day: 12,
        market: loaded.state.userMarket,
        dataEconomy: loaded.state.dataEconomy,
        latestDataEconomy: loaded.lastDataEconomy,
        models: loaded.state.models.map((model) => ({
          modelId: model.id,
          label: model.name,
          serving:
            model.status === 'serving' || model.status === 'openWeights',
        })),
      } as Parameters<typeof buildUsersDataView>[0]).syntheticPrograms,
    ).toEqual(buildView(fixture).syntheticPrograms);
  });
});

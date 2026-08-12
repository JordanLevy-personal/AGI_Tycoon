import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialState } from '../../src/engine/state';
import { reconcileModelReadyAttention } from '../../src/ui/modelReadyAttention';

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

const SAVE_KEY = 'agi-tycoon-save-v3';

function readyState() {
  const state = createInitialState(3031);
  state.models.push({
    ...structuredClone(state.models[0]!),
    id: 'ready-model',
    name: 'Nova-Ready',
    status: 'ready',
    releasedQuarter: undefined,
    releasedDay: undefined,
    launchPrice: undefined,
  });
  state.models.push({
    ...structuredClone(state.models[0]!),
    id: 'other-ready-model',
    name: 'Nova-Other',
    status: 'ready',
    releasedQuarter: undefined,
    releasedDay: undefined,
    launchPrice: undefined,
  });
  return state;
}

function readyAttention(modelId = 'ready-model') {
  return {
    day: 1,
    kind: 'modelReady' as const,
    message: 'Nova-Ready finished training.',
    modelId,
    actorId: 'player',
  };
}

function persistedPresentation(): Record<string, unknown> {
  const raw = localStorage.getItem(SAVE_KEY);
  expect(raw).toBeTruthy();
  const envelope = JSON.parse(raw!) as {
    presentation?: Record<string, unknown>;
  };
  return envelope.presentation ?? {};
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

describe('model-ready attention lifecycle', () => {
  it('keeps only attention whose model is still ready', () => {
    const state = readyState();
    const attention = readyAttention();

    expect(reconcileModelReadyAttention(state, attention)).toBe(attention);
    state.models.find((model) => model.id === attention.modelId)!.status = 'serving';
    expect(reconcileModelReadyAttention(state, attention)).toBeUndefined();
  });

  it('clears and persists the banner when that model is deployed', async () => {
    const { useGame } = await import('../../src/ui/store');
    useGame.setState({ state: readyState(), attention: readyAttention() });

    useGame.getState().act({ type: 'deploy', modelId: 'ready-model', price: 4 });

    expect(useGame.getState().attention).toBeUndefined();
    expect(persistedPresentation()).not.toHaveProperty('attention');
  });

  it('does not clear a different ready model when another model is deployed', async () => {
    const { useGame } = await import('../../src/ui/store');
    useGame.setState({ state: readyState(), attention: readyAttention() });

    useGame.getState().act({
      type: 'deploy',
      modelId: 'other-ready-model',
      price: 4,
    });

    expect(useGame.getState().attention?.modelId).toBe('ready-model');
    expect(persistedPresentation().attention).toMatchObject({ modelId: 'ready-model' });
  });

  it('persists dismissal so a module reload cannot resurrect the banner', async () => {
    const { useGame } = await import('../../src/ui/store');
    useGame.setState({ state: readyState(), attention: readyAttention() });
    useGame.getState().quickSave();

    useGame.getState().clearAttention();
    expect(persistedPresentation()).not.toHaveProperty('attention');

    vi.resetModules();
    const reloaded = await import('../../src/ui/store');
    expect(reloaded.useGame.getState().attention).toBeUndefined();
  });

  it('drops stale model-ready attention from a legacy raw save', async () => {
    const state = createInitialState(3030);
    localStorage.setItem(
      SAVE_KEY,
      JSON.stringify({
        state,
        reports: [],
        history: [],
        attention: readyAttention('nova-1'),
      }),
    );

    const { useGame } = await import('../../src/ui/store');
    expect(useGame.getState().state.models[0]?.status).toBe('serving');
    expect(useGame.getState().attention).toBeUndefined();
  });

  it('restores valid model-ready attention from a named save slot', async () => {
    const { useGame } = await import('../../src/ui/store');
    useGame.setState({ state: readyState(), attention: readyAttention() });
    useGame.getState().saveSlot('ready banner');
    const slotId = useGame.getState().slots[0]!.id;

    useGame.getState().newGame();
    useGame.getState().loadSlot(slotId);

    expect(useGame.getState().state.models.find((model) => model.id === 'ready-model'))
      .toMatchObject({ status: 'ready' });
    expect(useGame.getState().attention).toMatchObject({
      kind: 'modelReady',
      modelId: 'ready-model',
    });
  });

  it('drops stale model-ready attention from a named save slot', async () => {
    const { useGame } = await import('../../src/ui/store');
    const state = createInitialState(3_031);
    useGame.setState({ state, attention: readyAttention('nova-1') });
    useGame.getState().saveSlot('stale banner');
    const slotId = useGame.getState().slots[0]!.id;

    useGame.getState().newGame();
    useGame.getState().loadSlot(slotId);

    expect(useGame.getState().state.models[0]).toMatchObject({
      id: 'nova-1',
      status: 'serving',
    });
    expect(useGame.getState().attention).toBeUndefined();
  });
});

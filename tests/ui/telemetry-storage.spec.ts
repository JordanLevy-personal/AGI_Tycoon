import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

const TELEMETRY_KEY = 'agi-tycoon-telemetry-v1';
const TELEMETRY_CURSOR_KEY = 'agi-tycoon-telemetry-cursor-v1';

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
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('per-tab telemetry persistence', () => {
  it('exports one comparable actor operating row for the player and every rival', async () => {
    vi.useFakeTimers();
    const { useGame } = await import('../../src/ui/store');

    useGame.getState().setSpeed(1);
    await vi.advanceTimersByTimeAsync(300);
    useGame.getState().pause();

    const payload = JSON.parse(useGame.getState().exportTelemetry()) as {
      days: Array<{
        day: number;
        actorStats: Array<{
          actorId: string;
          actorKind: 'player' | 'rival';
          revenueToday: number;
          netToday: number;
          degradation: number;
          trustDelta: number;
        }>;
      }>;
    };
    const actorStats = payload.days[0]?.actorStats ?? [];

    expect(actorStats).toHaveLength(5);
    expect(new Set(actorStats.map((entry) => entry.actorId))).toEqual(
      new Set(['player', ...useGame.getState().state.rivals.map((rival) => rival.id)]),
    );
    expect(actorStats.filter((entry) => entry.actorKind === 'player')).toHaveLength(
      1,
    );
    expect(actorStats.filter((entry) => entry.actorKind === 'rival')).toHaveLength(
      4,
    );
    for (const entry of actorStats) {
      expect(entry.revenueToday).toBeTypeOf('number');
      expect(entry.netToday).toBeTypeOf('number');
      expect(entry.degradation).toBeTypeOf('number');
      expect(entry.trustDelta).toBeTypeOf('number');
    }
  });

  it('survives a reload in one tab without writing the shared save storage', async () => {
    const { useGame } = await import('../../src/ui/store');
    useGame.getState().setGuidanceFocus('enterprise');
    const firstRunId = JSON.parse(useGame.getState().exportTelemetry()).runId;

    expect(sessionStorage.getItem(TELEMETRY_KEY)).not.toBeNull();
    expect(localStorage.getItem(TELEMETRY_KEY)).toBeNull();

    vi.resetModules();
    const reloaded = await import('../../src/ui/store');
    expect(JSON.parse(reloaded.useGame.getState().exportTelemetry()).runId).toBe(
      firstRunId,
    );
  });

  it('starts an independent run when a second tab has its own session storage', async () => {
    const firstTabStorage = sessionStorage;
    const { useGame } = await import('../../src/ui/store');
    useGame.getState().setGuidanceFocus('enterprise');
    const firstRunId = JSON.parse(useGame.getState().exportTelemetry()).runId;
    const firstPayload = firstTabStorage.getItem(TELEMETRY_KEY);

    vi.stubGlobal('sessionStorage', new MemoryStorage());
    vi.resetModules();
    const secondTab = await import('../../src/ui/store');
    const secondRunId = JSON.parse(
      secondTab.useGame.getState().exportTelemetry(),
    ).runId;

    expect(secondRunId).not.toBe(firstRunId);
    expect(firstTabStorage.getItem(TELEMETRY_KEY)).toBe(firstPayload);
  });

  it('never installs an old in-flight response cursor into a newly created run', async () => {
    vi.useFakeTimers();
    let resolveOldRequest:
      | ((response: Response) => void)
      | undefined;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveOldRequest = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const [{ useGame }, { createInitialState }] = await Promise.all([
      import('../../src/ui/store'),
      import('../../src/engine/state'),
    ]);
    const closingState = createInitialState(7_707);
    closingState.dayOfQuarter = 90;
    useGame.setState({
      state: closingState,
      speed: 0,
      checkinOpen: false,
      ending: undefined,
    });
    const oldRunId = JSON.parse(
      useGame.getState().exportTelemetry(),
    ).runId as string;

    useGame.getState().setSpeed(1);
    await vi.advanceTimersByTimeAsync(300);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    useGame.getState().newGame();
    const newRunId = JSON.parse(
      useGame.getState().exportTelemetry(),
    ).runId as string;
    expect(newRunId).not.toBe(oldRunId);

    resolveOldRequest?.(new Response(undefined, { status: 204 }));
    await vi.runAllTimersAsync();
    await Promise.resolve();

    const checkpoint = JSON.parse(
      sessionStorage.getItem(TELEMETRY_CURSOR_KEY) ?? 'null',
    ) as {
      runId: string;
      cursor: Record<string, number>;
    };
    expect(checkpoint).toEqual({
      runId: newRunId,
      cursor: {
        days: 0,
        actions: 0,
        events: 0,
        reports: 0,
        rivalDecisions: 0,
      },
    });
  });

  it('never installs an old in-flight response cursor into a loaded-slot run', async () => {
    vi.useFakeTimers();
    let resolveOldRequest:
      | ((response: Response) => void)
      | undefined;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveOldRequest = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const [{ useGame }, { createInitialState }] = await Promise.all([
      import('../../src/ui/store'),
      import('../../src/engine/state'),
    ]);
    useGame.getState().saveSlot('Before old sync');
    const slotId = useGame.getState().slots.find(
      (slot) => slot.name === 'Before old sync',
    )?.id;
    expect(slotId).toBeDefined();
    if (!slotId) {
      throw new Error('expected the telemetry race fixture slot to exist');
    }

    const closingState = createInitialState(8_808);
    closingState.dayOfQuarter = 90;
    useGame.setState({
      state: closingState,
      speed: 0,
      checkinOpen: false,
      ending: undefined,
    });
    const oldRunId = JSON.parse(
      useGame.getState().exportTelemetry(),
    ).runId as string;

    useGame.getState().setSpeed(1);
    await vi.advanceTimersByTimeAsync(300);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    useGame.getState().loadSlot(slotId);
    const loadedRunId = JSON.parse(
      useGame.getState().exportTelemetry(),
    ).runId as string;
    expect(loadedRunId).not.toBe(oldRunId);

    resolveOldRequest?.(new Response(undefined, { status: 204 }));
    await vi.runAllTimersAsync();
    await Promise.resolve();

    expect(
      JSON.parse(sessionStorage.getItem(TELEMETRY_CURSOR_KEY) ?? 'null'),
    ).toEqual({
      runId: loadedRunId,
      cursor: {
        days: 0,
        actions: 0,
        events: 0,
        reports: 0,
        rivalDecisions: 0,
      },
    });
  });
});

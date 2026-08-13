import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { V06_STREAM_NAMES } from './user-data-fixtures';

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

describe('schema-4 user and data telemetry sync', () => {
  it.each(V06_STREAM_NAMES)(
    'sends a delta that contains only %s',
    async (stream) => {
      const { telemetryDeltaHasRecords } = await import('../../src/ui/store');
      const payload = {
        days: [],
        actions: [],
        events: [],
        reports: [],
        rivalDecisions: [],
        modelLabEvents: [],
        modelPerceptionUpdates: [],
        cohortDailyStates: [],
        userFlows: [],
        dataPolicyOutcomes: [],
        corpusSliceStates: [],
        syntheticSettlements: [],
      };
      payload[stream].push({ day: 9, seq: 0 });

      expect(telemetryDeltaHasRecords(payload)).toBe(true);
    },
  );

  it('persists, syncs, cursors, exports, and reloads a user-data-only day', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(60_660);
    const [{ createInitialState }, { runDay }] = await Promise.all([
      import('../../src/engine/state'),
      import('../../src/engine/simulation'),
    ]);
    const first = runDay(createInitialState(60_660), []);
    const second = runDay(first.state, []);
    expect(second.modelLabEvents).toEqual([]);
    expect(second.modelPerceptionUpdates).toEqual([]);
    expect(second.quarterReport).toBeUndefined();
    expect(second.userEconomy?.cohorts.length).toBeGreaterThan(0);
    expect(second.dataEconomy?.dataPolicyOutcomes.length).toBeGreaterThan(0);

    vi.doMock('../../src/ui/tickBatch', () => ({
      advanceTickBatch: vi.fn(() => ({
        results: [second],
        final: second,
        ending: undefined,
      })),
    }));
    const fetchMock = vi.mocked(fetch);
    const [
      { useGame },
      { decodeTelemetryStorage },
      { decodeTelemetryEnvelope },
    ] = await Promise.all([
      import('../../src/ui/store'),
      import('../../src/telemetry/storageCodec'),
      import('../../src/telemetry/envelope'),
    ]);
    useGame.setState({
      state: first.state,
      speed: 0,
      checkinOpen: false,
      ending: undefined,
    });
    fetchMock.mockClear();

    useGame.getState().setSpeed(1);
    await vi.advanceTimersByTimeAsync(300);
    await Promise.resolve();
    useGame.getState().pause();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const request = fetchMock.mock.calls[0]?.[1];
    const sent = JSON.parse(String(request?.body)) as {
      payload: Record<(typeof V06_STREAM_NAMES)[number], Array<{ seq: number }>>;
    };
    for (const stream of V06_STREAM_NAMES) {
      expect(sent.payload[stream].length, stream).toBeGreaterThan(0);
      expect(sent.payload[stream].map((row) => row.seq), stream).toEqual(
        sent.payload[stream].map((_, index) => index),
      );
    }

    const checkpoint = JSON.parse(
      sessionStorage.getItem('agi-tycoon-telemetry-cursor-v1') ?? 'null',
    ) as { cursor: Record<(typeof V06_STREAM_NAMES)[number], number> };
    for (const stream of V06_STREAM_NAMES) {
      expect(checkpoint.cursor[stream], stream).toBe(sent.payload[stream].length);
    }
    const stored = decodeTelemetryStorage(
      sessionStorage.getItem('agi-tycoon-telemetry-v1') ?? '',
    ) as {
      runId: string;
      payload: typeof sent.payload & {
        recoveryBaseCursor: Record<(typeof V06_STREAM_NAMES)[number], number>;
        recoveryLatestDay: number;
      };
    };
    const runId = stored.runId;
    for (const stream of V06_STREAM_NAMES) {
      expect(stored.payload[stream], stream).toEqual([]);
      expect(stored.payload.recoveryBaseCursor[stream], stream).toBe(
        sent.payload[stream].length,
      );
    }
    expect(stored.payload.recoveryLatestDay).toBe(2);

    const acknowledged = decodeTelemetryEnvelope<typeof sent.payload>(sent);
    fetchMock.mockImplementation(async (_input, request) =>
      request?.method === 'GET'
        ? new Response(JSON.stringify(sent), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        : new Response(undefined, { status: 204 }),
    );

    // Persist the post-day game cursor so reload can safely resume this run.
    useGame.getState().dismissNotice(0);
    vi.resetModules();
    const reloaded = await import('../../src/ui/store');
    const exported = JSON.parse(await reloaded.useGame.getState().exportTelemetry()) as {
      runId: string;
      payload: typeof sent.payload;
    };
    expect(exported.runId).toBe(runId);
    const restoredCheckpoint = JSON.parse(
      sessionStorage.getItem('agi-tycoon-telemetry-cursor-v1') ?? 'null',
    ) as { cursor: Record<(typeof V06_STREAM_NAMES)[number], number> };
    for (const stream of V06_STREAM_NAMES) {
      expect(exported.payload[stream], stream).toEqual(
        acknowledged.payload[stream],
      );
      expect(exported.payload[stream][0], stream).not.toHaveProperty('values');
      expect(restoredCheckpoint.cursor[stream], stream).toBe(
        sent.payload[stream].length,
      );
    }
  });
});

import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createTelemetryStore,
  type TelemetryDatabase,
} from '../../telemetry/plugin';
import {
  LEGACY_V06_RULESET_ID,
  V07_RULESET_ID,
} from '../../src/engine/core/rules';
import { runDay } from '../../src/engine/simulation';
import { createInitialState, currentDay } from '../../src/engine/state';
import type { DayStats } from '../../src/engine/types';
import { createSaveEnvelope } from '../../src/persistence/saveEnvelope';
import { createTelemetryEnvelope } from '../../src/telemetry/envelope';
import type {
  TelemetryDayRecord,
  TelemetrySessionInput,
} from '../../src/telemetry/payload';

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

class FailingSaveStorage extends MemoryStorage {
  failNextSaveWrite = false;

  override setItem(key: string, value: string): void {
    if (this.failNextSaveWrite && key === SAVE_KEY) {
      this.failNextSaveWrite = false;
      throw new DOMException('Injected save failure', 'QuotaExceededError');
    }
    super.setItem(key, value);
  }
}

interface TestDatabase extends TelemetryDatabase {
  close(): void;
}

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3') as new (
  filename: string,
) => TestDatabase;

class QuotaTelemetryStorage extends MemoryStorage {
  failTelemetryWrites = false;
  failNextSetKey: string | undefined;
  byteLimit = Number.POSITIVE_INFINITY;
  largestTelemetryBytes = 0;
  telemetryWrites = 0;

  totalBytes(replacement?: { key: string; value: string }): number {
    const values = new Map<string, string>();
    for (let index = 0; index < this.length; index += 1) {
      const key = this.key(index);
      if (key) values.set(key, this.getItem(key) ?? '');
    }
    if (replacement) values.set(replacement.key, replacement.value);
    return [...values.values()].reduce(
      (total, value) => total + new TextEncoder().encode(value).byteLength,
      0,
    );
  }

  override setItem(key: string, value: string): void {
    if (this.failNextSetKey === key) {
      this.failNextSetKey = undefined;
      throw new DOMException('Injected storage failure', 'QuotaExceededError');
    }
    if (this.failTelemetryWrites && key === TELEMETRY_KEY) {
      throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
    }
    if (key.startsWith('agi-tycoon-telemetry-')) {
      if (key === TELEMETRY_KEY) this.telemetryWrites += 1;
      const bytes = this.totalBytes({ key, value });
      this.largestTelemetryBytes = Math.max(
        this.largestTelemetryBytes,
        bytes,
      );
      if (bytes > this.byteLimit) {
        throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
      }
    }
    super.setItem(key, value);
  }
}

const SAVE_KEY = 'agi-tycoon-save-v3';
const TELEMETRY_KEY = 'agi-tycoon-telemetry-v1';
const PREVIOUS_TELEMETRY_KEY = 'agi-tycoon-telemetry-v1-prev';
const TELEMETRY_CURSOR_KEY = 'agi-tycoon-telemetry-cursor-v1';

function dayRecord(day: number): TelemetryDayRecord {
  return {
    day,
    cash: 1,
    revenueToday: 0,
    costToday: 0,
    netToday: 0,
    degradation: 0,
    gpusServing: 0,
    freeGpus: 0,
    reservedGpus: 0,
    rentedGpus: 0,
    hype: 0,
    trust: 0,
    marketShare: 0,
    tam: 0,
    shares: [],
    actorStats: [],
  };
}

function installDay181SaveAndDay201Telemetry(): {
  readonly priorEnvelope: ReturnType<typeof createTelemetryEnvelope>;
} {
  let state = createInitialState(18_201);
  let lastDay: DayStats | undefined;
  for (let elapsed = 0; elapsed < 180; elapsed += 1) {
    const result = runDay(state, []);
    state = result.state;
    lastDay = result.dayStats;
  }
  expect(currentDay(state)).toBe(181);
  localStorage.setItem(
    SAVE_KEY,
    JSON.stringify(
      createSaveEnvelope(
        state,
        { reports: [], history: [], lastDay },
        '2026-08-12T20:00:00.000Z',
      ),
    ),
  );
  const session = {
    runId: 'run-before-rollback',
    startedAt: '2026-08-12T20:00:00.000Z',
    seed: state.seed,
    rulesetId: state.rulesetId,
    difficultyId: state.difficultyId,
    eventMode: 'off',
    guidanceFocusHistory: [],
    days: [dayRecord(201)],
    actions: [],
    events: [],
    reports: [],
    rivalDecisions: [],
    modelLabEvents: [],
    modelPerceptionUpdates: [],
  } satisfies TelemetrySessionInput;
  const priorEnvelope = createTelemetryEnvelope(session);
  sessionStorage.setItem(TELEMETRY_KEY, JSON.stringify(priorEnvelope, null, 2));
  return { priorEnvelope };
}

function installDay181SaveAndSyncedDay201Checkpoint(): {
  readonly priorEnvelope: ReturnType<typeof createTelemetryEnvelope>;
} {
  const { priorEnvelope: aheadEnvelope } = installDay181SaveAndDay201Telemetry();
  const alignedEnvelope = createTelemetryEnvelope({
    ...aheadEnvelope.payload,
    days: [dayRecord(181)],
  });
  sessionStorage.setItem(TELEMETRY_KEY, JSON.stringify(alignedEnvelope));
  sessionStorage.setItem(
    TELEMETRY_CURSOR_KEY,
    JSON.stringify({
      runId: alignedEnvelope.runId,
      latestDay: 201,
      cursor: {
        days: 1,
        actions: 0,
        events: 0,
        reports: 0,
        rivalDecisions: 0,
      },
    }),
  );
  return { priorEnvelope: alignedEnvelope };
}

let telemetryStorage: QuotaTelemetryStorage;
let telemetryDb: TestDatabase;
let saveStorage: FailingSaveStorage;

beforeEach(() => {
  vi.resetModules();
  saveStorage = new FailingSaveStorage();
  vi.stubGlobal('localStorage', saveStorage);
  telemetryStorage = new QuotaTelemetryStorage();
  vi.stubGlobal('sessionStorage', telemetryStorage);
  telemetryDb = new Database(':memory:');
  const telemetryStore = createTelemetryStore(telemetryDb);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, request?: RequestInit) => {
      if (request?.method === 'GET') {
        const runId = new URL(String(input), 'http://localhost').searchParams.get(
          'runId',
        );
        const acknowledged = runId
          ? telemetryStore.readSession(runId)
          : undefined;
        return acknowledged
          ? new Response(JSON.stringify(acknowledged), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            })
          : new Response(undefined, { status: 404 });
      }
      telemetryStore.writeSession(JSON.parse(String(request?.body)) as never);
      return new Response(undefined, { status: 204 });
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  telemetryDb.close();
});

describe('per-tab telemetry persistence', () => {
  it('prefers session storage, falls back to local storage, then stays usable without browser storage', async () => {
    const sessionBacked = await import('../../src/ui/store');
    sessionBacked.useGame.getState().setGuidanceFocus('enterprise');

    expect(telemetryStorage.getItem(TELEMETRY_KEY)).not.toBeNull();
    expect(saveStorage.getItem(TELEMETRY_KEY)).toBeNull();

    const localOnly = new MemoryStorage();
    vi.unstubAllGlobals();
    vi.stubGlobal('sessionStorage', undefined);
    vi.stubGlobal('localStorage', localOnly);
    vi.resetModules();
    const localBacked = await import('../../src/ui/store');
    localBacked.useGame.getState().setGuidanceFocus('open');

    expect(localOnly.getItem(TELEMETRY_KEY)).not.toBeNull();

    vi.unstubAllGlobals();
    vi.stubGlobal('sessionStorage', undefined);
    vi.stubGlobal('localStorage', undefined);
    vi.resetModules();
    const volatile = await import('../../src/ui/store');
    const initial = JSON.parse(
      await volatile.useGame.getState().exportTelemetry(),
    ) as { runId: string };

    expect(() =>
      volatile.useGame.getState().setGuidanceFocus('frontier'),
    ).not.toThrow();
    expect(
      JSON.parse(await volatile.useGame.getState().exportTelemetry()),
    ).toMatchObject({
      runId: initial.runId,
      payload: {
        guidanceFocusHistory: [{ day: 1, focus: 'frontier' }],
      },
    });
  });

  it('keeps two schema-4 recovery checkpoints and the prior archive inside a 5 MiB tab quota', async () => {
    vi.useFakeTimers();
    telemetryStorage.byteLimit = 5 * 1024 * 1024;
    const { useGame } = await import('../../src/ui/store');
    useGame.getState().newGame({ rulesetId: LEGACY_V06_RULESET_ID });
    const runId = JSON.parse(await useGame.getState().exportTelemetry()).runId;

    for (let tick = 0; tick < 400 && !useGame.getState().ending; tick += 1) {
      if (useGame.getState().speed === 0) {
        useGame.getState().setSpeed(4);
      }
      await vi.advanceTimersByTimeAsync(300);
      await Promise.resolve();
    }

    expect(useGame.getState().ending).toBeDefined();
    expect(useGame.getState().lastDay?.day).toBe(1_080);
    const storedRaw = sessionStorage.getItem(TELEMETRY_KEY);
    expect(storedRaw).not.toBeNull();
    expect(new TextEncoder().encode(storedRaw ?? '').byteLength).toBeLessThanOrEqual(
      telemetryStorage.byteLimit,
    );
    const exported = JSON.parse(await useGame.getState().exportTelemetry()) as {
      runId: string;
      payload: {
        events: Array<{ kind: string }>;
        days: unknown[];
        actions: unknown[];
        reports: unknown[];
        rivalDecisions: unknown[];
        modelLabEvents: unknown[];
        modelPerceptionUpdates: unknown[];
      };
      days?: unknown;
    };
    expect(telemetryStorage.largestTelemetryBytes).toBeLessThanOrEqual(
      telemetryStorage.byteLimit,
    );
    expect(exported.runId).toBe(runId);
    expect(Object.hasOwn(exported, 'days')).toBe(false);
    expect(
      exported.payload.events.some(
        (event) => event.kind === 'telemetryStorageFailure',
      ),
    ).toBe(false);

    useGame.getState().newGame({ rulesetId: LEGACY_V06_RULESET_ID });
    const secondRunId = JSON.parse(
      await useGame.getState().exportTelemetry(),
    ).runId as string;
    for (let tick = 0; tick < 400 && !useGame.getState().ending; tick += 1) {
      if (useGame.getState().speed === 0) {
        useGame.getState().setSpeed(4);
      }
      await vi.advanceTimersByTimeAsync(300);
      await Promise.resolve();
    }
    expect(useGame.getState().lastDay?.day).toBe(1_080);
    expect(sessionStorage.getItem(PREVIOUS_TELEMETRY_KEY)).not.toBeNull();
    expect(telemetryStorage.totalBytes()).toBeLessThanOrEqual(
      telemetryStorage.byteLimit,
    );
    expect(
      JSON.parse(await useGame.getState().exportTelemetry()).payload.events.some(
        (event: { kind: string }) => event.kind === 'telemetryStorageFailure',
      ),
    ).toBe(false);

    vi.resetModules();
    const reloaded = await import('../../src/ui/store');
    expect(JSON.parse(await reloaded.useGame.getState().exportTelemetry()).runId).toBe(
      secondRunId,
    );
  }, 120_000);

  it('coalesces repeated allocation changes into one full recovery write', async () => {
    vi.useFakeTimers();
    const { useGame } = await import('../../src/ui/store');
    telemetryStorage.telemetryWrites = 0;

    for (let sharePercent = 1; sharePercent <= 20; sharePercent += 1) {
      useGame.getState().act({
        type: 'setTrainingAllocation',
        runId: 'missing-run',
        sharePercent,
      });
    }

    expect(telemetryStorage.telemetryWrites).toBe(0);
    await vi.advanceTimersByTimeAsync(300);
    expect(telemetryStorage.telemetryWrites).toBe(1);
  });

  it('stores only the unsynced recovery tail after remote schema-4 checkpoints', async () => {
    vi.useFakeTimers();
    const [{ useGame }, { decodeTelemetryStorage }] = await Promise.all([
      import('../../src/ui/store'),
      import('../../src/telemetry/storageCodec'),
    ]);
    useGame.getState().setSpeed(4);

    for (let tick = 0; tick < 60; tick += 1) {
      if (useGame.getState().speed === 0) useGame.getState().setSpeed(4);
      await vi.advanceTimersByTimeAsync(300);
      await Promise.resolve();
    }
    useGame.getState().pause();

    const exported = JSON.parse(await useGame.getState().exportTelemetry()) as {
      runId: string;
      payload: {
        days: unknown[];
        cohortDailyStates: unknown[];
      };
    };
    expect(exported.payload.days.length).toBeGreaterThan(90);
    expect(exported.payload.cohortDailyStates.length).toBeGreaterThan(1_000);
    const stored = decodeTelemetryStorage(
      sessionStorage.getItem(TELEMETRY_KEY) ?? '',
    ) as {
      runId: string;
      payload: {
        days: unknown[];
        cohortDailyStates: unknown[];
      };
    };
    expect(stored.runId).toBe(exported.runId);
    expect(stored.payload.days.length).toBeLessThanOrEqual(4);
    expect(stored.payload.cohortDailyStates.length).toBeLessThanOrEqual(400);
    expect(
      new TextEncoder().encode(sessionStorage.getItem(TELEMETRY_KEY) ?? '')
        .byteLength,
    ).toBeLessThan(512 * 1024);

    // Persist the exact post-tick game cursor before module reload.
    useGame.getState().dismissNotice(0);
    vi.resetModules();
    const reloaded = await import('../../src/ui/store');
    const recovered = JSON.parse(
      await reloaded.useGame.getState().exportTelemetry(),
    ) as typeof exported;
    expect(recovered.runId).toBe(exported.runId);
    expect(recovered.payload.days).toEqual(exported.payload.days);
    expect(recovered.payload.cohortDailyStates).toEqual(
      exported.payload.cohortDailyStates,
    );
  }, 30_000);

  it('exports one comparable actor operating row for the player and every rival', async () => {
    vi.useFakeTimers();
    const { useGame } = await import('../../src/ui/store');

    useGame.getState().setSpeed(1);
    await vi.advanceTimersByTimeAsync(300);
    useGame.getState().pause();

    const exported = JSON.parse(await useGame.getState().exportTelemetry()) as {
      payload: {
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
    };
    const actorStats = exported.payload.days[0]?.actorStats ?? [];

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
    const first = JSON.parse(await useGame.getState().exportTelemetry()) as {
      runId: string;
      payload: { guidanceFocusHistory: Array<{ day: number }> };
    };
    const firstRunId = first.runId;

    expect(currentDay(useGame.getState().state)).toBe(1);
    expect(first.payload.guidanceFocusHistory).toEqual([
      { day: 1, focus: 'enterprise' },
    ]);

    expect(sessionStorage.getItem(TELEMETRY_KEY)).not.toBeNull();
    expect(localStorage.getItem(TELEMETRY_KEY)).toBeNull();

    vi.resetModules();
    const reloaded = await import('../../src/ui/store');
    expect(JSON.parse(await reloaded.useGame.getState().exportTelemetry()).runId).toBe(
      firstRunId,
    );
  });

  it('archives corrupt compressed bytes and installs one reloadable replacement', async () => {
    const corrupt = 'agi-telemetry-gzip-v1:not-base64!';
    sessionStorage.setItem(TELEMETRY_KEY, corrupt);

    const { useGame } = await import('../../src/ui/store');
    useGame.getState().setGuidanceFocus('frontier');
    const firstRunId = JSON.parse(await useGame.getState().exportTelemetry()).runId as string;
    const replacementRaw = sessionStorage.getItem(TELEMETRY_KEY);

    expect(sessionStorage.getItem(PREVIOUS_TELEMETRY_KEY)).toBe(corrupt);
    expect(replacementRaw).not.toBe(corrupt);
    expect(JSON.parse(replacementRaw ?? 'null').runId).toBe(firstRunId);

    vi.resetModules();
    const reloaded = await import('../../src/ui/store');
    expect(JSON.parse(await reloaded.useGame.getState().exportTelemetry()).runId).toBe(
      firstRunId,
    );
  });

  it('rolls back every recovery key when telemetry rotation fails mid-write', async () => {
    const state = createInitialState(91_002);
    const source = createTelemetryEnvelope({
      runId: 'rotation-source',
      startedAt: '2026-08-12T20:00:00.000Z',
      seed: state.seed + 1,
      rulesetId: state.rulesetId,
      difficultyId: state.difficultyId,
      eventMode: 'off',
      guidanceFocusHistory: [],
      days: [],
      actions: [],
      events: [],
      reports: [],
      rivalDecisions: [],
      modelLabEvents: [],
      modelPerceptionUpdates: [],
    } satisfies TelemetrySessionInput);
    const sourceRaw = JSON.stringify(source);
    const priorRaw = JSON.stringify({ prior: 'keep-me' });
    const cursorRaw = JSON.stringify({ runId: source.runId, cursor: {} });
    sessionStorage.setItem(TELEMETRY_KEY, sourceRaw);
    sessionStorage.setItem(PREVIOUS_TELEMETRY_KEY, priorRaw);
    sessionStorage.setItem(TELEMETRY_CURSOR_KEY, cursorRaw);
    localStorage.setItem(
      SAVE_KEY,
      JSON.stringify(
        createSaveEnvelope(
          state,
          { reports: [], history: [] },
          '2026-08-12T20:00:00.000Z',
        ),
      ),
    );
    telemetryStorage.failNextSetKey = TELEMETRY_KEY;

    const { useGame } = await import('../../src/ui/store');

    expect(sessionStorage.getItem(TELEMETRY_KEY)).toBe(sourceRaw);
    expect(sessionStorage.getItem(PREVIOUS_TELEMETRY_KEY)).toBe(priorRaw);
    expect(sessionStorage.getItem(TELEMETRY_CURSOR_KEY)).toBe(cursorRaw);
    expect(
      JSON.parse(await useGame.getState().exportTelemetry()).payload.events,
    ).toContainEqual({
      seq: 0,
      day: 1,
      kind: 'telemetryStorageFailure',
      message:
        'Telemetry storage write failed; the in-memory run continues and reload will resume from the last saved telemetry checkpoint.',
    });
  });

  it('starts an independent run when a second tab has its own session storage', async () => {
    const firstTabStorage = sessionStorage;
    const { useGame } = await import('../../src/ui/store');
    useGame.getState().setGuidanceFocus('enterprise');
    const firstRunId = JSON.parse(await useGame.getState().exportTelemetry()).runId;
    const firstPayload = firstTabStorage.getItem(TELEMETRY_KEY);

    vi.stubGlobal('sessionStorage', new MemoryStorage());
    vi.resetModules();
    const secondTab = await import('../../src/ui/store');
    const secondRunId = JSON.parse(
      await secondTab.useGame.getState().exportTelemetry(),
    ).runId;

    expect(secondRunId).not.toBe(firstRunId);
    expect(firstTabStorage.getItem(TELEMETRY_KEY)).toBe(firstPayload);
  });

  it('rotates telemetry that is ahead of a restored quarter save into a lineage-linked run', async () => {
    vi.useFakeTimers();
    const { priorEnvelope } = installDay181SaveAndDay201Telemetry();
    const priorRaw = sessionStorage.getItem(TELEMETRY_KEY);

    const { useGame } = await import('../../src/ui/store');
    const continued = JSON.parse(await useGame.getState().exportTelemetry()) as {
      runId: string;
      payload: {
        days: Array<{ day: number }>;
        events: Array<{ day: number; kind: string; message: string }>;
        modelLabEvents: Array<{ seq: number; day: number }>;
        modelPerceptionUpdates: Array<{ seq: number; day: number }>;
      };
    };

    expect(continued.runId).not.toBe(priorEnvelope.runId);
    expect(continued.payload.days).toEqual([]);
    expect(continued.payload.events).toEqual([
      {
        seq: 0,
        day: 181,
        kind: 'telemetryContinuation',
        message:
          'Continued from telemetry run run-before-rollback: local recovery day 201, synced telemetry day 0, restored save day 181 cannot safely resume the prior sequence.',
      },
    ]);
    expect(sessionStorage.getItem(PREVIOUS_TELEMETRY_KEY)).toBe(priorRaw);

    useGame.getState().setSpeed(1);
    await vi.advanceTimersByTimeAsync(300);
    await Promise.resolve();
    useGame.getState().pause();

    const afterTick = JSON.parse(await useGame.getState().exportTelemetry()).payload as {
      days: Array<{ day: number }>;
      events: Array<{ day: number }>;
      modelLabEvents: Array<{ seq: number; day: number }>;
      modelPerceptionUpdates: Array<{ seq: number; day: number }>;
    };
    expect(afterTick.days.map((day) => day.day)).toEqual([181]);
    expect(afterTick.events.every((event) => event.day >= 181)).toBe(true);
    expect(
      afterTick.modelLabEvents.map((event) => event.seq),
    ).toEqual(afterTick.modelLabEvents.map((_, index) => index));
    expect(
      afterTick.modelPerceptionUpdates.map((update) => update.seq),
    ).toEqual(afterTick.modelPerceptionUpdates.map((_, index) => index));
  });

  it('rotates when the network checkpoint is ahead of the local throttled snapshot', async () => {
    const { priorEnvelope } = installDay181SaveAndSyncedDay201Checkpoint();
    const priorRaw = sessionStorage.getItem(TELEMETRY_KEY);

    const { useGame } = await import('../../src/ui/store');
    const continued = JSON.parse(await useGame.getState().exportTelemetry()) as {
      runId: string;
      payload: { events: Array<{ day: number; kind: string; message: string }> };
    };

    expect(continued.runId).not.toBe(priorEnvelope.runId);
    expect(continued.payload.events).toEqual([
      {
        seq: 0,
        day: 181,
        kind: 'telemetryContinuation',
        message:
          'Continued from telemetry run run-before-rollback: local recovery day 181, synced telemetry day 201, restored save day 181 cannot safely resume the prior sequence.',
      },
    ]);
    expect(sessionStorage.getItem(PREVIOUS_TELEMETRY_KEY)).toBe(priorRaw);
  });

  it('rotates when the save is ahead but the remote sequence exceeds local recovery', async () => {
    const fixture = installDay181SaveAndSyncedDay201Checkpoint();
    let state = createInitialState(18_201);
    let lastDay: DayStats | undefined;
    for (let elapsed = 0; elapsed < 201; elapsed += 1) {
      const result = runDay(state, []);
      state = result.state;
      lastDay = result.dayStats;
    }
    expect(currentDay(state)).toBe(202);
    localStorage.setItem(
      SAVE_KEY,
      JSON.stringify(
        createSaveEnvelope(
          state,
          { reports: [], history: [], lastDay },
          '2026-08-12T20:10:00.000Z',
        ),
      ),
    );

    const { useGame } = await import('../../src/ui/store');
    const continued = JSON.parse(await useGame.getState().exportTelemetry()) as {
      runId: string;
      payload: { events: Array<{ message: string }> };
    };
    expect(continued.runId).not.toBe(fixture.priorEnvelope.runId);
    expect(continued.payload.events[0]?.message).toBe(
      'Continued from telemetry run run-before-rollback: local recovery day 181, synced telemetry day 201, restored save day 202 cannot safely resume the prior sequence.',
    );
  });

  it('records the newest accepted network day in the small cursor checkpoint', async () => {
    vi.useFakeTimers();
    const { useGame } = await import('../../src/ui/store');

    useGame.getState().setSpeed(1);
    await vi.advanceTimersByTimeAsync(300);
    await Promise.resolve();
    await Promise.resolve();
    useGame.getState().pause();

    expect(
      JSON.parse(sessionStorage.getItem(TELEMETRY_CURSOR_KEY) ?? 'null'),
    ).toMatchObject({
      runId: JSON.parse(await useGame.getState().exportTelemetry()).runId,
      latestDay: 1,
    });
  });

  it('keeps the last valid session reloadable and records a failed telemetry write in memory', async () => {
    const { useGame } = await import('../../src/ui/store');
    useGame.getState().setGuidanceFocus('enterprise');
    const firstRaw = sessionStorage.getItem(TELEMETRY_KEY);
    const firstRunId = JSON.parse(firstRaw ?? 'null').runId as string;
    telemetryStorage.failTelemetryWrites = true;

    useGame.getState().setGuidanceFocus('open');

    expect(sessionStorage.getItem(TELEMETRY_KEY)).toBe(firstRaw);
    const failed = JSON.parse(await useGame.getState().exportTelemetry()).payload as {
      events: Array<{ kind: string; message: string }>;
    };
    expect(failed.events).toContainEqual({
      seq: 0,
      day: 1,
      kind: 'telemetryStorageFailure',
      message:
        'Telemetry storage write failed; the in-memory run continues and reload will resume from the last saved telemetry checkpoint.',
    });

    telemetryStorage.failTelemetryWrites = false;
    vi.resetModules();
    const reloaded = await import('../../src/ui/store');
    const restored = JSON.parse(await reloaded.useGame.getState().exportTelemetry()) as {
      runId: string;
      payload: { guidanceFocusHistory: Array<{ focus: string }> };
    };
    expect(restored.runId).toBe(firstRunId);
    expect(restored.payload.guidanceFocusHistory).toEqual([
      { day: 1, focus: 'enterprise' },
    ]);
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
      await useGame.getState().exportTelemetry(),
    ).runId as string;

    useGame.getState().setSpeed(1);
    await vi.advanceTimersByTimeAsync(300);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    useGame.getState().newGame();
    const newRunId = JSON.parse(
      await useGame.getState().exportTelemetry(),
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
        modelLabEvents: 0,
        modelPerceptionUpdates: 0,
        cohortDailyStates: 0,
        userFlows: 0,
        dataPolicyOutcomes: 0,
        corpusSliceStates: 0,
        syntheticSettlements: 0,
        researchProgramDays: 0,
        researchEffectApplications: 0,
        talentDomainStates: 0,
        fundingEvents: 0,
        capitalSnapshots: 0,
        incumbentFinanceEvents: 0,
        incumbentFinanceSnapshots: 0,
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
      await useGame.getState().exportTelemetry(),
    ).runId as string;

    useGame.getState().setSpeed(1);
    await vi.advanceTimersByTimeAsync(300);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    useGame.getState().loadSlot(slotId);
    const loadedRunId = JSON.parse(
      await useGame.getState().exportTelemetry(),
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
        modelLabEvents: 0,
        modelPerceptionUpdates: 0,
        cohortDailyStates: 0,
        userFlows: 0,
        dataPolicyOutcomes: 0,
        corpusSliceStates: 0,
        syntheticSettlements: 0,
        researchProgramDays: 0,
        researchEffectApplications: 0,
        talentDomainStates: 0,
        fundingEvents: 0,
        capitalSnapshots: 0,
        incumbentFinanceEvents: 0,
        incumbentFinanceSnapshots: 0,
      },
    });
  });

  it('archives and links telemetry when a manual slot rewinds the game', async () => {
    vi.useFakeTimers();
    const [{ useGame }, { decodeTelemetryStorage }] = await Promise.all([
      import('../../src/ui/store'),
      import('../../src/telemetry/storageCodec'),
    ]);
    useGame.getState().saveSlot('Day one lineage');
    const slotId = useGame.getState().slots.find(
      (slot) => slot.name === 'Day one lineage',
    )?.id;
    expect(slotId).toBeDefined();
    if (!slotId) throw new Error('expected a rewind fixture slot');

    useGame.getState().setSpeed(1);
    for (let day = 0; day < 3; day += 1) {
      await vi.advanceTimersByTimeAsync(300);
      await Promise.resolve();
    }
    useGame.getState().pause();
    const parentRaw = sessionStorage.getItem(TELEMETRY_KEY);
    expect(parentRaw).not.toBeNull();
    const parent = decodeTelemetryStorage(parentRaw ?? '') as {
      runId: string;
      payload: { recoveryLatestDay?: number };
    };
    expect(parent.payload.recoveryLatestDay).toBe(3);

    useGame.getState().loadSlot(slotId);

    const continued = JSON.parse(await useGame.getState().exportTelemetry()) as {
      runId: string;
      payload: { events: Array<{ day: number; kind: string; message: string }> };
    };
    expect(continued.runId).not.toBe(parent.runId);
    expect(sessionStorage.getItem(PREVIOUS_TELEMETRY_KEY)).toBe(parentRaw);
    expect(continued.payload.events).toEqual([
      {
        seq: 0,
        day: 1,
        kind: 'telemetryContinuation',
        message:
          `Continued from telemetry run ${parent.runId}: local recovery day 3, ` +
          'synced telemetry day 3, restored save day 1 cannot safely resume the prior sequence.',
      },
    ]);
    expect(
      JSON.parse(sessionStorage.getItem(TELEMETRY_CURSOR_KEY) ?? 'null'),
    ).toEqual({
      runId: continued.runId,
      // The continuation row is local lineage evidence until the replacement
      // run reaches the sink. A cursor checkpoint never claims it was accepted.
      cursor: {
        days: 0,
        actions: 0,
        events: 0,
        reports: 0,
        rivalDecisions: 0,
        modelLabEvents: 0,
        modelPerceptionUpdates: 0,
        cohortDailyStates: 0,
        userFlows: 0,
        dataPolicyOutcomes: 0,
        corpusSliceStates: 0,
        syntheticSettlements: 0,
        researchProgramDays: 0,
        researchEffectApplications: 0,
        talentDomainStates: 0,
        fundingEvents: 0,
        capitalSnapshots: 0,
        incumbentFinanceEvents: 0,
        incumbentFinanceSnapshots: 0,
      },
    });

    const fetchMock = vi.mocked(fetch);
    fetchMock.mockClear();
    useGame.getState().setSpeed(1);
    await vi.advanceTimersByTimeAsync(300);
    await Promise.resolve();
    useGame.getState().pause();
    const request = fetchMock.mock.calls[0]?.[1];
    const sent = JSON.parse(String(request?.body)) as {
      payload: {
        cohortDailyStates: Array<{ seq: number }>;
        userFlows: Array<{ seq: number }>;
        dataPolicyOutcomes: Array<{ seq: number }>;
        corpusSliceStates: Array<{ seq: number }>;
      };
    };
    for (const stream of [
      'cohortDailyStates',
      'userFlows',
      'dataPolicyOutcomes',
      'corpusSliceStates',
    ] as const) {
      expect(sent.payload[stream][0]?.seq, stream).toBe(0);
    }
  });

  it('forks telemetry when a restored save would replay the latest recorded day', async () => {
    const state = createInitialState(91_007);
    localStorage.setItem(
      SAVE_KEY,
      JSON.stringify(
        createSaveEnvelope(state, {}, '2026-08-13T00:00:00.000Z'),
      ),
    );
    const parent = createTelemetryEnvelope({
      runId: 'same-day-replay-source',
      startedAt: '2026-08-13T00:00:00.000Z',
      seed: state.seed,
      rulesetId: state.rulesetId,
      difficultyId: state.difficultyId,
      eventMode: 'off',
      guidanceFocusHistory: [],
      days: [dayRecord(1)],
      actions: [],
      events: [],
      reports: [],
      rivalDecisions: [],
      modelLabEvents: [],
      modelPerceptionUpdates: [],
    });
    sessionStorage.setItem(TELEMETRY_KEY, JSON.stringify(parent));
    sessionStorage.setItem(
      TELEMETRY_CURSOR_KEY,
      JSON.stringify({
        runId: parent.runId,
        latestDay: 1,
        cursor: { days: 1, actions: 0, events: 0, reports: 0, rivalDecisions: 0 },
      }),
    );

    const { useGame } = await import('../../src/ui/store');
    const continued = JSON.parse(
      await useGame.getState().exportTelemetry(),
    ) as {
      runId: string;
      payload: { events: Array<{ kind: string }> };
    };
    expect(continued.runId).not.toBe(parent.runId);
    expect(continued.payload.events.map(({ kind }) => kind)).toContain(
      'telemetryContinuation',
    );
  });

  it('forks telemetry when an acknowledged same-day action outlives its failed game save', async () => {
    const state = createInitialState(91_008, { rulesetId: V07_RULESET_ID });
    localStorage.setItem(
      SAVE_KEY,
      JSON.stringify(
        createSaveEnvelope(state, {}, '2026-08-13T00:00:00.000Z'),
      ),
    );

    const { useGame } = await import('../../src/ui/store');
    const parentRunId = JSON.parse(
      await useGame.getState().exportTelemetry(),
    ).runId as string;
    saveStorage.failNextSaveWrite = true;

    expect(
      useGame.getState().act({
        type: 'startFundingRound',
        stage: 'series-a',
      }),
    ).toEqual([]);
    expect(useGame.getState().state.company.capital?.activeRoundId).toBe(
      'funding-round-0001',
    );
    await vi.waitFor(() => {
      expect(
        JSON.parse(
          sessionStorage.getItem(TELEMETRY_CURSOR_KEY) ?? 'null',
        ),
      ).toMatchObject({
        runId: parentRunId,
        cursor: { actions: 1, capitalSnapshots: 1 },
      });
    });

    vi.resetModules();
    const reloaded = await import('../../src/ui/store');
    const continued = JSON.parse(
      await reloaded.useGame.getState().exportTelemetry(),
    ) as {
      runId: string;
      payload: { events: Array<{ kind: string }> };
    };

    expect(reloaded.useGame.getState().state.company.capital?.activeRoundId).toBe(
      undefined,
    );
    expect(continued.runId).not.toBe(parentRunId);
    expect(continued.payload.events.map(({ kind }) => kind)).toContain(
      'telemetryContinuation',
    );
  });
});

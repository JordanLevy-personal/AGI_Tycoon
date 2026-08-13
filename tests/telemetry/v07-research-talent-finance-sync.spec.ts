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

const STREAMS = [
  'researchProgramDays',
  'researchEffectApplications',
  'talentDomainStates',
  'fundingEvents',
  'capitalSnapshots',
  'incumbentFinanceEvents',
  'incumbentFinanceSnapshots',
] as const;

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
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

describe('schema-5 research, talent, and finance browser telemetry', () => {
  it.each(STREAMS)('treats a %s-only delta as syncable work', async (stream) => {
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
      researchProgramDays: [],
      researchEffectApplications: [],
      talentDomainStates: [],
      fundingEvents: [],
      capitalSnapshots: [],
      incumbentFinanceEvents: [],
      incumbentFinanceSnapshots: [],
    };
    payload[stream].push({ day: 9 });

    expect(telemetryDeltaHasRecords(payload)).toBe(true);
  });

  it('initializes, maps, persists, sequences, exports, and reloads a v0.7 day', async () => {
    vi.setSystemTime(70_713);
    const [
      { createInitialState },
      { runDay },
      { V07_RULESET_ID },
      { V07_RESEARCH_PROGRAM_DEFINITIONS },
    ] =
      await Promise.all([
        import('../../src/engine/state'),
        import('../../src/engine/simulation'),
        import('../../src/engine/core/rules'),
        import('../../src/engine/research/programCatalog'),
      ]);
    const source = createInitialState(70_713, { rulesetId: V07_RULESET_ID });
    for (const rival of source.rivals) rival.decision.nextDecisionDay = 1_000;
    const definition = V07_RESEARCH_PROGRAM_DEFINITIONS[0]!;
    const result = runDay(source, [
      {
        type: 'startResearchProgram',
        definitionId: definition.id,
        cashBudgetPerDay: definition.usefulCashPerDay,
        computeBudgetPerDay: definition.usefulComputePerDay,
        requestedTalentCapacity: definition.talent.usefulCapacity,
      },
    ]);
    expect(result.researchTalentFinance?.length).toBe(5);

    vi.doMock('../../src/ui/tickBatch', () => ({
      advanceTickBatch: vi.fn(() => ({
        results: [result],
        final: result,
        ending: undefined,
      })),
    }));
    const fetchMock = vi.mocked(fetch);
    const { useGame } = await import('../../src/ui/store');
    useGame.setState({
      state: source,
      speed: 0,
      checkinOpen: false,
      ending: undefined,
    });
    fetchMock.mockClear();

    useGame.getState().newGame({ rulesetId: V07_RULESET_ID });
    useGame.setState({ state: source });
    useGame.getState().setSpeed(1);
    await vi.advanceTimersByTimeAsync(300);
    await Promise.resolve();
    useGame.getState().pause();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const sent = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      payload: Record<
        (typeof STREAMS)[number],
        Array<{ day: number; seq: number; kind?: string }>
      >;
    };
    expect(sent.payload.researchProgramDays.length).toBeGreaterThan(0);
    expect(sent.payload.talentDomainStates).toHaveLength(30);
    expect(sent.payload.capitalSnapshots).toHaveLength(4);
    expect(
      sent.payload.incumbentFinanceEvents.filter(
        (record) => record.kind === 'obligations-settled',
      ),
    ).toHaveLength(1);
    expect(sent.payload.incumbentFinanceSnapshots).toHaveLength(1);
    for (const stream of STREAMS) {
      expect(sent.payload[stream].map(({ seq }) => seq), stream).toEqual(
        sent.payload[stream].map((_, index) => index),
      );
    }

    const checkpoint = JSON.parse(
      sessionStorage.getItem('agi-tycoon-telemetry-cursor-v1') ?? 'null',
    ) as { cursor: Record<(typeof STREAMS)[number], number> };
    for (const stream of STREAMS) {
      expect(checkpoint.cursor[stream], stream).toBe(sent.payload[stream].length);
    }
    const stored = JSON.parse(
      sessionStorage.getItem('agi-tycoon-telemetry-v1') ?? 'null',
    ) as {
      payload: Record<(typeof STREAMS)[number], unknown[]> & {
        recoveryBaseCursor: Record<(typeof STREAMS)[number], number>;
      };
    };
    for (const stream of STREAMS) {
      expect(stored.payload[stream], stream).toEqual([]);
      expect(stored.payload.recoveryBaseCursor[stream], stream).toBe(
        sent.payload[stream].length,
      );
    }

    fetchMock.mockImplementation(async (_input, request) =>
      request?.method === 'GET'
        ? new Response(JSON.stringify(sent), {
            status: 200,
            headers: { 'content-type': 'application/json' },
        })
        : new Response(undefined, { status: 204 }),
    );
    // Persist the post-day game cursor. Otherwise the day-one save would
    // replay the acknowledged day and the equality guard must fork the run.
    useGame.getState().dismissNotice(0);
    vi.resetModules();
    const reloaded = await import('../../src/ui/store');
    expect(reloaded.useGame.getState().state.rulesetId).toBe(V07_RULESET_ID);
    const exported = JSON.parse(
      await reloaded.useGame.getState().exportTelemetry(),
    ) as { payload: typeof sent.payload };
    for (const stream of STREAMS) {
      expect(exported.payload[stream], stream).toEqual(sent.payload[stream]);
    }
  });
});

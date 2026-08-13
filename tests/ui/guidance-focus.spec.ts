import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildQuarterDecision,
} from '../../src/engine/guidance/decisionAdvisor';
import type {
  GuidanceContext,
  GuidanceFocus,
} from '../../src/engine/guidance/types';
import { runDay } from '../../src/engine/simulation';
import type { QuarterReport } from '../../src/engine/types';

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

function report(): QuarterReport {
  return {
    quarter: 1,
    traces: [],
    headlines: [],
    warnings: [],
    benchmarkRank: 4,
    pricePerfRank: 4,
  };
}

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('localStorage', new MemoryStorage());
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(undefined, { status: 204 })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('switchable advisory guidance focus', () => {
  it('switches guides mid-run without resetting any simulation progress', async () => {
    const { useGame } = await import('../../src/ui/store');
    const initial = useGame.getState().state;
    const progressed = runDay(initial, [
      { type: 'setPrice', modelId: 'nova-1', price: 9 },
    ]);
    useGame.setState({
      state: progressed.state,
      lastDay: progressed.dayStats,
      dailySeries: [progressed.dayStats],
    });
    const setGuidanceFocus = useGame.getState().setGuidanceFocus;
    expect(setGuidanceFocus).toBeTypeOf('function');
    setGuidanceFocus('frontier');

    const before = structuredClone({
      state: useGame.getState().state,
      reports: useGame.getState().reports,
      history: useGame.getState().history,
      lastDay: useGame.getState().lastDay,
      dailySeries: useGame.getState().dailySeries,
    });
    const telemetryRunId = JSON.parse(
      await useGame.getState().exportTelemetry(),
    ).runId as string;

    useGame.getState().setGuidanceFocus('open');

    expect(useGame.getState().guidanceFocus).toBe('open');
    expect({
      state: useGame.getState().state,
      reports: useGame.getState().reports,
      history: useGame.getState().history,
      lastDay: useGame.getState().lastDay,
      dailySeries: useGame.getState().dailySeries,
    }).toEqual(before);
    const telemetry = JSON.parse(
      await useGame.getState().exportTelemetry(),
    ) as {
      runId: string;
      payload: {
        guidanceFocusHistory?: Array<{
          day: number;
          focus: GuidanceFocus;
        }>;
      };
    };
    expect(telemetry.runId).toBe(telemetryRunId);
    expect(
      telemetry.payload.guidanceFocusHistory?.map((entry) => entry.focus),
    ).toEqual(['frontier', 'open']);
    expect(
      telemetry.payload.guidanceFocusHistory?.every(
        (entry, index, history) =>
          index === 0 || entry.day >= history[index - 1].day,
      ),
    ).toBe(true);
  });

  it('recomputes the next suggestion from the same state after a guide switch', async () => {
    const { useGame } = await import('../../src/ui/store');
    const state = useGame.getState().state;
    const latestReport = report();
    const context = {
      state,
      latestReport,
      runwayQuarters: 8,
    };
    const frontier = buildQuarterDecision({
      ...context,
      focus: 'frontier',
    } satisfies GuidanceContext);
    const open = buildQuarterDecision({
      ...context,
      focus: 'open',
    } satisfies GuidanceContext);

    expect(frontier).toMatchObject({
      id: 'close-benchmark-gap',
      action: { type: 'startPretrain', name: 'Model-2' },
    });
    expect(open).toMatchObject({
      id: 'open-release',
      action: { type: 'startPretrain', name: 'Libre' },
    });
    expect(open.signals).toEqual(frontier.signals);
    expect(open.instruction).not.toBe(frontier.instruction);
  });
});

describe('save-slot dialog focus contract', () => {
  const appSource = readFileSync('src/App.tsx', 'utf8');

  it('moves initial focus to the save-name field', () => {
    expect(appSource).toContain(
      'const saveNameInputRef = useRef<HTMLInputElement | null>(null);',
    );
    expect(appSource).toContain('ref={saveNameInputRef}');
    expect(appSource).toMatch(
      /useModalFocusTrap\(\{\s*open: true,\s*dialogRef,\s*initialFocus: \(\) => saveNameInputRef\.current\?\.focus\(\),/,
    );
  });

  it('traps forward and reverse Tab movement inside the modal', () => {
    expect(appSource).toMatch(
      /function useModalFocusTrap[\s\S]*event\.key !== ['"]Tab['"][\s\S]*event\.shiftKey[\s\S]*last\.focus\(\)[\s\S]*first\.focus\(\)/,
    );
  });

  it('closes the save dialog when Escape is pressed', () => {
    expect(appSource).toMatch(
      /function useModalFocusTrap[\s\S]*event\.key === ['"]Escape['"][\s\S]*onCloseEvent\(\)/,
    );
  });

  it('returns focus to the exact SAVES trigger after close', () => {
    expect(appSource).toContain(
      'const savesTriggerRef = useRef<HTMLButtonElement | null>(null);',
    );
    expect(appSource).toMatch(/ref=\{savesTriggerRef\}[\s\S]*SAVES/);
    expect(appSource).toContain('restoreFocusRef={savesTriggerRef}');
    expect(appSource).toMatch(
      /const explicitRestoreTarget = restoreFocusRef\?\.current;[\s\S]*explicitRestoreTarget \?\? previousFocusRef\.current/,
    );
  });
});

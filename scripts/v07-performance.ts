/**
 * Isolated v0.7 performance certification.
 *
 * Raw timing samples stay under gitignored telemetry/performance/. A compact
 * tracked evidence note is prepared only after this command passes on an idle
 * target machine.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  arch,
  availableParallelism,
  cpus,
  loadavg,
  platform,
  release,
  totalmem,
} from 'node:os';
import { dirname } from 'node:path';
import process from 'node:process';
import {
  V07_PERFORMANCE_BUDGETS,
  evaluateV07Performance,
  measureV07Performance,
} from '../src/performance/v07Performance';
import {
  parseV07PerformanceCli,
  renderV07PerformanceCommand,
  V07_PERFORMANCE_HELP,
} from '../src/performance/v07PerformanceCli';
import { GAME_VERSION } from '../src/version';

class MemoryStorage {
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

  totalBytes(): number {
    return [...this.#values.entries()].reduce(
      (total, [key, value]) =>
        total + Buffer.byteLength(key) + Buffer.byteLength(value),
      0,
    );
  }
}

interface IsolatedUiEnvironment {
  readonly local: MemoryStorage;
  readonly session: MemoryStorage;
  fetchCalls(): number;
}

function installIsolatedUiEnvironment(): IsolatedUiEnvironment {
  const local = new MemoryStorage();
  const session = new MemoryStorage();
  let calls = 0;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: local,
  });
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: session,
  });
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: async () => {
      calls += 1;
      return new Response(undefined, { status: 204 });
    },
  });
  return { local, session, fetchCalls: () => calls };
}

async function main(): Promise<void> {
  const options = parseV07PerformanceCli(process.argv.slice(2), {
    cwd: process.cwd(),
  });
  if (options.help) {
    process.stdout.write(V07_PERFORMANCE_HELP);
    return;
  }

  const isolatedUi = installIsolatedUiEnvironment();
  const { v07StoreActionRunner } = await import(
    '../src/performance/v07StoreAction'
  );
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  const loadAverageBefore = loadavg();
  const resourcesBefore = process.resourceUsage();
  const measurement = measureV07Performance(
    options,
    globalThis.performance,
    v07StoreActionRunner,
  );
  const resourcesAfter = process.resourceUsage();
  const evaluation = evaluateV07Performance(measurement, { nodeMajor });
  const cpu = cpus()[0];
  const evidence = {
    schemaVersion: 1,
    measuredAt: options.measuredAt,
    command: renderV07PerformanceCommand(options),
    workingDirectory: process.cwd(),
    gameVersion: GAME_VERSION,
    machine: {
      platform: platform(),
      release: release(),
      architecture: arch(),
      cpuModel: cpu?.model ?? 'unknown',
      logicalCpus: cpus().length,
      availableParallelism: availableParallelism(),
      totalMemoryBytes: totalmem(),
    },
    runtime: {
      node: process.version,
      v8: process.versions.v8,
      nodeMajor,
    },
    isolation: {
      eventsEnabled: false,
      telemetryWorkload:
        'fresh-matched-recovery-tail-after-prior-daily-telemetry-acknowledgement',
      loadAverageBefore,
      loadAverageAfter: loadavg(),
      processUserCpuMicros:
        resourcesAfter.userCPUTime - resourcesBefore.userCPUTime,
      processSystemCpuMicros:
        resourcesAfter.systemCPUTime - resourcesBefore.systemCPUTime,
      localStorageBytesAfter: isolatedUi.local.totalBytes(),
      sessionStorageBytesAfter: isolatedUi.session.totalBytes(),
      backgroundFetchCallsAtReturn: isolatedUi.fetchCalls(),
    },
    budgets: V07_PERFORMANCE_BUDGETS,
    measurement,
    evaluation,
  };

  mkdirSync(dirname(options.outFile), { recursive: true });
  writeFileSync(options.outFile, `${JSON.stringify(evidence, null, 2)}\n`);
  process.stdout.write(
    `${JSON.stringify(
      {
        output: options.outFile,
        passed: evaluation.passed,
        days: measurement.daysExecuted,
        meanDayMs: measurement.meanDayMs,
        p95DayMs: measurement.p95DayMs,
        totalRunMs: measurement.totalRunMs,
        cohortHighWaterMark: measurement.cohortHighWaterMark,
        lateAction: measurement.lateAction,
        violations: evaluation.violations,
      },
      null,
      2,
    )}\n`,
  );
  if (!evaluation.passed) {
    process.exitCode = 1;
  }
}

void main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.stack ?? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});

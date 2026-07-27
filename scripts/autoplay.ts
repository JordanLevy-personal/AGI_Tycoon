/**
 * Headless autoplay CLI — the balance instrument.
 *
 *   npm run autoplay -- --seeds 5 --policies all --days 1080
 *   npm run autoplay -- --seeds 1,7,13 --policies frontier,cheap --runstamp v2.7
 *   npm run autoplay -- --seeds 10 --events   # deal in the experimental deck
 *
 * Writes telemetry/autoplay/<runstamp>/<policy>-seed<seed>.json plus an
 * aggregate report.md designed to be diffed across engine versions.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import {
  AUTOPLAY_POLICY_IDS,
  DEFAULT_AUTOPLAY_DAYS,
  renderAutoplayReport,
  runAutoplay,
  type AutoplayRun,
} from '../src/harness/autoplay';

interface CliOptions {
  seeds: number[];
  policies: string[];
  days: number;
  eventsEnabled: boolean;
  runstamp: string;
  outDir: string;
  quiet: boolean;
}

function _parseArgs(argv: string[]): CliOptions {
  const flags = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg?.startsWith('--')) continue;
    const [name, inline] = arg.slice(2).split('=', 2);
    if (!name) continue;
    if (inline !== undefined) {
      flags.set(name, inline);
      continue;
    }
    const next = argv[index + 1];
    if (next === undefined || next.startsWith('--')) {
      flags.set(name, 'true');
      continue;
    }
    flags.set(name, next);
    index += 1;
  }

  const seedsFlag = flags.get('seeds') ?? '5';
  const seeds = seedsFlag.includes(',')
    ? seedsFlag.split(',').map((value) => Number(value.trim()))
    : Array.from({ length: Number(seedsFlag) }, (_, index) => index + 1);
  if (seeds.some((seed) => !Number.isFinite(seed))) {
    throw new Error(`--seeds must be a count or a comma list, got "${seedsFlag}"`);
  }

  const policiesFlag = flags.get('policies') ?? 'all';
  const policies =
    policiesFlag === 'all'
      ? [...AUTOPLAY_POLICY_IDS]
      : policiesFlag.split(',').map((value) => value.trim());

  const days = Number(flags.get('days') ?? DEFAULT_AUTOPLAY_DAYS);
  if (!Number.isInteger(days) || days < 1) {
    throw new Error(`--days must be a positive integer, got "${days}"`);
  }

  return {
    seeds,
    policies,
    days,
    // The event deck is the engine's only randomness; without it a seed sweep
    // replays one identical game N times.
    eventsEnabled: flags.get('events') === 'true',
    // Scripts may look at the clock; the engine may not.
    runstamp: flags.get('runstamp') ?? new Date().toISOString().slice(0, 19).replace(/[:]/g, ''),
    outDir: flags.get('out') ?? path.resolve(process.cwd(), 'telemetry/autoplay'),
    quiet: flags.get('quiet') === 'true',
  };
}

function _log(options: CliOptions, message: string): void {
  if (!options.quiet) console.log(message);
}

function main(): void {
  const options = _parseArgs(process.argv.slice(2));
  const dir = path.join(options.outDir, options.runstamp);
  mkdirSync(dir, { recursive: true });

  const runs: AutoplayRun[] = [];
  const started = Date.now();
  for (const policy of options.policies) {
    for (const seed of options.seeds) {
      const run = runAutoplay({
        seed,
        policyId: policy,
        days: options.days,
        eventsEnabled: options.eventsEnabled,
      });
      runs.push(run);
      writeFileSync(
        path.join(dir, `${policy}-seed${seed}.json`),
        `${JSON.stringify(run, null, 2)}\n`,
      );
      _log(
        options,
        `${policy.padEnd(16)} seed ${String(seed).padStart(3)}  ` +
          `${(run.ending?.primary ?? 'unfinished').padEnd(18)} day ${run.endingDay ?? options.days}`,
      );
    }
  }

  const report = renderAutoplayReport(runs, { runstamp: options.runstamp });
  writeFileSync(path.join(dir, 'report.md'), report);
  _log(
    options,
    `\n${runs.length} runs in ${((Date.now() - started) / 1000).toFixed(1)}s -> ${path.join(dir, 'report.md')}`,
  );
}

main();

import { DIFFICULTY_PRESETS, type DifficultyId } from '../engine/core/rules.js';
import { POLICY_IDS } from '../harness/policies.js';
import { V06_PERFORMANCE_BUDGETS } from './v06Performance.js';

export interface V06PerformanceCliOptions {
  readonly help: boolean;
  readonly seed: number;
  readonly policyId: string;
  readonly difficultyId: DifficultyId;
  readonly days: number;
  readonly outFile: string;
  readonly measuredAt: string;
}

export interface V06PerformanceCliEnvironment {
  readonly cwd?: string;
  readonly measuredAt?: string;
}

function flagsFrom(argv: readonly string[]): Map<string, string> {
  const flags = new Map<string, string>();
  const known = new Set(['help', 'seed', 'policy', 'difficulty', 'days', 'out']);
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg?.startsWith('--')) {
      throw new Error(`Unexpected positional argument: ${String(arg)}`);
    }
    const [name, inline] = arg.slice(2).split('=', 2);
    if (!name || !known.has(name)) {
      throw new Error(`Unknown performance option: --${String(name)}`);
    }
    if (flags.has(name)) {
      throw new Error(`Duplicate performance option: --${name}`);
    }
    if (inline !== undefined) {
      flags.set(name, inline);
      continue;
    }
    if (name === 'help') {
      flags.set(name, 'true');
      continue;
    }
    const next = argv[index + 1];
    if (next === undefined || next.startsWith('--')) {
      throw new Error(`--${name} requires a value`);
    }
    flags.set(name, next);
    index += 1;
  }
  return flags;
}

export function parseV06PerformanceCli(
  argv: readonly string[],
  environment: V06PerformanceCliEnvironment = {},
): V06PerformanceCliOptions {
  const flags = flagsFrom(argv);
  const measuredAt = environment.measuredAt ?? new Date().toISOString();
  const cwd = environment.cwd ?? '.';
  if (flags.has('help')) {
    return {
      help: true,
      seed: 60_602,
      policyId: 'consumer-flywheel',
      difficultyId: 'challenger',
      days: V06_PERFORMANCE_BUDGETS.days,
      outFile: '',
      measuredAt,
    };
  }

  const seed = Number(flags.get('seed') ?? 60_602);
  if (!Number.isSafeInteger(seed) || seed < 0) {
    throw new Error(`--seed must be a nonnegative safe integer, got "${String(seed)}"`);
  }
  const policyId = flags.get('policy') ?? 'consumer-flywheel';
  if (!POLICY_IDS.includes(policyId)) {
    throw new Error(`Unknown maintained policy: ${policyId}`);
  }
  const difficultyId = flags.get('difficulty') ?? 'challenger';
  if (!(difficultyId in DIFFICULTY_PRESETS)) {
    throw new Error(`Unknown difficulty: ${difficultyId}`);
  }
  const days = Number(flags.get('days') ?? V06_PERFORMANCE_BUDGETS.days);
  if (days !== V06_PERFORMANCE_BUDGETS.days) {
    throw new Error(`--days must be exactly ${V06_PERFORMANCE_BUDGETS.days}`);
  }
  const outFile =
    flags.get('out') ??
    `${cwd}/telemetry/performance/v0.6.0-alpha.1-${difficultyId}-${policyId}-seed${seed}.json`;

  return {
    help: false,
    seed,
    policyId,
    difficultyId: difficultyId as DifficultyId,
    days,
    outFile,
    measuredAt,
  };
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function renderV06PerformanceCommand(
  options: V06PerformanceCliOptions,
): string {
  return [
    'npm run performance:v06 --',
    `--seed ${options.seed}`,
    `--policy ${options.policyId}`,
    `--difficulty ${options.difficultyId}`,
    `--out ${shellQuote(options.outFile)}`,
  ].join(' ');
}

export const V06_PERFORMANCE_HELP = `Usage: npm run performance:v06 -- [options]

Runs one isolated ${V06_PERFORMANCE_BUDGETS.days}-day frozen-v0.6-ruleset measurement.

Options:
  --seed <number>              Deterministic seed (default: 60602)
  --policy <maintained-id>     Maintained policy (default: consumer-flywheel)
  --difficulty <id>            founder, challenger, frontier (default: challenger)
  --days ${V06_PERFORMANCE_BUDGETS.days}              Fixed certification horizon
  --out <file>                 Ignored raw JSON output path
  --help                       Show this text without running a simulation
`;

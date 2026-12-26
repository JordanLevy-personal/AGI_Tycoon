import {
  AUTOPLAY_POLICY_IDS,
  DEFAULT_AUTOPLAY_DAYS,
} from './autoplay.js';
import {
  CURRENT_RULESET_ID,
  DEFAULT_DIFFICULTY_ID,
  DIFFICULTY_PRESETS,
  LEGACY_V06_RULESET_ID,
  resolveRuleset,
  type DifficultyId,
  type RulesetId,
} from '../engine/core/rules.js';

export interface AutoplayCliOptions {
  help: boolean;
  seeds: number[];
  policies: string[];
  difficulties: DifficultyId[];
  rulesetId: RulesetId;
  days: number;
  eventsEnabled: boolean;
  runstamp: string;
  outDir: string;
  quiet: boolean;
  reuse: boolean;
}

export interface AutoplayCliEnvironment {
  cwd?: string;
  nowIso?: string;
}

const DIFFICULTY_IDS = Object.keys(
  DIFFICULTY_PRESETS,
) as DifficultyId[];

function flagsFrom(argv: string[]): Map<string, string> {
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
  return flags;
}

function parseSeeds(value: string): number[] {
  const seeds = value.includes(',')
    ? value.split(',').map((item) => Number(item.trim()))
    : Array.from({ length: Number(value) }, (_, index) => index + 1);
  if (
    seeds.length === 0 ||
    seeds.some((seed) => !Number.isSafeInteger(seed) || seed < 0)
  ) {
    throw new Error(`--seeds must be a positive count or a nonnegative comma list, got "${value}"`);
  }
  return seeds;
}

function parsePolicies(value: string): string[] {
  const policies =
    value === 'all'
      ? [...AUTOPLAY_POLICY_IDS]
      : value.split(',').map((item) => item.trim()).filter(Boolean);
  for (const policy of policies) {
    if (!AUTOPLAY_POLICY_IDS.includes(policy)) {
      throw new Error(`Unknown autoplay policy: ${policy}.`);
    }
  }
  return policies;
}

function parseDifficulties(value: string): DifficultyId[] {
  const difficulties =
    value === 'all'
      ? [...DIFFICULTY_IDS]
      : value.split(',').map((item) => item.trim()).filter(Boolean);
  for (const difficulty of difficulties) {
    if (!DIFFICULTY_IDS.includes(difficulty as DifficultyId)) {
      throw new Error(`Unknown difficulty: ${difficulty}.`);
    }
  }
  return difficulties as DifficultyId[];
}

function parseRuleset(value: string): RulesetId {
  return resolveRuleset(value as RulesetId).id;
}

export function parseAutoplayCli(
  argv: string[],
  environment: AutoplayCliEnvironment = {},
): AutoplayCliOptions {
  const flags = flagsFrom(argv);
  if (flags.has('help')) {
    return {
      help: true,
      seeds: [],
      policies: [],
      difficulties: [],
      rulesetId: CURRENT_RULESET_ID,
      days: DEFAULT_AUTOPLAY_DAYS,
      eventsEnabled: false,
      runstamp: '',
      outDir: '',
      quiet: false,
      reuse: false,
    };
  }

  const days = Number(flags.get('days') ?? DEFAULT_AUTOPLAY_DAYS);
  if (!Number.isInteger(days) || days < 1) {
    throw new Error(`--days must be a positive integer, got "${String(days)}"`);
  }

  return {
    help: false,
    seeds: parseSeeds(flags.get('seeds') ?? '5'),
    policies: parsePolicies(flags.get('policies') ?? 'all'),
    difficulties: parseDifficulties(
      flags.get('difficulties') ?? DEFAULT_DIFFICULTY_ID,
    ),
    rulesetId: parseRuleset(flags.get('ruleset') ?? CURRENT_RULESET_ID),
    days,
    eventsEnabled: flags.get('events') === 'true',
    runstamp:
      flags.get('runstamp') ??
      (environment.nowIso ?? new Date().toISOString())
        .slice(0, 19)
        .replace(/[:]/g, ''),
    outDir:
      flags.get('out') ??
      (environment.cwd
        ? `${environment.cwd}/telemetry/autoplay`
        : 'telemetry/autoplay'),
    quiet: flags.get('quiet') === 'true',
    reuse: flags.get('reuse') === 'true',
  };
}

export function autoplayArtifactName(
  difficultyId: DifficultyId,
  policyId: string,
  seed: number,
): string {
  return `${difficultyId}-${policyId}-seed${seed}.json`;
}

export function autoplayArtifactDirectory(
  outDir: string,
  runstamp: string,
  rulesetId: RulesetId,
): string {
  const runDirectory = `${outDir}/${runstamp}`;
  return rulesetId === LEGACY_V06_RULESET_ID
    ? runDirectory
    : `${runDirectory}/ruleset-${rulesetId}`;
}

export const AUTOPLAY_HELP = `Usage: npm run autoplay -- [options]

Options:
  --seeds <count|list>       Number of seeds or comma-separated seed values (default: 5)
  --policies <all|list>      Maintained policies to run (default: all)
  --difficulties <all|list>  founder, challenger, frontier (default: challenger)
  --ruleset <id>             v0.3.1, v0.4.0, v0.5.0, v0.6.0, v0.7.0 (default: ${CURRENT_RULESET_ID})
  --days <count>             Maximum simulated days (default: ${DEFAULT_AUTOPLAY_DAYS})
  --events                   Enable the experimental event deck
  --runstamp <name>          Output directory name
  --out <directory>          Artifact root (default: telemetry/autoplay)
  --reuse                    Cache and reuse matching local cells for probes. Omit for fresh release evidence.
  --quiet                    Suppress per-run progress
  --help                     Show this text without running a simulation
`;

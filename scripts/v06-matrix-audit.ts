/**
 * Validate and consolidate selected v0.6 autoplay shards.
 *
 * This command never runs the simulator. It reads immutable JSON artifacts,
 * validates the exact release matrix, and publishes two canonical reports.
 */
import process from 'node:process';
import { consolidateV06Matrix } from './v06-matrix-audit-core';

interface V06MatrixAuditCliOptions {
  readonly help: boolean;
  readonly dryRun: boolean;
  readonly shardRoots: string[];
  readonly outputRoot: string;
}

export const V06_MATRIX_AUDIT_HELP = `Usage: npx tsx scripts/v06-matrix-audit.ts [options]

Options:
  --shard <directory>  Selected shard output directory; repeat for each shard
  --out <directory>    Final artifact root (default: telemetry/autoplay)
  --dry-run            Validate, render, and hash without writing output
  --help               Show this text without reading artifacts
`;

export function parseV06MatrixAuditCli(argv: readonly string[]): V06MatrixAuditCliOptions {
  const shardRoots: string[] = [];
  let outputRoot = 'telemetry/autoplay';
  let dryRun = false;
  let help = false;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]!;
    if (argument === '--help') {
      help = true;
      continue;
    }
    if (argument === '--dry-run') {
      dryRun = true;
      continue;
    }
    const [name, inlineValue] = argument.split('=', 2);
    if (name !== '--shard' && name !== '--out') {
      throw new Error(`unknown option: ${argument}`);
    }
    const value = inlineValue ?? argv[index + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`${name} requires a value`);
    }
    if (inlineValue === undefined) index += 1;
    if (name === '--shard') shardRoots.push(value);
    else outputRoot = value;
  }
  if (!help && shardRoots.length === 0) {
    throw new Error('at least one --shard directory is required');
  }
  return { help, dryRun, shardRoots, outputRoot };
}

function main(): void {
  const options = parseV06MatrixAuditCli(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(V06_MATRIX_AUDIT_HELP);
    return;
  }
  const result = consolidateV06Matrix({
    shardRoots: options.shardRoots,
    outputRoot: options.outputRoot,
    dryRun: options.dryRun,
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}

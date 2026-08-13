/**
 * Read and validate immutable v0.7 autoplay shards.
 *
 * This command does not run the simulator, mutate source artifacts, publish
 * directories, or write an audit file. It prints one stable JSON document.
 */
import { createHash } from 'node:crypto';
import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  renderAutoplayReport,
  type AutoplayRun,
} from '../src/harness/autoplay.js';
import {
  type LoadedV07MatrixArtifact,
  V07_CONTROL_POLICIES,
  V07_DIFFICULTIES,
  V07_MAINTAINED_POLICIES,
  type V07MatrixAudit,
  validateV07MatrixArtifacts,
} from './v07-matrix-audit-core.js';

export interface V07MatrixAuditCliOptions {
  readonly help: boolean;
  readonly shardRoots: readonly string[];
}

export interface V07MatrixShardInputIdentity {
  readonly resolvedPath: string;
  readonly runstamp: string;
  readonly seeds: readonly number[];
  readonly reportSha256: string;
  readonly artifactManifestSha256: string;
}

export interface V07MatrixInputIdentity {
  readonly schemaVersion: 1;
  readonly shards: readonly V07MatrixShardInputIdentity[];
  readonly combinedManifestSha256: string;
}

export type ProvenancedV07MatrixAudit = V07MatrixAudit & {
  readonly inputIdentity: V07MatrixInputIdentity;
};

const V07_ALL_POLICIES = [
  ...V07_MAINTAINED_POLICIES,
  ...V07_CONTROL_POLICIES,
] as const;
const V07_SHARD_SEED_RANGES = [
  [1, 2, 3, 4, 5],
  [6, 7, 8, 9, 10],
  [11, 12, 13, 14, 15],
  [16, 17, 18, 19, 20],
] as const;

type V07MatrixPolicy = (typeof V07_ALL_POLICIES)[number];
type V07MatrixDifficulty = (typeof V07_DIFFICULTIES)[number];

interface ArtifactCoordinates {
  readonly seed: number;
  readonly difficultyId: V07MatrixDifficulty;
  readonly policy: V07MatrixPolicy;
}

interface LoadedShardArtifact extends LoadedV07MatrixArtifact {
  readonly sourceBytes: Buffer;
  readonly coordinates: ArtifactCoordinates;
}

interface LoadedShard {
  readonly resolvedPath: string;
  readonly runstamp: string;
  readonly reportBytes: Buffer;
  readonly seeds: readonly number[];
  readonly artifacts: readonly LoadedShardArtifact[];
}

export const V07_MATRIX_AUDIT_HELP = `Usage: npx tsx scripts/v07-matrix-audit.ts [options]

Options:
  --shard <directory>  Canonical ruleset-v0.7.0 leaf; repeat exactly four times
  --help               Show this text without reading artifacts
`;

export function parseV07MatrixAuditCli(
  argv: readonly string[],
): V07MatrixAuditCliOptions {
  const shardRoots: string[] = [];
  let help = false;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]!;
    if (argument === '--help') {
      help = true;
      continue;
    }
    const [name, inlineValue] = argument.split('=', 2);
    if (name !== '--shard') {
      throw new Error(`unknown option: ${argument}`);
    }
    const value = inlineValue ?? argv[index + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Error('--shard requires a value');
    }
    if (inlineValue === undefined) index += 1;
    shardRoots.push(value);
  }
  if (!help && shardRoots.length !== 4) {
    throw new Error(
      `the v0.7 matrix audit requires exactly four shard roots, got ${shardRoots.length}`,
    );
  }
  return { help, shardRoots };
}

function sha256(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

function artifactCoordinates(
  value: unknown,
  sourcePath: string,
): ArtifactCoordinates {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${sourcePath}: artifact must be an object`);
  }
  const run = value as Record<string, unknown>;
  if (!Number.isSafeInteger(run.seed)) {
    throw new Error(`${sourcePath}: seed must be a safe integer`);
  }
  if (
    typeof run.policy !== 'string' ||
    !V07_ALL_POLICIES.includes(run.policy as V07MatrixPolicy)
  ) {
    throw new Error(`${sourcePath}: policy must be a v0.7 matrix policy`);
  }
  if (
    run.config === null ||
    typeof run.config !== 'object' ||
    Array.isArray(run.config)
  ) {
    throw new Error(`${sourcePath}: config must be an object`);
  }
  const difficultyId = (run.config as Record<string, unknown>).difficultyId;
  if (
    typeof difficultyId !== 'string' ||
    !V07_DIFFICULTIES.includes(difficultyId as V07MatrixDifficulty)
  ) {
    throw new Error(`${sourcePath}: config.difficultyId must be a matrix difficulty`);
  }
  return {
    seed: run.seed as number,
    difficultyId: difficultyId as V07MatrixDifficulty,
    policy: run.policy as V07MatrixPolicy,
  };
}

function cellKey(coordinates: ArtifactCoordinates): string {
  return `${coordinates.seed}/${coordinates.difficultyId}/${coordinates.policy}`;
}

function validateShardCartesian(
  shardRoot: string,
  artifacts: readonly LoadedShardArtifact[],
): readonly number[] {
  const seeds = [
    ...new Set(artifacts.map((artifact) => artifact.coordinates.seed)),
  ].sort((left, right) => left - right);
  const cells = new Set<string>();
  for (const artifact of artifacts) {
    const key = cellKey(artifact.coordinates);
    if (cells.has(key)) {
      throw new Error(
        `${shardRoot}: each leaf must be an exact five-seed x 3-difficulty x 9-policy Cartesian shard; duplicate ${key}`,
      );
    }
    cells.add(key);
  }
  if (seeds.length !== 5) {
    throw new Error(
      `${shardRoot}: each leaf must be an exact five-seed x 3-difficulty x 9-policy Cartesian shard`,
    );
  }
  for (const seed of seeds) {
    for (const difficultyId of V07_DIFFICULTIES) {
      for (const policy of V07_ALL_POLICIES) {
        const key = cellKey({ seed, difficultyId, policy });
        if (!cells.has(key)) {
          throw new Error(
            `${shardRoot}: each leaf must be an exact five-seed x 3-difficulty x 9-policy Cartesian shard; missing ${key}`,
          );
        }
      }
    }
  }
  return seeds;
}

function loadV07MatrixShardRoots(
  shardRoots: readonly string[],
): LoadedShard[] {
  if (shardRoots.length !== 4) {
    throw new Error(
      `the v0.7 matrix audit requires exactly four shard roots, got ${shardRoots.length}`,
    );
  }
  const resolvedRoots = shardRoots.map((root) => resolve(root));
  if (new Set(resolvedRoots).size !== resolvedRoots.length) {
    throw new Error('selected shard roots must be unique');
  }

  const shards: LoadedShard[] = [];
  for (const shardRoot of resolvedRoots) {
    if (basename(shardRoot) !== 'ruleset-v0.7.0') {
      throw new Error(
        `selected shard root must be a ruleset-v0.7.0 leaf: ${shardRoot}`,
      );
    }
    if (!existsSync(shardRoot) || !statSync(shardRoot).isDirectory()) {
      throw new Error(`selected shard root is not a directory: ${shardRoot}`);
    }
    const entries = readdirSync(shardRoot, { withFileTypes: true }).sort(
      (left, right) => left.name.localeCompare(right.name),
    );
    for (const entry of entries) {
      if (!entry.isFile()) {
        throw new Error(
          `selected shard root contains a non-file entry: ${join(shardRoot, entry.name)}`,
        );
      }
      if (entry.name !== 'report.md' && !entry.name.endsWith('.json')) {
        throw new Error(
          `selected shard root contains an unexpected file: ${join(shardRoot, entry.name)}`,
        );
      }
    }
    const reports = entries.filter((entry) => entry.name === 'report.md');
    const jsonEntries = entries.filter((entry) => entry.name.endsWith('.json'));
    if (reports.length !== 1 || jsonEntries.length !== 135 || entries.length !== 136) {
      throw new Error(
        `${shardRoot}: each shard must contain exactly 135 JSON artifacts and one report.md`,
      );
    }
    const artifacts: LoadedShardArtifact[] = [];
    for (const entry of jsonEntries) {
      const sourcePath = join(shardRoot, entry.name);
      const sourceBytes = readFileSync(sourcePath);
      let value: unknown;
      try {
        value = JSON.parse(sourceBytes.toString('utf8')) as unknown;
      } catch (error) {
        throw new Error(
          `${sourcePath}: invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      artifacts.push({
        sourcePath,
        fileName: entry.name,
        value,
        sourceBytes,
        coordinates: artifactCoordinates(value, sourcePath),
      });
    }
    shards.push({
      resolvedPath: shardRoot,
      runstamp: basename(dirname(shardRoot)),
      reportBytes: readFileSync(join(shardRoot, 'report.md')),
      seeds: validateShardCartesian(shardRoot, artifacts),
      artifacts,
    });
  }
  const ordered = shards.sort(
    (left, right) => left.seeds[0]! - right.seeds[0]!,
  );
  for (const [index, shard] of ordered.entries()) {
    const expected = V07_SHARD_SEED_RANGES[index]!;
    if (
      shard.seeds.length !== expected.length ||
      shard.seeds.some((seed, seedIndex) => seed !== expected[seedIndex])
    ) {
      throw new Error(
        `selected shard seed ranges must cover exactly 1-5, 6-10, 11-15, and 16-20; got ${ordered.map((candidate) => candidate.seeds.join('-')).join(', ')}`,
      );
    }
  }
  return ordered;
}

function compareForAutoplayReport(
  left: LoadedShardArtifact,
  right: LoadedShardArtifact,
): number {
  const difficulty =
    V07_DIFFICULTIES.indexOf(left.coordinates.difficultyId) -
    V07_DIFFICULTIES.indexOf(right.coordinates.difficultyId);
  if (difficulty !== 0) return difficulty;
  const policy =
    V07_ALL_POLICIES.indexOf(left.coordinates.policy) -
    V07_ALL_POLICIES.indexOf(right.coordinates.policy);
  if (policy !== 0) return policy;
  return left.coordinates.seed - right.coordinates.seed;
}

function compareForManifest(
  left: LoadedShardArtifact,
  right: LoadedShardArtifact,
): number {
  const seed = left.coordinates.seed - right.coordinates.seed;
  if (seed !== 0) return seed;
  const difficulty =
    V07_DIFFICULTIES.indexOf(left.coordinates.difficultyId) -
    V07_DIFFICULTIES.indexOf(right.coordinates.difficultyId);
  if (difficulty !== 0) return difficulty;
  const policy =
    V07_ALL_POLICIES.indexOf(left.coordinates.policy) -
    V07_ALL_POLICIES.indexOf(right.coordinates.policy);
  if (policy !== 0) return policy;
  return left.fileName.localeCompare(right.fileName);
}

function canonicalArtifactManifest(shard: LoadedShard): string {
  return [...shard.artifacts]
    .sort(compareForManifest)
    .map((artifact) =>
      JSON.stringify({
        seed: artifact.coordinates.seed,
        difficultyId: artifact.coordinates.difficultyId,
        policy: artifact.coordinates.policy,
        relativePath: artifact.fileName,
        sha256: sha256(artifact.sourceBytes),
      }),
    )
    .join('\n') + '\n';
}

function inputIdentity(shards: readonly LoadedShard[]): V07MatrixInputIdentity {
  const manifests = shards.map(canonicalArtifactManifest);
  return {
    schemaVersion: 1,
    shards: shards.map((shard, index) => ({
      resolvedPath: shard.resolvedPath,
      runstamp: shard.runstamp,
      seeds: shard.seeds,
      reportSha256: sha256(shard.reportBytes),
      artifactManifestSha256: sha256(manifests[index]!),
    })),
    combinedManifestSha256: sha256(manifests.join('')),
  };
}

function validateCanonicalShardReports(shards: readonly LoadedShard[]): void {
  for (const shard of shards) {
    const runs = [...shard.artifacts]
      .sort(compareForAutoplayReport)
      .map((artifact) => artifact.value as AutoplayRun);
    const expected = Buffer.from(
      renderAutoplayReport(runs, { runstamp: shard.runstamp }),
    );
    if (!shard.reportBytes.equals(expected)) {
      throw new Error(
        `${join(shard.resolvedPath, 'report.md')}: report.md does not byte-equal the canonical report for parent runstamp "${shard.runstamp}"`,
      );
    }
  }
}

export function auditV07MatrixShardRoots(
  shardRoots: readonly string[],
): ProvenancedV07MatrixAudit {
  const shards = loadV07MatrixShardRoots(shardRoots);
  const validated = validateV07MatrixArtifacts(
    shards.flatMap((shard) => shard.artifacts),
  );
  validateCanonicalShardReports(shards);
  return {
    ...validated.audit,
    inputIdentity: inputIdentity(shards),
  };
}

export function renderV07MatrixAudit(audit: V07MatrixAudit): string {
  return `${JSON.stringify(audit, null, 2)}\n`;
}

export function runV07MatrixAuditCli(
  argv: readonly string[],
  writeOutput: (text: string) => void = (text) => process.stdout.write(text),
): void {
  const options = parseV07MatrixAuditCli(argv);
  if (options.help) {
    writeOutput(V07_MATRIX_AUDIT_HELP);
    return;
  }
  writeOutput(renderV07MatrixAudit(auditV07MatrixShardRoots(options.shardRoots)));
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : undefined;
if (invokedPath === resolve(fileURLToPath(import.meta.url))) {
  try {
    runV07MatrixAuditCli(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  }
}

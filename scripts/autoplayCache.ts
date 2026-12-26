import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { AutoplayOptions, AutoplayRun } from '../src/harness/autoplay';

// Hash the actual checkout, including uncommitted changes. The simulation
// and policy modules use only local imports. Keep the cache outside audited
// shard directories, which must contain only artifacts and report.md.
function sourceIdentity(root: string): string {
  const hash = createHash('sha256');
  hash.update(JSON.stringify([
    process.version, process.platform, process.arch, process.versions.icu,
    Intl.Collator().resolvedOptions().locale,
  ]));
  const files = readdirSync(root).filter(name =>
    /^(package(-lock)?|tsconfig(\..+)?)\.json$/.test(name),
  );
  for (const dir of ['src', 'scripts']) {
    const entries = readdirSync(join(root, dir), { recursive: true, withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) files.push(join(entry.parentPath, entry.name));
    }
  }
  for (const file of files.sort()) {
    const bytes = readFileSync(resolve(root, file));
    hash.update(JSON.stringify([file, bytes.length])).update(bytes);
  }
  return hash.digest('hex');
}

export function createAutoplayCache(root = resolve(import.meta.dirname, '..')) {
  const dir = join(root, 'node_modules/.cache/agi-autoplay');
  mkdirSync(dir, { recursive: true });
  const source = sourceIdentity(root);
  return (options: AutoplayOptions) => {
    // One slot per input, replaced across edits instead of retaining every version.
    const key = createHash('sha256').update(JSON.stringify(options)).digest('hex');
    const path = join(dir, key);
    const checksum = (json: string) =>
      createHash('sha256').update(source).update(key).update(json).digest('hex');
    return {
      read(): AutoplayRun | undefined {
        let data: string;
        try {
          data = readFileSync(path, 'utf8');
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
          throw error;
        }
        const split = data.indexOf('\n');
        const json = data.slice(split + 1);
        // An interrupted write or a copy from a different slot is a miss.
        if (split < 0 || data.slice(0, split) !== checksum(json)) return;
        return JSON.parse(json) as AutoplayRun;
      },
      write(json: string) {
        writeFileSync(path, checksum(json) + '\n' + json);
      },
    };
  };
}

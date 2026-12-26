import { execFileSync } from 'node:child_process';
import {
  appendFileSync, cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createAutoplayCache } from '../../scripts/autoplayCache';
import { CURRENT_RULESET_ID } from '../../src/engine/core/rules';
import { runAutoplay } from '../../src/harness/autoplay';

let cwd: string;
beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), 'agi-autoplay-reuse-'));
  for (const entry of ['src', 'scripts', 'package.json', 'package-lock.json', 'tsconfig.json']) {
    cpSync(entry, join(cwd, entry), { recursive: true });
  }
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

it('rebuilds the same CLI artifacts on a cache hit and bypasses reuse by default', () => {
  const run = (...options: string[]) => execFileSync(
    resolve('node_modules/.bin/tsx'),
    [
      'scripts/autoplay.ts', '--seeds', '2', '--policies', 'frontier',
      '--days', '2', '--runstamp', 'probe', ...options,
    ],
    { cwd, encoding: 'utf8' },
  );
  const dir = join(cwd, 'telemetry/autoplay/probe', 'ruleset-' + CURRENT_RULESET_ID);
  const artifacts = () => readdirSync(dir).sort().map(name => [
    name,
    readFileSync(join(dir, name), 'utf8'),
  ]);

  expect(run()).not.toContain('reused');
  const expected = artifacts();
  expect(run('--reuse')).toContain('0 reused');
  expect(artifacts()).toEqual(expected);
  rmSync(dir, { recursive: true });
  expect(run('--reuse')).toContain('2 reused');
  expect(artifacts()).toEqual(expected);
});

it('rejects changed inputs, sources, swapped entries and interrupted writes', () => {
  const cache = createAutoplayCache(cwd);
  const cell = { seed: 1, policyId: 'frontier', days: 2, eventsEnabled: false };
  const other = { ...cell, seed: 2 };
  const json = JSON.stringify(runAutoplay(cell));
  cache(cell).write(json);
  expect(cache(cell).read()).toEqual(JSON.parse(json));
  expect(cache(other).read()).toBeUndefined();
  expect(cache({ ...cell, days: 1 }).read()).toBeUndefined();
  expect(cache({ ...cell, eventsEnabled: true }).read()).toBeUndefined();

  cache(other).write(JSON.stringify(runAutoplay(other)));
  const dir = join(cwd, 'node_modules/.cache/agi-autoplay');
  const [first, second] = readdirSync(dir);
  cpSync(join(dir, second), join(dir, first));
  expect([cache(cell).read(), cache(other).read()].filter(Boolean)).toHaveLength(1);
  writeFileSync(join(dir, second), '{}');
  expect(cache(cell).read()).toBeUndefined();
  expect(cache(other).read()).toBeUndefined();

  cache(cell).write(json);
  appendFileSync(join(cwd, 'src/engine/simulation.ts'), '\n// changed\n');
  expect(createAutoplayCache(cwd)(cell).read()).toBeUndefined();
});

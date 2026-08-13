import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CURRENT_RULESET_ID,
  resolveRuleset,
  V07_RULESET_ID,
} from '../../src/engine/core/rules';
import {
  AUTOPLAY_HELP,
  autoplayArtifactName,
  parseAutoplayCli,
} from '../../src/harness/autoplayCli';

describe('autoplay CLI matrix contract', () => {
  it('expands all three difficulties as an explicit matrix axis', () => {
    const parsed = parseAutoplayCli([
      '--seeds',
      '2',
      '--policies',
      'frontier,cheap',
      '--difficulties',
      'all',
      '--days',
      '90',
      '--runstamp',
      'v0.4-probe',
    ]);

    expect(parsed).toMatchObject({
      help: false,
      seeds: [1, 2],
      policies: ['frontier', 'cheap'],
      difficulties: ['founder', 'challenger', 'frontier'],
      days: 90,
      runstamp: 'v0.4-probe',
    });
    expect(parsed.seeds.length * parsed.policies.length * parsed.difficulties.length).toBe(12);
  });

  it('makes help a zero-run control path', () => {
    expect(parseAutoplayCli(['--help'])).toMatchObject({
      help: true,
      seeds: [],
      policies: [],
      difficulties: [],
    });
  });

  it('refuses unknown difficulties instead of silently using Challenger', () => {
    expect(() =>
      parseAutoplayCli(['--difficulties', 'challenger,impossible']),
    ).toThrow(/unknown difficulty.*impossible/i);
  });

  it('selects a registered v0.7 ruleset explicitly', () => {
    const parsed = parseAutoplayCli(['--ruleset', V07_RULESET_ID]);

    expect(parsed.rulesetId).toBe(V07_RULESET_ID);
    expect(resolveRuleset(parsed.rulesetId).id).toBe(V07_RULESET_ID);
  });

  it('keeps the current v0.6 ruleset when the option is omitted', () => {
    expect(parseAutoplayCli([]).rulesetId).toBe(CURRENT_RULESET_ID);
  });

  it('documents the explicit ruleset option in help', () => {
    expect(AUTOPLAY_HELP).toMatch(/--ruleset <id>.*v0\.7\.0/);
  });

  it('refuses an unregistered ruleset instead of silently using v0.6', () => {
    expect(() => parseAutoplayCli(['--ruleset', 'v9.9.9'])).toThrow(
      /unknown ruleset.*v9\.9\.9/i,
    );
  });

  it('writes the selected ruleset into standard autoplay artifacts', () => {
    const outDir = mkdtempSync(join(tmpdir(), 'agi-tycoon-autoplay-cli-'));
    const runstamp = 'v07-cli-contract';

    try {
      execFileSync(
        'node_modules/.bin/tsx',
        [
          'scripts/autoplay.ts',
          '--seeds',
          '1',
          '--policies',
          'do-nothing',
          '--days',
          '1',
          '--ruleset',
          V07_RULESET_ID,
          '--runstamp',
          runstamp,
          '--out',
          outDir,
          '--quiet',
        ],
        { cwd: process.cwd(), stdio: 'pipe' },
      );
      const artifact = JSON.parse(
        readFileSync(
          join(
            outDir,
            runstamp,
            autoplayArtifactName('challenger', 'do-nothing', 1),
          ),
          'utf8',
        ),
      ) as { config?: { rulesetId?: string } };

      expect(artifact.config?.rulesetId).toBe(V07_RULESET_ID);
    } finally {
      rmSync(outDir, { force: true, recursive: true });
    }
  });

  it('gives every matrix cell a collision-free stable artifact name', () => {
    expect(autoplayArtifactName('founder', 'frontier', 7)).toBe(
      'founder-frontier-seed7.json',
    );
    expect(autoplayArtifactName('frontier', 'frontier', 7)).not.toBe(
      autoplayArtifactName('founder', 'frontier', 7),
    );
  });
});

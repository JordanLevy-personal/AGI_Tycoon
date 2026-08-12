import { describe, expect, it } from 'vitest';
import {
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

  it('gives every matrix cell a collision-free stable artifact name', () => {
    expect(autoplayArtifactName('founder', 'frontier', 7)).toBe(
      'founder-frontier-seed7.json',
    );
    expect(autoplayArtifactName('frontier', 'frontier', 7)).not.toBe(
      autoplayArtifactName('founder', 'frontier', 7),
    );
  });
});

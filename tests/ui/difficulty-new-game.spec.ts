import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const appSource = readFileSync('src/App.tsx', 'utf8');
const cssSource = readFileSync('src/index.css', 'utf8');

describe('new-game difficulty contract', () => {
  it('offers every registered difficulty as one accessible radio choice', () => {
    expect(appSource).toContain('DIFFICULTY_PRESETS');
    expect(appSource).toMatch(
      /useState<DifficultyId>\(['"]challenger['"]\)/,
    );
    expect(appSource).toMatch(
      /<fieldset[^>]*className=["']new-game-difficulty-options["'][^>]*>/,
    );
    expect(appSource).toMatch(/Object\.values\(DIFFICULTY_PRESETS\)\.map/);
    expect(appSource).toMatch(/type=["']radio["']/);
    expect(appSource).toMatch(/name=["']difficulty["']/);
    expect(appSource).toContain('value={preset.id}');
    expect(appSource).toContain('checked={difficultyId === preset.id}');
  });

  it('starts the run with the selected identity and keeps it visible', () => {
    expect(appSource).toMatch(
      /newGame\(\{\s*experimentalEvents,\s*labName,\s*difficultyId,?\s*\}\)/,
    );
    expect(appSource).toContain('DIFFICULTY_PRESETS[state.difficultyId]');
    expect(appSource).toMatch(/className=["'][^"']*difficulty-chip[^"']*["']/);
  });

  it('lays out the choices without forcing the dialog wider than the viewport', () => {
    expect(cssSource).toMatch(
      /\.new-game-difficulty-options\s*\{[^}]*display\s*:\s*grid[^}]*min-width\s*:\s*0[^}]*\}/s,
    );
    expect(cssSource).toMatch(
      /\.new-game-difficulty-option\s*\{[^}]*min-width\s*:\s*0[^}]*\}/s,
    );
  });
});

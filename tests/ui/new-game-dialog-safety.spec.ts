import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const appSource = readFileSync('src/App.tsx', 'utf8');
const cssSource = readFileSync('src/index.css', 'utf8');

describe('new-game dialog safety contract', () => {
  it('pauses before opening and blocks the global play shortcut behind the dialog', () => {
    expect(appSource).toMatch(
      /const onOpenNewGame = \(\) => \{\s*pause\(\);\s*onRequestNewGame\(\);\s*\}/,
    );
    expect(appSource).toContain('onClick={onOpenNewGame}');
    expect(appSource).toMatch(
      /const onKeyDown = \(event: KeyboardEvent\) => \{\s*if \(document\.querySelector\(['"]\[aria-modal="true"\]['"]\)\) return;/,
    );
  });

  it('owns focus, Escape, and focus return while it is modal', () => {
    expect(appSource).toContain('ref={dialogRef}');
    expect(appSource).toContain('ref={labNameInputRef}');
    expect(appSource).toContain('labNameInputRef.current?.focus()');
    expect(appSource).toMatch(/event\.key === ['"]Escape['"]/);
    expect(appSource).toMatch(
      /querySelectorAll<HTMLElement>\(\s*['"]button:not\(\[disabled\]\), input:not\(\[disabled\]\)['"],?\s*\)/,
    );
    expect(appSource).toContain('previousFocusRef.current?.focus()');
  });

  it('returns a started run to the dashboard without changing tabs on cancel', () => {
    expect(appSource).toMatch(
      /const completeNewGame = \(\) => \{\s*setActiveTab\(['"]dashboard['"]\);\s*setNewGameOpen\(false\);\s*\}/,
    );
    expect(appSource).toContain('onStarted={completeNewGame}');
    expect(appSource).toMatch(
      /newGame\(\{ experimentalEvents, labName, difficultyId \}\);\s*onStarted\(\);/,
    );
  });

  it('contains the dialog within short and narrow viewports', () => {
    expect(cssSource).toMatch(
      /\.new-game-modal\s*\{[^}]*max-height\s*:\s*calc\(100dvh - 36px\)[^}]*overflow-y\s*:\s*auto[^}]*overscroll-behavior\s*:\s*contain[^}]*\}/s,
    );
    expect(cssSource).toMatch(
      /@media \(max-width: 520px\)[\s\S]*?\.new-game-difficulty-options\s*\{[^}]*grid-template-columns\s*:\s*1fr[^}]*\}/,
    );
  });
});

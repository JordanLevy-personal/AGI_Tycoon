import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const boardSource = readFileSync('src/ui/components/MarketBoard.tsx', 'utf8');
const operatingCardSource = readFileSync(
  'src/ui/components/operatingCard.ts',
  'utf8',
);
const css = readFileSync('src/index.css', 'utf8');

function declarations(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
  expect(match, `missing CSS rule for ${selector}`).toBeTruthy();
  return match![1]!;
}

describe('Market document overflow contract', () => {
  it('contains the wide comparison table in a named internal scroller', () => {
    expect(boardSource).toMatch(/className=["']market-board-scroll["']/);
    expect(boardSource).toMatch(
      /market-board-scroll[\s\S]*<table className=["']data-table market-board["']/,
    );

    const scroll = declarations('.market-board-scroll');
    expect(scroll).toMatch(/max-width\s*:\s*100%/);
    expect(scroll).toMatch(/min-width\s*:\s*0/);
    expect(scroll).toMatch(/overflow-x\s*:\s*auto/);
  });

  it('lets the outer panel and content column shrink to the viewport', () => {
    expect(declarations('.panel')).toMatch(/min-width\s*:\s*0/);
    expect(declarations('.content-area')).toMatch(/min-width\s*:\s*0/);
  });

  it('wraps operating-card headers before their strategy chips cross the viewport', () => {
    expect(operatingCardSource).toMatch(
      /CARD_HEADER_STYLE[\s\S]*?flexWrap:\s*'wrap'/,
    );
  });
});

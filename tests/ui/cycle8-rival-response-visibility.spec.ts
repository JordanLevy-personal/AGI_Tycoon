import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const marketTabSource = readFileSync(
  new URL('../../src/ui/tabs/MarketTab.tsx', import.meta.url),
  'utf8',
);

describe('Cycle 8 rival response visibility contracts', () => {
  it('separates immutable core identity from the currently active strategy program', () => {
    expect(marketTabSource).toMatch(/>\s*CORE\s*</);
    expect(marketTabSource).toMatch(/>\s*PROGRAM\s*</);
    expect(marketTabSource).toMatch(/rival\.strategy/);
    expect(marketTabSource).toMatch(/rival\.decision\.activeProgram/);
  });

  it('renders a market response only with its factual evidence and observation day', () => {
    expect(marketTabSource).toMatch(/MARKET RESPONSE/);
    expect(marketTabSource).toMatch(/marketResponse\.summary/);
    expect(marketTabSource).toMatch(/marketResponse\.evidence/);
    expect(marketTabSource).toMatch(/marketResponse\.evidenceDay/);
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const marketTabSource = readFileSync(
  new URL('../../src/ui/tabs/MarketTab.tsx', import.meta.url),
  'utf8',
);
const storeSource = readFileSync(
  new URL('../../src/ui/store.ts', import.meta.url),
  'utf8',
);

describe('Cycle 11 rival capital visibility contracts', () => {
  it('shows valuation, founder ownership, and settled runway as facts', () => {
    expect(marketTabSource).toMatch(/VALUE/);
    expect(marketTabSource).toMatch(/rival\.company\.valuation/);
    expect(marketTabSource).toMatch(/FOUNDER/);
    expect(marketTabSource).toMatch(
      /rival\.company\.ownershipFraction/,
    );
    expect(marketTabSource).toMatch(/RUNWAY/);
    expect(marketTabSource).toMatch(/finance\.runwayQuarters/);
    expect(marketTabSource).toMatch(/not burning/);
  });

  it('keeps offers and autonomous responses inline instead of opening an event', () => {
    expect(marketTabSource).toMatch(/CAPITAL/);
    expect(marketTabSource).toMatch(/Q\{finance\.quarter\} books/);
    expect(marketTabSource).toMatch(/rival\.pendingOffer/);
    expect(marketTabSource).toMatch(/CAPITAL RESPONSE/);
    expect(marketTabSource).toMatch(/capitalResponse\.summary/);
    expect(marketTabSource).not.toMatch(/offerReceived/);
  });

  it('does not present capital policy as a strategy score or success gate', () => {
    expect(marketTabSource).not.toMatch(/CAPITAL (?:SCORE|GRADE)/);
    expect(marketTabSource).not.toMatch(/REQUIRED FOR (?:SUCCESS|VICTORY)/);
  });

  it('normalizes old browser saves against their actual current quarter before rendering', () => {
    expect(storeSource).toMatch(
      /normalizeRival\([\s\S]*?state\.quarter,[\s\S]*?\)/,
    );
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const marketTabSource = readFileSync(
  new URL('../../src/ui/tabs/MarketTab.tsx', import.meta.url),
  'utf8',
);

describe('Cycle 10 rival operating-response visibility', () => {
  it('shows the latest effectful operating response beside its causal evidence day', () => {
    expect(marketTabSource).toMatch(
      /rival\.decision\.operatingResponse/,
    );
    expect(marketTabSource).toMatch(/OPERATING RESPONSE/);
    expect(marketTabSource).toMatch(/operatingResponse\.evidenceDay/);
    expect(marketTabSource).toMatch(/operatingResponse\.summary/);
    expect(marketTabSource).toMatch(/operatingResponse\.evidence/);
  });

  it('keeps the response factual rather than grading a strategy or run', () => {
    expect(marketTabSource).not.toMatch(/OPERATING (?:SCORE|GRADE)/);
    expect(marketTabSource).not.toMatch(/STRATEGY (?:SCORE|GRADE)/);
  });
});

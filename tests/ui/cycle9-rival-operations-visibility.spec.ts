import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const marketTabSource = readFileSync(
  new URL('../../src/ui/tabs/MarketTab.tsx', import.meta.url),
  'utf8',
);

describe('Cycle 9 rival operating visibility contracts', () => {
  it('joins each rival card to its realized actor-day row', () => {
    expect(marketTabSource).toMatch(
      /lastDay\?\.actorStats\?\.find\([\s\S]*?entry\.actorId === rival\.id/,
    );
    expect(marketTabSource).toMatch(/operations\?: ActorDayStats/);
  });

  it('shows service, compute, and realized daily economics without a strategy grade', () => {
    expect(marketTabSource).toMatch(/LIVE OPERATIONS/);
    expect(marketTabSource).toMatch(/SERVICE/);
    expect(marketTabSource).toMatch(/operations\.servedTokens/);
    expect(marketTabSource).toMatch(/operations\.demandTokens/);
    expect(marketTabSource).toMatch(/operations\.degradation/);
    expect(marketTabSource).toMatch(/COMPUTE/);
    expect(marketTabSource).toMatch(/operations\.gpusServing/);
    expect(marketTabSource).toMatch(/operations\.reservedGpus/);
    expect(marketTabSource).toMatch(/REVENUE/);
    expect(marketTabSource).toMatch(/operations\.revenueToday/);
    expect(marketTabSource).toMatch(/NET.*signedMoney\(operations\.netToday\)/s);
    expect(marketTabSource).not.toMatch(/STRATEGY (?:SCORE|GRADE)/);
  });

  it('labels factual trust movement compactly with the detailed cause on hover', () => {
    expect(marketTabSource).toMatch(/operations\.trustDelta/);
    expect(marketTabSource).toMatch(/outage pressure/);
    expect(marketTabSource).toMatch(/uptime \/ action gain/);
    expect(marketTabSource).toMatch(/non-service loss/);
    expect(marketTabSource).toMatch(/title=\{trustReason\}/);
    expect(marketTabSource).toMatch(/signed\(operations\.trustDelta\).*today/s);
  });
});

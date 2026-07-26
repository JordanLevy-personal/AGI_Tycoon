import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const marketTabSource = readFileSync(
  new URL('../../src/ui/tabs/MarketTab.tsx', import.meta.url),
  'utf8',
);
const shareChartSource = readFileSync(
  new URL('../../src/ui/components/MarketShareChart.tsx', import.meta.url),
  'utf8',
);

describe('Cycle 7 market visibility contracts', () => {
  it('sizes rank history for the player plus however many rivals are live', () => {
    expect(marketTabSource).not.toMatch(/domain=\{\[1,\s*4\]\}/);
    expect(marketTabSource).toMatch(/state\.rivals\.length\s*\+\s*1/);
  });

  it('derives market-share lines from DayStats instead of a fixed rival roster', () => {
    expect(shareChartSource).toMatch(/day\.shares\.map/);
    expect(shareChartSource).toMatch(/shareLabs\.map/);
    expect(shareChartSource).not.toMatch(
      /FrontierMax|CheapMind|OpenForge|EnterpriseAI/,
    );
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildShareSeries } from '../../src/ui/shareSeries';
import { makeDayStats, makeShare } from './fixtures';

const marketTabSource = readFileSync(
  new URL('../../src/ui/tabs/MarketTab.tsx', import.meta.url),
  'utf8',
);

describe('Cycle 7 market visibility contracts', () => {
  it('sizes rank history for the player plus however many rivals are live', () => {
    expect(marketTabSource).not.toMatch(/domain=\{\[1,\s*4\]\}/);
    expect(marketTabSource).toMatch(/state\.rivals\.length\s*\+\s*1/);
  });

  // Was a source-grep over MarketShareChart.tsx. The derivation moved into the
  // `shareSeries` view-model during the drill-down pass, so the same contract
  // is asserted here by running it instead of by reading the file.
  it('derives the market-share bands from DayStats, not a fixed rival roster', () => {
    const series = buildShareSeries([
      makeDayStats({
        day: 1,
        shares: [
          makeShare({ actorId: 'player', lab: 'You', share: 0.4 }),
          makeShare({
            actorId: 'newcomer',
            lab: 'A Lab Nobody Hard-Coded',
            share: 0.6,
            isPlayer: false,
          }),
        ],
      }),
    ]);

    expect(series.labs.map((lab) => lab.lab)).toEqual([
      'You',
      'A Lab Nobody Hard-Coded',
    ]);
    expect(series.points[0].newcomer).toBe(60);
  });
});

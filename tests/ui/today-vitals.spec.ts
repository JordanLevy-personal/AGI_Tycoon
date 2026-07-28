import { describe, expect, it } from 'vitest';
import { todayVitals } from '../../src/ui/todayVitals';
import {
  VITAL_FOR_FIGURE,
  VITAL_IDS,
  buildVitalDrilldown,
} from '../../src/ui/vitalsDrilldown';
import { makeState } from '../engine/fixtures';
import { makeDayStats } from './fixtures';

/**
 * The dashboard opens paused. Until the first unpause there is no settled day,
 * and the opening decision — the one the whole run branches from — used to be
 * made against a grid of `--`.
 */
describe('todayVitals', () => {
  it('has nothing to show when there is neither a day nor a projection', () => {
    expect(todayVitals()).toEqual({ day: undefined, projected: false });
  });

  it('shows the projection, marked as one, before the first tick', () => {
    const preview = makeDayStats({ day: 1, demandTokens: 420 });

    expect(todayVitals(undefined, preview)).toEqual({
      day: preview,
      projected: true,
    });
  });

  it('drops the projection the moment a real day exists', () => {
    const settled = makeDayStats({ day: 1, demandTokens: 400 });
    const preview = makeDayStats({ day: 1, demandTokens: 420 });

    expect(todayVitals(settled, preview)).toEqual({
      day: settled,
      projected: false,
    });
  });
});

describe('dashboard figures that are doors into a vital', () => {
  it('sends every one of them at a vital that actually exists', () => {
    for (const vital of Object.values(VITAL_FOR_FIGURE)) {
      expect(VITAL_IDS).toContain(vital);
    }
  });

  it('opens served figures on the breakdown that answers them', () => {
    expect(VITAL_FOR_FIGURE.served).toBe('demand');
    expect(VITAL_FOR_FIGURE.degradation).toBe('demand');

    // Wiring, not rebuilding: the demand drill-down already carries delivered
    // against asked for every model.
    const rows = buildVitalDrilldown(VITAL_FOR_FIGURE.served, {
      state: makeState(),
      lastDay: makeDayStats(),
    }).sections[0].rows;

    expect(rows[0].secondary).toContain('served');
  });
});

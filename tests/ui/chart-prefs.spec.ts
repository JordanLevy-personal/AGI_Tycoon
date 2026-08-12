import { describe, expect, it } from 'vitest';
import {
  getShareChartPrefs,
  rememberShareChartPrefs,
} from '../../src/ui/chartPrefs';

describe('share chart preferences survive unmount', () => {
  it('defaults to percent mode on the all view', () => {
    expect(getShareChartPrefs()).toEqual({ mode: 'percent', view: 'all' });
  });

  it('remembers a mode change', () => {
    rememberShareChartPrefs({ mode: 'tokens' });
    expect(getShareChartPrefs().mode).toBe('tokens');
    expect(getShareChartPrefs().view).toBe('all');
  });

  it('remembers a view change independently of mode', () => {
    rememberShareChartPrefs({ view: 'massMarket' });
    expect(getShareChartPrefs()).toEqual({ mode: 'tokens', view: 'massMarket' });
  });

  it('round-trips both at once', () => {
    rememberShareChartPrefs({ mode: 'percent', view: 'developers' });
    expect(getShareChartPrefs()).toEqual({ mode: 'percent', view: 'developers' });
  });
});

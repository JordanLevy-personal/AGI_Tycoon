import { describe, expect, it } from 'vitest';
import { DAYS_PER_QUARTER } from '../../src/engine/constants';
import { findDataSource } from '../../src/engine/data/dataSources';
import { applyActions, runDay } from '../../src/engine/simulation';
import { makeState } from './fixtures';

// Batch B slice: data sources. Buying data lifts dataQuality for future
// pretrains (captured at train time, like the existing multiplier), and
// licensed sources bill every quarter.

const CODE = findDataSource('codeArchive')!;

describe('acquireDataSource', () => {
  it('charges the acquisition cost and raises the data-quality multiplier', () => {
    const { state: next } = runDay(makeState(), [
      { type: 'acquireDataSource', sourceId: 'codeArchive' },
    ]);
    expect(next.dataSources).toContain('codeArchive');
    expect(next.research.multipliers.dataQuality).toBeCloseTo(CODE.dataQualityFactor, 6);
    const buy = next.accrual.contributions.cash?.find((c) => c.source === 'dataAcquisition');
    expect(buy?.amount).toBeCloseTo(-CODE.cost, 3);
  });

  it('rejects duplicates and unknown sources with warnings, without charging', () => {
    const owned = runDay(makeState(), [
      { type: 'acquireDataSource', sourceId: 'codeArchive' },
    ]).state;
    const { state: next } = runDay(owned, [
      { type: 'acquireDataSource', sourceId: 'codeArchive' },
      { type: 'acquireDataSource', sourceId: 'nonsense' },
    ]);
    expect(next.dataSources).toEqual(['codeArchive']);
    expect(next.research.multipliers.dataQuality).toBeCloseTo(CODE.dataQualityFactor, 6);
    expect(next.accrual.warnings.some((w) => w.includes('codeArchive'))).toBe(true);
    expect(next.accrual.warnings.some((w) => w.includes('nonsense'))).toBe(true);
  });

  it('bills the license fee daily and includes it in costToday', () => {
    // applyActions only (no daily pipeline), so exactly one day of fees bills.
    const owned = applyActions(makeState(), [
      { type: 'acquireDataSource', sourceId: 'codeArchive' },
    ]).state;
    const before = runDay(makeState(), []).dayStats.costToday;
    const day = runDay(owned, []);
    const fees = day.state.accrual.contributions.cash?.find((c) => c.source === 'dataLicenses');
    expect(fees?.amount).toBeCloseTo(-CODE.feePerQuarter / DAYS_PER_QUARTER, 3);
    expect(day.dayStats.costToday).toBeCloseTo(before + CODE.feePerQuarter / DAYS_PER_QUARTER, 2);
  });

  it('merges daily fees into one quarter-to-date contribution (legible traces)', () => {
    const owned = applyActions(makeState(), [
      { type: 'acquireDataSource', sourceId: 'codeArchive' },
    ]).state;
    const twoDays = runDay(runDay(owned, []).state, []).state;
    const fees = twoDays.accrual.contributions.cash?.filter((c) => c.source === 'dataLicenses');
    expect(fees).toHaveLength(1);
    expect(fees?.[0].amount).toBeCloseTo((-2 * CODE.feePerQuarter) / DAYS_PER_QUARTER, 3);
  });

  it('does not bill outright-owned sources', () => {
    const owned = runDay(makeState(), [
      { type: 'acquireDataSource', sourceId: 'refinedCrawl' },
    ]).state;
    const day = runDay(owned, []);
    expect(day.state.accrual.contributions.cash?.find((c) => c.source === 'dataLicenses')).toBeUndefined();
  });

  it('future pretrains capture the boosted data quality', () => {
    const owned = runDay(makeState(), [
      { type: 'acquireDataSource', sourceId: 'codeArchive' },
    ]).state;
    const { state: next } = runDay(owned, [
      { type: 'startPretrain', name: 'Nova-2', targetGpuDays: 900, reservedGpus: 10 },
    ]);
    const model = next.models.find((m) => m.name === 'Nova-2');
    expect(model?.dataQuality).toBeCloseTo(CODE.dataQualityFactor, 6);
  });
});

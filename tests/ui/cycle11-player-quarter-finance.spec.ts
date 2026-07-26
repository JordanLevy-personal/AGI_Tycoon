import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { QuarterReport } from '../../src/engine/types';
import { playerQuarterFinancials } from '../../src/ui/quarterFinance';

function report(
  overrides: Partial<QuarterReport> = {},
): QuarterReport {
  return {
    quarter: 1,
    traces: [],
    headlines: [],
    warnings: [],
    benchmarkRank: 3,
    pricePerfRank: 2,
    actorFinance: [],
    ...overrides,
  };
}

describe('Cycle 11 player finance legibility', () => {
  it('uses the canonical player settlement instead of cash-flow capex or funding', () => {
    const result = playerQuarterFinancials(
      report({
        traces: [
          {
            metric: 'cash',
            before: 1_000,
            after: 1_800,
            contributions: [
              {
                source: 'serving:model',
                label: 'Revenue',
                amount: 20,
              },
              {
                source: 'funding',
                label: 'Funding',
                amount: 1_000,
              },
              {
                source: 'gpuPurchase',
                label: 'GPU capex',
                amount: -200,
              },
              {
                source: 'opex',
                label: 'Opex',
                amount: -20,
              },
            ],
          },
        ],
        actorFinance: [
          {
            actorId: 'player',
            actorKind: 'player',
            labName: 'You',
            quarter: 1,
            closedDay: 90,
            revenue: 100,
            opex: 30,
            research: 10,
            rent: 5,
            dataLicenses: 5,
            recurringCostsTotal: 50,
            realizedNet: 50,
            netBurn: 0,
            runwayQuarters: null,
            valuation: 10_000,
            cash: 1_800,
            ownershipFraction: 0.85,
          },
        ],
      }),
    );

    expect(result).toEqual({
      revenue: 100,
      recurringCostsTotal: 50,
      realizedNet: 50,
      netBurn: 0,
      runwayQuarters: null,
    });
  });

  it('keeps legacy reports readable while excluding capex, acquisitions, and funding', () => {
    const legacy = report({
      traces: [
        {
          metric: 'cash',
          before: 2_000,
          after: 160,
          contributions: [
            {
              source: 'serving:model',
              label: 'Revenue',
              amount: 20,
            },
            {
              source: 'funding',
              label: 'Funding',
              amount: 500,
            },
            {
              source: 'gpuPurchase',
              label: 'GPU capex',
              amount: -1_000,
            },
            {
              source: 'data:publisherDeal',
              label: 'Data acquisition',
              amount: -500,
            },
            { source: 'opex', label: 'Opex', amount: -40 },
            {
              source: 'research',
              label: 'Research',
              amount: -20,
            },
            { source: 'rent', label: 'Rent', amount: -10 },
            {
              source: 'dataLicenses',
              label: 'Licenses',
              amount: -10,
            },
          ],
        },
      ],
    });
    // Simulate a persisted pre-Cycle-11 report whose field is absent.
    delete (
      legacy as QuarterReport & {
        actorFinance?: QuarterReport['actorFinance'];
      }
    ).actorFinance;

    expect(playerQuarterFinancials(legacy)).toEqual({
      revenue: 20,
      recurringCostsTotal: 80,
      realizedNet: -60,
      netBurn: 60,
      runwayQuarters: 160 / 60,
    });
  });

  it('feeds the same projection to the check-in, history, and Finance tab', () => {
    const checkin = readFileSync(
      new URL(
        '../../src/ui/components/QuarterCheckin.tsx',
        import.meta.url,
      ),
      'utf8',
    );
    const store = readFileSync(
      new URL('../../src/ui/store.ts', import.meta.url),
      'utf8',
    );
    const financeTab = readFileSync(
      new URL('../../src/ui/tabs/FinanceTab.tsx', import.meta.url),
      'utf8',
    );

    expect(checkin).toMatch(/playerQuarterFinancials\(report\)/);
    expect(checkin).toMatch(/totals\.recurringCostsTotal/);
    expect(checkin).toMatch(/totals\.realizedNet/);
    expect(store).toMatch(/playerQuarterFinancials\(report\)/);
    expect(store).toMatch(
      /burn: financials\.recurringCostsTotal/,
    );
    expect(financeTab).toMatch(/point\.revenue - point\.burn/);
  });
});

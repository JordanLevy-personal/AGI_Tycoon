import { describe, expect, it } from 'vitest';
import type { Company } from '../../src/engine/types';
import {
  LEGACY_V06_RULESET_ID,
  V07_RULESET_ID,
} from '../../src/engine/core/rules';
import { createInitialState } from '../../src/engine/state';
import {
  canonicalStateHash,
  createSaveEnvelope,
  migrateSave,
  SaveMigrationError,
} from '../../src/persistence/saveEnvelope';

const CREATED_AT = '2026-08-13T18:00:00.000Z';

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`Expected ${path} to be a record.`);
  }
  return value as Record<string, unknown>;
}

function enterpriseCompany(state: { readonly rivals: readonly { readonly strategy: string; readonly company: Company }[] }): Company {
  const company = state.rivals.find(({ strategy }) => strategy === 'enterprise')?.company;
  if (!company) throw new Error('Missing public incumbent.');
  return company;
}

describe('schema-five public-incumbent finance', () => {
  it('round-trips the incumbent authority while startup actors retain cap tables', () => {
    const state = createInitialState(70_750, { rulesetId: V07_RULESET_ID });
    const before = structuredClone(state);
    const sourceIncumbent = enterpriseCompany(state);

    expect(sourceIncumbent.capital).toBeUndefined();
    expect(sourceIncumbent.incumbentFinance).toMatchObject({
      stage: 'public-incumbent',
      approvalDecisionDelayDays: 30,
      capitalBudget: {
        approvedAmount: 15_000_000,
        committedAmount: 0,
      },
    });
    expect(sourceIncumbent.incumbentFinance).not.toHaveProperty('operatingCash');
    expect(sourceIncumbent.cash).toBe(70_000_000);
    expect(state.company.capital).toBeDefined();
    expect(
      state.rivals
        .filter(({ strategy }) => strategy !== 'enterprise')
        .every(
          ({ company }) =>
            company.capital !== undefined &&
            company.incumbentFinance === undefined,
        ),
    ).toBe(true);

    const envelope = createSaveEnvelope(
      state,
      { activeTab: 'finance' },
      CREATED_AT,
    );
    const restored = migrateSave(JSON.parse(JSON.stringify(envelope)) as unknown);
    const restoredIncumbent = enterpriseCompany(restored.state);

    expect(state).toEqual(before);
    expect(restored.state).toEqual(state);
    expect(restoredIncumbent.incumbentFinance).toEqual(
      sourceIncumbent.incumbentFinance,
    );
    expect(restoredIncumbent.incumbentFinance).not.toBe(
      sourceIncumbent.incumbentFinance,
    );
    expect(restoredIncumbent.incumbentFinance?.obligations).not.toBe(
      sourceIncumbent.incumbentFinance?.obligations,
    );
    expect(canonicalStateHash(restored.state)).toBe(canonicalStateHash(state));
  });

  it('rejects a venture cap table on the public incumbent', () => {
    const envelope = createSaveEnvelope(
      createInitialState(70_751, { rulesetId: V07_RULESET_ID }),
      { activeTab: 'finance' },
      CREATED_AT,
    ) as unknown as Record<string, unknown>;
    const state = record(envelope.state, 'state');
    const rivals = state.rivals as Array<Record<string, unknown>>;
    const incumbent = rivals.find((rival) => rival.strategy === 'enterprise');
    const startup = rivals.find((rival) => rival.strategy === 'frontier');
    if (!incumbent || !startup) throw new Error('Missing test actors.');
    const incumbentCompany = record(incumbent.company, 'incumbent.company');
    const startupCompany = record(startup.company, 'startup.company');
    incumbentCompany.capital = structuredClone(startupCompany.capital);

    expect(() => migrateSave(envelope)).toThrowError(SaveMigrationError);
    expect(() => migrateSave(envelope)).toThrow(/enterpriseai|capital|incumbent|venture/i);
  });

  it('rejects incumbent obligations that do not match the resolved law', () => {
    const envelope = createSaveEnvelope(
      createInitialState(70_752, { rulesetId: V07_RULESET_ID }),
      { activeTab: 'finance' },
      CREATED_AT,
    ) as unknown as Record<string, unknown>;
    const state = record(envelope.state, 'state');
    const rivals = state.rivals as Array<Record<string, unknown>>;
    const incumbent = rivals.find((rival) => rival.strategy === 'enterprise');
    if (!incumbent) throw new Error('Missing public incumbent.');
    const company = record(incumbent.company, 'incumbent.company');
    const finance = record(company.incumbentFinance, 'incumbent.finance');
    const obligations = finance.obligations as Array<Record<string, unknown>>;
    obligations[0]!.amountPerDay = 1;

    expect(() => migrateSave(envelope)).toThrowError(SaveMigrationError);
    expect(() => migrateSave(envelope)).toThrow(/incumbentFinance|obligation|resolved|rules/i);
  });

  it('does not add incumbent finance to a v0.6 game or its schema-five projection', () => {
    const state = createInitialState(60_750, {
      rulesetId: LEGACY_V06_RULESET_ID,
    });
    const before = structuredClone(state);
    expect(enterpriseCompany(state).incumbentFinance).toBeUndefined();

    const envelope = createSaveEnvelope(state, {}, CREATED_AT);

    expect(state).toEqual(before);
    expect(enterpriseCompany(envelope.state).incumbentFinance).toBeUndefined();
  });
});

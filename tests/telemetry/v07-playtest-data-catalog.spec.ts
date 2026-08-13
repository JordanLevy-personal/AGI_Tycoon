import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface CatalogField {
  readonly name: string;
  readonly implemented: boolean;
}

interface CatalogEntity {
  readonly name: string;
  readonly implemented: boolean;
  readonly fields: readonly CatalogField[];
}

interface Catalog {
  readonly version: number;
  readonly updatedAt: string;
  readonly entities: readonly CatalogEntity[];
}

const REQUIRED = {
  researchProgramDays: [
    'identity',
    'configuredResources',
    'settledResources',
    'bottlenecksAndProgress',
    'record',
  ],
  researchEffectApplications: ['identity', 'effect', 'metricTrace', 'record'],
  talentDomainStates: [
    'identity',
    'supply',
    'allocation',
    'salaryAndHiring',
    'record',
  ],
  fundingEvents: [
    'identity',
    'offerAndValuationEvidence',
    'cashAndShares',
    'cashTrace',
    'milestoneEvidence',
    'record',
  ],
  capitalSnapshots: [
    'identity',
    'capitalState',
    'ownershipAndGovernance',
    'record',
  ],
  incumbentFinanceEvents: [
    'identity',
    'authorityTransition',
    'metricTrace',
    'record',
  ],
  incumbentFinanceSnapshots: [
    'identity',
    'capitalBudgetAuthority',
    'obligationsAndCommitments',
    'record',
  ],
} as const;

describe('v0.7 playtest data catalog', () => {
  it('catalogs every implemented schema-5 stream and talent quarter cost', () => {
    const catalog = JSON.parse(
      readFileSync('docs/playtest-data-catalog.json', 'utf8'),
    ) as Catalog;

    expect(catalog).toMatchObject({ version: 16, updatedAt: '2026-08-13' });
    const entities = new Map(
      catalog.entities.map((entity) => [entity.name, entity]),
    );
    for (const [name, fields] of Object.entries(REQUIRED)) {
      const entity = entities.get(name);
      expect(entity?.implemented, name).toBe(true);
      expect(
        entity?.fields
          .filter(({ implemented }) => implemented)
          .map(({ name }) => name),
        name,
      ).toEqual(fields);
    }
    expect(entities.get('actorQuarterFinance')?.fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'talent', implemented: true }),
      ]),
    );
  });
});
